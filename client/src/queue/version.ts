import type { Snapshot } from "./useQueue";

// Different days and removed scopes are authoritative. Ignore stale versions only within one queue.
export function mergeSnapshot(previous: unknown, incoming: unknown): Snapshot {
  const old = previous as Snapshot | undefined;
  const data = incoming as Snapshot;
  if (!old) return data;
  return {
    ...data,
    queues: data.queues.map(
      (q) =>
        old.queues.find(
          (o) =>
            o.doctorId === q.doctorId &&
            o.date === q.date &&
            o.version > q.version,
        ) ?? q,
    ),
  };
}
