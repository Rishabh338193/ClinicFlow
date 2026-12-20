import { expect, it } from "vitest";
import { allowed } from "./schedule";
it("limits check-in to reception and consultations to doctors", () => {
  for (const status of ["BOOKED", "PENDING", "CONFIRMED"] as const) {
    expect(allowed("RECEPTIONIST", status)).toEqual(["check-in", "no-show"]);
    expect(allowed("DOCTOR", status)).toEqual(["no-show"]);
  }
  expect(allowed("RECEPTIONIST", "CHECKED_IN")).toEqual(["no-show"]);
  expect(allowed("DOCTOR", "CHECKED_IN")).toEqual(["start", "no-show"]);
  expect(allowed("RECEPTIONIST", "IN_PROGRESS")).toEqual([]);
  expect(allowed("DOCTOR", "IN_PROGRESS")).toEqual(["complete"]);
});
it("offers no transitions from terminal states", () => {
  for (const status of ["CANCELLED", "COMPLETED", "NO_SHOW"] as const) {
    expect(allowed("DOCTOR", status)).toEqual([]);
    expect(allowed("RECEPTIONIST", status)).toEqual([]);
  }
});
