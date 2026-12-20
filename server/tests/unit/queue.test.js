import { it, expect } from "vitest";
import { estimate } from "../../src/utils/queue-eta.js";
import { getClinicDayBoundsUtc } from "../../src/utils/timezone.js";
const now = Date.parse("2026-12-19T08:00:00Z");
const ago = (n) => new Date(now - n * 60000);
const waiting = { id: "waiting", status: "CHECKED_IN", tokenNumber: 3 };
const current = {
  id: "first",
  status: "IN_PROGRESS",
  startedAt: ago(6),
  checkedInAt: ago(11),
  tokenNumber: 1,
};
it("subtracts current progress, skips no-shows and averages actual waits", () => {
  const { positions, summary } = estimate(
    [current, { status: "NO_SHOW" }, waiting],
    [],
    15,
    now,
  );
  expect(positions.get("waiting")).toEqual({
    position: 1,
    ahead: 1,
    etaMinutes: 9,
  });
  expect(summary.averageWait).toBe(5);
  expect(summary.waiting).toBe(1);
});
it("uses three reliable samples, flags overruns and never predicts a negative wait", () => {
  const recent = [3, 4, 5].map((n) => ({
    startedAt: ago(n),
    completedAt: ago(0),
  }));
  const { positions, summary } = estimate([current, waiting], recent, 20, now);
  expect(summary.averageMinutes).toBe(4);
  expect(summary.delayed).toBe(true);
  expect(positions.get("waiting").etaMinutes).toBe(1);
  expect(
    estimate([waiting], recent.slice(1), 20, now).summary.averageMinutes,
  ).toBe(20);
});
it("rolls at the next local midnight on both daylight saving transitions", () => {
  for (const [date, hours] of [
    ["2026-03-08", 23],
    ["2026-11-01", 25],
  ]) {
    const { dayStartUtc, dayEndUtc } = getClinicDayBoundsUtc(
      date,
      "America/New_York",
    );
    expect((dayEndUtc - dayStartUtc) / 3600000).toBe(hours);
  }
});
