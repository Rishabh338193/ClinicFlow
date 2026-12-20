import prisma from "../config/db.js";
import { clinicalDb } from "../config/mongo.js";
import env from "../config/env.js";

export async function recordAdmin(
  tx,
  actor,
  action,
  resourceType,
  resourceId,
  clinicId,
) {
  if (!["SUPER_ADMIN", "CLINIC_ADMIN"].includes(actor.role)) return;
  await tx.auditOutbox.create({
    data: { actorId: actor.id, action, resourceType, resourceId, clinicId },
  });
}

export const statusAction = (active) =>
  active === undefined ? "update" : active ? "activate" : "deactivate";

export async function auditExport(actor, clinics) {
  if (clinics.length)
    await prisma.auditOutbox.createMany({
      data: clinics.map(({ id }) => ({
        actorId: actor.id,
        action: "export",
        resourceType: "Report",
        resourceId: id,
        clinicId: id,
      })),
    });
}

// Short SQL lease. Never keep a transaction open across a MongoDB call.
// An expired lease or crash after insert is safe because eventId is unique.
async function batch() {
  const rows = await prisma.$queryRaw`
    UPDATE "AuditOutbox" SET "attempts"="attempts"+1,
      "nextAttempt"=(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')+interval '90 seconds'
    WHERE id IN (SELECT id FROM "AuditOutbox"
      WHERE "deliveredAt" IS NULL AND "nextAttempt" <= CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
      ORDER BY "nextAttempt" LIMIT 100 FOR UPDATE SKIP LOCKED)
    RETURNING id,"actorId","clinicId",action,"resourceType","resourceId","timestamp",attempts`;
  if (!rows.length) return;
  try {
    const { AuditLog } = await clinicalDb();
    await AuditLog.bulkWrite(
      rows.map(({ id, attempts: _attempts, ...event }) => ({
        updateOne: {
          filter: { eventId: id },
          update: { $setOnInsert: { eventId: id, ...event } },
          upsert: true,
        },
      })),
      { ordered: false, writeConcern: { w: "majority", j: true } },
    );
    await prisma.auditOutbox.updateMany({
      where: { id: { in: rows.map((r) => r.id) }, deliveredAt: null },
      data: { deliveredAt: new Date() },
    });
  } catch {
    console.warn("Audit delivery deferred", rows.length);
    await prisma.$executeRaw`UPDATE "AuditOutbox" SET "nextAttempt"=(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
      + interval '1 second' * power(2,least(attempts,8))
      WHERE id=ANY(${rows.map((r) => r.id)}::text[]) AND "deliveredAt" IS NULL`;
  }
}
export async function auditStatus() {
  const backlog = await prisma.auditOutbox.aggregate({
    where: { deliveredAt: null },
    _count: true,
    _min: { timestamp: true },
    _max: { attempts: true },
  });
  return {
    pending: backlog._count,
    oldest: backlog._min.timestamp,
    maxAttempts: backlog._max.attempts ?? 0,
    configured: !!env.MONGODB_URI,
  };
}
let flight;
export function flushAudit() {
  return (flight ??= batch().finally(() => {
    flight = undefined;
  }));
}
export function startAuditWorker() {
  if (!env.MONGODB_URI) {
    console.warn("Audit delivery disabled. Events remain queued.");
    return async () => {};
  }
  const run = () =>
    flushAudit().catch(() => console.error("Audit worker unavailable"));
  const timer = setInterval(run, 5000);
  timer.unref();
  void run();
  return async () => {
    clearInterval(timer);
    await flight?.catch(() => {});
  };
}
