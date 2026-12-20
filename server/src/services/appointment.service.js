import {recordAdmin} from "./outbox.js";
import { queueWrite, busy, head } from "./queue-write.js";
import prisma from "../config/db.js";
import AppError from "../utils/AppError.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";
import { assertClinicAccess, getAuthorizedClinicIds } from "../utils/tenant.js";
import {
  DEFAULT_TIMEZONE,
  formatAppointmentTime,
  getClinicDayBoundsUtc,
  getZonedParts,
  timeToMinutes,
} from "../utils/timezone.js";

const VALID_TRANSITIONS = {
  PENDING: ["CHECKED_IN", "CANCELLED", "NO_SHOW"],
  BOOKED: ["CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CONFIRMED: ["CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CHECKED_IN: ["IN_PROGRESS", "CANCELLED", "NO_SHOW"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

const RESCHEDULABLE_STATUSES = new Set(["PENDING", "BOOKED", "CONFIRMED"]);

const appointmentInclude = {
  patient: {
    select: { id: true, name: true, email: true, phone: true },
  },
  doctor: {
    select: {
      id: true,
      userId: true,
      isActive: true,
      specialization: true,
      consultationFee: true,
      consultationDurationMinutes: true,
      user: { select: { id: true, name: true } },
    },
  },
  clinic: {
    select: {
      id: true,
      name: true,
      address: true,
      timezone: true,
      isActive: true,
    },
  },
};

/**
 * Formats an appointment row with UTC ISO timestamps plus clinic local display times.
 */
function formatAppointmentDto(appointment,actor) {
  // Legacy free-text notes must never leak through general appointment lists.
  const {
    notes: _privateNotes,
    callKey: _callKey,
    ...publicAppointment
  } = appointment;
  if (!["PATIENT","DOCTOR"].includes(actor.role)) {
    delete publicAppointment.reason;
    delete publicAppointment.cancellationReason;
  }
  const timeZone = appointment.clinic?.timezone || DEFAULT_TIMEZONE;
  return {
    ...publicAppointment,
    displayTime: {
      timeZone,
      scheduledAt: formatAppointmentTime(appointment.scheduledAt, timeZone),
      endsAt: formatAppointmentTime(appointment.endsAt, timeZone),
    },
  };
}

/**
 * Detects PostgreSQL exclusion constraint (23P01) or overlapping-slot errors across Prisma driver adapter error shapes.
 */
export function isAppointmentConflictError(err) {
  const raw = JSON.stringify({
    code: err?.code,
    message: err?.message,
    meta: err?.meta,
    cause: err?.cause,
  });
  return (
    raw.includes("23P01") ||
    raw.includes("Appointment_no_overlapping_active_slots") ||
    raw.includes("exclusion constraint")
  );
}

/**
 * Validates that a transition from currentStatus to nextStatus is permitted by the state machine.
 */
export function assertValidStatusTransition(currentStatus, nextStatus) {
  const allowed = VALID_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(nextStatus)) {
    throw new AppError(
      `Invalid appointment status transition from ${currentStatus} to ${nextStatus}`,
      400,
      "INVALID_STATUS_TRANSITION",
    );
  }
}

/**
 * Validates doctor active state and confirms [scheduledAt, endsAt) fits inside an active weekly availability window.
 */
function validateDoctorWindowAndComputeEnd(doctor, scheduledAtUtc) {
  if (!doctor || !doctor.isActive || !doctor.clinic.isActive) {
    throw new AppError("Active doctor not found", 404, "DOCTOR_NOT_FOUND");
  }

  if (!doctor.isAvailable) {
    throw new AppError(
      "Doctor is currently unavailable for booking",
      400,
      "DOCTOR_UNAVAILABLE",
    );
  }

  if (Number.isNaN(scheduledAtUtc.getTime())) {
    throw new AppError(
      "Invalid scheduledAt timestamp",
      400,
      "INVALID_DATETIME",
    );
  }

  if (scheduledAtUtc.getTime() <= Date.now()) {
    throw new AppError(
      "Appointments must be scheduled in the future",
      400,
      "PAST_APPOINTMENT",
    );
  }

  const timeZone = doctor.clinic.timezone || DEFAULT_TIMEZONE;
  const startParts = getZonedParts(scheduledAtUtc, timeZone);

  const matchingWindow = doctor.availabilities.find((w) => {
    if (!w.isActive || w.dayOfWeek !== startParts.dayOfWeek) {
      return false;
    }
    const duration =
      w.slotDurationMinutes || doctor.consultationDurationMinutes;
    const candidateEndsAt = new Date(
      scheduledAtUtc.getTime() + duration * 60000,
    );
    const endParts = getZonedParts(candidateEndsAt, timeZone);

    if (endParts.dateStr !== startParts.dateStr) {
      return false;
    }

    const startMins = startParts.hour * 60 + startParts.minute;
    const endMins = endParts.hour * 60 + endParts.minute;
    const winStartMins = timeToMinutes(w.startTime);
    const winEndMins = timeToMinutes(w.endTime);

    return (
      startParts.second === 0 &&
      startMins >= winStartMins &&
      endMins <= winEndMins
    );
  });

  if (!matchingWindow) {
    throw new AppError(
      "Requested time is outside the doctor's available schedule",
      400,
      "OUTSIDE_DOCTOR_AVAILABILITY",
    );
  }

  const duration =
    matchingWindow.slotDurationMinutes || doctor.consultationDurationMinutes;
  const endsAt = new Date(scheduledAtUtc.getTime() + duration * 60000);
  return { endsAt };
}

/**
 * Resolves and authorizes an appointment for a given actor (patient, doctor, clinic staff, or super admin).
 */
async function loadAuthorizedAppointment(actor, appointmentId) {
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: appointmentInclude,
  });

  if (!appointment) {
    throw new AppError("Appointment not found", 404, "APPOINTMENT_NOT_FOUND");
  }

  if (actor.role === "SUPER_ADMIN") {
    return appointment;
  }

  if (actor.role === "PATIENT") {
    if (appointment.patientId !== actor.id) {
      throw new AppError(
        "You can only access your own appointments",
        403,
        "FORBIDDEN",
      );
    }
    return appointment;
  }

  if (actor.role === "DOCTOR") {
    if (
      !appointment.doctor.isActive ||
      !appointment.clinic.isActive ||
      appointment.doctor.userId !== actor.id
    ) {
      throw new AppError(
        "Doctors can only access their own assigned appointments",
        403,
        "FORBIDDEN",
      );
    }
    return appointment;
  }

  await assertClinicAccess(actor, appointment.clinicId);
  return appointment;
}

/**
 * Books a new appointment inside a transaction backed by PostgreSQL GiST exclusion constraints.
 */
export async function bookAppointment(actor, payload) {
  let targetPatientId = actor.id;
  if (actor.role === "PATIENT") {
    if (payload.patientId && payload.patientId !== actor.id) {
      throw new AppError(
        "Patients cannot book appointments for another user",
        403,
        "FORBIDDEN",
      );
    }
  } else {
    if (!payload.patientId) {
      throw new AppError(
        "patientId is required when staff books an appointment",
        400,
        "PATIENT_ID_REQUIRED",
      );
    }
    targetPatientId = payload.patientId;
  }

  const doctor = await prisma.doctor.findUnique({
    where: { id: payload.doctorId },
    include: {
      clinic: true,
      availabilities: { where: { isActive: true } },
    },
  });

  if (!doctor) {
    throw new AppError("Doctor not found", 404, "DOCTOR_NOT_FOUND");
  }

  if (actor.role !== "PATIENT" && actor.role !== "SUPER_ADMIN") {
    await assertClinicAccess(actor, doctor.clinicId);
  }

  const patient = await prisma.user.findUnique({
    where: { id: targetPatientId, role: "PATIENT", isActive: true,
      ...(["CLINIC_ADMIN","RECEPTIONIST"].includes(actor.role) ? {appointments:{some:{clinicId:doctor.clinicId}}} : {})
    },
    select: { id: true },
  });
  if (!patient) {
    throw new AppError(
      "Active patient account not found",
      404,
      "PATIENT_NOT_FOUND",
    );
  }

  const scheduledAt = new Date(payload.scheduledAt);
  const { endsAt } = validateDoctorWindowAndComputeEnd(doctor, scheduledAt);

  try {
    const created = await queueWrite(doctor.id, async (tx) => {
      const appointment = await tx.appointment.create({
        data: {
          patientId: targetPatientId,
          doctorId: doctor.id,
          clinicId: doctor.clinicId,
          scheduledAt,
          endsAt,
          status: "BOOKED",
          reason: payload.reason || null,
        },
        include: appointmentInclude,
      });
      await recordAdmin(tx,actor,"book","Appointment",appointment.id,appointment.clinicId);
      return { appointment };
    });

    return formatAppointmentDto(created,actor);
  } catch (err) {
    if (isAppointmentConflictError(err)) {
      throw new AppError(
        "This time slot overlaps with an existing appointment",
        409,
        "APPOINTMENT_CONFLICT",
      );
    }
    throw err;
  }
}

/**
 * Lists appointments strictly scoped to the caller's role and clinic tenant.
 */
export async function listAppointments(actor, query) {
  const { page, limit, skip, sortBy, sortOrder } = parsePagination(query, {
    allowedSortFields: ["scheduledAt", "createdAt", "status"],
    defaultSortBy: "scheduledAt",
  });

  const where = {};

  if (actor.role === "PATIENT") {
    where.patientId = actor.id;
  } else if (actor.role === "DOCTOR") {
    const doctor = await prisma.doctor.findUnique({
      where: { userId: actor.id, isActive: true, clinic: { isActive: true } },
      select: { id: true },
    });
    if (!doctor) {
      throw new AppError("Doctor profile not found", 404, "DOCTOR_NOT_FOUND");
    }
    where.doctorId = doctor.id;
  } else if (actor.role !== "SUPER_ADMIN") {
    const allowedClinicIds = await getAuthorizedClinicIds(actor);
    if (query.clinicId) {
      await assertClinicAccess(actor, query.clinicId);
      where.clinicId = query.clinicId;
    } else {
      where.clinicId = { in: allowedClinicIds };
    }
  } else if (query.clinicId) {
    where.clinicId = query.clinicId;
  }

  if (query.status) where.status = query.status;
  if (query.doctorId && actor.role !== "DOCTOR")
    where.doctorId = query.doctorId;
  if (query.patientId && actor.role !== "PATIENT")
    where.patientId = query.patientId;

  if (query.date) {
    const { dayStartUtc, dayEndUtc } = getClinicDayBoundsUtc(
      query.date,
      DEFAULT_TIMEZONE,
    );
    where.scheduledAt = { gte: dayStartUtc, lt: dayEndUtc };
  } else if (query.from || query.to) {
    where.scheduledAt = {
      ...(query.from ? { gte: new Date(query.from) } : {}),
      ...(query.to ? { lte: new Date(query.to) } : {}),
    };
  }

  if (query.search) {
    where.OR = [
      { reason: { contains: query.search, mode: "insensitive" } },
      { patient: { name: { contains: query.search, mode: "insensitive" } } },
      {
        doctor: {
          user: { name: { contains: query.search, mode: "insensitive" } },
        },
      },
      {
        doctor: {
          specialization: { contains: query.search, mode: "insensitive" },
        },
      },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.appointment.findMany({
      where,
      skip,
      take: limit,
      orderBy: { [sortBy]: sortOrder },
      include: appointmentInclude,
    }),
    prisma.appointment.count({ where }),
  ]);

  return {
    appointments: rows.map(row=>formatAppointmentDto(row,actor)),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

/**
 * Retrieves a single appointment with strict tenant and ownership checks.
 */
export async function getAppointmentById(actor, appointmentId) {
  const appointment = await loadAuthorizedAppointment(actor, appointmentId);
  return formatAppointmentDto(appointment,actor);
}

/**
 * Reschedules an eligible appointment atomically, enforcing availability and exclusion constraint.
 */
export async function rescheduleAppointment(actor, appointmentId, payload) {
  const existing = await loadAuthorizedAppointment(actor, appointmentId);

  if (!RESCHEDULABLE_STATUSES.has(existing.status)) {
    throw new AppError(
      `Cannot reschedule an appointment with status ${existing.status}`,
      400,
      "APPOINTMENT_NOT_RESCHEDULABLE",
    );
  }

  const doctor = await prisma.doctor.findUnique({
    where: { id: existing.doctorId },
    include: {
      clinic: true,
      availabilities: { where: { isActive: true } },
    },
  });

  const nextScheduledAt = new Date(payload.scheduledAt);
  const { endsAt } = validateDoctorWindowAndComputeEnd(doctor, nextScheduledAt);

  try {
    const updated = await queueWrite(doctor.id, async (tx) => {
      const current = await tx.appointment.findUnique({
        where: { id: appointmentId },
      });
      if (!current || !RESCHEDULABLE_STATUSES.has(current.status)) throw busy();
      const appointment = await tx.appointment.update({
        where: { id: appointmentId },
        data: {
          scheduledAt: nextScheduledAt,
          endsAt,
          ...(payload.reason !== undefined ? { reason: payload.reason } : {}),
        },
        include: appointmentInclude,
      });
      await recordAdmin(tx,actor,"reschedule","Appointment",appointment.id,appointment.clinicId);
      return { appointment };
    });

    return formatAppointmentDto(updated,actor);
  } catch (err) {
    if (isAppointmentConflictError(err)) {
      throw new AppError(
        "The new time slot overlaps with an existing appointment",
        409,
        "APPOINTMENT_CONFLICT",
      );
    }
    throw err;
  }
}

async function transition(actor, id, status, extra = {}) {
  const authorized = await loadAuthorizedAppointment(actor, id);
  const updated = await queueWrite(authorized.doctorId, async (tx) => {
    const row = await tx.appointment.findUniqueOrThrow({
      where: { id },
      include: appointmentInclude,
    });
    if (row.status === status) return { appointment: row, unchanged: true };
    if (actor.role === "PATIENT" && row.status === "CHECKED_IN") {
      throw new AppError(
        "Patients cannot cancel after check-in",
        403,
        "FORBIDDEN",
      );
    }
    assertValidStatusTransition(row.status, status);
    const data = { status, ...extra };
    if (status === "CHECKED_IN") {
      const queueDay = getZonedParts(
        row.scheduledAt,
        row.clinic.timezone,
      ).dateStr;
      const { _max } = await tx.appointment.aggregate({
        where: { doctorId: row.doctorId, queueDay },
        _max: { tokenNumber: true },
      });
      Object.assign(data, {
        queueDay,
        tokenNumber: (_max.tokenNumber ?? 0) + 1,
        checkedInAt: new Date(),
      });
    }
    if (status === "IN_PROGRESS") {
      const next = await head(tx, row.doctorId, row.queueDay);
      if (next?.id !== id) throw busy();
      data.startedAt = new Date();
      data.calledAt = row.calledAt ?? data.startedAt;
    }
    const action={CHECKED_IN:"check-in",IN_PROGRESS:"start",NO_SHOW:"no-show",COMPLETED:"complete",CANCELLED:"cancel"}[status];
    await recordAdmin(tx,actor,action,"Appointment",id,row.clinicId);
    return {
      appointment: await tx.appointment.update({
        where: { id },
        data,
        include: appointmentInclude,
      }),
    };
  });
  return formatAppointmentDto(updated,actor);
}

export const checkInAppointment = (actor, id) =>
  transition(actor, id, "CHECKED_IN");
export const startConsultation = (actor, id) =>
  transition(actor, id, "IN_PROGRESS");
export const markNoShow = (actor, id) => transition(actor, id, "NO_SHOW");
export const cancelAppointment = (actor, id, reason) =>
  transition(actor, id, "CANCELLED", {
    cancelledAt: new Date(),
    cancellationReason: reason || null,
  });
export const completeConsultation = (actor, id, notes) =>
  transition(actor, id, "COMPLETED", {
    completedAt: new Date(),
    ...(notes !== undefined ? { notes } : {}),
  });
