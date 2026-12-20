import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { io } from "socket.io-client";
import { withSession } from "../../server/tests/session.js";
import {
  getZonedParts,
  getClinicDayBoundsUtc,
} from "../../server/src/utils/timezone.js";
const cpu = () =>
  cpus().reduce(
    ([busy, total], { times: t }) => {
      const sum = Object.values(t).reduce((x, y) => x + y);
      return [busy + sum - t.idle, total + sum];
    },
    [0, 0],
  );
async function burst(target, n, name, user, params) {
  const start = cpu(),
    before = process.cpuUsage(),
    timestamp = performance.now();
  const child = spawn(
    process.env.K6_BIN || "k6",
    ["run", "--quiet", "--no-usage-report", "--address=", "tests/burst.js"],
    {
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        QA_BATCH: JSON.stringify({
          target,
          n,
          access: user.access,
          method: "POST",
          ok: 200,
          ...params,
        }),
      },
      stdio: ["ignore", "pipe", "ignore"],
    },
  );
  let output = "",
    peak = process.memoryUsage.rss();
  child.stdout.on("data", (data) => (output += data));
  const timer = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage.rss());
    if (peak > 1024 ** 3) child.kill();
  }, 25);
  let code;
  try {
    [code] = await once(child, "close");
  } finally {
    clearInterval(timer);
  }
  assert.equal(code, 0, "k6 process failed");
  const result = JSON.parse(output);
  const end = cpu(),
    used = process.cpuUsage(before);
  const host = (100 * (end[0] - start[0])) / (end[1] - start[1]);
  const node =
    (used.user + used.system) / (10 * (performance.now() - timestamp));
  console.log(
    "Load",
    name,
    JSON.stringify({ ...result, host, node, rss: peak / 1048576 }, (_, v) =>
      typeof v === "number" ? +v.toFixed(2) : v,
    ),
  );
  assert.equal(result.n, n);
  assert.equal(result.errors, 0);
  assert.equal(result.conflicts, params.conflict ? n - 1 : 0);
  if (host > 95 || peak > 1024 ** 3) throw Error("Resource guard");
}
const percentile = (values, p) =>
  values.sort((a, b) => a - b)[Math.ceil(values.length * p) - 1].toFixed(2);
const latency = (values) =>
  [0.5, 0.95, 0.99].map((p) => percentile(values, p)).join("/");
export async function load(target, prisma) {
  assert(
    process.env.NODE_ENV === "test" &&
      process.env.DATABASE_URL.endsWith("@127.0.0.1:35432/postgres") &&
      process.env.CLINICFLOW_QUEUE_TEST === "1",
  );
  const account = async (role) =>
    withSession(
      await prisma.user.create({
        data: {
          role,
          name: "Synthetic QA",
          email: randomUUID() + "@clinicflow.example",
          passwordHash: randomUUID(),
        },
      }),
    );
  let windowId = 0,
    spent = 0;
  for (const n of [10, 25, 50, 100]) {
    const [patient, desk, admin, doc] = await Promise.all(
      ["PATIENT", "RECEPTIONIST", "CLINIC_ADMIN", "DOCTOR"].map(account),
    );
    const clinic = await prisma.clinic.create({
      data: { name: "Load lab", address: "Test street" },
    });
    const clinicId = clinic.id;
    await prisma.clinicMembership.createMany({
      data: [doc, desk, admin].map((u) => ({
        userId: u.id,
        role: u.role,
        clinicId,
      })),
    });
    const date = getZonedParts(new Date()).dateStr;
    const { dayStartUtc } = getClinicDayBoundsUtc(date);
    const tomorrow = new Date(+dayStartUtc + 36 * 3600000);
    const doctor = await prisma.doctor.create({
      data: {
        userId: doc.id,
        clinicId,
        specialization: "Test",
        consultationDurationMinutes: 5,
        availabilities: {
          create: {
            dayOfWeek: getClinicDayBoundsUtc(getZonedParts(tomorrow).dateStr)
              .dayOfWeek,
            startTime: "09:00",
            endTime: "16:00",
          },
        },
      },
    });
    const doctorId = doctor.id;
    await burst(target, n, "book", patient, {
      path: "appointments",
      ok: 201,
      conflict: true,
      body: { doctorId, scheduledAt: tomorrow.toISOString() },
    });
    assert.equal(await prisma.appointment.count({ where: { doctorId } }), 1);
    const ids = Array.from({ length: n }, () => randomUUID());
    await prisma.appointment.createMany({
      data: ids.map((id, i) => ({
        id,
        patientId: patient.id,
        clinicId,
        doctorId,
        scheduledAt: new Date(+dayStartUtc + i * 300000),
        endsAt: new Date(+dayStartUtc + (i + 1) * 300000),
      })),
    });
    await burst(target, n, "check-in", desk, {
      path: "appointments/:id/check-in",
      ids,
      body: {},
    });
    const checked = await prisma.appointment.findMany({
      where: { doctorId, status: "CHECKED_IN" },
      orderBy: { tokenNumber: "asc" },
    });
    assert.deepEqual(
      checked.map((r) => r.tokenNumber),
      ids.map((_, i) => i + 1),
    );
    await burst(target, n, "analytics", admin, {
      method: "GET",
      path: "analytics?from=" + date + "&to=" + date + "&clinicId=" + clinicId,
    });
    const sockets = [],
      connectTimes = [];
    try {
      // Honor the normal 60-per-IP fixed window, including the 100-socket stage.
      while (sockets.length < n) {
        const minute = Math.floor(Date.now() / 60000);
        if (minute !== windowId) {
          spent = 0;
          windowId = minute;
        }
        if (spent === 60) {
          await wait(60200 - (Date.now() % 60000));
          continue;
        }
        const count = Math.min(n - sockets.length, 60 - spent);
        spent += count;
        await Promise.all(
          Array.from({ length: count }, async () => {
            const csrf = randomUUID();
            const s = io(target, {
              autoConnect: false,
              forceNew: true,
              reconnection: false,
              transports: ["websocket"],
              extraHeaders: {
                Origin: process.env.CLIENT_URL,
                Cookie:
                  "cf_access_token=" + desk.access + "; cf_csrf_token=" + csrf,
              },
              auth: { csrf },
            });
            sockets.push(s);
            const begin = performance.now();
            const ready = once(s, "connect", {
              signal: AbortSignal.timeout(10000),
            });
            s.connect();
            await ready;
            assert(
              (
                await s
                  .timeout(10000)
                  .emitWithAck("queue:subscribe", { doctorId })
              ).ok,
            );
            connectTimes.push(performance.now() - begin);
          }),
        );
      }
      const { queueVersion: version } = await prisma.doctor.findUniqueOrThrow({
        where: { id: doctorId },
      });
      let commit;
      const { queueEvents } =
        await import("../../server/src/realtime/events.js");
      queueEvents.once("commit", () => {
        commit = performance.now();
      });
      const delivered = sockets.map((s) =>
        once(s, "queue:updated", { signal: AbortSignal.timeout(30000) }).then(
          () => performance.now() - commit,
        ),
      );
      const [, times] = await Promise.all([
        burst(target, n, "call", doc, {
          path: "queues/" + doctorId + "/call-next",
          conflict: true,
          bodies: ids.map(() => ({ version, requestId: randomUUID() })),
        }),
        Promise.all(delivered),
      ]);
      assert(times.every((t) => Number.isFinite(t) && t >= 0));
      const called = await prisma.appointment.findMany({
        where: { doctorId, calledAt: { not: null } },
      });
      assert.equal(called.length, 1);
      assert.equal(called[0].tokenNumber, 1);
      console.log(
        "Stage",
        n,
        "connected",
        connectTimes.length,
        latency(connectTimes),
        "events",
        times.length,
        latency(times),
        "rss",
        Math.round(process.memoryUsage.rss() / 1048576),
      );
    } finally {
      for (const s of sockets) s.disconnect();
    }
  }
}
