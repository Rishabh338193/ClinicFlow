import { z } from "zod";

const isoDateTimeSchema = z
  .string()
  .datetime({ offset: true, message: "scheduledAt must be an ISO-8601 datetime with timezone (e.g., Z or +05:30)" });

export const bookAppointmentSchema = z.object({
  doctorId: z.string().uuid("doctorId must be a valid UUID"),
  patientId: z.string().uuid("patientId must be a valid UUID").optional(),
  scheduledAt: isoDateTimeSchema,
  reason: z.string().trim().max(500).optional(),
});

export const rescheduleAppointmentSchema = z.object({
  scheduledAt: isoDateTimeSchema,
  reason: z.string().trim().max(500).optional(),
});

export const cancelAppointmentSchema = z
  .object({
    cancellationReason: z.string().trim().max(500).optional(),
  })
  .default({});

export const completeConsultationSchema = z
  .object({
    notes: z.string().trim().max(2000).optional(),
  })
  .default({});

export const appointmentQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  status: z
    .enum([
      "PENDING",
      "BOOKED",
      "CONFIRMED",
      "CHECKED_IN",
      "IN_PROGRESS",
      "COMPLETED",
      "CANCELLED",
      "NO_SHOW",
    ])
    .optional(),
  doctorId: z.string().uuid().optional(),
  clinicId: z.string().uuid().optional(),
  patientId: z.string().uuid().optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
    .optional(),
  from: isoDateTimeSchema.optional(),
  to: isoDateTimeSchema.optional(),
  search: z.string().trim().max(100).optional(),
  sortBy: z.enum(["scheduledAt", "createdAt", "status"]).optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});
