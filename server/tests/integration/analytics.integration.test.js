import { randomUUID } from "node:crypto";
import { it, expect, describe, beforeAll, afterAll } from "vitest";
import request from "supertest";
import prisma from "../../src/config/db.js";
import { disconnectRedis } from "../../src/config/redis.js";
import { disconnectMongo } from "../../src/config/mongo.js";
import { withSession } from "../session.js";
import app from "../../src/app.js";
const isolated =
  process.env.CLINICFLOW_QUEUE_TEST === "1" &&
  process.env.CLINICFLOW_TEST_MONGO === "1" &&
  process.env.DATABASE_URL?.endsWith("@127.0.0.1:35432/postgres");
describe.runIf(isolated)("Operational reporting", () => {
  let admin,
    owner,
    patient,
    desk,
    doc,
    other,
    clinic,
    second,
    doctor,
    peer,
    booked;
  const account = (role) =>
    prisma.user
      .create({
        data: {
          role,
          name: "Synthetic",
          email: randomUUID() + "@clinicflow.example",
          passwordHash: randomUUID(),
        },
      })
      .then(withSession);
  const auth = (req, u) => req.auth(u.access, { type: "bearer" });
  const range = { from: "2032-02-02", to: "2032-02-02" };
  const get = (u, q = {}, path = "") =>
    auth(request(app).get("/api/analytics" + path), u).query({
      ...range,
      ...q,
    });
  const report = async (u, q = {}) => (await get(u, q).expect(200)).body.data;
  beforeAll(async () => {
    [admin, owner, patient, desk, doc, other] = await Promise.all(
      [
        "CLINIC_ADMIN",
        "SUPER_ADMIN",
        "PATIENT",
        "RECEPTIONIST",
        "DOCTOR",
        "DOCTOR",
      ].map(account),
    );
    clinic = await prisma.clinic.create({
      data: {
        name: ' =SUM(1,2)"',
        address: "Synthetic Street",
        timezone: "Asia/Kolkata",
      },
    });
    second = await prisma.clinic.create({
      data: {
        name: "Outside",
        address: "Test Street",
        timezone: "America/New_York",
        isActive: false,
      },
    });
    await prisma.clinicMembership.create({
      data: { userId: admin.id, clinicId: clinic.id, role: "CLINIC_ADMIN" },
    });
    const make = (user) =>
      prisma.doctor.create({
        data: {
          clinicId: clinic.id,
          userId: user.id,
          specialization: "Synthetic",
        },
      });
    doctor = await make(doc);
    peer = await make(other);
    async function row(hour, status, wait, duration, provider = doctor) {
      const t = Date.parse("2032-02-01T18:30:00Z") + hour * 3600000;
      return prisma.appointment.create({
        data: {
          doctorId: provider.id,
          patientId: patient.id,
          clinicId: clinic.id,
          scheduledAt: new Date(t),
          endsAt: new Date(t + 900000),
          status,
          reason: "Never export this",
          checkedInAt: wait == null ? null : new Date(t - wait * 60000),
          startedAt: wait == null ? null : new Date(t),
          completedAt: duration == null ? null : new Date(t + duration * 60000),
        },
      });
    }
    await row(-1, "PENDING");
    await row(0, "COMPLETED", 5, 10);
    await row(1, "COMPLETED", 15, 20);
    await row(2, "COMPLETED", 40, 30);
    await row(3, "COMPLETED");
    await row(4, "CANCELLED");
    await row(5, "NO_SHOW");
    await row(6, "PENDING", null, null, peer);
    booked = await row(7, "BOOKED");
    await row(24, "PENDING");
  });
  afterAll(async () => {
    disconnectRedis();
    await disconnectMongo();
    await prisma.$disconnect();
  });
  it("uses inclusive clinic dates and valid lifecycle samples", async () => {
    const details = await auth(
      request(app).get("/api/appointments/" + booked.id),
      admin,
    ).expect(200);
    await auth(request(app).get("/api/analytics/audit/status"), admin).expect(
      403,
    );
    const status = await auth(
      request(app).get("/api/analytics/audit/status"),
      owner,
    ).expect(200);
    expect(status.body.data.configured).toBe(true);
    expect(details.body.data.appointment).not.toHaveProperty("reason");
    const r = await report(admin);
    expect(r.summary).toMatchObject({
      total: 8,
      completed: 4,
      noShow: 1,
      cancelled: 1,
      pending: 1,
      booked: 1,
      averageWait: 20,
      medianWait: 15,
      averageDuration: 20,
      waitSamples: 3,
      durationSamples: 3,
      cancellationRate: 12.5,
      noShowRate: 12.5,
    });
    expect(r.hours[0].total).toBe(1);
    expect(r.trend[0].total).toBe(8);
    expect(r.doctors.map((d) => d.total).sort()).toEqual([1, 7]);
    expect(JSON.stringify(r)).not.toContain("Never export this");
  });
  it("groups weeks and months, including empty periods", async () => {
    const weekly = await report(admin, { interval: "week", to: "2032-02-10" });
    expect(weekly.trend.map((t) => t.total)).toEqual([9, 0]);
    const monthly = await report(admin, {
      interval: "month",
      to: "2032-03-31",
    });
    expect(monthly.trend.map((t) => t.total)).toEqual([9, 0]);
    const empty = await report(admin, { from: "2032-03-01", to: "2032-03-02" });
    expect(empty.summary).toMatchObject({
      total: 0,
      averageWait: null,
      medianWait: null,
      cancellationRate: null,
    });
    await get(admin, { to: "2031-01-01" }).expect(400);
    await get(admin, { to: "2035-01-01" }).expect(400);
  });
  it("restricts clinic and doctor filters even when a report is cached", async () => {
    const platform = await report(owner, { clinicId: second.id });
    expect(platform.summary.inactive).toEqual(1);
    await get(admin, { clinicId: second.id }).expect(403);
    await get(patient).expect(403);
    await get(desk).expect(403);
    await get(doc, { doctorId: peer.id }).expect(403);
    expect((await report(doc)).summary.total).toEqual(7);
    expect((await report(admin, { doctorId: peer.id })).summary.total).toEqual(
      1,
    );
  });
  it("exports bounded escaped aggregate data only to administrators", async () => {
    const res = await get(admin, {}, "/export").expect(200);
    expect(res.type).toBe("text/csv");
    expect(res.text).toContain(`"' =SUM(1,2)"""`);
    expect(res.text).not.toContain(patient.id);
    expect(res.text).not.toContain("Never export this");
    await get(doc, {}, "/export").expect(403);
    await get(admin, { clinicId: second.id }, "/export").expect(403);
  });
  it("invalidates after a committed status change", async () => {
    await report(admin);
    expect((await report(admin)).cache).toBe("hit");
    await auth(
      request(app).post("/api/appointments/" + booked.id + "/cancel"),
      admin,
    )
      .send({})
      .expect(200);
    const changed = await report(admin);
    expect(changed.cache).toBe("rebuilt");
    expect(changed.summary.cancelled).toBe(2);
    const log = await auth(request(app).get("/api/analytics/audit"), admin)
      .query({ action: "cancel", clinicId: clinic.id })
      .expect(200);
    expect(log.body.data.events[0]).toMatchObject({
      resourceId: booked.id,
      resourceType: "Appointment",
      actorId: admin.id,
    });
  });
  it("denies cached reports and export immediately after membership suspension", async () => {
    const where = { userId: admin.id, clinicId: clinic.id };
    await report(admin, { clinicId: clinic.id });
    await prisma.clinicMembership.updateMany({
      where,
      data: { isActive: false },
    });
    try {
      for (const path of ["", "/export"])
        await get(admin, { clinicId: clinic.id }, path).expect(403);
    } finally {
      await prisma.clinicMembership.updateMany({
        where,
        data: { isActive: true },
      });
    }
  });
  it("filters and paginates administrative audits without clinical content", async () => {
    for (const name of ["Edit A", "Edit B"])
      await auth(request(app).patch("/api/clinics/" + clinic.id), admin)
        .send({ name })
        .expect(200);
    const events = (actor, clinicId) =>
      auth(request(app).get("/api/analytics/audit"), actor).query({
        action: "update",
        resourceType: "Clinic",
        clinicId,
        page: 2,
        limit: 1,
      });
    const res = await events(admin, clinic.id).expect(200);
    expect(res.body.meta.total).toBe(2);
    expect(res.body.data.events[0]).toMatchObject({
      actorId: admin.id,
      resourceId: clinic.id,
      clinicId: clinic.id,
    });
    expect(res.text).not.toContain("Edit A");
    await events(admin, second.id).expect(403);
    await events(doc, clinic.id).expect(403);
  });

  it("minimizes patient search results and enforces active clinic scope", async () => {
    const list = (u) =>
      auth(request(app).get("/api/patients"), u).query({
        clinicId: clinic.id,
        search: patient.email,
      });
    for (const actor of [owner, admin, doc]) {
      const res = await list(actor).expect(200);
      expect(res.body.data.patients.map((p) => p.id)).toEqual([patient.id]);
      expect(Object.hasOwn(res.body.data.patients[0], "patientProfile")).toBe(
        actor === doc,
      );
    }
    await list(desk).expect(403);
    await auth(request(app).get("/api/patients/" + admin.id), patient).expect(
      403,
    );
    await auth(request(app).get("/api/patients/" + patient.id), patient).expect(
      200,
    );
    await auth(request(app).get("/api/patients/" + randomUUID()), admin).expect(
      404,
    );
  });
  it("hides inactive sites from discovery and prevents self elevation", async () => {
    const path = "/api/clinics/" + second.id;
    await auth(request(app).get(path), patient).expect(404);
    await auth(request(app).get(path), admin).expect(403);
    await auth(request(app).get(path), owner).expect(200);
    await auth(request(app).patch("/api/clinics/" + clinic.id), admin)
      .send({ isActive: false })
      .expect(403);
    await auth(request(app).patch(path + "/status"), owner)
      .send({ isActive: true })
      .expect(200);
    await auth(request(app).get(path), patient).expect(200);
    await auth(request(app).patch(path + "/status"), owner)
      .send({ isActive: false })
      .expect(200);
    const staff = "/api/clinics/" + clinic.id + "/staff";
    await auth(request(app).post(staff), admin)
      .send({ userId: admin.id, role: "CLINIC_ADMIN" })
      .expect(403);
    await auth(request(app).post(staff), admin)
      .send({ role: "RECEPTIONIST" })
      .expect(400);
  });
  it("checks assignment for doctor edits and prevents stale availability on suspension", async () => {
    const path = "/api/doctors/" + doctor.id;
    const window = { dayOfWeek: 2, startTime: "08:00", endTime: "09:00" };
    const set = (actor, availabilities) =>
      auth(request(app).put(path + "/availability"), actor).send({
        availabilities,
      });
    await set(other, [window]).expect(403);
    await set(doc, [window, window]).expect(400);
    await set(doc, [window]).expect(200);
    await auth(request(app).patch(path), doc)
      .send({ consultationFee: 123 })
      .expect(403);
    await auth(request(app).patch(path), doc)
      .send({ bio: "Synthetic QA" })
      .expect(200);
    await auth(request(app).patch(path), admin)
      .send({ isActive: false })
      .expect(200);
    await set(doc, []).expect(403);
    await auth(request(app).get(path), patient).expect(404);
    await auth(request(app).patch(path), admin)
      .send({ isActive: true })
      .expect(200);
    const found = await auth(request(app).get("/api/doctors"), patient)
      .query({
        clinicId: clinic.id,
        search: "Synthetic",
        specialization: "Synthetic",
        isAvailable: "true",
      })
      .expect(200);
    expect(found.body.data.doctors).toHaveLength(2);
    expect(found.body.data.doctors[0].user).not.toHaveProperty("email");
  });
});
