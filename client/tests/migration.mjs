import assert from "node:assert/strict";

// Use pre-E column types from the disposable database. Every rehearsal rolls back.
export async function rehearseQueue(sql, migration) {
  const ddl = migration.replace(/^BEGIN;/, "").replace(/COMMIT;\s*$/, "");
  for (const token of [2, 1, 0]) {
    await sql.query("BEGIN");
    try {
      await sql.query(`
        CREATE TEMP TABLE "Doctor" AS SELECT id FROM public."Doctor" WITH NO DATA;
        CREATE TEMP TABLE "Clinic" AS SELECT id,timezone FROM public."Clinic" WITH NO DATA;
        CREATE TEMP TABLE "Appointment" AS SELECT "doctorId","clinicId","scheduledAt","tokenNumber",status FROM public."Appointment" WITH NO DATA;
        INSERT INTO "Clinic" VALUES ('site','Asia/Kolkata');
        INSERT INTO "Appointment" VALUES ('doctor','site','2030-01-01 18:30',1,'CHECKED_IN');`);
      await sql.query(
        `INSERT INTO "Appointment" VALUES ('doctor','site','2030-01-01 19:30',$1,'CHECKED_IN')`,
        [token],
      );
      if (token !== 2)
        await assert.rejects(sql.query(ddl), {
          code: token === 1 ? "23505" : "23514",
        });
      else {
        await sql.query(ddl);
        const { rows } = await sql.query(
          'SELECT "queueDay","tokenNumber" FROM "Appointment" ORDER BY "tokenNumber"',
        );
        assert.deepEqual(
          rows.map((r) => [r.queueDay, r.tokenNumber]),
          [
            ["2030-01-02", 1],
            ["2030-01-02", 2],
          ],
        );
        await assert.rejects(
          sql.query(`UPDATE "Appointment" SET status='IN_PROGRESS'`),
          { code: "23505" },
        );
      }
    } finally {
      await sql.query("ROLLBACK");
    }
  }
  console.log(
    "Phase E token backfill, duplicate, check and current constraints passed",
  );
}

export async function checkOutbox(sql) {
  await sql.query("BEGIN");
  try {
    const { rows } =
      await sql.query(`INSERT INTO "AuditOutbox" (id,"actorId","clinicId",action,"resourceType","resourceId")
      VALUES ('probe','synthetic','clinic','update','Clinic','clinic')
      RETURNING attempts,"deliveredAt","nextAttempt"<="timestamp" AS ready`);
    assert.deepEqual(rows, [{ attempts: 0, deliveredAt: null, ready: true }]);
    await assert.rejects(
      sql.query(
        `INSERT INTO "AuditOutbox" SELECT * FROM "AuditOutbox" WHERE id='probe'`,
      ),
      { code: "23505" },
    );
  } finally {
    await sql.query("ROLLBACK");
  }
  const { rowCount } = await sql.query('SELECT id FROM "AuditOutbox"');
  assert.equal(rowCount, 0);
  console.log("Phase G outbox defaults, duplicate guard and rollback passed");
}
