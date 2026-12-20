import { auditExport, auditStatus } from "../services/outbox.js";
import { Router } from "express";
import { z } from "zod";
import { authenticate, authorize } from "../middleware/auth.js";
import validate from "../middleware/validate.js";
import { analytics, options } from "../services/analytics.service.js";
import {
  adminTypes,
  adminActions,
  auditList,
} from "../services/admin-audit.service.js";
import { operationalCsv } from "../utils/operational-csv.js";
import { sendSuccess } from "../utils/apiResponse.js";
import { createRateLimiter } from "../middleware/rateLimiter.js";

const query = z
  .strictObject({
    clinicId: z.uuid().optional(),
    doctorId: z.uuid().optional(),
    from: z.iso.date(),
    to: z.iso.date(),
    interval: z.enum(["day", "week", "month"]).default("day"),
  })
  .refine(
    (q) =>
      q.from >= "0001-01-01" &&
      q.to <= "9998-12-31" &&
      q.from <= q.to &&
      Date.parse(q.to) - Date.parse(q.from) <= 365 * 86400000,
    "Select an ordered range of up to 366 days",
  );
const logs = z.strictObject({
  clinicId: z.uuid().optional(),
  action: z.enum(adminActions).optional(),
  resourceType: z.enum(adminTypes).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
const router = Router();
const admins = authorize("CLINIC_ADMIN", "SUPER_ADMIN");
router.use(
  authenticate,
  authorize("CLINIC_ADMIN", "SUPER_ADMIN", "DOCTOR"),
  (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  },
);
router.get("/options", async (req, res) =>
  sendSuccess(res, {
    message: "Reporting scope",
    data: await options(req.user),
  }),
);
router.get("/", validate(query, "query"), async (req, res) =>
  sendSuccess(res, {
    message: "Operational report",
    data: await analytics(req.user, req.validatedQuery),
  }),
);
router.get("/audit/status", authorize("SUPER_ADMIN"), async (_req, res) =>
  sendSuccess(res, { message: "Audit delivery", data: await auditStatus() }),
);
router.get("/audit", admins, validate(logs, "query"), async (req, res) => {
  const { events, meta } = await auditList(req.user, req.validatedQuery);
  return sendSuccess(res, {
    message: "Administrative history",
    data: { events },
    meta,
  });
});
router.get(
  "/export",
  admins,
  createRateLimiter({
    windowMs: 60000,
    max: 10,
    message: "Please wait before exporting again.",
  }),
  validate(query, "query"),
  async (req, res) => {
    const report = await analytics(req.user, req.validatedQuery);
    const csv = operationalCsv(report);
    await auditExport(req.user, report.clinics);
    return res
      .attachment("clinicflow-" + report.from + "-" + report.to + ".csv")
      .type("text/csv")
      .send(csv);
  },
);
export default router;
