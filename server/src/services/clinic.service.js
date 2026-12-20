import { recordAdmin, statusAction } from "./outbox.js";
import bcrypt from "bcryptjs";
import prisma from "../config/db.js";
import env from "../config/env.js";
import AppError from "../utils/AppError.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";
import { assertClinicAccess, getAuthorizedClinicIds } from "../utils/tenant.js";

/**
 * Creates a new clinic (SUPER_ADMIN only).
 */
export async function createClinic(actor, data) {
  return prisma.$transaction(async (tx) => {
    const row = await tx.clinic.create({
      data: {
        name: data.name,
        address: data.address,
        phone: data.phone || null,
        email: data.email || null,
        timezone: data.timezone || "Asia/Kolkata",
      },
    });
    await recordAdmin(tx, actor, "create", "Clinic", row.id, row.id);
    return row;
  });
}

/**
 * Lists clinics scoped to the caller's role.
 * - SUPER_ADMIN: all clinics
 * - Staff (CLINIC_ADMIN, RECEPTIONIST, DOCTOR): only assigned active clinics
 * - PATIENT: active clinics for appointment discovery
 */
export async function listClinics(user, query) {
  const { page, limit, skip, sortBy, sortOrder } = parsePagination(query, {
    allowedSortFields: ["name", "createdAt"],
    defaultSortBy: "createdAt",
  });

  const where = {};

  if (user.role === "SUPER_ADMIN") {
    if (query.isActive !== undefined) {
      where.isActive = query.isActive === "true";
    }
  } else if (user.role === "PATIENT") {
    where.isActive = true;
  } else {
    const clinicIds = await getAuthorizedClinicIds(user);
    where.id = { in: clinicIds };
    if (query.isActive !== undefined) {
      where.isActive = query.isActive === "true";
    }
  }

  if (query.search) {
    where.OR = [
      { name: { contains: query.search, mode: "insensitive" } },
      { address: { contains: query.search, mode: "insensitive" } },
    ];
  }

  const [clinics, total] = await Promise.all([
    prisma.clinic.findMany({
      where,
      skip,
      take: limit,
      orderBy: { [sortBy]: sortOrder },
      include: {
        _count: {
          select: { doctors: true },
        },
      },
    }),
    prisma.clinic.count({ where }),
  ]);

  return {
    clinics,
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

/**
 * Retrieves details for a single clinic, enforcing tenant isolation for staff.
 */
export async function getClinicById(user, clinicId) {
  if (user.role !== "SUPER_ADMIN" && user.role !== "PATIENT") {
    await assertClinicAccess(user, clinicId);
  }

  const clinic = await prisma.clinic.findUnique({
    where: { id: clinicId },
    include: {
      _count: {
        select: { doctors: true, memberships: true },
      },
    },
  });

  if (!clinic || (user.role === "PATIENT" && !clinic.isActive)) {
    throw new AppError("Clinic not found", 404, "CLINIC_NOT_FOUND");
  }

  return clinic;
}

/**
 * Updates clinic details (SUPER_ADMIN or assigned CLINIC_ADMIN).
 */
export async function updateClinic(user, clinicId, data) {
  if (user.role !== "SUPER_ADMIN") {
    await assertClinicAccess(user, clinicId);
    if (data.isActive !== undefined) {
      throw new AppError("Only SUPER_ADMIN can activate or deactivate a clinic", 403, "FORBIDDEN");
    }
  }

  const existing = await prisma.clinic.findUnique({ where: { id: clinicId } });
  if (!existing) {
    throw new AppError("Clinic not found", 404, "CLINIC_NOT_FOUND");
  }

  return prisma.$transaction(async (tx) => {
    const row = await tx.clinic.update({
      where: { id: clinicId },
      data,
    });
    await recordAdmin(tx, user, statusAction(data.isActive), "Clinic", clinicId, clinicId);
    return row;
  });
}

/**
 * Activates or deactivates a clinic (SUPER_ADMIN only).
 */
export async function setClinicStatus(actor, clinicId, isActive) {
  const existing = await prisma.clinic.findUnique({ where: { id: clinicId } });
  if (!existing) {
    throw new AppError("Clinic not found", 404, "CLINIC_NOT_FOUND");
  }

  return prisma.$transaction(async (tx) => {
    const row = await tx.clinic.update({
      where: { id: clinicId },
      data: { isActive },
    });
    await recordAdmin(tx, actor, statusAction(isActive), "Clinic", clinicId, clinicId);
    return row;
  });
}

/**
 * Assigns an existing user or creates a new staff user (RECEPTIONIST or CLINIC_ADMIN)
 * and links them to the clinic via ClinicMembership.
 */
export async function assignClinicStaff(actor, clinicId, payload) {
  await assertClinicAccess(actor, clinicId);

  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId } });
  if (!clinic) {
    throw new AppError("Clinic not found", 404, "CLINIC_NOT_FOUND");
  }

  if (actor.role === "CLINIC_ADMIN" && payload.role === "CLINIC_ADMIN") {
    throw new AppError("Only SUPER_ADMIN can provision another CLINIC_ADMIN", 403, "FORBIDDEN");
  }

  return prisma.$transaction(async (tx) => {
    let targetUserId = payload.userId;

    if (!targetUserId) {
      if (!payload.email || !payload.name || !payload.password) {
        throw new AppError(
          "Either userId or (name, email, password) must be provided",
          400,
          "STAFF_INPUT_INCOMPLETE",
        );
      }

      const existingEmail = await tx.user.findUnique({
        where: { email: payload.email },
      });
      if (existingEmail) {
        throw new AppError("A user with this email already exists", 409, "EMAIL_ALREADY_EXISTS");
      }

      const passwordHash = await bcrypt.hash(payload.password, env.BCRYPT_SALT_ROUNDS);
      const createdUser = await tx.user.create({
        data: {
          name: payload.name,
          email: payload.email,
          passwordHash,
          phone: payload.phone || null,
          role: payload.role,
        },
      });
      targetUserId = createdUser.id;
    } else {
      const targetUser = await tx.user.findUnique({ where: { id: targetUserId } });
      if (!targetUser) {
        throw new AppError("Target user not found", 404, "USER_NOT_FOUND");
      }
      if (targetUser.role !== payload.role) {
        throw new AppError("Assignments cannot change the account role", 403, "FORBIDDEN");
      }
    }

    const membership = await tx.clinicMembership.upsert({
      where: {
        userId_clinicId: {
          userId: targetUserId,
          clinicId,
        },
      },
      update: {
        role: payload.role,
        isActive: true,
      },
      create: {
        userId: targetUserId,
        clinicId,
        role: payload.role,
        isActive: true,
      },
      include: {
        user: {
          select: { id: true, name: true, email: true, phone: true, role: true, isActive: true },
        },
        clinic: {
          select: { id: true, name: true },
        },
      },
    });

    await recordAdmin(tx, actor, "assign", "Membership", membership.id, clinicId);
    return membership;
  });
}

/**
 * Lists staff memberships for a clinic (clinic-isolated).
 */
export async function listClinicStaff(actor, clinicId) {
  await assertClinicAccess(actor, clinicId);

  return prisma.clinicMembership.findMany({
    where: { clinicId },
    include: {
      user: {
        select: { id: true, name: true, email: true, phone: true, role: true, isActive: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function setMembershipStatus(actor, clinicId, id, isActive) {
  await assertClinicAccess(actor, clinicId);
  const roles = actor.role === "SUPER_ADMIN" ? ["RECEPTIONIST", "CLINIC_ADMIN"] : ["RECEPTIONIST"];
  return prisma.$transaction(async (tx) => {
    const result = await tx.clinicMembership.updateMany({
      where: { id, clinicId, role: { in: roles }, userId: { not: actor.id } },
      data: { isActive },
    });
    if (!result.count) throw new AppError("Cannot manage this membership", 403, "FORBIDDEN");
    await recordAdmin(tx, actor, isActive ? "restore" : "suspend", "Membership", id, clinicId);
  });
}
