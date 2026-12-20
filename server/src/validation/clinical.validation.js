import { z } from "zod";
const text = (max) => z.string().trim().max(max).default("");
const required = (max) => z.string().trim().min(1).max(max);
const note = z.strictObject({
  chiefComplaint: required(500),
  symptoms: text(1500),
  observations: text(2000),
  diagnosis: text(1000),
  treatmentNotes: text(2000),
  followUp: text(1000),
});
const medicines = z
  .array(
    z.strictObject({
      name: required(120),
      dosage: required(100),
      frequency: required(100),
      duration: required(100),
      instructions: text(300),
    }),
  )
  .min(1)
  .max(20);
const base = { operationId: z.uuid(), version: z.number().int().nonnegative() };
export const clinicalParams = z.object({ appointmentId: z.uuid() });
export const clinicalWrite = z.union([
  z.strictObject({
    ...base,
    document: z.literal("note"),
    action: z.literal("save"),
    fields: note,
  }),
  z.strictObject({
    ...base,
    document: z.literal("prescription"),
    action: z.literal("save"),
    fields: z.strictObject({ medicines }),
  }),
  z.strictObject({
    ...base,
    document: z.enum(["note", "prescription"]),
    action: z.enum(["finalize", "revise"]),
  }),
]);
