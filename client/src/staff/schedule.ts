import type { Visit } from "../patient/data";
export type StaffRole =
  "DOCTOR" | "RECEPTIONIST" | "CLINIC_ADMIN" | "SUPER_ADMIN";
export type Appointment = Visit & {
  patient: { name: string; phone: string | null };
  reason: string | null;
};
export const labels = {
  PENDING: "Pending",
  BOOKED: "Booked",
  CONFIRMED: "Confirmed",
  CHECKED_IN: "Checked in",
  IN_PROGRESS: "In consultation",
  COMPLETED: "Completed",
  NO_SHOW: "No show",
  CANCELLED: "Cancelled",
} satisfies Record<Visit["status"], string>;
export const actions = {
  "check-in": "Check in",
  start: "Start consultation",
  complete: "Complete consultation",
  "no-show": "Mark no-show",
};
export type Step = keyof typeof actions;
export function allowed(role: StaffRole, status: Visit["status"]): Step[] {
  if (role === "SUPER_ADMIN") return [];
  switch (status) {
    case "PENDING":
    case "BOOKED":
    case "CONFIRMED":
      return role !== "DOCTOR" ? ["check-in", "no-show"] : ["no-show"];
    case "CHECKED_IN":
      return role !== "RECEPTIONIST" ? ["start", "no-show"] : ["no-show"];
    case "IN_PROGRESS":
      return role !== "RECEPTIONIST" ? ["complete"] : [];
    default:
      return [];
  }
}
