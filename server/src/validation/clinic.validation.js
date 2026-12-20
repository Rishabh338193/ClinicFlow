import {passwordRules} from "./auth.validation.js";
import { z } from "zod";

const timezoneSchema = z
  .string()
  .trim()
  .refine((tz) => {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Invalid IANA timezone");

export const createClinicSchema = z.object({
  name: z.string().trim().min(2, "Clinic name must be at least 2 characters").max(150),
  address: z.string().trim().min(5, "Clinic address must be at least 5 characters").max(300),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9\s-]{7,20}$/, "Please provide a valid phone number")
    .optional(),
  email: z.string().trim().email("Please provide a valid email").optional(),
  timezone: timezoneSchema.default("Asia/Kolkata"),
});

export const updateClinicSchema = z
  .object({
    name: z.string().trim().min(2).max(150).optional(),
    address: z.string().trim().min(5).max(300).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9\s-]{7,20}$/, "Please provide a valid phone number")
      .nullable()
      .optional(),
    email: z.string().trim().email().nullable().optional(),
    timezone: timezoneSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

export const clinicStatusSchema = z.object({
  isActive: z.boolean(),
});

export const clinicStaffSchema = z.object({
  userId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(100).optional(),
  email: z
    .string()
    .trim()
    .email()
    .transform((v) => v.toLowerCase())
    .optional(),
  password: passwordRules.optional(),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9\s-]{7,20}$/)
    .optional(),
  role: z.enum(["RECEPTIONIST", "CLINIC_ADMIN"]),
});

export const clinicQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  isActive: z.enum(["true", "false"]).optional(),
  sortBy: z.enum(["name", "createdAt"]).optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});
