import type { Role } from "./api";
export const areas = {
  PATIENT: [
    "patient",
    "Patient portal",
    "Your account is limited to your own profile and appointments.",
  ],
  DOCTOR: [
    "doctor",
    "Doctor portal",
    "Your clinic assignment determines which patients you can see. You can start and complete your assigned consultations.",
  ],
  RECEPTIONIST: [
    "reception",
    "Reception",
    "You can manage bookings and check-ins for your assigned clinics.",
  ],
  CLINIC_ADMIN: [
    "clinic",
    "Clinic administration",
    "You can manage staff, doctors and appointments in your assigned clinics.",
  ],
  SUPER_ADMIN: [
    "platform",
    "Platform administration",
    "You can provision clinics and manage staff across clinics.",
  ],
} satisfies Record<Role, [string, string, string]>;

export function canView(role: Role, area: string) {
  return areas[role][0] === area;
}
