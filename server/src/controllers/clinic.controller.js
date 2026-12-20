import asyncHandler from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/apiResponse.js";
import {
  assignClinicStaff,
  setMembershipStatus,
  createClinic,
  getClinicById,
  listClinics,
  listClinicStaff,
  setClinicStatus,
  updateClinic,
} from "../services/clinic.service.js";

export const create = asyncHandler(async (req, res) => {
  const clinic = await createClinic(req.user, req.body);
  return sendSuccess(res, {
    statusCode: 201,
    message: "Clinic created successfully",
    data: { clinic },
  });
});

export const list = asyncHandler(async (req, res) => {
  const { clinics, meta } = await listClinics(req.user, req.validatedQuery ?? req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Clinics retrieved successfully",
    data: { clinics },
    meta,
  });
});

export const getById = asyncHandler(async (req, res) => {
  const clinic = await getClinicById(req.user, req.params.clinicId);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Clinic retrieved successfully",
    data: { clinic },
  });
});

export const update = asyncHandler(async (req, res) => {
  const clinic = await updateClinic(req.user, req.params.clinicId, req.body);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Clinic updated successfully",
    data: { clinic },
  });
});

export const updateStatus = asyncHandler(async (req, res) => {
  const clinic = await setClinicStatus(req.user, req.params.clinicId, req.body.isActive);
  return sendSuccess(res, {
    statusCode: 200,
    message: `Clinic ${req.body.isActive ? "activated" : "deactivated"} successfully`,
    data: { clinic },
  });
});

export const addStaff = asyncHandler(async (req, res) => {
  const membership = await assignClinicStaff(req.user, req.params.clinicId, req.body);
  return sendSuccess(res, {
    statusCode: 201,
    message: "Staff member assigned to clinic successfully",
    data: { membership },
  });
});

export const getStaff = asyncHandler(async (req, res) => {
  const staff = await listClinicStaff(req.user, req.params.clinicId);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Clinic staff retrieved successfully",
    data: { staff },
  });
});

export const updateStaffStatus = asyncHandler(async (req, res) => {
  await setMembershipStatus(req.user, req.params.clinicId, req.params.membershipId, req.body.isActive);
  return sendSuccess(res, { message: "Membership updated" });
});
