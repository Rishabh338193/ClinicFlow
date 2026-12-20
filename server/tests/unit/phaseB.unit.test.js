import { describe, expect, it } from "vitest";
import AppError from "../../src/utils/AppError.js";
import {
  assertValidStatusTransition,
  isAppointmentConflictError,
} from "../../src/services/appointment.service.js";
import {
  formatAppointmentTime,
  getClinicDayBoundsUtc,
  localDateTimeToUtc,
  minutesToTime,
  timeToMinutes,
} from "../../src/utils/timezone.js";
import { parsePagination, buildPaginationMeta } from "../../src/utils/pagination.js";
import { setDoctorAvailabilitySchema } from "../../src/validation/doctor.validation.js";

describe("Phase B Unit Tests", () => {
  describe("Timezone & Slot helpers (UTC <-> Asia/Kolkata)", () => {
    it("converts Asia/Kolkata local date/time accurately to UTC and back", () => {
      // 10:00 IST == 04:30 UTC
      const utcDate = localDateTimeToUtc("2026-12-21", "10:00", "Asia/Kolkata");
      expect(utcDate.toISOString()).toBe("2026-12-21T04:30:00.000Z");

      const formatted = formatAppointmentTime(utcDate, "Asia/Kolkata");
      expect(formatted).toEqual({
        utc: "2026-12-21T04:30:00.000Z",
        timeZone: "Asia/Kolkata",
        localDate: "2026-12-21",
        localTime: "10:00",
      });
    });

    it("computes clinic day bounds in UTC for IST dates", () => {
      const bounds = getClinicDayBoundsUtc("2026-12-21", "Asia/Kolkata");
      expect(bounds.dayStartUtc.toISOString()).toBe("2026-12-20T18:30:00.000Z");
      expect(bounds.dayEndUtc.toISOString()).toBe("2026-12-21T18:30:00.000Z");
      expect(bounds.dayOfWeek).toBe(1); // Monday
    });

    it("converts HH:mm strings to minutes and back", () => {
      expect(timeToMinutes("09:45")).toBe(585);
      expect(minutesToTime(585)).toBe("09:45");
    });
  });

  describe("Appointment status transition state machine", () => {
    it("allows valid status transitions", () => {
      expect(() => assertValidStatusTransition("BOOKED", "CHECKED_IN")).not.toThrow();
      expect(() => assertValidStatusTransition("CHECKED_IN", "IN_PROGRESS")).not.toThrow();
      expect(() => assertValidStatusTransition("IN_PROGRESS", "COMPLETED")).not.toThrow();
      expect(() => assertValidStatusTransition("BOOKED", "CANCELLED")).not.toThrow();
      expect(() => assertValidStatusTransition("BOOKED", "NO_SHOW")).not.toThrow();
    });

    it("rejects invalid status transitions with AppError 400", () => {
      expect(() => assertValidStatusTransition("BOOKED", "COMPLETED")).toThrow(AppError);
      expect(() => assertValidStatusTransition("COMPLETED", "CANCELLED")).toThrow(AppError);
      expect(() => assertValidStatusTransition("CANCELLED", "CHECKED_IN")).toThrow(AppError);
      expect(() => assertValidStatusTransition("NO_SHOW", "IN_PROGRESS")).toThrow(AppError);
    });

    it("detects PostgreSQL exclusion constraint error codes", () => {
      expect(
        isAppointmentConflictError({
          code: "P2010",
          meta: { driverAdapterError: { cause: { code: "23P01" } } },
        })
      ).toBe(true);
      expect(
        isAppointmentConflictError({
          message: 'conflicting key value violates exclusion constraint "Appointment_no_overlapping_active_slots"',
        })
      ).toBe(true);
      expect(isAppointmentConflictError({ code: "P2025", message: "Not found" })).toBe(false);
    });
  });

  describe("Doctor availability schema & pagination", () => {
    it("rejects overlapping availability windows on the same day", () => {
      const result = setDoctorAvailabilitySchema.safeParse({
        availabilities: [
          { dayOfWeek: 1, startTime: "09:00", endTime: "12:00", isActive: true },
          { dayOfWeek: 1, startTime: "11:30", endTime: "14:00", isActive: true },
        ],
      });
      expect(result.success).toBe(false);
    });

    it("parses pagination and builds metadata safely", () => {
      const p = parsePagination(
        { page: "2", limit: "25", sortBy: "scheduledAt", sortOrder: "asc" },
        { allowedSortFields: ["scheduledAt", "createdAt"], defaultSortBy: "createdAt" }
      );
      expect(p).toEqual({
        page: 2,
        limit: 25,
        skip: 25,
        sortBy: "scheduledAt",
        sortOrder: "asc",
      });
      expect(buildPaginationMeta({ page: 2, limit: 25, total: 60 })).toEqual({
        page: 2,
        limit: 25,
        total: 60,
        totalPages: 3,
        hasNextPage: true,
        hasPrevPage: true,
      });
    });
  });
});
