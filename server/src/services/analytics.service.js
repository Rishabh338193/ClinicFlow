import { createHash } from "node:crypto";
import prisma from "../config/db.js";
import { cached } from "../config/redis.js";
import { getAuthorizedClinicIds } from "../utils/tenant.js";
import AppError from "../utils/AppError.js";
import { getZonedParts } from "../utils/timezone.js";

const denied = () =>
  new AppError("Report outside your scope", 403, "FORBIDDEN");
const round = (n) => (n == null ? null : Math.round(n * 100) / 100);
const counts = [
  "total",
  "completed",
  "cancelled",
  "pending",
  "noShow",
  "booked",
  "confirmed",
  "checkedIn",
  "inProgress",
  "waitSamples",
  "durationSamples",
];
function metrics(row) {
  const values = Object.fromEntries(
    counts.map((key) => [key, row?.[key] ?? 0]),
  );
  const rate = (n) => (values.total ? round((100 * n) / values.total) : null);
  return {
    ...values,
    cancellationRate: rate(values.cancelled),
    noShowRate: rate(values.noShow),
    averageWait: round(row?.averageWait),
    medianWait: round(row?.medianWait),
    averageDuration: round(row?.averageDuration),
  };
}

export async function reportScope(actor, { clinicId, doctorId } = {}) {
  if (!["CLINIC_ADMIN", "SUPER_ADMIN", "DOCTOR"].includes(actor.role))
    throw denied();
  const ids = await getAuthorizedClinicIds(actor);
  if (clinicId && ids && !ids.includes(clinicId)) throw denied();
  const clinics = await prisma.clinic.findMany({
    where: { id: clinicId ?? (ids ? { in: ids } : undefined) },
    select: {
      id: true,
      name: true,
      timezone: true,
      isActive: true,
      updatedAt: true,
    },
    orderBy: { id: "asc" },
  });
  const doctors = await prisma.doctor.findMany({
    where: {
      clinicId: { in: clinics.map((c) => c.id) },
      id: doctorId,
      ...(actor.role === "DOCTOR"
        ? { userId: actor.id, isActive: true, clinic: { isActive: true } }
        : {}),
    },
    select: {
      id: true,
      clinicId: true,
      isActive: true,
      queueVersion: true,
      user: { select: { name: true } },
    },
    orderBy: { id: "asc" },
  });
  if (
    (clinicId && !clinics.length) ||
    (doctorId && !doctors.length) ||
    (actor.role === "DOCTOR" && !doctors.length)
  )
    throw denied();
  return {
    clinics: doctorId
      ? clinics.filter((c) => c.id === doctors[0].clinicId)
      : clinics,
    doctors,
  };
}
export async function options(actor) {
  const { clinics, doctors } = await reportScope(actor);
  return {
    clinics: clinics.map(({ id, name, timezone }) => ({ id, name, timezone })),
    doctors: doctors.map(({ id, user, clinicId }) => ({
      id,
      name: user.name,
      clinicId,
    })),
  };
}

async function aggregate(ids, { from, to, interval }) {
  // Convert each clinic's calendar boundaries to UTC. Keep scheduledAt bare for range scans.
  return prisma.$queryRaw`
 WITH visits AS (
  SELECT a."clinicId" AS site, a."doctorId" AS provider, a.status,
   (a."scheduledAt" AT TIME ZONE 'UTC') AT TIME ZONE c.timezone AS local_time,
   CASE WHEN a."startedAt">=a."checkedInAt" THEN EXTRACT(EPOCH FROM a."startedAt"-a."checkedInAt")::float8/60 END AS wait_time,
   CASE WHEN a.status='COMPLETED' AND a."completedAt">=a."startedAt" THEN EXTRACT(EPOCH FROM a."completedAt"-a."startedAt")::float8/60 END AS duration
  FROM "Appointment" a JOIN "Clinic" c ON a."clinicId"=c.id
  JOIN "Doctor" d ON d.id=a."doctorId" AND d."clinicId"=a."clinicId"
 WHERE a."doctorId"=ANY(${ids}::text[])
    AND a."scheduledAt">=((${from}::date::timestamp AT TIME ZONE c.timezone) AT TIME ZONE 'UTC')
    AND a."scheduledAt"<(((${to}::date+1)::timestamp AT TIME ZONE c.timezone) AT TIME ZONE 'UTC')
 ), buckets AS (
  SELECT *, to_char(date_trunc(${interval}::text,local_time),'YYYY-MM-DD') AS period,
   to_char(local_time,'HH24:00') AS hour FROM visits
 )
 SELECT site,provider,period,hour,count(*)::int AS total,
   count(*) FILTER (WHERE status='COMPLETED')::int AS completed,
   count(*) FILTER (WHERE status='CANCELLED')::int AS cancelled,
   count(*) FILTER (WHERE status='NO_SHOW')::int AS "noShow",
   count(*) FILTER (WHERE status='PENDING')::int AS pending,
   count(*) FILTER (WHERE status='BOOKED')::int AS booked,
   count(*) FILTER (WHERE status='CONFIRMED')::int AS confirmed,
   count(*) FILTER (WHERE status='CHECKED_IN')::int AS "checkedIn",
   count(*) FILTER (WHERE status='IN_PROGRESS')::int AS "inProgress",
   count(wait_time)::int AS "waitSamples", count(duration)::int AS "durationSamples",
   avg(wait_time) AS "averageWait", percentile_cont(0.5) WITHIN GROUP (ORDER BY wait_time) AS "medianWait",
   avg(duration) AS "averageDuration"
 FROM buckets GROUP BY GROUPING SETS ((),(site),(provider),(period),(hour))
 `;
}
async function today(ids) {
  const [row] = await prisma.$queryRaw`
 WITH daily AS (
 SELECT a.status,a."calledAt",a."startedAt",a."checkedInAt" FROM "Appointment" a JOIN "Clinic" c ON c.id=a."clinicId"
 JOIN "Doctor" d ON d.id=a."doctorId" AND d."clinicId"=a."clinicId"
 WHERE a."doctorId"=ANY(${ids}::text[]) AND c."isActive" AND d."isActive"
 AND a."scheduledAt">=(date_trunc('day',now() AT TIME ZONE c.timezone) AT TIME ZONE c.timezone AT TIME ZONE 'UTC')
 AND a."scheduledAt"<((date_trunc('day',now() AT TIME ZONE c.timezone)+interval '1 day') AT TIME ZONE c.timezone AT TIME ZONE 'UTC')
 )
 SELECT count(*)::int AS scheduled, count(*) FILTER(WHERE status='COMPLETED')::int AS completed,
 count(*) FILTER(WHERE status='CHECKED_IN' AND "calledAt" IS NULL)::int AS waiting,
 count(*) FILTER(WHERE status='CHECKED_IN' AND "calledAt" IS NOT NULL)::int AS called,
 count(*) FILTER(WHERE status='IN_PROGRESS')::int AS "inProgress",
 count("startedAt")::int AS started FROM daily`;
  return row;
}

function series(rows, from, to, interval) {
  const date = new Date(from + "T00:00:00Z");
  if (interval === "week")
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  if (interval === "month") date.setUTCDate(1);
  const results = [];
  while (date.toISOString().slice(0, 10) <= to) {
    const label = date.toISOString().slice(0, 10);
    results.push({ label, ...metrics(rows.get(label)) });
    if (interval === "month") date.setUTCMonth(date.getUTCMonth() + 1);
    else date.setUTCDate(date.getUTCDate() + (interval === "week" ? 7 : 1));
  }
  return results;
}

export async function analytics(actor, filter) {
  const { clinics, doctors } = await reportScope(actor, filter);
  const { from, to, interval } = filter;
  const scope = {
    role: actor.role,
    user: actor.id,
    filter,
    clinics: clinics.map((c) => [
      c.id,
      c.updatedAt,
      getZonedParts(new Date(), c.timezone).dateStr,
    ]),
    doctors: doctors.map((d) => [d.id, d.queueVersion, d.isActive]),
  };
  const key =
    "cf:analytics:v1:" +
    createHash("sha256").update(JSON.stringify(scope)).digest("hex");
  const { snapshot, cache } = await cached(
    key,
    async () => {
      const ids = doctors.map((d) => d.id);
      const [rows, current] = await Promise.all([
        aggregate(ids, filter),
        today(ids),
      ]);
      const index = (field) => new Map(rows.map((row) => [row[field], row]));
      const bySite = index("site"),
        byProvider = index("provider"),
        byHour = index("hour");
      const total = rows.find(
        (r) => !r.site && !r.provider && !r.period && !r.hour,
      );
      const active = clinics.filter((c) => c.isActive).length;
      return {
        from,
        to,
        interval,
        generatedAt: new Date().toISOString(),
        current,
        summary: {
          ...metrics(total),
          clinics: clinics.length,
          active,
          inactive: clinics.length - active,
          doctors: doctors.length,
        },
        clinics: clinics.map((c) => ({
          label: c.name,
          id: c.id,
          ...metrics(bySite.get(c.id)),
        })),
        doctors: doctors.map((d) => ({
          label: d.user.name,
          id: d.id,
          clinicId: d.clinicId,
          ...metrics(byProvider.get(d.id)),
        })),
        trend: series(index("period"), from, to, interval),
        hours: Array.from({ length: 24 }, (_, i) => {
          const label = String(i).padStart(2, "0") + ":00";
          return { label, total: byHour.get(label)?.total ?? 0 };
        }),
      };
    },
    60,
  );
  return { ...snapshot, cache };
}
