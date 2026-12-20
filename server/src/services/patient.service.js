import prisma from "../config/db.js";
import AppError from "../utils/AppError.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";
import { getAuthorizedClinicIds, resolveTargetClinicId } from "../utils/tenant.js";

const contactSelect = { id: true, name: true, phone: true, email: true };
const patientUserSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  isActive: true,
  createdAt: true,
  patientProfile: true,
};

/**
 * Retrieves the authenticated patient's profile.
 */
export async function getMyPatientProfile(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: patientUserSelect,
  });

  if (!user) {
    throw new AppError("Patient account not found", 404, "USER_NOT_FOUND");
  }

  return user;
}

/**
 * Updates the authenticated patient's contact info and clinical profile metadata.
 */
export async function updateMyPatientProfile(userId, payload) {
  const { name, phone, dateOfBirth, ...profileFields } = payload;

  return prisma.$transaction(async (tx) => {
    if (name !== undefined || phone !== undefined) {
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(phone !== undefined ? { phone } : {}),
        },
      });
    }

    const profileUpdate = {
      ...profileFields,
      ...(dateOfBirth !== undefined
        ? { dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null }
        : {}),
    };

    if (Object.keys(profileUpdate).length > 0) {
      await tx.patientProfile.upsert({
        where: { userId },
        update: profileUpdate,
        create: {
          userId,
          ...profileUpdate,
        },
      });
    }

    return tx.user.findUnique({
      where: { id: userId },
      select: patientUserSelect,
    });
  });
}

/**
 * Lists patients who have appointments in the staff member's authorized clinic(s).
 * Enforces clinic-level isolation so staff cannot view another clinic's patients.
 */
export async function listClinicPatients(actor, query) {
  const { page, limit, skip } = parsePagination(query, {
    defaultLimit: 10,
  });

  let clinicScopeFilter = {};
  if (actor.role === "SUPER_ADMIN") {
    if (query.clinicId) {
      clinicScopeFilter = {
        appointments: { some: { clinicId: query.clinicId } },
      };
    }
  } else {
    const targetClinicId = query.clinicId
      ? await resolveTargetClinicId(actor, query.clinicId)
      : null;
    const allowedClinicIds = targetClinicId
      ? [targetClinicId]
      : await getAuthorizedClinicIds(actor);

    clinicScopeFilter = {
      appointments: {
        some: {
          clinicId: { in: allowedClinicIds },
          ...(actor.role === "DOCTOR" ? { doctor: { userId: actor.id } } : {}),
        },
      },
    };
  }

  const where = {
    role: "PATIENT",
    ...clinicScopeFilter,
  };

  if (query.search) {
    where.OR = [
      { name: { contains: query.search, mode: "insensitive" } },
      { email: { contains: query.search, mode: "insensitive" } },
      { phone: { contains: query.search, mode: "insensitive" } },
    ];
  }

  const [patients, total] = await Promise.all([
    prisma.user.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      select: actor.role === "DOCTOR" ? patientUserSelect : contactSelect,
    }),
    prisma.user.count({ where }),
  ]);

  return {
    patients,
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

/**
 * Retrieves a single patient's record.
 * - PATIENT can only view their own ID.
 * - Clinic staff can only view patients with appointments at their clinic(s).
 */
export async function getPatientById(actor, patientId) {
  if (actor.role === "PATIENT") {
    if (actor.id !== patientId) {
      throw new AppError("You cannot access another patient's record", 403, "FORBIDDEN");
    }
    return getMyPatientProfile(patientId);
  }

  const patient = await prisma.user.findUnique({
    where: { id: patientId, role: "PATIENT" },
    select: actor.role === "DOCTOR" ? patientUserSelect : contactSelect,
  });

  if (!patient) {
    throw new AppError("Patient not found", 404, "PATIENT_NOT_FOUND");
  }

  if (actor.role !== "SUPER_ADMIN") {
    const allowedClinicIds = await getAuthorizedClinicIds(actor);
    const hasClinicLink = await prisma.appointment.findFirst({
      where: {
        patientId,
        clinicId: { in: allowedClinicIds },
        ...(actor.role === "DOCTOR" ? { doctor: { userId: actor.id } } : {}),
      },
      select: { id: true },
    });

    if (!hasClinicLink) {
      throw new AppError(
        "Access denied: patient has no records in your assigned clinic",
        403,
        "CROSS_CLINIC_ACCESS_DENIED"
      );
    }
  }

  return patient;
}
