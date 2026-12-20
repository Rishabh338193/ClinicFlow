import prisma from "../config/db.js";
import { queueEvents } from "../realtime/events.js";
import AppError from "../utils/AppError.js";
import { getZonedParts } from "../utils/timezone.js";

// Every writer takes the same doctor lock before inspecting a token or changing a visit.
export async function queueWrite(doctorId, work) {
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Doctor" WHERE id=${doctorId} FOR UPDATE`;
    const { appointment, unchanged } = await work(tx);
    if (unchanged) return { appointment };
    const { queueVersion } = await tx.doctor.update({
      where: { id: doctorId },
      data: { queueVersion: { increment: 1 } },
      select: { queueVersion: true },
    });
    return { appointment, queueVersion };
  });
  if (result.queueVersion)
    queueEvents.emit("commit", {
      doctorId,
      clinicId: result.appointment.clinicId,
      patientId: result.appointment.patientId,
      version: result.queueVersion,
    });
  return result.appointment;
}
export const busy = () =>
  new AppError(
    "The queue changed. Refresh and follow token order.",
    409,
    "QUEUE_CONFLICT",
  );
export async function head(tx, doctorId, queueDay) {
  return tx.appointment.findFirst({
    where: {
      doctorId,
      queueDay,
      status: { in: ["CHECKED_IN", "IN_PROGRESS"] },
    },
    orderBy: { tokenNumber: "asc" },
  });
}
export async function callNext(actor, doctorId, { requestId, version }) {
  const row = await queueWrite(doctorId, async (tx) => {
    const doctor = await tx.doctor.findFirst({
      where: {
        id: doctorId,
        userId: actor.id,
        isActive: true,
        clinic: { isActive: true },
      },
      include: { clinic: { select: { timezone: true } } },
    });
    if (!doctor || actor.role !== "DOCTOR")
      throw new AppError("Not your schedule", 403, "FORBIDDEN");
    const queueDay = getZonedParts(new Date(), doctor.clinic.timezone).dateStr;
    const replay = await tx.appointment.findFirst({
      where: { doctorId, callKey: requestId },
    });
    if (replay) return { appointment: replay, unchanged: true };
    const next = await head(tx, doctorId, queueDay);
    if (
      doctor.queueVersion !== version ||
      !next ||
      next.calledAt ||
      next.status !== "CHECKED_IN"
    )
      throw busy();
    return {
      appointment: await tx.appointment.update({
        where: { id: next.id },
        data: { calledAt: new Date(), callKey: requestId },
      }),
    };
  });
  return { id: row.id, tokenNumber: row.tokenNumber, calledAt: row.calledAt };
}
