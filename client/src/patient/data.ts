import { api, ApiError } from "../api";

export type Clinic = {
  id: string;
  name: string;
  address: string;
  timezone: string;
  phone?: string | null;
};
export type Doctor = {
  id: string;
  user: { name: string };
  specialization: string;
  consultationFee: string;
  consultationDurationMinutes: number;
  clinic: Clinic;
  bio: string | null;
  isAvailable: boolean;
  availabilities: { dayOfWeek: number; startTime: string; endTime: string }[];
};
export type Visit = {
  id: string;
  doctor: Pick<Doctor, "id" | "user" | "specialization">;
  clinic: Clinic;
  scheduledAt: string;
  endsAt: string;
  status:
    | "PENDING"
    | "BOOKED"
    | "CONFIRMED"
    | "CHECKED_IN"
    | "IN_PROGRESS"
    | "COMPLETED"
    | "NO_SHOW"
    | "CANCELLED";
  tokenNumber: number | null;
};
export type Slot = {
  available: boolean;
  start: { utc: string; localTime: string };
  end: { localTime: string };
};
export type Meta = {
  page: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
};
export type Patient = {
  name: string;
  phone: string | null;
  email: string;
  patientProfile: Record<string, string | null> | null;
};
export const profileQuery = {
  queryKey: ["profile"],
  queryFn: async () =>
    (await api<{ patient: Patient }>("/patients/me")).patient,
};

export async function visits() {
  const rows: Visit[] = [];
  for (let page = 1; ; page++) {
    const result = await api<{ appointments: Visit[]; meta: Meta }>(
      `/patients/me/appointments?sortBy=scheduledAt&sortOrder=asc&limit=100&page=${page}`,
    );
    rows.push(...result.appointments);
    if (!result.meta.hasNextPage) return rows;
  }
}
export function editable(v: Visit) {
  return ["PENDING", "BOOKED", "CONFIRMED"].includes(v.status);
}
export function active(v: Visit, now: number) {
  return (
    v.status === "CHECKED_IN" ||
    v.status === "IN_PROGRESS" ||
    (editable(v) && Date.parse(v.endsAt) > now)
  );
}
export function dateInZone(timeZone: string, now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function when(v: Visit) {
  return new Date(v.scheduledAt).toLocaleString("en-IN", {
    timeZone: v.clinic.timezone,
    dateStyle: "medium",
    timeStyle: "short",
  });
}
export function message(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 409 && error.code === "APPOINTMENT_CONFLICT")
      return "That slot was just taken. Choose another available time.";
    if (error.status === 403 && error.code === "FORBIDDEN")
      return "You do not have access to this action. Check your account or contact reception.";
    return error.message;
  }
  return "Connection interrupted. Check your network and refresh before trying again.";
}
