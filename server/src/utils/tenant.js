import prisma from "../config/db.js";
import AppError from "./AppError.js";

/**
 * Resolves all active clinic IDs a staff member (CLINIC_ADMIN, RECEPTIONIST, DOCTOR) belongs to.
 * Returns null for SUPER_ADMIN (platform-wide scope).
 * @param {{ id: string, role: string }} user
 * @returns {Promise<string[] | null>}
 */
export async function getAuthorizedClinicIds(user) {
  if (user.role === "SUPER_ADMIN") {
    return null;
  }

  if (user.role === "DOCTOR") {
    const doctor = await prisma.doctor.findUnique({
      where: { userId: user.id, isActive: true, clinic: { isActive: true } },
      select: { clinicId: true },
    });
    return doctor ? [doctor.clinicId] : [];
  }

  const clinicIds = new Set();

  const memberships = await prisma.clinicMembership.findMany({
    where: {
      userId: user.id,
      isActive: true,
      role: user.role,
      clinic: { isActive: true },
    },
    select: { clinicId: true },
  });

  for (const m of memberships) {
    clinicIds.add(m.clinicId);
  }

  return Array.from(clinicIds);
}

/**
 * Ensures a user has access to the specified clinicId.
 * Throws 403 FORBIDDEN if outside their assigned clinic tenant.
 * @param {{ id: string, role: string }} user
 * @param {string} clinicId
 */
export async function assertClinicAccess(user, clinicId) {
  if (user.role === "SUPER_ADMIN") {
    return;
  }

  const allowedIds = await getAuthorizedClinicIds(user);
  if (!allowedIds || !allowedIds.includes(clinicId)) {
    throw new AppError(
      "Access denied: resource belongs to another clinic",
      403,
      "CROSS_CLINIC_ACCESS_DENIED"
    );
  }
}

/**
 * Resolves the target clinicId for a clinic-scoped write operation.
 * If clinicId is provided, verifies authorization; otherwise infers single assigned clinic.
 * @param {{ id: string, role: string }} user
 * @param {string | undefined} requestedClinicId
 * @returns {Promise<string>}
 */
export async function resolveTargetClinicId(user, requestedClinicId) {
  if (user.role === "SUPER_ADMIN") {
    if (!requestedClinicId) {
      throw new AppError("clinicId is required for SUPER_ADMIN", 400, "CLINIC_ID_REQUIRED");
    }
    return requestedClinicId;
  }

  const allowedIds = await getAuthorizedClinicIds(user);
  if (!allowedIds || allowedIds.length === 0) {
    throw new AppError("You are not assigned to any active clinic", 403, "NO_CLINIC_ASSIGNMENT");
  }

  if (requestedClinicId) {
    if (!allowedIds.includes(requestedClinicId)) {
      throw new AppError(
        "Access denied: cannot manage resources for another clinic",
        403,
        "CROSS_CLINIC_ACCESS_DENIED"
      );
    }
    return requestedClinicId;
  }

  if (allowedIds.length > 1) {
    throw new AppError("clinicId is required when assigned to multiple clinics", 400, "CLINIC_ID_REQUIRED");
  }

  return allowedIds[0];
}
