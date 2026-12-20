import { Router } from "express";
import { authenticate, authorize } from "../middleware/auth.js";
import validate from "../middleware/validate.js";
import { records } from "../controllers/clinical.controller.js";
import { clinicalWrite } from "../validation/clinical.validation.js";
const router = Router();
router.use(authenticate);
router.get("/:appointmentId", authorize("DOCTOR", "PATIENT"), records);
router.put(
  "/:appointmentId",
  authorize("DOCTOR"),
  validate(clinicalWrite),
  records,
);
export default router;
