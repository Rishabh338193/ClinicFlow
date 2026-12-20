import identifier from "../middleware/identifier.js";
import { Router } from "express";
import {
  addStaff,
  updateStaffStatus,
  create,
  getById,
  getStaff,
  list,
  update,
  updateStatus,
} from "../controllers/clinic.controller.js";
import { authenticate, authorize } from "../middleware/auth.js";
import validate from "../middleware/validate.js";
import {
  clinicQuerySchema,
  clinicStaffSchema,
  clinicStatusSchema,
  createClinicSchema,
  updateClinicSchema,
} from "../validation/clinic.validation.js";

const router = Router();

router.use(authenticate);
router.param("clinicId",identifier);
router.param("membershipId",identifier);

router.post("/", authorize("SUPER_ADMIN"), validate(createClinicSchema), create);
router.get("/", validate(clinicQuerySchema, "query"), list);
router.get("/:clinicId", getById);
router.patch("/:clinicId", authorize("SUPER_ADMIN", "CLINIC_ADMIN"), validate(updateClinicSchema), update);
router.patch(
  "/:clinicId/status",
  authorize("SUPER_ADMIN"),
  validate(clinicStatusSchema),
  updateStatus
);
router.post(
  "/:clinicId/staff",
  authorize("SUPER_ADMIN", "CLINIC_ADMIN"),
  validate(clinicStaffSchema),
  addStaff
);
router.patch(
  "/:clinicId/staff/:membershipId/status",
  authorize("SUPER_ADMIN", "CLINIC_ADMIN"),
  validate(clinicStatusSchema),
  updateStaffStatus
);
router.get("/:clinicId/staff", authorize("SUPER_ADMIN", "CLINIC_ADMIN", "RECEPTIONIST"), getStaff);

export default router;
