import AppError from "./AppError.js";
export function csvCell(value) {
  let s = String(value ?? "");
  if (/^[\s\uFEFF]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function operationalCsv(report) {
  const fields = [
    "total",
    "completed",
    "pending",
    "cancelled",
    "noShow",
    "booked",
    "confirmed",
    "checkedIn",
    "inProgress",
    "cancellationRate",
    "noShowRate",
    "averageWait",
    "medianWait",
    "averageDuration",
    "waitSamples",
    "durationSamples",
  ];
  const rows = [["from", "to", "group", "label", "id", "clinicId", ...fields]];
  for (const [group, items] of [
    ["summary", [report.summary]],
    [report.interval, report.trend],
    ["clinic", report.clinics],
    ["doctor", report.doctors],
    ["hour", report.hours],
  ]) {
    if (rows.length + items.length > 5001)
      throw new AppError("Limit the report to 5,000 rows", 413, "EXPORT_LIMIT");
    for (const item of items)
      rows.push([
        report.from,
        report.to,
        group,
        item.label,
        item.id,
        item.clinicId,
        ...fields.map((f) => item[f]),
      ]);
  }
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
