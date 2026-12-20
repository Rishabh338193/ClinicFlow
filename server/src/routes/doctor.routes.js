import identifier from "../middleware/identifier.js";
import { Router } from "express";
import {
  create,
  getById,
  getMine,
  getSlots,
  list,
  update,
  updateAvailability,
} from "../controllers/doctor.controller.js";
import { authenticate, authorize } from "../middleware/auth.js";
import validate from "../middleware/validate.js";
import {
  createDoctorSchema,
  doctorQuerySchema,
  doctorSlotsQuerySchema,
  setDoctorAvailabilitySchema,
  updateDoctorSchema,
} from "../validation/doctor.validation.js";

const router = Router();

router.use(authenticate);
router.param("doctorId",identifier);

router.post("/", authorize("SUPER_ADMIN", "CLINIC_ADMIN"), validate(createDoctorSchema), create);
router.get("/", validate(doctorQuerySchema, "query"), list);
router.get("/me", authorize("DOCTOR"), getMine);
router.get("/:doctorId", getById);
router.patch(
  "/:doctorId",
  authorize("SUPER_ADMIN", "CLINIC_ADMIN", "DOCTOR"),
  validate(updateDoctorSchema),
  update
);
router.put(
  "/:doctorId/availability",
  authorize("SUPER_ADMIN", "CLINIC_ADMIN", "DOCTOR"),
  validate(setDoctorAvailabilitySchema),
  updateAvailability
);
router.get("/:doctorId/slots", validate(doctorSlotsQuerySchema, "query"), getSlots);

export default router;
