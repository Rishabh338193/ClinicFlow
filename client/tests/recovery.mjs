import { fork } from "node:child_process";
import { once } from "node:events";
import { cpSync, realpathSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import EmbeddedPostgres from "embedded-postgres";
import { createHash } from "node:crypto";
async function reboot(request, id) {
  const child = fork(new URL("./restart.mjs", import.meta.url), [], {
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  const exit = once(child, "exit");
  try {
    const [port] = await once(child, "message", {
      signal: AbortSignal.timeout(15000),
    });
    assert(Number.isInteger(port));
    const root = "http://127.0.0.1:" + port + "/api";
    assert.equal((await request.get(root + "/health")).status(), 200);
    assert.equal((await request.get(root + "/auth/me")).status(), 200);
    const record = await request.get(root + "/clinical/" + id);
    assert.equal(record.status(), 200);
    const { data } = await record.json();
    assert.equal(data.prescription.medicines.length, 2);
  } finally {
    if (child.connected) child.disconnect();
    assert.equal((await exit)[0], 0);
  }
}
async function fingerprint(db) {
  const sql = db.getPgClient();
  await sql.connect();
  try {
    const hash = createHash("sha256");
    for (const table of [
      "Appointment",
      "Doctor",
      "User",
      "Clinic",
      "ClinicMembership",
      "AuditOutbox",
      "RefreshToken",
    ]) {
      const { rows } = await sql.query(
        'SELECT * FROM "' + table + '" ORDER BY id',
      );
      assert(rows.length > 0);
      hash.update(JSON.stringify(rows));
    }
    return hash.digest("hex");
  } finally {
    await sql.end();
  }
}
export async function recovery({
  prisma,
  base,
  db,
  options,
  temp,
  request,
  id,
  stopMongo,
}) {
  assert(
    process.env.NODE_ENV === "test" &&
      process.env.CLINICFLOW_TEST_MONGO === "1",
  );
  assert.equal(
    realpathSync(options.databaseDir),
    realpathSync(join(temp.path, "original")),
  );
  await reboot(request, id);
  const before = await fingerprint(db);
  await prisma.$disconnect();
  await db.stop();
  const failed = await fetch(base + "/api/health");
  assert.equal(failed.status, 503);
  assert.equal((await failed.json()).database, "disconnected");
  const copy = join(temp.path, "restore");
  cpSync(options.databaseDir, copy, {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
  const restored = new EmbeddedPostgres({ ...options, databaseDir: copy });
  await restored.start();
  try {
    assert(
      (await fingerprint(restored)) === before,
      "PostgreSQL restore mismatch",
    );
    assert.equal((await fetch(base + "/api/health")).status, 200);
    await reboot(request, id);
    console.log(
      "Restore PostgreSQL cold backup, 503 recovery, process restart and session passed",
    );
    await stopMongo.backup();
  } finally {
    await prisma.$disconnect();
    await restored.stop();
  }
}
