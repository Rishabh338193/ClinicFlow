import asyncHandler from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/apiResponse.js";
import {
  createDoctor,
  getDoctorAvailableSlots,
  getDoctorById,
  getOwnDoctor,
  listDoctors,
  setDoctorAvailability,
  updateDoctor,
} from "../services/doctor.service.js";

export const create = asyncHandler(async (req, res) => {
  const doctor = await createDoctor(req.user, req.body);
  return sendSuccess(res, {
    statusCode: 201,
    message: "Doctor profile created successfully",
    data: { doctor },
  });
});

export const list = asyncHandler(async (req, res) => {
  const { doctors, meta } = await listDoctors(req.user, req.validatedQuery ?? req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Doctors retrieved successfully",
    data: { doctors },
    meta,
  });
});

export const getById = asyncHandler(async (req, res) => {
  const doctor = await getDoctorById(req.user, req.params.doctorId);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Doctor retrieved successfully",
    data: { doctor },
  });
});

export const update = asyncHandler(async (req, res) => {
  const doctor = await updateDoctor(req.user, req.params.doctorId, req.body);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Doctor updated successfully",
    data: { doctor },
  });
});

export const updateAvailability = asyncHandler(async (req, res) => {
  const doctor = await setDoctorAvailability(
    req.user,
    req.params.doctorId,
    req.body.availabilities
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: "Doctor availability updated successfully",
    data: { doctor },
  });
});

export const getSlots = asyncHandler(async (req, res) => {
  const query = req.validatedQuery ?? req.query;
  const result = await getDoctorAvailableSlots(req.user, req.params.doctorId, query.date);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Available slots retrieved successfully",
    data: result,
  });
});

export const getMine = asyncHandler(async (req, res) => {
  const doctor = await getOwnDoctor(req.user.id);
  return sendSuccess(res, { message: "Your doctor profile", data: { doctor } });
});
