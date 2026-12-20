import type { ReactNode } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
  Tooltip,
  BarChart,
  Bar,
  PieChart,
  Pie,
} from "recharts";
import type { Report, Point } from "./Analytics";

function Chart({ title, children }: { title: string; children: ReactNode }) {
  return (
    <figure className="panel min-w-0 p-4" aria-label={title}>
      <figcaption className="mb-4 font-bold">{title}</figcaption>
      <div className="h-64 min-w-0 text-xs">{children}</div>
    </figure>
  );
}
function Trend({
  items,
  waiting = false,
}: {
  items: Point[];
  waiting?: boolean;
}) {
  if (waiting && !items.some((p) => p.waitSamples))
    return <p>No recorded wait times.</p>;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={items} margin={{ left: -22, right: 16, top: 10 }}>
        <CartesianGrid vertical={false} stroke="#e2e8f0" />
        <XAxis
          dataKey="label"
          minTickGap={24}
          tickFormatter={(s) => s.slice(5)}
        />
        <YAxis allowDecimals={waiting} />
        <Tooltip />
        <Legend />
        {waiting ? (
          <>
            <Line
              name="Mean (min)"
              dataKey="averageWait"
              stroke="#00776c"
              strokeWidth={2}
            />
            <Line
              name="Median (min)"
              dataKey="medianWait"
              stroke="#7258bc"
              strokeWidth={2}
            />
          </>
        ) : (
          <>
            <Line
              name="Appointments"
              dataKey="total"
              stroke="#00776c"
              strokeWidth={2}
            />
            <Line
              name="Completed"
              dataKey="completed"
              stroke="#3068be"
              strokeWidth={2}
            />
          </>
        )}
      </LineChart>
    </ResponsiveContainer>
  );
}
function Bars({
  items,
  name,
}: {
  items: { label: string; total: number }[];
  name: string;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={items} margin={{ left: -22, right: 8, top: 8 }}>
        <XAxis
          dataKey="label"
          minTickGap={10}
          tickFormatter={(s) => (s.length > 13 ? s.slice(0, 12) + "…" : s)}
        />
        <YAxis allowDecimals={false} />
        <Tooltip />
        <Legend />
        <Bar dataKey="total" name={name} fill="#00776c" radius={[5, 5, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
export default function Charts({
  report: r,
  doctor,
  platform,
}: {
  report: Report;
  doctor: boolean;
  platform: boolean;
}) {
  const names = {
    completed: "Completed",
    cancelled: "Cancelled",
    noShow: "No-show",
    booked: "Booked",
    pending: "Pending",
    confirmed: "Confirmed",
    checkedIn: "Checked in",
    inProgress: "In progress",
  };
  const palette = [
    "#00776c",
    "#ba4256",
    "#c07414",
    "#3868c1",
    "#7863c0",
    "#178899",
    "#56748b",
    "#243b60",
  ];
  const statuses = (Object.keys(names) as (keyof typeof names)[])
    .map((k, i) => ({ name: names[k], value: r.summary[k], fill: palette[i] }))
    .filter((s) => s.value);
  return (
    <>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Chart title="Appointment trend">
          <Trend items={r.trend} />
        </Chart>
        <Chart title="Appointment status">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={statuses}
                dataKey="value"
                nameKey="name"
                innerRadius="47%"
                outerRadius="85%"
              />
              <Tooltip />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </Chart>
        <Chart title="Waiting time trend">
          <Trend items={r.trend} waiting />
        </Chart>
        <Chart title="Appointment hours · local time">
          <Bars name="Appointments by hour" items={r.hours} />
        </Chart>
        {!doctor && (
          <Chart title="Doctor workload">
            <Bars items={r.doctors} name="Appointments by doctor" />
          </Chart>
        )}
        {platform && (
          <Chart title="Clinic volume">
            <Bars items={r.clinics} name="Appointments by clinic" />
          </Chart>
        )}
      </div>
      <details className="panel p-4">
        <summary className="cursor-pointer font-semibold text-brand">
          View chart data
        </summary>
        <p className="my-3 text-sm">
          {statuses.map((s) => s.name + " " + s.value).join(" · ")}
        </p>
        <Comparison title="Trend by period" items={r.trend} />
        <dl className="mt-5 grid grid-cols-3 gap-2 text-sm sm:grid-cols-6">
          {r.hours.map((h) => (
            <div key={h.label}>
              <dt>{h.label}</dt>
              <dd>{h.total}</dd>
            </div>
          ))}
        </dl>
      </details>
      {!doctor && <Comparison title="Doctor workload" items={r.doctors} />}
      {platform && <Comparison title="Clinic performance" items={r.clinics} />}
    </>
  );
}
function Comparison({ title, items }: { title: string; items: Point[] }) {
  return (
    <div
      className="panel min-w-0 overflow-x-auto p-4"
      tabIndex={0}
      role="region"
      aria-label={title}
    >
      <table className="w-full text-left text-sm">
        <caption className="mb-4 text-left text-lg font-bold">{title}</caption>
        <thead>
          <tr>
            {[
              "Group",
              "Visits",
              "Completed",
              "Cancelled",
              "No-show",
              "Mean wait (min)",
              "Median (min)",
              "Duration (min)",
            ].map((s) => (
              <th key={s} scope="col" className="whitespace-nowrap pr-4">
                {s}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.id ?? p.label} className="border-t border-slate-100">
              <th scope="row" className="min-w-32 py-3 pr-3">
                {p.label}
              </th>
              {[
                p.total,
                p.completed,
                p.cancelled,
                p.noShow,
                p.averageWait,
                p.medianWait,
                p.averageDuration,
              ].map((v, i) => (
                <td key={i}>{v ?? "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
