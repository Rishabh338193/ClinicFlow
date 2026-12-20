import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { io } from "socket.io-client";
import { describe, it, expect, afterAll, afterEach, beforeAll } from "vitest";
import { createClient } from "redis";
import app from "../../src/app.js";
import prisma from "../../src/config/db.js";
import { attachSockets } from "../../src/realtime/socket.js";
import { queueEvents } from "../../src/realtime/events.js";
import {
  cacheEvents,
  cached,
  disconnectRedis,
} from "../../src/config/redis.js";
import { withSession } from "../session.js";
const local =
  process.env.CLINICFLOW_QUEUE_TEST === "1" &&
  process.env.DATABASE_URL?.endsWith("@127.0.0.1:35432/postgres") &&
  process.env.REDIS_URL?.endsWith("@127.0.0.1:35434");
describe.runIf(local)("Live subscription lifecycle", () => {
  let server, patient, desk, clinic, doctor, layer;
  const sockets = [];
  const wait = (socket, event) =>
    once(socket, event, { signal: AbortSignal.timeout(5000) });
  const user = async (role) =>
    withSession(
      await prisma.user.create({
        data: {
          name: "QA",
          email: randomUUID() + "@clinicflow.example",
          passwordHash: randomUUID(),
          role,
        },
      }),
    );
  beforeAll(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    patient = await user("PATIENT");
    desk = await user("RECEPTIONIST");
    clinic = await prisma.clinic.create({
      data: { name: "QA", address: "Test lane" },
    });
    await prisma.clinicMembership.create({
      data: { userId: desk.id, clinicId: clinic.id, role: desk.role },
    });
    doctor = await prisma.doctor.create({
      data: {
        clinicId: clinic.id,
        userId: (await user("DOCTOR")).id,
        specialization: "Synthetic",
      },
    });
    layer = attachSockets(server);
  });
  afterEach(() => {
    for (const s of sockets.splice(0)) s.disconnect();
  });
  afterAll(async () => {
    layer?.close();
    server?.close();
    disconnectRedis();
    await prisma.$disconnect();
  });
  function client(actor, origin = process.env.CLIENT_URL, valid = true) {
    const csrf = randomUUID();
    const socket = io("http://127.0.0.1:" + server.address().port, {
      transports: ["websocket"],
      autoConnect: false,
      reconnection: false,
      forceNew: true,
      extraHeaders: {
        Origin: origin,
        Cookie: "cf_access_token=" + actor.access + "; cf_csrf_token=" + csrf,
      },
      auth: { csrf: valid ? csrf : "" },
    });
    sockets.push(socket);
    return socket;
  }
  it("rejects a wrong browser origin and missing socket CSRF", async () => {
    for (const socket of [
      client(desk, "https://other.invalid"),
      client(desk, undefined, false),
    ]) {
      const refused = wait(socket, "connect_error");
      socket.connect();
      await refused;
      expect(socket.connected).toBe(false);
    }
  });
  it("delivers only invalidation metadata and rechecks suspended access on resubscribe", async () => {
    const staff = client(desk),
      owner = client(patient);
    await Promise.all(
      [staff, owner].map(async (s) => {
        const connected = wait(s, "connect");
        s.connect();
        await connected;
        expect(
          (await s.timeout(3000).emitWithAck("queue:subscribe", {})).ok,
        ).toBe(true);
      }),
    );
    const updates = Promise.all(
      [staff, owner].map((s) => wait(s, "queue:updated")),
    );
    queueEvents.emit("commit", {
      doctorId: doctor.id,
      clinicId: clinic.id,
      patientId: patient.id,
    });
    for (const [payload] of await updates)
      expect(payload).toEqual({ sequence: expect.any(Number) });
    await prisma.clinicMembership.updateMany({
      where: { userId: desk.id },
      data: { isActive: false },
    });
    expect(
      (await staff.timeout(3000).emitWithAck("queue:subscribe", {})).ok,
    ).toBe(true);
    expect(layer.io.sockets.sockets.get(staff.id).rooms.size).toBe(1);
    await prisma.refreshToken.updateMany({
      where: { userId: patient.id },
      data: { revokedAt: new Date() },
    });
    const ended = wait(owner, "disconnect");
    owner.emit("queue:subscribe", {}, () => {});
    await ended;
  });
  it("rebuilds malformed cache values with expiry and reuses the repaired snapshot", async () => {
    const db = createClient({ url: process.env.REDIS_URL });
    db.on("error", () => {});
    await db.connect();
    try {
      const key = "qa:" + randomUUID();
      await db.set(key, "{");
      const result = await cached(key, async () => ({ total: 2 }), 30);
      expect(result.cache).toBe("rebuilt");
      expect(await db.ttl(key)).toBeGreaterThan(0);
      const next = await cached(key, async () => {
        throw Error("unexpected recomputation");
      });
      expect(next).toEqual({ cache: "hit", snapshot: { total: 2 } });
    } finally {
      db.destroy();
    }
  });
  it("removes all server event subscriptions on shutdown", () => {
    const before = [
      queueEvents.listenerCount("commit"),
      queueEvents.listenerCount("revoked"),
      cacheEvents.listenerCount("change"),
    ];
    layer.close();
    layer = null;
    expect([
      queueEvents.listenerCount("commit"),
      queueEvents.listenerCount("revoked"),
      cacheEvents.listenerCount("change"),
    ]).toEqual(before.map((n) => n - 1));
  });
});
