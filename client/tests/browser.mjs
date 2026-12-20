import { tablet, watch, auditPage, verifyQuality } from "./quality.mjs";
import { checkOutbox, rehearseQueue } from "./migration.mjs";
import { testRedis } from "./redis.mjs";
import { testMongo } from "./mongo.mjs";
import { staffFlow } from "./staff.mjs";
import { stripVTControlCharacters } from "node:util";
// Each run owns a fresh database, backend, production preview and Chrome profiles.
import { randomBytes, randomUUID } from "node:crypto";
import {
  mkdtempSync,
  mkdtempDisposableSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import EmbeddedPostgres from "embedded-postgres";
import { chromium } from "playwright-core";
import { preview } from "vite";

const secret = () => randomBytes(32).toString("hex");
const password = secret();
const rehearsal = process.argv.includes("--recovery");
const temp = rehearsal
  ? mkdtempDisposableSync(join(tmpdir(), "cf-restore-"))
  : null;
const databaseDir = temp
  ? join(temp.path, "original")
  : mkdtempSync(join(tmpdir(), "clinicflow-test-"));
const options = {
  databaseDir,
  user: "postgres",
  password,
  port: 35432,
  persistent: rehearsal,
  autoRehydrateSymlinks: true,
  onLog: () => {},
  onError: () => {},
};
const db = new EmbeddedPostgres(options);
const base = "http://127.0.0.1:35173";
Object.assign(process.env, {
  NODE_ENV: "test",
  REDIS_URL: "",
  CLINICFLOW_QUEUE_TEST: "0",
  MONGODB_URI: "",
  CLINICFLOW_TEST_MONGO: "0",
  DOTENV_CONFIG_PATH: "/dev/null",
  CLIENT_URL: base,
  DATABASE_URL:
    "postgresql://postgres:" + password + "@127.0.0.1:35432/postgres",
  JWT_ACCESS_SECRET: secret(),
  JWT_REFRESH_SECRET: secret(),
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_REFRESH_EXPIRES_IN: "7d",
});
const docker = process.argv.includes("--stack")
  ? (await import("./stack.mjs")).stack()
  : null;
const clinical = !!docker || process.argv.includes("--clinical");
let redis,
  closeSockets,
  disconnectRedis,
  stopMongo,
  disconnectMongo,
  browser,
  frontend,
  backend,
  prisma,
  started = false;
try {
  if (docker) {
    docker.start();
    prisma = (await import("../../server/src/config/db.js")).default;
    assert.equal(await prisma.user.count(), 0);
    redis = { stop: docker.stop, start: docker.resume };
    await browserFlow();
  } else await localFlow();
  async function localFlow() {
    await db.initialise();
    await db.start();
    started = true;
    const sql = db.getPgClient();
    await sql.connect();
    try {
      const info = await sql.query("SHOW data_directory");
      assert.equal(
        realpathSync(info.rows[0].data_directory),
        realpathSync(databaseDir),
      );
      const dir = "../server/prisma/migrations";
      for (const folder of readdirSync(dir)
        .filter((x) => /^\d/.test(x))
        .sort()) {
        const migration = readFileSync(
          join(dir, folder, "migration.sql"),
          "utf8",
        );
        if (folder.endsWith("phase_e_queues"))
          await rehearseQueue(sql, migration);
        await sql.query(migration);
        if (folder.endsWith("phase_g_audit")) await checkOutbox(sql);
      }
    } finally {
      await sql.end();
    }
    if (process.argv.includes("--queue")) redis = await testRedis();
    if (clinical) stopMongo = await testMongo();
    if (process.argv.includes("--regression")) {
      const tests = spawn(
        process.execPath,
        [
          "node_modules/vitest/vitest.mjs",
          "run",
          ...(process.argv.includes("--coverage")
            ? [
                "--coverage",
                "--coverage.include=src/**/*.js",
                "--coverage.reporter=json-summary",
                "--coverage.reporter=html",
              ]
            : []),
        ],
        { cwd: "../server", stdio: ["ignore", "pipe", "pipe"] },
      );
      let log = "";
      for (const s of [tests.stdout, tests.stderr])
        s.on("data", (d) => (log += d));
      const [code] = await once(tests, "exit");
      console.log(
        stripVTControlCharacters(log)
          .split("\n")
          .filter((l) => /^\s*Tests\s+\d/.test(l))
          .join(""),
      );
      if (code)
        console.log(
          stripVTControlCharacters(log)
            .split("\n")
            .filter(
              (line) =>
                line.includes(" FAIL ") ||
                line.includes("AssertionError: expected "),
            )
            .map((line) => line.slice(0, 135)),
        );
      assert.equal(code, 0, "Backend regression suite failed");
    }
    const { default: app } = await import("../../server/src/app.js");
    disconnectMongo = (await import("../../server/src/config/mongo.js"))
      .disconnectMongo;
    prisma = (await import("../../server/src/config/db.js")).default;
    backend = app.listen(0, "127.0.0.1");
    await once(backend, "listening");
    const cache = await import("../../server/src/config/redis.js");
    disconnectRedis = cache.disconnectRedis;
    cache.startRedis();
    closeSockets = (
      await import("../../server/src/realtime/socket.js")
    ).attachSockets(backend);
    const target = "http://127.0.0.1:" + backend.address().port;
    if (process.argv.includes("--load")) {
      await (await import("./load.mjs")).load(target, prisma);
    } else await browserFlow(target);
  }
  async function browserFlow(target) {
    if (!docker)
      frontend = await preview({
        configFile: false,
        preview: {
          host: "127.0.0.1",
          port: 35173,
          strictPort: true,
          proxy: { "/api": target, "/socket.io": { target, ws: true } },
        },
      });
    const health = await fetch(base + "/api/health");
    assert.equal(health.status, 200);
    assert.match(health.headers.get("cache-control"), /no-store/);
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    assert.match(
      health.headers.get("content-security-policy"),
      /frame-ancestors 'none'/,
    );
    assert(!health.headers.has("x-powered-by"));
    const readiness = await health.json();
    assert.equal(readiness.database, "connected");
    if (clinical) assert.equal(readiness.mongodb, "connected");
    if (redis) assert.equal(readiness.redis, "connected");
    console.log("Health 200 connected");
    const doctor = await prisma.doctor.create({
      data: {
        user: {
          create: {
            role: "DOCTOR",
            name: "Dr Test Rao",
            email: "doctor@clinicflow.example",
            passwordHash: secret(),
          },
        },
        clinic: { create: { name: "Sample Clinic", address: "Test Road" } },
        specialization: "Cardiology",
        consultationFee: 450,
        bio: "Synthetic doctor profile <mark>plain</mark>",
        availabilities: {
          create: Array.from({ length: 7 }, (_, dayOfWeek) => ({
            dayOfWeek,
            startTime: "09:00",
            endTime: "10:00",
          })),
        },
      },
    });
    await prisma.clinicMembership.create({
      data: {
        userId: doctor.userId,
        clinicId: doctor.clinicId,
        role: "DOCTOR",
      },
    });
    browser = await chromium.launch({ channel: "chrome" });
    const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString(
      "sv-SE",
      {
        timeZone: "Asia/Kolkata",
      },
    );
    const button = (p, name) =>
      p.getByRole("button", { name, exact: true }).click();
    const link = (p, name) =>
      p.getByRole("link", { name, exact: true }).click();
    const text = (p, value) =>
      p.getByText(value, { exact: true }).first().waitFor();
    const fits = async (p) =>
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    const errors = [];
    await tablet(browser, base, fits);
    async function register(width) {
      const p = await browser.newPage({ viewport: { width, height: 850 } });
      p.setDefaultTimeout(6500);
      watch(p);
      p.on("pageerror", (e) => errors.push(e.name));
      const email = randomUUID() + "@clinicflow.example",
        pass = secret() + "Az4";
      const fill = async () => {
        await p.fill("[name=email]", email);
        await p.fill("#password", pass);
      };
      await p.goto(base + "/register");
      await p.fill("[name=name]", "Test Patient");
      await fill();
      if (width === 375) {
        const gate = Promise.withResolvers();
        await p.route(
          "**/api/patients/me/appointments**",
          async (route) => {
            await gate.promise;
            await route.continue();
          },
          { times: 1 },
        );
        await button(p, "Create account");
        try {
          await p.getByRole("status", { name: "Loading" }).first().waitFor();
        } finally {
          gate.resolve();
        }
      } else await button(p, "Create account");
      await text(p, "No upcoming visits");
      if (width === 375) await auditPage(p, "patient");
      const cookies = await p.context().cookies();
      for (const name of ["cf_access_token", "cf_refresh_token"])
        assert(cookies.some((c) => c.name === name && c.httpOnly));
      await p.reload();
      await text(p, "No upcoming visits");
      await button(p, "Sign out");
      await p.waitForURL("**/login");
      await fill();
      await button(p, "Sign in");
      await text(p, "No upcoming visits");
      await fits(p);
      await p.context().clearCookies({ name: "cf_access_token" });
      const rotated = p.waitForResponse((r) =>
        r.url().endsWith("/auth/refresh"),
      );
      await p.reload();
      assert.equal((await rotated).status(), 200);
      await text(p, "No upcoming visits");
      return p;
    }
    const a = await register(1280),
      b = await register(375);
    console.log(
      "Registration, HTTP-only cookies, reload, logout, login, refresh passed",
    );
    for (const p of [a, b]) {
      await link(p, "Clinics");
      await link(
        p.locator("article").filter({ hasText: "Sample Clinic" }),
        "View doctors →",
      );
      await p.fill("[name=search]", "Rao");
      await p.fill("[name=specialization]", "Dental");
      await button(p, "Search");
      await text(p, "No doctors found. Try clearing the filters.");
      await p.fill("[name=specialization]", "Cardio");
      await button(p, "Search");
      await text(p, "Dr Test Rao");
      await fits(p);
      await button(p, "View profile & slots");
      await text(p, "Synthetic doctor profile <mark>plain</mark>");
      assert.equal(await p.locator("mark").count(), 0);
      await p.fill("[type=date]", tomorrow);
      await button(p, "09:00");
      await fits(p);
    }
    await button(a, "Confirm booking");
    await text(a, "Booking confirmed");
    await button(a, "Done");
    const conflict = b.waitForResponse(
      (r) =>
        r.url().endsWith("/appointments") && r.request().method() === "POST",
    );
    await button(b, "Confirm booking");
    assert.equal((await conflict).status(), 409);
    await text(b, "That slot was just taken. Choose another available time.");
    await button(b, "09:15");
    await button(b, "Confirm booking");
    await text(b, "Booking confirmed");
    await button(b, "Done");
    console.log("Discovery, filtered search, booking, 409 and recovery passed");
    await link(a, "Appointments");
    await button(a, "Reschedule");
    await a.fill("[type=date]", tomorrow);
    await button(a, "09:30");
    await button(a, "Confirm reschedule");
    await text(a, "Appointment rescheduled");
    await button(a, "Done");
    await button(a, "Cancel");
    await button(a, "Confirm cancellation");
    await text(a, "Cancellation confirmed");
    await button(a, "Done");
    await button(a, "History");
    await text(a, "cancelled");
    await link(a, "Profile");
    await a.fill("[name=name]", "Updated Patient");
    await a.fill("[name=phone]", "1234567890");
    await a.selectOption("[name=bloodGroup]", "AB+");
    await button(a, "Save changes");
    await text(a, "Profile updated");
    await a.reload();
    assert.equal(await a.inputValue("[name=name]"), "Updated Patient");
    assert.equal(await a.inputValue("[name=bloodGroup]"), "AB+");
    const visit = await prisma.appointment.findFirstOrThrow({
      where: { doctorId: doctor.id, status: "BOOKED" },
    });
    const forbidden = await a.request.get(
      base + "/api/appointments/" + visit.id,
    );
    assert.equal(forbidden.status(), 403);
    const finishStaff = await staffFlow({
      clinical,
      redis,
      io: closeSockets?.io,
      patient: b,
      browser,
      base,
      prisma,
      doctor,
      tomorrow,
      visit,
      button,
      text,
      fits,
      errors,
    });
    await link(b, "Visits");
    await button(b, "Refresh");
    await text(b, "Token #1");
    assert.equal(await b.getByRole("button", { name: "Cancel" }).count(), 0);
    await fits(b);
    await b.setViewportSize({ width: 320, height: 800 });
    await fits(b);
    await link(b, "Profile");
    await b.waitForSelector("[name=phone]");
    await fits(b);
    await b.context().setOffline(true);
    await link(b, "Visits");
    await button(b, "Refresh");
    await text(b, "Retry");
    await b.context().setOffline(false);
    await button(b, "Retry");
    await text(b, "Token #1");
    await finishStaff();
    if (docker) await docker.verify(prisma, b, base, visit.id);
    else if (clinical) {
      const { flushAudit } =
        await import("../../server/src/services/outbox.js");
      const { clinicalDb } = await import("../../server/src/config/mongo.js");
      const { updateClinic } =
        await import("../../server/src/services/clinic.service.js");
      const actor = await prisma.user.findFirstOrThrow({
        where: { role: "SUPER_ADMIN", isActive: true },
      });
      await flushAudit();
      stopMongo.suspend();
      let event;
      try {
        await updateClinic(actor, doctor.clinicId, {
          address: "Synthetic street",
        });
        event = await prisma.auditOutbox.findFirstOrThrow({
          where: {
            clinicId: doctor.clinicId,
            deliveredAt: null,
            action: "update",
            resourceType: "Clinic",
          },
        });
        await flushAudit();
        const pending = await prisma.auditOutbox.findUniqueOrThrow({
          where: { id: event.id },
        });
        assert(!pending.deliveredAt && pending.attempts > 0);
      } finally {
        stopMongo.resume();
      }
      await disconnectMongo();
      const { AuditLog } = await clinicalDb();
      await prisma.auditOutbox.update({
        where: { id: event.id },
        data: { nextAttempt: new Date(0) },
      });
      await flushAudit();
      assert(
        (
          await prisma.auditOutbox.findUniqueOrThrow({
            where: { id: event.id },
          })
        ).deliveredAt,
      );
      assert.equal(await AuditLog.countDocuments({ eventId: event.id }), 1);
      console.log(
        "PostgreSQL mutation during Mongo outage and idempotent delivery after recovery passed",
      );
      if (rehearsal) {
        await (
          await import("./recovery.mjs")
        ).recovery({
          prisma,
          base,
          db,
          options,
          temp,
          request: b.request,
          id: visit.id,
          stopMongo,
        });
        await db.start();
      }
      stopMongo();
      stopMongo = null;
      const degraded = await fetch(base + "/api/health");
      assert.equal(degraded.status, 503);
      assert.equal((await degraded.json()).database, "connected");
      assert.equal(
        (await b.request.get(base + "/api/clinical/" + visit.id)).status(),
        503,
      );
      assert.equal(
        (await b.request.get(base + "/api/patients/me")).status(),
        200,
      );
      console.log("Mongo failure isolated, PostgreSQL still connected");
    }
    verifyQuality();
    assert.deepEqual(errors, []);
    console.log(
      "Reschedule, cancellation, history, profile persistence, isolation, token and mobile checks passed",
    );
  }
} finally {
  await browser?.close();
  await frontend?.close();
  closeSockets?.close();
  disconnectRedis?.();
  redis?.close?.();
  if (backend) await new Promise((resolve) => backend.close(resolve));
  await disconnectMongo?.();
  stopMongo?.();
  await prisma?.$disconnect();
  if (started) await db.stop();
  temp?.remove();
  docker?.close();
}
