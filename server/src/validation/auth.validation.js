import { z } from "zod";

export const passwordRules = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(72, "Password cannot exceed 72 characters")
  .refine(v=>Buffer.byteLength(v)<=72,"Password cannot exceed 72 UTF-8 bytes")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one number");

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name cannot exceed 100 characters"),
  email: z
    .string()
    .trim()
    .email("Please provide a valid email address")
    .max(255, "Email cannot exceed 255 characters")
    .transform((val) => val.toLowerCase()),
  password: passwordRules,
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9\s-]{7,20}$/, "Please provide a valid phone number")
    .optional(),
});

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Please provide a valid email address")
    .transform((val) => val.toLowerCase()),
  password: z.string().min(1, "Password is required").refine(v=>Buffer.byteLength(v)<=72,"Password cannot exceed 72 UTF-8 bytes"),
});
