import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, it, expect, vi } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import prisma from "../../src/config/db.js";
import { clinicalDb, disconnectMongo } from "../../src/config/mongo.js";
import { withSession } from "../session.js";

const isolated =
  process.env.CLINICFLOW_TEST_MONGO === "1" &&
  process.env.DATABASE_URL?.endsWith("@127.0.0.1:35432/postgres") &&
  process.env.MONGODB_URI?.includes("/clinicflow_test?");
describe.runIf(isolated)("Clinical documents on disposable databases", () => {
  let patient,
    other,
    doctor,
    outsider,
    clinic,
    provider,
    admin,
    owner,
    desk,
    db;
  const user = (role) =>
    prisma.user
      .create({
        data: {
          email: randomUUID() + "@clinicflow.example",
          name: "Test Account",
          role,
          passwordHash: randomUUID(),
        },
      })
      .then(withSession);
  const site = () =>
    prisma.clinic.create({
      data: { name: "Clinical test", address: "Test Lane" },
    });
  async function assign(actor, location) {
    await prisma.clinicMembership.create({
      data: { clinicId: location.id, userId: actor.id, role: "DOCTOR" },
    });
    return prisma.doctor.create({
      data: { userId: actor.id, clinicId: location.id, specialization: "Test" },
    });
  }
  let day = 0;
  const visit = async (status = "IN_PROGRESS") => {
    const time = Date.UTC(2030, 0, ++day);
    return (
      await prisma.appointment.create({
        data: {
          patientId: patient.id,
          doctorId: provider.id,
          clinicId: clinic.id,
          status,
          scheduledAt: new Date(time),
          endsAt: new Date(time + 900000),
        },
      })
    ).id;
  };
  const read = (id, u) =>
    request(app)
      .get("/api/clinical/" + id)
      .auth(u.access, { type: "bearer" });
  const write = (id, body, u = doctor) =>
    request(app)
      .put("/api/clinical/" + id)
      .auth(u.access, { type: "bearer" })
      .send(body);
  const op = (version = 0, action = "save", document = "note") => ({
    document,
    version,
    operationId: randomUUID(),
    action,
    ...(action === "save"
      ? {
          fields: {
            chiefComplaint: "Test complaint",
            observations: "Private test observation",
          },
        }
      : {}),
  });
  beforeAll(async () => {
    db = await clinicalDb();
    [patient, other, doctor, outsider, admin, owner, desk] = await Promise.all(
      [
        "PATIENT",
        "PATIENT",
        "DOCTOR",
        "DOCTOR",
        "CLINIC_ADMIN",
        "SUPER_ADMIN",
        "RECEPTIONIST",
      ].map(user),
    );
    clinic = await site();
    provider = await assign(doctor, clinic);
    await assign(outsider, await site());
  });
  afterAll(async () => {
    await disconnectMongo();
    await prisma.$disconnect();
  });
  it("rejects missing appointments, early writes, forged references and invalid fields", async () => {
    await write(randomUUID(), op()).expect(404);
    const id = await visit("BOOKED");
    await write(id, op()).expect(409);
    await write(id, { ...op(), patientId: other.id }).expect(400);
    await write(id, { ...op(), fields: {} }).expect(400);
    expect(
      await db.ConsultationNote.countDocuments({ appointmentId: id }),
    ).toBe(0);
  });
  it("rejects nonowners, cross-clinic doctors and privileged nonclinical roles", async () => {
    const id = await visit();
    for (const actor of [other, outsider, admin, owner, desk]) {
      await read(id, actor).expect(403);
      await write(id, op(), actor).expect(403);
    }
    await write(id, op(), patient).expect(403);
  });
  it("enforces membership before accessing an existing record", async () => {
    const id = await visit();
    await write(id, op()).expect(200);
    const where = { userId: doctor.id, clinicId: clinic.id };
    await prisma.clinicMembership.updateMany({
      where,
      data: { isActive: false },
    });
    try {
      await read(id, doctor).expect(403);
      await write(id, op(1)).expect(403);
    } finally {
      await prisma.clinicMembership.updateMany({
        where,
        data: { isActive: true },
      });
    }
  });
  it("deduplicates creation and retry and rejects stale saves", async () => {
    const id = await visit();
    const first = op();
    await write(id, first).expect(200);
    await write(id, first).expect(200);
    await write(id, op()).expect(409);
    const results = await Promise.all([write(id, op(1)), write(id, op(1))]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await db.ConsultationNote.countDocuments({ appointmentId: id }),
    ).toBe(1);
  });
  it("preserves published versions through explicit revisions and audits without content", async () => {
    const id = await visit("COMPLETED");
    await write(id, op()).expect(200);
    expect((await read(id, patient)).body.data.note).toBeNull();
    await write(id, op(1, "finalize")).expect(200);
    await write(id, op(2)).expect(409);
    await write(id, op(2, "revise")).expect(200);
    const edit = op(3);
    edit.fields.chiefComplaint = "Revised test";
    await write(id, edit).expect(200);
    const published = (await read(id, patient)).body.data.note;
    expect(published.chiefComplaint).toBe("Test complaint");
    expect(published).not.toHaveProperty("observations");
    expect(published).not.toHaveProperty("history");
    await write(id, op(4, "finalize")).expect(200);
    expect((await read(id, patient)).body.data.note.chiefComplaint).toBe(
      "Revised test",
    );
    const note = await db.ConsultationNote.findOne({ appointmentId: id });
    expect(note.history).toHaveLength(4);
    const logs = await db.AuditLog.find({ resourceId: note._id });
    expect(logs.filter((l) => l.action !== "read")).toHaveLength(5);
    expect(JSON.stringify(logs)).not.toContain("Test complaint");
  });
  it("reconciles missed audit writes after a retry without duplicating the note", async () => {
    const id = await visit(),
      first = op();
    const failure = vi
      .spyOn(db.AuditLog, "updateOne")
      .mockRejectedValueOnce(new Error("private fixture"));
    try {
      const result = await write(id, first).expect(503);
      expect(result.text).not.toContain("private fixture");
    } finally {
      failure.mockRestore();
    }
    await write(id, first).expect(200);
    const note = await db.ConsultationNote.findOne({ appointmentId: id });
    expect(note.current.version).toBe(1);
    expect(await db.AuditLog.countDocuments({ resourceId: note._id })).toBe(1);
  });
  it("rejects multiple simultaneous first writes for a single appointment", async () => {
    const id = await visit();
    const results = await Promise.all([write(id, op()), write(id, op())]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await db.ConsultationNote.countDocuments({ appointmentId: id }),
    ).toBe(1);
  });
  it("accepts one of two competing edits and rejects a stale finalization", async () => {
    const id = await visit();
    await write(id, op()).expect(200);
    const changes = [op(1), op(1)];
    changes[1].fields.observations = "Second synthetic edit";
    const results = await Promise.all(
      changes.map((change) => write(id, change)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    await write(id, op(1, "finalize")).expect(409);
    const row = await db.ConsultationNote.findOne({ appointmentId: id });
    expect(row.history).toHaveLength(1);
    expect(row.current.version).toBe(2);
    expect(row.current.operationId).toBe(
      changes[results.findIndex((r) => r.status === 200)].operationId,
    );
  });
  it("requires a consultation and protects prescription drafts and finals", async () => {
    const id = await visit();
    const draft = {
      ...op(0, "save", "prescription"),
      fields: {
        medicines: [
          {
            name: "Item A",
            dosage: "Test",
            duration: "Test",
            frequency: "Test",
          },
        ],
      },
    };
    await write(id, draft).expect(409);
    await write(id, op()).expect(200);
    await write(id, draft).expect(200);
    await write(id, draft).expect(200);
    const changed = structuredClone(draft);
    changed.fields.medicines[0].name = "Other synthetic entry";
    await write(id, changed).expect(409);
    expect((await read(id, patient)).body.data.prescription).toBeNull();
    await write(id, op(1, "finalize", "prescription")).expect(409);
    await write(id, op(1, "finalize")).expect(200);
    await write(id, op(1, "finalize", "prescription")).expect(200);
    await write(id, { ...draft, operationId: randomUUID(), version: 2 }).expect(
      409,
    );
    expect(
      (await read(id, patient)).body.data.prescription.medicines,
    ).toHaveLength(1);
  });
});
