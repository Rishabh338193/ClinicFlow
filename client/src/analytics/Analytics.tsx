import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Download, RefreshCw } from "lucide-react";
import { api, type Role } from "../api";
import { dateInZone, message } from "../patient/data";
import { Result } from "../patient/ui";
import Charts from "./Charts";
import Audit from "./Audit";

export type Scope = {
  clinics: { id: string; name: string; timezone: string }[];
  doctors: { id: string; name: string; clinicId: string }[];
};
type Metrics = {
  total: number;
  completed: number;
  pending: number;
  cancelled: number;
  noShow: number;
  booked: number;
  confirmed: number;
  checkedIn: number;
  inProgress: number;
  waitSamples: number;
  durationSamples: number;
  averageWait: number | null;
  medianWait: number | null;
  averageDuration: number | null;
  cancellationRate: number | null;
  noShowRate: number | null;
};
export type Point = Metrics & { label: string; id?: string };
export type Report = {
  from: string;
  to: string;
  interval: string;
  generatedAt: string;
  summary: Metrics & {
    clinics: number;
    active: number;
    inactive: number;
    doctors: number;
  };
  trend: Point[];
  clinics: Point[];
  doctors: Point[];
  hours: { label: string; total: number }[];
  current: {
    waiting: number;
    called: number;
    inProgress: number;
    scheduled: number;
    started: number;
    completed: number;
  };
};

export default function Analytics({
  role,
  audit,
}: {
  role: Role;
  audit: boolean;
}) {
  const query = useQuery({
    queryKey: ["report-options"],
    queryFn: () => api<Scope>("/analytics/options"),
  });
  return (
    <Result query={query}>
      {(scope) =>
        audit ? <Audit {...scope} /> : <Operational scope={scope} role={role} />
      }
    </Result>
  );
}

function Cards({ values }: { values: Record<string, string | number> }) {
  return (
    <dl className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {Object.entries(values).map(([label, value]) => (
        <div key={label} className="panel p-4">
          <dt className="text-sm text-slate-600">{label}</dt>
          <dd className="mt-2 text-2xl font-bold tabular-nums text-brand">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
function value(n: number | null, suffix = " min") {
  return n === null ? "—" : n + suffix;
}
function Operational({ scope, role }: { scope: Scope; role: Role }) {
  const doctor = role === "DOCTOR",
    platform = role === "SUPER_ADMIN";
  const today = dateInZone(scope.clinics[0]?.timezone ?? "Asia/Kolkata");
  const start = new Date(today + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - (doctor ? 55 : 29));
  const defaults = {
    from: start.toISOString().slice(0, 10),
    to: today,
    interval: doctor ? "week" : "day",
    clinicId: "",
    doctorId: "",
  };
  const [filters, set] = useState(defaults);
  const [applied, apply] = useState(defaults);
  const params = new URLSearchParams(
    Object.entries(applied).filter(([, v]) => v),
  ).toString();
  const query = useQuery({
    queryKey: ["analytics", params],
    queryFn: () => api<Report>("/analytics?" + params),
  });
  const download = useMutation({
    mutationFn: async () => {
      const file = await api<Blob>("/analytics/export?" + params);
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = "clinicflow-" + applied.from + "-" + applied.to + ".csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });
  const changed = JSON.stringify(filters) !== JSON.stringify(applied);
  const invalid =
    !filters.from ||
    !filters.to ||
    filters.to < filters.from ||
    Date.parse(filters.to) - Date.parse(filters.from) > 365 * 86400000;
  return (
    <div className="grid min-w-0 gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-left text-2xl">
          {platform
            ? "Platform analytics"
            : doctor
              ? "My consultation analytics"
              : "Clinic analytics"}
        </h2>
        <div className="flex flex-wrap items-center gap-4">
          <button
            className="flex items-center gap-2 text-sm text-brand"
            disabled={query.isFetching}
            onClick={() => query.refetch()}
          >
            <RefreshCw size={16} />
            Refresh report
          </button>
          {!doctor && (
            <button
              className="btn compact"
              disabled={changed || !query.isSuccess || download.isPending}
              onClick={() => download.mutate()}
            >
              <Download size={16} />
              Download CSV
            </button>
          )}
        </div>
      </div>
      {download.isError && <p role="alert">{message(download.error)}</p>}
      <form
        className="panel flex flex-wrap items-end gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid) {
            download.reset();
            apply(filters);
          }
        }}
      >
        {(["from", "to"] as const).map((key) => (
          <label key={key} className="min-w-0 grow">
            {key === "from" ? "From" : "To"}
            <input
              name={key}
              type="date"
              required
              value={filters[key]}
              onChange={(e) => set({ ...filters, [key]: e.target.value })}
            />
          </label>
        ))}
        <label className="min-w-0 grow">
          Group by
          <select
            name="interval"
            value={filters.interval}
            onChange={(e) => set({ ...filters, interval: e.target.value })}
          >
            <option value="day">Daily</option>
            <option value="week">Weekly</option>
            <option value="month">Monthly</option>
          </select>
        </label>
        {!doctor && (
          <>
            <label className="min-w-0 grow basis-48">
              Clinic
              <select
                name="clinicId"
                value={filters.clinicId}
                onChange={(e) =>
                  set({ ...filters, clinicId: e.target.value, doctorId: "" })
                }
              >
                <option value="">All clinics</option>
                {scope.clinics.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-0 grow basis-48">
              Doctor
              <select
                name="doctorId"
                value={filters.doctorId}
                onChange={(e) => set({ ...filters, doctorId: e.target.value })}
              >
                <option value="">All doctors</option>
                {scope.doctors
                  .filter(
                    (d) => !filters.clinicId || d.clinicId === filters.clinicId,
                  )
                  .map((d) => (
                    <option value={d.id} key={d.id}>
                      {d.name} ·{" "}
                      {scope.clinics.find((c) => c.id === d.clinicId)?.name}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
        <button className="btn" disabled={invalid}>
          Apply filters
        </button>
        {invalid ? (
          <p role="alert" className="w-full">
            Select an ordered date range of up to 366 days.
          </p>
        ) : (
          changed && (
            <p className="w-full text-sm">
              Apply filters to update this report.
            </p>
          )
        )}
      </form>
      <Result query={query}>
        {(r) => {
          const m = r.summary,
            c = r.current;
          return (
            <>
              <h3 className="text-xl">Today · current operations</h3>
              <Cards
                values={{
                  Scheduled: c.scheduled,
                  Started: c.started,
                  "Completed today": c.completed,
                  Waiting: c.waiting,
                  Called: c.called,
                  "In consultation": c.inProgress,
                }}
              />
              <div>
                <h3 className="text-xl">
                  {r.from} – {r.to}
                </h3>
                <p className="text-sm">
                  Scheduled dates in each clinic’s time zone · Updated{" "}
                  {new Date(r.generatedAt).toLocaleTimeString()}
                </p>
              </div>
              {platform && (
                <Cards
                  values={{
                    Clinics: m.clinics,
                    Active: m.active,
                    Inactive: m.inactive,
                    Doctors: m.doctors,
                  }}
                />
              )}
              <Cards
                values={{
                  Appointments: m.total,
                  Completed: m.completed,
                  Pending: m.pending,
                  Cancelled: m.cancelled,
                  "No-shows": m.noShow,
                  "Cancellation rate": value(m.cancellationRate, "%"),
                  "No-show rate": value(m.noShowRate, "%"),
                  "Mean wait": value(m.averageWait),
                  "Median wait": value(m.medianWait),
                  "Mean consultation": value(m.averageDuration),
                }}
              />
              <p className="text-sm">
                Rates use all scheduled appointments. Time metrics use{" "}
                {m.waitSamples} valid waits and {m.durationSamples} completed
                durations. A dash means no valid sample.
              </p>
              {m.total ? (
                <Charts report={r} doctor={doctor} platform={platform} />
              ) : (
                <div className="panel p-8 text-center">
                  No appointments in this period. Try another date range.
                </div>
              )}
            </>
          );
        }}
      </Result>
    </div>
  );
}
