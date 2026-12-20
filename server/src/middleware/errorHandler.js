import { ZodError } from "zod";
import env from "../config/env.js";
import AppError from "../utils/AppError.js";
import { sendError } from "../utils/apiResponse.js";

/**
 * Handles unmatched routes with a consistent 404 JSON response.
 * @type {import("express").RequestHandler}
 */
export function notFoundHandler(req, res, next) {
  next(new AppError("Route not found", 404, "NOT_FOUND"));
}

/**
 * Centralized Express error-handling middleware.
 * Normalizes validation, database, JWT, and operational errors without leaking secrets.
 * @type {import("express").ErrorRequestHandler}
 */
export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return sendError(res, {
      statusCode: err.statusCode,
      message: err.message,
      code: err.code,
      errors: err.details,
    });
  }

  if (err?.status === 413 || err?.status === 415) {
    return sendError(res,{statusCode:err.status,message:"Unsupported request size or encoding",code:"INVALID_BODY"});
  }
  if (err instanceof URIError && err.status === 400) {
    return sendError(res,{statusCode:400,message:"Invalid path",code:"INVALID_PATH"});
  }
  if (err instanceof ZodError) {
    const formatted = err.issues.map((issue) => ({
      field: issue.path.join(".") || "body",
      message: issue.message,
    }));
    return sendError(res, {
      statusCode: 400,
      message: "Validation failed",
      code: "VALIDATION_ERROR",
      errors: formatted,
    });
  }

  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return sendError(res, {
      statusCode: 400,
      message: "Malformed JSON payload",
      code: "INVALID_JSON",
    });
  }

  if (err?.name === "JsonWebTokenError" || err?.name === "TokenExpiredError" || err?.name === "NotBeforeError") {
    return sendError(res, {
      statusCode: 401,
      message: "Invalid or expired authentication token",
      code: "INVALID_TOKEN",
    });
  }

  // Prisma known request error codes
  if (err?.code === "P2002") {
    return sendError(res, {
      statusCode: 409,
      message: "A record with this unique value already exists",
      code: "CONFLICT",
    });
  }

  if (err?.code === "P2025") {
    return sendError(res, {
      statusCode: 404,
      message: "Requested resource was not found",
      code: "NOT_FOUND",
    });
  }

  // PostgreSQL exclusion constraint violation (double-booking)
  const rawErr = JSON.stringify({ code: err?.code, message: err?.message, meta: err?.meta });
  if (rawErr.includes("23P01") || rawErr.includes("Appointment_no_overlapping_active_slots")) {
    return sendError(res, {
      statusCode: 409,
      message: "This time slot overlaps with an existing appointment",
      code: "APPOINTMENT_CONFLICT",
    });
  }

  if (env.NODE_ENV !== "test") {
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        requestId: req.requestId || null,
        errorName: err?.name || "Error",
      })
    );
  }

  return sendError(res, {
    statusCode: 500,
    message: "An unexpected error occurred",
    code: "INTERNAL_ERROR",
  });
}
