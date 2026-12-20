import {passwordRules} from "./auth.validation.js";
import { z } from "zod";
import { timeToMinutes } from "../utils/timezone.js";

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const createDoctorSchema = z.object({
  clinicId: z.string().uuid().optional(),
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
  specialization: z.string().trim().min(2, "Specialization is required").max(100),
  consultationFee: z.coerce.number().min(0).max(100000).default(0),
  consultationDurationMinutes: z.coerce.number().int().min(5).max(120).default(15),
  bio: z.string().trim().max(500).optional(),
});

export const updateDoctorSchema = z
  .object({
    specialization: z.string().trim().min(2).max(100).optional(),
    consultationFee: z.coerce.number().min(0).max(100000).optional(),
    consultationDurationMinutes: z.coerce.number().int().min(5).max(120).optional(),
    bio: z.string().trim().max(500).nullable().optional(),
    isAvailable: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

const availabilityWindowSchema = z
  .object({
    dayOfWeek: z.coerce.number().int().min(0).max(6),
    startTime: z.string().regex(timeRegex, "startTime must be HH:mm (24h)"),
    endTime: z.string().regex(timeRegex, "endTime must be HH:mm (24h)"),
    slotDurationMinutes: z.coerce.number().int().min(5).max(120).optional(),
    isActive: z.boolean().default(true),
  })
  .refine((w) => timeToMinutes(w.startTime) < timeToMinutes(w.endTime), {
    message: "startTime must be earlier than endTime",
  });

export const setDoctorAvailabilitySchema = z.object({
  availabilities: z
    .array(availabilityWindowSchema)
    .max(35, "Too many availability windows")
    .refine((windows) => {
      const byDay = new Map();
      for (const w of windows) {
        if (!w.isActive) continue;
        const list = byDay.get(w.dayOfWeek) || [];
        const s = timeToMinutes(w.startTime);
        const e = timeToMinutes(w.endTime);
        for (const prev of list) {
          if (s < prev.e && e > prev.s) {
            return false;
          }
        }
        list.push({ s, e });
        byDay.set(w.dayOfWeek, list);
      }
      return true;
    }, "Availability windows on the same day cannot overlap"),
});

export const doctorSlotsQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be in YYYY-MM-DD format"),
});

export const doctorQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  clinicId: z.string().uuid().optional(),
  specialization: z.string().trim().max(100).optional(),
  isAvailable: z.enum(["true", "false"]).optional(),
  isActive: z.enum(["true", "false"]).optional(),
  sortBy: z.enum(["consultationFee", "specialization", "createdAt"]).optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});
