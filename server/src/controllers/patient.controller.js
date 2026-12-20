import asyncHandler from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/apiResponse.js";
import {
  getMyPatientProfile,
  getPatientById,
  listClinicPatients,
  updateMyPatientProfile,
} from "../services/patient.service.js";
import { listAppointments } from "../services/appointment.service.js";

export const getMe = asyncHandler(async (req, res) => {
  const patient = await getMyPatientProfile(req.user.id);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Patient profile retrieved successfully",
    data: { patient },
  });
});

export const updateMe = asyncHandler(async (req, res) => {
  const patient = await updateMyPatientProfile(req.user.id, req.body);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Patient profile updated successfully",
    data: { patient },
  });
});

export const getMyAppointments = asyncHandler(async (req, res) => {
  const { appointments, meta } = await listAppointments(
    req.user,
    req.validatedQuery ?? req.query
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: "Patient appointment history retrieved successfully",
    data: { appointments },
    meta,
  });
});

export const list = asyncHandler(async (req, res) => {
  const { patients, meta } = await listClinicPatients(
    req.user,
    req.validatedQuery ?? req.query
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: "Patients retrieved successfully",
    data: { patients },
    meta,
  });
});

export const getById = asyncHandler(async (req, res) => {
  const patient = await getPatientById(req.user, req.params.patientId);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Patient record retrieved successfully",
    data: { patient },
  });
});
