const minutes = (a, b) => (Date.parse(a) - Date.parse(b)) / 60000;
export function estimate(rows, recent, defaultMinutes, now = Date.now()) {
  const durations = recent
    .map((v) => minutes(v.completedAt, v.startedAt))
    .filter((n) => n >= 1 && n <= 180);
  const average =
    durations.length >= 3
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : defaultMinutes;
  const active = rows.filter((v) =>
    ["IN_PROGRESS", "CHECKED_IN"].includes(v.status),
  );
  const current = active.find((v) => v.status === "IN_PROGRESS" || v.calledAt);
  const waits = rows
    .filter((v) => v.startedAt && v.checkedInAt)
    .map((v) => minutes(v.startedAt, v.checkedInAt))
    .filter((n) => n >= 0);
  let delay = 0,
    delayed = false;
  const positions = new Map();
  for (const [index, row] of active.entries()) {
    const serving = row === current;
    positions.set(row.id, {
      position: serving ? 0 : index + (current ? 0 : 1),
      ahead: index,
      etaMinutes: Math.ceil(delay),
    });
    const elapsed = row.startedAt
      ? Math.max(0, (now - Date.parse(row.startedAt)) / 60000)
      : 0;
    if (elapsed >= average) delayed = true;
    delay += Math.max(1, average - elapsed);
  }
  return {
    positions,
    summary: {
      currentToken: current?.tokenNumber ?? null,
      currentStatus: current?.status ?? null,
      waiting: active.length - (current ? 1 : 0),
      averageMinutes: average,
      sampleSize: durations.length >= 3 ? durations.length : 0,
      delayed,
      visitsStarted: waits.length,
      averageWait: waits.length
        ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length)
        : null,
    },
  };
}
