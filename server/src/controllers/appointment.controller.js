import asyncHandler from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/apiResponse.js";
import {
  bookAppointment,
  cancelAppointment,
  checkInAppointment,
  completeConsultation,
  getAppointmentById,
  listAppointments,
  markNoShow,
  rescheduleAppointment,
  startConsultation,
} from "../services/appointment.service.js";

export const book = asyncHandler(async (req, res) => {
  const appointment = await bookAppointment(req.user, req.body);
  return sendSuccess(res, {
    statusCode: 201,
    message: "Appointment booked successfully",
    data: { appointment },
  });
});

export const list = asyncHandler(async (req, res) => {
  const { appointments, meta } = await listAppointments(
    req.user,
    req.validatedQuery ?? req.query
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: "Appointments retrieved successfully",
    data: { appointments },
    meta,
  });
});

export const getById = asyncHandler(async (req, res) => {
  const appointment = await getAppointmentById(req.user, req.params.appointmentId);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Appointment retrieved successfully",
    data: { appointment },
  });
});

export const reschedule = asyncHandler(async (req, res) => {
  const appointment = await rescheduleAppointment(req.user, req.params.appointmentId, req.body);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Appointment rescheduled successfully",
    data: { appointment },
  });
});

export const cancel = asyncHandler(async (req, res) => {
  const appointment = await cancelAppointment(
    req.user,
    req.params.appointmentId,
    req.body?.cancellationReason
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: "Appointment cancelled successfully",
    data: { appointment },
  });
});

export const checkIn = asyncHandler(async (req, res) => {
  const appointment = await checkInAppointment(req.user, req.params.appointmentId);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Patient checked in successfully",
    data: { appointment },
  });
});

export const start = asyncHandler(async (req, res) => {
  const appointment = await startConsultation(req.user, req.params.appointmentId);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Consultation started",
    data: { appointment },
  });
});

export const complete = asyncHandler(async (req, res) => {
  const appointment = await completeConsultation(
    req.user,
    req.params.appointmentId,
    req.body?.notes
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: "Consultation completed",
    data: { appointment },
  });
});

export const noShow = asyncHandler(async (req, res) => {
  const appointment = await markNoShow(req.user, req.params.appointmentId);
  return sendSuccess(res, {
    statusCode: 200,
    message: "Appointment marked as NO_SHOW",
    data: { appointment },
  });
});
