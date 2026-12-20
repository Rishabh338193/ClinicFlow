import { clinicalDb, unavailable } from "../config/mongo.js";
import { getAuthorizedClinicIds } from "../utils/tenant.js";
import { buildPaginationMeta } from "../utils/pagination.js";
import AppError from "../utils/AppError.js";
import { flushAudit } from "./outbox.js";

export const adminActions = [
  "create",
  "update",
  "activate",
  "deactivate",
  "assign",
  "suspend",
  "restore",
  "hours",
  "export",
  "book",
  "reschedule",
  "cancel",
  "check-in",
  "start",
  "complete",
  "no-show",
];
export const adminTypes = [
  "Clinic",
  "Membership",
  "Doctor",
  "Report",
  "Appointment",
];

export async function auditList(
  actor,
  { clinicId, action, resourceType, page, limit },
) {
  if (!["CLINIC_ADMIN", "SUPER_ADMIN"].includes(actor.role))
    throw new AppError("Not authorized", 403, "FORBIDDEN");
  const ids = await getAuthorizedClinicIds(actor);
  if (ids && clinicId && !ids.includes(clinicId))
    throw new AppError("Clinic outside your scope", 403, "FORBIDDEN");
  const where = {
    resourceType: resourceType ?? { $in: adminTypes },
    action: action ?? { $in: adminActions },
  };
  if (clinicId || ids) where.clinicId = clinicId ?? { $in: ids };
  try {
    await flushAudit();
    const { AuditLog } = await clinicalDb();
    const [events, total] = await Promise.all([
      AuditLog.find(where)
        .select("actorId clinicId action resourceType resourceId timestamp")
        .sort({ timestamp: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(where),
    ]);
    return { events, meta: buildPaginationMeta({ page, limit, total }) };
  } catch {
    throw unavailable();
  }
}
