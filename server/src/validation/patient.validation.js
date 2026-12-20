import { z } from "zod";

export const updatePatientProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9\s-]{7,20}$/, "Please provide a valid phone number")
      .nullable()
      .optional(),
    dateOfBirth: z
      .string()
      .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid dateOfBirth")
      .nullable()
      .optional(),
    gender: z.enum(["MALE", "FEMALE", "OTHER", "PREFER_NOT_TO_SAY"]).nullable().optional(),
    bloodGroup: z
      .enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"])
      .nullable()
      .optional(),
    allergies: z.string().trim().max(500).nullable().optional(),
    emergencyContactName: z.string().trim().max(100).nullable().optional(),
    emergencyContactPhone: z
      .string()
      .trim()
      .regex(/^\+?[0-9\s-]{7,20}$/, "Please provide a valid emergency contact phone")
      .nullable()
      .optional(),
    address: z.string().trim().max(300).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

export const clinicPatientsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  clinicId: z.string().uuid().optional(),
});
