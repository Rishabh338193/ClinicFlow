import { clinicalRecord } from "../services/clinical.service.js";
import { sendSuccess } from "../utils/apiResponse.js";
import { clinicalParams } from "../validation/clinical.validation.js";
export async function records(req, res) {
  const { appointmentId } = clinicalParams.parse(req.params);
  const data = await clinicalRecord(
    req.user,
    appointmentId,
    req.method === "PUT" ? req.body : undefined,
  );
  res.set("Cache-Control", "private, no-store");
  return sendSuccess(res, { message: "Clinical records", data });
}
