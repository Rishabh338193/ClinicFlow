import { it, expect } from "vitest";
import { mergeSnapshot } from "./version";
const previous = {
  queues: [
    { doctorId: "a", date: "2026-01-01", version: 12 },
    { doctorId: "b", date: "2026-01-01", version: 2 },
  ],
};
it("ignores stale snapshots and discards revoked queues", () => {
  const stale = {
    queues: [{ doctorId: "a", date: "2026-01-01", version: 10 }],
  };
  expect(mergeSnapshot(previous, stale).queues).toEqual([previous.queues[0]]);
});
it("accepts a fresh clinic day", () => {
  const tomorrow = {
    queues: [{ doctorId: "a", date: "2026-01-02", version: 12 }],
  };
  expect(mergeSnapshot(previous, tomorrow)).toEqual(tomorrow);
});
