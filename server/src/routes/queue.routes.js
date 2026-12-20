import { Router } from "express";
import { z } from "zod";
import { authenticate, authorize } from "../middleware/auth.js";
import { sendSuccess } from "../utils/apiResponse.js";
import { snapshots } from "../services/queue.service.js";
import { callNext } from "../services/queue-write.js";
const router = Router();
router.use(authenticate, (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
router.get("/", async (req, res) => {
  const { doctorId } = z
    .strictObject({ doctorId: z.uuid().optional() })
    .parse(req.query);
  return sendSuccess(res, {
    message: "Current clinic day",
    data: await snapshots(req.user, doctorId),
  });
});
router.post("/:doctorId/call-next", authorize("DOCTOR"), async (req, res) => {
  const doctorId = z.uuid().parse(req.params.doctorId);
  const command = z
    .strictObject({
      version: z.number().int().nonnegative(),
      requestId: z.uuid(),
    })
    .parse(req.body);
  return sendSuccess(res, {
    message: "Patient called",
    data: await callNext(req.user, doctorId, command),
  });
});
export default router;
