import identifier from "../middleware/identifier.js";
import { Router } from "express";
import {
  book,
  cancel,
  checkIn,
  complete,
  getById,
  list,
  noShow,
  reschedule,
  start,
} from "../controllers/appointment.controller.js";
import { authenticate, authorize } from "../middleware/auth.js";
import validate from "../middleware/validate.js";
import {
  appointmentQuerySchema,
  bookAppointmentSchema,
  cancelAppointmentSchema,
  completeConsultationSchema,
  rescheduleAppointmentSchema,
} from "../validation/appointment.validation.js";

const router = Router();

router.use(authenticate);
router.param("appointmentId",identifier);

router.post(
  "/",
  authorize("PATIENT", "RECEPTIONIST", "CLINIC_ADMIN", "SUPER_ADMIN"),
  validate(bookAppointmentSchema),
  book
);
router.get("/", validate(appointmentQuerySchema, "query"), list);
router.get("/:appointmentId", getById);

router.patch(
  "/:appointmentId/reschedule",
  authorize("PATIENT", "RECEPTIONIST", "CLINIC_ADMIN", "SUPER_ADMIN"),
  validate(rescheduleAppointmentSchema),
  reschedule
);
router.post(
  "/:appointmentId/cancel",
  authorize("PATIENT", "RECEPTIONIST", "CLINIC_ADMIN", "SUPER_ADMIN"),
  validate(cancelAppointmentSchema),
  cancel
);
router.post(
  "/:appointmentId/check-in",
  authorize("RECEPTIONIST", "CLINIC_ADMIN", "SUPER_ADMIN"),
  checkIn
);
router.post(
  "/:appointmentId/start",
  authorize("DOCTOR", "CLINIC_ADMIN", "SUPER_ADMIN"),
  start
);
router.post(
  "/:appointmentId/complete",
  authorize("DOCTOR", "CLINIC_ADMIN", "SUPER_ADMIN"),
  validate(completeConsultationSchema),
  complete
);
router.post(
  "/:appointmentId/no-show",
  authorize("RECEPTIONIST", "DOCTOR", "CLINIC_ADMIN", "SUPER_ADMIN"),
  noShow
);

export default router;
