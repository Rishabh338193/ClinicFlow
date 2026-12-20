import { randomUUID } from "node:crypto";
import { it, expect, describe, beforeAll, afterAll } from "vitest";
import request from "supertest";
import prisma from "../../src/config/db.js";
import { disconnectRedis } from "../../src/config/redis.js";
import {withSession} from "../session.js";
import app from "../../src/app.js";
import {
  getZonedParts,
  getClinicDayBoundsUtc,
} from "../../src/utils/timezone.js";
const isolated =
  process.env.CLINICFLOW_QUEUE_TEST === "1" &&
  process.env.DATABASE_URL.endsWith("@127.0.0.1:35432/postgres");
describe.runIf(isolated)("Daily queue", () => {
  let doctor, doc, desk, patient, other, outsider, visits;
  const create = (role) =>
    prisma.user.create({
      data: {
        name: "Isolated",
        email: randomUUID() + "@clinicflow.example",
        passwordHash: randomUUID(),
        role,
      },
    }).then(withSession);
  const auth = (req, u) =>
    req.auth(u.access, { type: "bearer" });
  const post = (path, u, body = {}) =>
    auth(request(app).post("/api/" + path), u).send(body);
  const step = (id, action, u = desk) =>
    post("appointments/" + id + "/" + action, u);
  const list = (u) => auth(request(app).get("/api/queues"), u);
  beforeAll(async () => {
    [doc, desk, patient, other, outsider] = await Promise.all(
      ["DOCTOR", "RECEPTIONIST", "PATIENT", "PATIENT", "RECEPTIONIST"].map(
        create,
      ),
    );
    const clinic = await prisma.clinic.create({
      data: { name: "Queue clinic", address: "Isolated Street" },
    });
    await prisma.clinicMembership.createMany({
      data: [doc, desk].map((u) => ({
        clinicId: clinic.id,
        userId: u.id,
        role: u.role,
      })),
    });
    doctor = await prisma.doctor.create({
      data: { userId: doc.id, clinicId: clinic.id, specialization: "Fixture" },
    });
    const date = getZonedParts(new Date()).dateStr;
    const { dayStartUtc } = getClinicDayBoundsUtc(date);
    visits = await Promise.all(
      [1, 2, 3, 4, 5, 26].map((hour) => {
        const t = dayStartUtc.getTime() + hour * 3600000;
        return prisma.appointment.create({
          data: {
            doctorId: doctor.id,
            clinicId: clinic.id,
            patientId: hour === 1 ? patient.id : other.id,
            scheduledAt: new Date(t),
            endsAt: new Date(t + 900000),
          },
        });
      }),
    );
  });
  afterAll(async () => {
    disconnectRedis();
    await prisma.$disconnect();
  });
  it("denies unauthorized reads and writes before queue changes", async () => {
    await auth(
      request(app).get("/api/queues?doctorId=" + doctor.id),
      outsider,
    ).expect(403);
    await step(visits[0].id, "check-in", outsider).expect(403);
    await post("queues/" + doctor.id + "/call-next", patient).expect(403);
  });
  it("serializes simultaneous check-ins and same-visit retries, ordering by token and resetting daily", async () => {
    const results = await Promise.all(
      [...visits, visits[0]].map((v) => step(v.id, "check-in")),
    );
    expect(results.map((r) => r.status)).toEqual(Array(7).fill(200));
    const tokens = results.map((r) => r.body.data.appointment.tokenNumber);
    expect(tokens.slice(0, 5).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(tokens[5]).toBe(1);
    expect(tokens[6]).toBe(tokens[0]);
    const own = (await list(patient)).body.data.queues[0].entries;
    expect(own).toHaveLength(1);
    expect(own[0].id).toBe(visits[0].id);
    expect(own[0]).not.toHaveProperty("name");
    const q = (await list(doc)).body.data.queues[0];
    expect(q.entries.map((v) => v.tokenNumber)).toEqual([1, 2, 3, 4, 5]);
    await step(q.entries[1].id, "start", doc).expect(409);
  });
  it("commits one call, supports idempotent replay and advances after cancellation and no-show", async () => {
    const q = (await list(doc)).body.data.queues[0];
    const commands = [0, 1].map(() => ({
      version: q.version,
      requestId: randomUUID(),
    }));
    const call = (body) =>
      post("queues/" + doctor.id + "/call-next", doc, body);
    const outcomes = await Promise.all(commands.map(call));
    expect(outcomes.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = outcomes.findIndex((r) => r.status === 200);
    expect((await call(commands[winner])).body.data.tokenNumber).toBe(1);
    await step(q.entries[0].id, "no-show").expect(200);
    await step(q.entries[1].id, "cancel").expect(200);
    const next = (await list(doc)).body.data.queues[0];
    expect(next.waiting).toBe(3);
    expect(
      (await call({ version: next.version, requestId: randomUUID() })).body.data
        .tokenNumber,
    ).toBe(3);
    await step(q.entries[2].id, "start", doc).expect(200);
    await step(q.entries[2].id, "complete", doc).expect(200);
    expect((await list(doc)).body.data.queues[0].waiting).toBe(2);
  });
});
