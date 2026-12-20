import { expect, it } from "vitest";
import { active, editable, dateInZone, type Visit } from "./data";
const now = Date.parse("2026-12-19T19:00:00Z");
function visit(status: Visit["status"], minutes = 15) {
  return {
    status,
    endsAt: new Date(now + minutes * 60000).toISOString(),
  } as Visit;
}
it("uses the clinic day across UTC midnight boundaries", () => {
  expect(dateInZone("Asia/Kolkata", new Date(now))).toBe("2026-12-20");
  expect(dateInZone("America/New_York", new Date(now))).toBe("2026-12-19");
});
it("keeps checked-in and ongoing visits visible without patient edit actions", () => {
  for (const status of ["CHECKED_IN", "IN_PROGRESS"] as const) {
    const v = visit(status, -15);
    expect(active(v, now)).toBe(true);
    expect(editable(v)).toBe(false);
  }
});
it("puts terminal visits in history regardless of scheduled time", () => {
  for (const status of ["CANCELLED", "COMPLETED", "NO_SHOW"] as const) {
    expect(active(visit(status), now)).toBe(false);
    expect(editable(visit(status))).toBe(false);
  }
});
it("distinguishes future bookings from elapsed visits", () => {
  for (const status of ["PENDING", "BOOKED", "CONFIRMED"] as const) {
    expect(active(visit(status), now)).toBe(true);
    expect(editable(visit(status))).toBe(true);
    expect(active(visit(status, 0), now)).toBe(false);
  }
});

it("loads all visit pages and the profile through the authenticated API", async () => {
  const { vi } = await import("vitest");
  const { visits, profileQuery } = await import("./data");
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        data: { appointments: [{ id: 1 }] },
        meta: { hasNextPage: true },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        data: { appointments: [{ id: 2 }] },
        meta: { hasNextPage: false },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        data: { patient: { name: "Synthetic" } },
      }),
    );
  vi.stubGlobal("document", { cookie: "" });
  vi.stubGlobal("fetch", fetcher);
  try {
    expect(await visits()).toEqual([{ id: 1 }, { id: 2 }]);
    expect(fetcher.mock.calls[1][0]).toMatch(/page=2$/);
    expect((await profileQuery.queryFn()).name).toBe("Synthetic");
  } finally {
    vi.unstubAllGlobals();
  }
});
it("formats local times and distinguishes authorization, conflicts and lost connections", async () => {
  const { message, when } = await import("./data");
  const { ApiError } = await import("../api");
  expect(
    when({
      scheduledAt: "2030-05-01T20:00Z",
      clinic: { timezone: "Asia/Kolkata" },
    } as Visit),
  ).toMatch(/2 May/);
  expect(message(new ApiError(409, "APPOINTMENT_CONFLICT", ""))).toContain(
    "slot",
  );
  expect(message(new ApiError(403, "FORBIDDEN", ""))).toContain("access");
  expect(message(new Error())).toContain("Connection");
});
