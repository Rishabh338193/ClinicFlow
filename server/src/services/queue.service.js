import prisma from "../config/db.js";
import { cached } from "../config/redis.js";
import { getAuthorizedClinicIds } from "../utils/tenant.js";
import { getClinicDayBoundsUtc, getZonedParts } from "../utils/timezone.js";
import { estimate } from "../utils/queue-eta.js";
import AppError from "../utils/AppError.js";

const doctorFields = {
  id: true,
  clinicId: true,
  queueVersion: true,
  consultationDurationMinutes: true,
  clinic: { select: { name: true, timezone: true } },
  user: { select: { name: true } },
};
export async function staffScope(actor, doctorId) {
  if (actor.role === "PATIENT")
    throw new AppError("Staff only", 403, "FORBIDDEN");
  const where = { isActive: true, clinic: { isActive: true } };
  if (doctorId) where.id = doctorId;
  if (actor.role === "DOCTOR") where.userId = actor.id;
  else if (actor.role !== "SUPER_ADMIN")
    where.clinicId = { in: await getAuthorizedClinicIds(actor) };
  const doctors = await prisma.doctor.findMany({
    where,
    select: doctorFields,
    orderBy: { id: "asc" },
  });
  if (doctorId && !doctors.length)
    throw new AppError("Queue not accessible", 403, "FORBIDDEN");
  return doctors;
}

async function load(doctor, date) {
  const { dayStartUtc, dayEndUtc } = getClinicDayBoundsUtc(
    date,
    doctor.clinic.timezone,
  );
  const where = { doctorId: doctor.id, clinicId: doctor.clinicId };
  // Cache operational fields only. Load names separately for authorized staff.
  const rows = await prisma.appointment.findMany({
    where: {
      ...where,
      OR: [
        { queueDay: date },
        { queueDay: null, scheduledAt: { gte: dayStartUtc, lt: dayEndUtc } },
      ],
    },
    orderBy: [{ tokenNumber: "asc" }, { scheduledAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      status: true,
      tokenNumber: true,
      scheduledAt: true,
      calledAt: true,
      checkedInAt: true,
      startedAt: true,
    },
  });
  const recent = await prisma.appointment.findMany({
    where: {
      ...where,
      status: "COMPLETED",
      startedAt: { not: null },
      completedAt: { not: null },
    },
    orderBy: { completedAt: "desc" },
    take: 10,
    select: { startedAt: true, completedAt: true },
  });
  return { rows, recent };
}
async function daily(doctor, now, owned, overview) {
  const timezone = doctor.clinic.timezone;
  const date = getZonedParts(now, timezone).dateStr;
  const key = [
    "cf",
    "queue",
    doctor.clinicId,
    doctor.id,
    date,
    timezone,
    doctor.queueVersion,
  ].join(":");
  const {
    snapshot: { rows, recent },
    cache,
  } = await cached(key, () => load(doctor, date));
  const { positions, summary } = estimate(
    rows,
    recent,
    doctor.consultationDurationMinutes,
    now.getTime(),
  );
  const common = {
    doctorId: doctor.id,
    doctor: doctor.user.name,
    clinic: doctor.clinic.name,
    timezone,
    date,
    cache,
    rollover: getClinicDayBoundsUtc(date, timezone).dayEndUtc,
    version: doctor.queueVersion,
  };
  const entries = rows
    .filter((row) => !owned || owned.has(row.id))
    .map((row) => ({ ...row, ...positions.get(row.id) }));
  if (owned) {
    // Never return another patient's visit, token list or timestamps.
    const { currentToken, currentStatus, averageMinutes, sampleSize, delayed } =
      summary;
    return {
      ...common,
      currentToken,
      currentStatus,
      averageMinutes,
      sampleSize,
      delayed,
      entries,
    };
  }
  if (overview) return { ...common, ...summary, entries: [] };
  const names = await prisma.appointment.findMany({
    where: {
      id: { in: entries.map((v) => v.id) },
      clinicId: doctor.clinicId,
      doctorId: doctor.id,
    },
    select: { id: true, patient: { select: { name: true } } },
  });
  const byId = new Map(names.map((r) => [r.id, r.patient.name]));
  return {
    ...common,
    ...summary,
    entries: entries.map((row) => ({ ...row, name: byId.get(row.id) })),
  };
}
export async function snapshots(actor, doctorId) {
  const now = new Date();
  let doctors, owned;
  if (actor.role === "PATIENT") {
    const own = await prisma.appointment.findMany({
      where: {
        patientId: actor.id,
        scheduledAt: {
          gte: new Date(+now - 86400000 * 2),
          lt: new Date(+now + 86400000 * 2),
        },
        doctor: { isActive: true },
        clinic: { isActive: true },
      },
      select: { id: true, doctor: { select: doctorFields } },
    });
    owned = new Set(own.map((v) => v.id));
    doctors = [...new Map(own.map((v) => [v.doctor.id, v.doctor])).values()];
  } else doctors = await staffScope(actor, doctorId);
  const queues = [];
  for (const doctor of doctors) {
    const queue = await daily(
      doctor,
      now,
      owned,
      actor.role === "SUPER_ADMIN" || actor.role === "CLINIC_ADMIN",
    );
    if (!owned || queue.entries.length) queues.push(queue);
  }
  const rollovers = doctors.map((d) =>
    getClinicDayBoundsUtc(
      getZonedParts(now, d.clinic.timezone).dateStr,
      d.clinic.timezone,
    ).dayEndUtc.getTime(),
  );
  return {
    queues,
    updatedAt: now.toISOString(),
    rollover: new Date(
      rollovers.length
        ? Math.min(...rollovers)
        : getClinicDayBoundsUtc(getZonedParts(now).dateStr).dayEndUtc,
    ),
  };
}
