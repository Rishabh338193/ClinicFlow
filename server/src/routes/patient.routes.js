import identifier from "../middleware/identifier.js";
import { Router } from "express";
import {
  getById,
  getMe,
  getMyAppointments,
  list,
  updateMe,
} from "../controllers/patient.controller.js";
import { authenticate, authorize } from "../middleware/auth.js";
import validate from "../middleware/validate.js";
import { appointmentQuerySchema } from "../validation/appointment.validation.js";
import {
  clinicPatientsQuerySchema,
  updatePatientProfileSchema,
} from "../validation/patient.validation.js";

const router = Router();

router.use(authenticate);
router.param("patientId",identifier);

router.get("/me", authorize("PATIENT"), getMe);
router.patch("/me", authorize("PATIENT"), validate(updatePatientProfileSchema), updateMe);
router.get("/me/appointments", authorize("PATIENT"), validate(appointmentQuerySchema, "query"), getMyAppointments);

router.get(
  "/",
  authorize("SUPER_ADMIN", "CLINIC_ADMIN", "RECEPTIONIST", "DOCTOR"),
  validate(clinicPatientsQuerySchema, "query"),
  list
);
router.get("/:patientId", getById);

export default router;
