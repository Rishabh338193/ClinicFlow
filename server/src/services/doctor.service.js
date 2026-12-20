import { recordAdmin, statusAction } from "./outbox.js";
import bcrypt from "bcryptjs";
import prisma from "../config/db.js";
import env from "../config/env.js";
import AppError from "../utils/AppError.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";
import {
  assertClinicAccess,
  getAuthorizedClinicIds,
  resolveTargetClinicId,
} from "../utils/tenant.js";
import {
  DEFAULT_TIMEZONE,
  formatAppointmentTime,
  getClinicDayBoundsUtc,
  localDateTimeToUtc,
  minutesToTime,
  timeToMinutes,
} from "../utils/timezone.js";

const doctorSelect = {
  id: true,
  userId: true,
  clinicId: true,
  specialization: true,
  consultationFee: true,
  consultationDurationMinutes: true,
  bio: true,
  isAvailable: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  user: {
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      isActive: true,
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
  availabilities: {
    where: { isActive: true },
    orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
  },
};

/**
 * Creates a doctor profile within an authorized clinic.
 */
export async function createDoctor(actor, payload) {
  const targetClinicId = await resolveTargetClinicId(actor, payload.clinicId);

  const clinic = await prisma.clinic.findUnique({ where: { id: targetClinicId } });
  if (!clinic || !clinic.isActive) {
    throw new AppError("Active clinic not found", 404, "CLINIC_NOT_FOUND");
  }

  return prisma.$transaction(async (tx) => {
    let targetUserId = payload.userId;

    if (!targetUserId) {
      if (!payload.name || !payload.email || !payload.password) {
        throw new AppError(
          "Either userId or (name, email, password) must be provided",
          400,
          "DOCTOR_INPUT_INCOMPLETE",
        );
      }

      const existingEmail = await tx.user.findUnique({ where: { email: payload.email } });
      if (existingEmail) {
        throw new AppError("A user with this email already exists", 409, "EMAIL_ALREADY_EXISTS");
      }

      const passwordHash = await bcrypt.hash(payload.password, env.BCRYPT_SALT_ROUNDS);
      const user = await tx.user.create({
        data: {
          name: payload.name,
          email: payload.email,
          passwordHash,
          phone: payload.phone || null,
          role: "DOCTOR",
        },
      });
      targetUserId = user.id;
    } else {
      const existingUser = await tx.user.findUnique({
        where: { id: targetUserId },
        include: { doctorProfile: true },
      });
      if (!existingUser) {
        throw new AppError("User not found", 404, "USER_NOT_FOUND");
      }
      if (existingUser.doctorProfile) {
        throw new AppError("User already has a doctor profile", 409, "DOCTOR_ALREADY_EXISTS");
      }
      if (existingUser.role !== "DOCTOR") {
        throw new AppError("Assignments cannot change the account role", 403, "FORBIDDEN");
      }
    }

    const doctor = await tx.doctor.create({
      data: {
        userId: targetUserId,
        clinicId: targetClinicId,
        specialization: payload.specialization,
        consultationFee: payload.consultationFee ?? 0,
        consultationDurationMinutes: payload.consultationDurationMinutes ?? 15,
        bio: payload.bio || null,
      },
      select: doctorSelect,
    });

    await tx.clinicMembership.upsert({
      where: {
        userId_clinicId: {
          userId: targetUserId,
          clinicId: targetClinicId,
        },
      },
      update: { role: "DOCTOR", isActive: true },
      create: {
        userId: targetUserId,
        clinicId: targetClinicId,
        role: "DOCTOR",
        isActive: true,
      },
    });

    await recordAdmin(tx, actor, "create", "Doctor", doctor.id, doctor.clinicId);
    return doctor;
  });
}

const discoverySelect = { ...doctorSelect, user: { select: { id: true, name: true } } };
function directoryFields(user) {
  return user.role === "PATIENT" ? discoverySelect : doctorSelect;
}

/**
 * Lists doctors with search, filtering, and pagination.
 */
export async function listDoctors(user, query) {
  const { page, limit, skip, sortBy, sortOrder } = parsePagination(query, {
    allowedSortFields: ["consultationFee", "specialization", "createdAt"],
    defaultSortBy: "createdAt",
  });

  const where = {};

  if (query.clinicId) {
    where.clinicId = query.clinicId;
  }

  if (query.specialization) {
    where.specialization = { contains: query.specialization, mode: "insensitive" };
  }

  if (query.isAvailable !== undefined) {
    where.isAvailable = query.isAvailable === "true";
  }

  if (user.role === "PATIENT") {
    where.isActive = true;
    where.clinic = { isActive: true };
  } else if (user.role === "SUPER_ADMIN") {
    if (query.isActive !== undefined) {
      where.isActive = query.isActive === "true";
    }
  } else {
    if (query.clinicId) await assertClinicAccess(user, query.clinicId);
    else where.clinicId = { in: await getAuthorizedClinicIds(user) };
    where.isActive = query.isActive !== "false";
    where.clinic = { isActive: true };
  }

  if (query.search) {
    where.OR = [
      { specialization: { contains: query.search, mode: "insensitive" } },
      { user: { name: { contains: query.search, mode: "insensitive" } } },
      { clinic: { name: { contains: query.search, mode: "insensitive" } } },
    ];
  }

  const [doctors, total] = await Promise.all([
    prisma.doctor.findMany({
      where,
      skip,
      take: limit,
      orderBy: { [sortBy]: sortOrder },
      select: directoryFields(user),
    }),
    prisma.doctor.count({ where }),
  ]);

  return {
    doctors,
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

/**
 * Retrieves a single doctor profile with active availability windows.
 */
export async function getDoctorById(user, doctorId) {
  const doctor = await prisma.doctor.findUnique({
    where: { id: doctorId },
    select: directoryFields(user),
  });

  if (!doctor) {
    throw new AppError("Doctor not found", 404, "DOCTOR_NOT_FOUND");
  }

  if (user.role === "PATIENT" && (!doctor.isActive || !doctor.clinic.isActive)) {
    throw new AppError("Doctor not found", 404, "DOCTOR_NOT_FOUND");
  }

  if (user.role !== "PATIENT" && user.role !== "SUPER_ADMIN") {
    await assertClinicAccess(user, doctor.clinicId);
  }
  return doctor;
}

/**
 * Updates doctor profile settings. Enforces clinic-level isolation for CLINIC_ADMIN.
 */
export async function updateDoctor(actor, doctorId, data) {
  const existing = await prisma.doctor.findUnique({
    where: { id: doctorId },
  });

  if (!existing) {
    throw new AppError("Doctor not found", 404, "DOCTOR_NOT_FOUND");
  }

  if (actor.role === "DOCTOR") {
    await assertClinicAccess(actor, existing.clinicId);
    if (existing.userId !== actor.id) {
      throw new AppError("Doctors can only update their own profile", 403, "FORBIDDEN");
    }
    if (data.isActive !== undefined || data.consultationFee !== undefined) {
      throw new AppError(
        "Only clinic administrators can change doctor active status or fee",
        403,
        "FORBIDDEN",
      );
    }
  } else if (actor.role !== "SUPER_ADMIN") {
    await assertClinicAccess(actor, existing.clinicId);
  }

  return prisma.$transaction(async (tx) => {
    const row = await tx.doctor.update({
      where: { id: doctorId },
      data,
      select: doctorSelect,
    });
    await recordAdmin(
      tx,
      actor,
      statusAction(data.isActive),
      "Doctor",
      doctorId,
      existing.clinicId,
    );
    return row;
  });
}

/**
 * Replaces a doctor's weekly availability windows atomically.
 * Allowed for SUPER_ADMIN, clinic's CLINIC_ADMIN, or the doctor themselves.
 */
export async function setDoctorAvailability(actor, doctorId, availabilities) {
  const doctor = await prisma.doctor.findUnique({
    where: { id: doctorId },
  });

  if (!doctor) {
    throw new AppError("Doctor not found", 404, "DOCTOR_NOT_FOUND");
  }

  if (actor.role === "DOCTOR") {
    await assertClinicAccess(actor, doctor.clinicId);
    if (doctor.userId !== actor.id) {
      throw new AppError("Doctors can only manage their own availability", 403, "FORBIDDEN");
    }
  } else if (actor.role !== "SUPER_ADMIN") {
    await assertClinicAccess(actor, doctor.clinicId);
  }

  await prisma.$transaction(async (tx) => {
    await recordAdmin(tx, actor, "hours", "Doctor", doctorId, doctor.clinicId);
    await tx.doctorAvailability.deleteMany({
      where: { doctorId },
    });

    if (availabilities.length > 0) {
      await tx.doctorAvailability.createMany({
        data: availabilities.map((w) => ({
          doctorId,
          dayOfWeek: w.dayOfWeek,
          startTime: w.startTime,
          endTime: w.endTime,
          slotDurationMinutes: w.slotDurationMinutes ?? null,
          isActive: w.isActive ?? true,
        })),
      });
    }
  });

  return prisma.doctor.findUnique({
    where: { id: doctorId },
    select: doctorSelect,
  });
}

/**
 * Computes available appointment slots for a doctor on a given clinic calendar date (YYYY-MM-DD).
 */
export async function getDoctorAvailableSlots(actor, doctorId, dateStr) {
  const doctor = await prisma.doctor.findUnique({
    where: { id: doctorId },
    include: {
      clinic: { select: { id: true, name: true, timezone: true, isActive: true } },
      availabilities: { where: { isActive: true } },
    },
  });

  if (!doctor || !doctor.isActive || !doctor.clinic.isActive) {
    throw new AppError("Doctor not found", 404, "DOCTOR_NOT_FOUND");
  }

  if (actor.role !== "PATIENT") await assertClinicAccess(actor, doctor.clinicId);
  const timeZone = doctor.clinic.timezone || DEFAULT_TIMEZONE;
  const { dayStartUtc, dayEndUtc, dayOfWeek } = getClinicDayBoundsUtc(dateStr, timeZone);

  if (!doctor.isAvailable) {
    return {
      doctorId: doctor.id,
      clinicId: doctor.clinic.id,
      date: dateStr,
      timeZone,
      slots: [],
    };
  }

  const dayWindows = doctor.availabilities.filter((w) => w.dayOfWeek === dayOfWeek);
  if (dayWindows.length === 0) {
    return {
      doctorId: doctor.id,
      clinicId: doctor.clinic.id,
      date: dateStr,
      timeZone,
      slots: [],
    };
  }

  const activeAppointments = await prisma.appointment.findMany({
    where: {
      doctorId,
      status: { notIn: ["CANCELLED", "NO_SHOW"] },
      scheduledAt: { lt: dayEndUtc },
      endsAt: { gt: dayStartUtc },
    },
    select: { scheduledAt: true, endsAt: true },
  });

  const nowMs = Date.now();
  const slots = [];

  for (const window of dayWindows) {
    const duration = window.slotDurationMinutes || doctor.consultationDurationMinutes;
    const startMins = timeToMinutes(window.startTime);
    const endMins = timeToMinutes(window.endTime);

    for (let cursor = startMins; cursor + duration <= endMins; cursor += duration) {
      const slotLocalTime = minutesToTime(cursor);
      const slotStartUtc = localDateTimeToUtc(dateStr, slotLocalTime, timeZone);
      const slotEndUtc = new Date(slotStartUtc.getTime() + duration * 60000);

      const isBooked = activeAppointments.some(
        (appt) => slotStartUtc < appt.endsAt && slotEndUtc > appt.scheduledAt,
      );
      const isPast = slotStartUtc.getTime() <= nowMs;

      slots.push({
        start: formatAppointmentTime(slotStartUtc, timeZone),
        end: formatAppointmentTime(slotEndUtc, timeZone),
        durationMinutes: duration,
        available: !isBooked && !isPast,
      });
    }
  }

  return {
    doctorId: doctor.id,
    clinicId: doctor.clinic.id,
    date: dateStr,
    timeZone,
    slots,
  };
}

export async function getOwnDoctor(userId) {
  const doctor = await prisma.doctor.findUnique({
    where: { userId, isActive: true, clinic: { isActive: true } },
    select: doctorSelect,
  });
  if (!doctor) throw new AppError("Doctor profile not found", 404, "DOCTOR_NOT_FOUND");
  return doctor;
}
