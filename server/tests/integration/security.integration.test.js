import { it, describe, expect, afterAll, beforeAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import request from "supertest";
import app from "../../src/app.js";
import prisma from "../../src/config/db.js";
import { clinicalDb, disconnectMongo } from "../../src/config/mongo.js";
import { flushAudit, recordAdmin } from "../../src/services/outbox.js";
import { signAccessToken } from "../../src/utils/token.js";
import { withSession } from "../session.js";

const isolated =
  process.env.CLINICFLOW_TEST_MONGO === "1" &&
  process.env.DATABASE_URL?.endsWith("@127.0.0.1:35432/postgres");
describe.runIf(isolated)("Isolated security checks", () => {
  let admin, patient, clinic, doctor, log;
  const account = async (role) =>
    withSession(
      await prisma.user.create({
        data: {
          name: "Synthetic",
          role,
          email: randomUUID() + "@clinicflow.example",
          passwordHash: randomUUID(),
        },
      }),
    );
  const auth = (req, user = admin) => req.auth(user.access, { type: "bearer" });
  beforeAll(async () => {
    log = (await clinicalDb()).AuditLog;
    admin = await account("CLINIC_ADMIN");
    patient = await account("PATIENT");
    clinic = await prisma.clinic.create({
      data: { name: "Testing", address: "Test street" },
    });
    await prisma.clinicMembership.create({
      data: { userId: admin.id, clinicId: clinic.id, role: admin.role },
    });
    doctor = await prisma.doctor.create({
      data: {
        userId: (await account("DOCTOR")).id,
        clinicId: clinic.id,
        specialization: "Test",
      },
    });
  });
  afterAll(async () => {
    await disconnectMongo();
    await prisma.$disconnect();
  });
  it("requires a live session and uses database roles", async () => {
    const sub = patient.id;
    await request(app)
      .get("/api/auth/me")
      .auth(signAccessToken({ sub, role: "SUPER_ADMIN" }), { type: "bearer" })
      .expect(401);
    const { familyId } = await prisma.refreshToken.findFirstOrThrow({
      where: { userId: sub },
    });
    await request(app)
      .get("/api/auth/admin-check")
      .auth(signAccessToken({ sub, role: "SUPER_ADMIN", familyId }), {
        type: "bearer",
      })
      .expect(403);
    await auth(request(app).patch("/api/patients/me"), patient)
      .send({ name: "Synthetic Two", role: "SUPER_ADMIN", isActive: false })
      .expect(200);
    expect(await prisma.user.findUnique({ where: { id: sub } })).toMatchObject({
      role: "PATIENT",
      isActive: true,
    });
    await prisma.refreshToken.updateMany({
      where: { familyId },
      data: { revokedAt: new Date() },
    });
    await auth(request(app).get("/api/auth/me"), patient).expect(401);
  });
  it("filters SQL-like text as data, rejects invalid IDs and operator-shaped filters", async () => {
    const res = await auth(request(app).get("/api/clinics"))
      .query({ search: "O'Brien; --" })
      .expect(200);
    expect(res.body.data.clinics).toHaveLength(0);
    await auth(request(app).get("/api/clinics/invalid")).expect(400);
    await auth(request(app).get("/api/analytics/audit"))
      .query({ "action[$ne]": "read" })
      .expect(400);
    await auth(request(app).get("/api/analytics"))
      .query({ from: "2030-01-01", to: "2030-01-01", interval: "week'" })
      .expect(400);
  });
  it("prevents staff linking an unrelated patient through a booking", async () => {
    await auth(request(app).post("/api/appointments"))
      .send({
        patientId: patient.id,
        doctorId: doctor.id,
        scheduledAt: "2035-02-01T05:30:00Z",
      })
      .expect(404);
    await auth(request(app).get("/api/patients/me")).expect(403);
  });
  it("rolls back a change and its outbox row together", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.clinic.update({
          where: { id: clinic.id },
          data: { name: "Rollback" },
        });
        await recordAdmin(tx, admin, "update", "Clinic", clinic.id, clinic.id);
        throw Error("abort");
      }),
    ).rejects.toThrow("abort");
    expect(
      await prisma.auditOutbox.count({ where: { clinicId: clinic.id } }),
    ).toBe(0);
    expect(
      (await prisma.clinic.findUnique({ where: { id: clinic.id } })).name,
    ).toBe("Testing");
  });
  it("recovers from interrupted delivery and deduplicates commit retries", async () => {
    await auth(request(app).patch("/api/clinics/" + clinic.id))
      .send({ name: "Changed" })
      .expect(200);
    const where = { clinicId: clinic.id };
    const row = await prisma.auditOutbox.findFirstOrThrow({ where });
    expect(JSON.stringify(row)).not.toContain("Changed");
    const fail = vi
      .spyOn(log, "bulkWrite")
      .mockRejectedValueOnce(Error("offline"));
    try {
      await flushAudit();
    } finally {
      fail.mockRestore();
    }
    const failed = await prisma.auditOutbox.findFirstOrThrow({ where });
    expect(failed.attempts).toBeGreaterThan(0);
    expect(failed.deliveredAt).toBeNull();
    expect(failed.nextAttempt.getTime()).toBeGreaterThan(Date.now());
    for (let i = 0; i < 2; i++) {
      await prisma.auditOutbox.update({
        where: { id: row.id },
        data: { nextAttempt: new Date(0), deliveredAt: null },
      });
      await Promise.all([flushAudit(), flushAudit()]);
      expect(await log.countDocuments({ eventId: row.id })).toBe(1);
      expect(
        (await prisma.auditOutbox.findFirstOrThrow({ where })).deliveredAt,
      ).toBeTruthy();
    }
  });

  it("skips an unexpired delivery lease and reclaims it at restart", async () => {
    const { startAuditWorker } = await import("../../src/services/outbox.js");
    const row = await prisma.auditOutbox.create({
      data: {
        actorId: admin.id,
        clinicId: clinic.id,
        resourceType: "Clinic",
        resourceId: clinic.id,
        action: "update",
        attempts: 1,
        nextAttempt: new Date(Date.now() + 90000),
      },
    });
    await flushAudit();
    expect(await log.countDocuments({ eventId: row.id })).toBe(0);
    await prisma.auditOutbox.update({
      where: { id: row.id },
      data: { nextAttempt: new Date(0) },
    });
    const stop = startAuditWorker();
    await stop();
    expect(await log.countDocuments({ eventId: row.id })).toBe(1);
    expect(
      (await prisma.auditOutbox.findUniqueOrThrow({ where: { id: row.id } }))
        .attempts,
    ).toBe(2);
  });

  it("links an existing doctor once and rejects wrong roles and inactive sites", async () => {
    const existing = await account("DOCTOR");
    const assign = (user, actor = admin, clinicId) =>
      auth(request(app).post("/api/doctors"), actor).send({
        userId: user.id,
        specialization: "Synthetic",
        clinicId,
      });
    const owner = await account("SUPER_ADMIN");
    const inactive = await prisma.clinic.create({
      data: { name: "Inactive", address: "Test street", isActive: false },
    });
    await assign(existing, owner).expect(400);
    await assign(existing, owner, inactive.id).expect(404);
    await assign(patient).expect(403);
    await assign({ id: randomUUID() }).expect(404);
    await assign(existing).expect(201);
    await assign(existing).expect(409);
    expect(
      await prisma.clinicMembership.count({
        where: { userId: existing.id, isActive: true, clinicId: clinic.id },
      }),
    ).toBe(1);
  });
  it("provisions staff without returning password hashes or duplicating a membership", async () => {
    const path = "/api/clinics/" + clinic.id + "/staff";
    const create = (body) =>
      auth(request(app).post(path)).send({ role: "RECEPTIONIST", ...body });
    const body = {
      name: "Test Reception",
      email: randomUUID() + "@clinicflow.example",
      password: randomUUID() + "Az2",
    };
    const response = await create(body).expect(201);
    const { membership } = response.body.data;
    expect(membership.user).not.toHaveProperty("passwordHash");
    await create(body).expect(409);
    const repeat = await create({ userId: membership.userId }).expect(201);
    expect(repeat.body.data.membership.id).toEqual(membership.id);
    await create({ userId: randomUUID() }).expect(404);
    const events = await prisma.auditOutbox.findMany({
      where: { resourceId: membership.id },
    });
    expect(events).toHaveLength(2);
    expect(JSON.stringify(events).includes(body.email)).toBe(false);
  });
});
