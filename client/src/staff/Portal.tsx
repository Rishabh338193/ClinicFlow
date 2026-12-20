import { lazy, Suspense } from "react";
import LiveQueue from "../queue/LiveQueue";
import ClinicalRecords from "../clinical/Records";
import { useEffect, useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { Navigate, useParams } from "react-router";
import {
  CalendarDays,
  LogOut,
  RefreshCw,
  Search,
  Stethoscope,
} from "lucide-react";
import { api, logout } from "../api";
import { canView } from "../access";
import Booking, { type Action } from "../patient/Booking";
import {
  dateInZone,
  editable,
  message,
  when,
  type Meta,
} from "../patient/data";
import { Result, Pages, Modal } from "../patient/ui";
import {
  actions,
  allowed,
  labels,
  type StaffRole,
  type Appointment,
  type Step,
} from "./schedule";

import Management from "./Management";
import { Patients, Summary, Details } from "./Records";
const Analytics = lazy(() => import("../analytics/Analytics"));
type Props = { role: StaffRole; name: string };
export default function Portal(props: Props) {
  const { area } = useParams();
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, networkMode: "always" },
          mutations: { retry: false, networkMode: "always" },
        },
      }),
  );
  useEffect(() => () => client.clear(), [client]);
  if (area && !canView(props.role, area))
    return <Navigate replace to="/account" />;
  return (
    <QueryClientProvider client={client}>
      <Schedule {...props} />
    </QueryClientProvider>
  );
}
function Schedule({ role, name }: Props) {
  const doctor = role === "DOCTOR";
  const platform = role === "SUPER_ADMIN";
  const admin = role === "CLINIC_ADMIN";
  const tabs = platform
    ? ["Clinics"]
    : admin
      ? ["Appointments", "My clinics"]
      : doctor
        ? ["Appointments", "Upcoming", "Checked in", "History", "My profile"]
        : ["Appointments", "Patients"];
  tabs.push("Live queue");
  if (doctor || platform || admin) tabs.push("Analytics");
  if (platform || admin) tabs.push("Audit log");
  const [tab, switchTab] = useState(tabs[0]);
  const [clinical, openClinical] = useState<Appointment>();
  const [details, show] = useState<string>();
  const [from, setFrom] = useState(() => new Date().toISOString());
  const today = dateInZone("Asia/Kolkata");
  const [date, setDate] = useState(today);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, go] = useState(1);
  const [decision, choose] = useState<{ visit: Appointment; step: Step }>();
  const [edit, setEdit] = useState<Action>();
  const [notice, notify] = useState("");
  const [exiting, setExiting] = useState(false);
  const [exitError, setExitError] = useState(false);
  const client = useQueryClient();
  const params = new URLSearchParams({
    date: date || today,
    sortBy: "scheduledAt",
    sortOrder: "asc",
    page: String(page),
    limit: "10",
  });
  if (tab === "Upcoming") {
    params.delete("date");
    params.set("from", from);
  }
  if (tab === "History") {
    params.delete("date");
    params.set("status", "COMPLETED");
    params.set("sortOrder", "desc");
  }
  if (search) params.set("search", search);
  if (status) params.set("status", status);
  const schedule = useQuery({
    enabled:
      !platform &&
      ["Appointments", "Upcoming", "Checked in", "History"].includes(tab),
    queryKey: ["visits", params.toString()],
    queryFn: () =>
      api<{ appointments: Appointment[]; meta: Meta }>(
        "/appointments?" + params,
      ),
  });
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => notify(""), 5000);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  useEffect(() => {
    if (schedule.data && page > schedule.data.meta.totalPages)
      go(schedule.data.meta.totalPages);
  }, [schedule.data, page]);
  const change = useMutation({
    mutationFn: ({ visit, step }: { visit: Appointment; step: Step }) =>
      api<{ appointment: Appointment }>(
        `/appointments/${visit.id}/${step}`,
        {},
      ),
    onSuccess: ({ appointment: v }) => {
      notify(
        labels[v.status] +
          (v.status === "CHECKED_IN" && v.tokenNumber != null
            ? " · Token #" + v.tokenNumber
            : ""),
      );
      choose(undefined);
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["visits"] }),
  });
  async function exit() {
    setExiting(true);
    try {
      await logout();
    } catch {
      setExitError(true);
    } finally {
      setExiting(false);
    }
  }
  return (
    <div className="patient mx-auto max-w-6xl">
      <section className="hero mb-5 flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-teal-100 p-6 sm:p-8">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-brand">
            {doctor ? <Stethoscope size={18} /> : <CalendarDays size={18} />}
            {name}
          </div>
          <h1>
            {platform
              ? "Platform administration"
              : admin
                ? "Clinic administration"
                : doctor
                  ? "Consultation schedule"
                  : "Reception desk"}
          </h1>
          <p className="mt-2 text-sm">
            {platform
              ? "Manage clinics and assign their administrators."
              : admin
                ? "Manage your clinics, care teams and appointments."
                : doctor
                  ? "Manage consultations and review clinical records."
                  : "Manage appointments and check patients in at your clinics."}
          </p>
        </div>
        <button
          className="btn secondary compact"
          disabled={exiting}
          onClick={exit}
        >
          <LogOut size={16} />
          Sign out
        </button>
        {exitError && <p role="alert">Sign out failed. Please retry.</p>}
      </section>
      <nav aria-label="Workspace" className="mb-5 flex flex-wrap gap-2">
        {tabs.map((label) => (
          <button
            className="choice"
            key={label}
            aria-pressed={tab === label}
            onClick={() => {
              switchTab(label);
              setFrom(new Date().toISOString());
              setStatus(label === "Checked in" ? "CHECKED_IN" : "");
              setSearch("");
              go(1);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === "Analytics" || tab === "Audit log" ? (
        <Suspense fallback={<p role="status">Opening reports…</p>}>
          <Analytics key={tab} audit={tab === "Audit log"} role={role} />
        </Suspense>
      ) : tab === "Live queue" ? (
        <LiveQueue role={role} />
      ) : tab === "Patients" ? (
        <Patients />
      ) : platform || tab === "My clinics" || tab === "My profile" ? (
        <Management role={role} notify={notify} />
      ) : (
        <>
          {admin && <Summary date={date || today} />}
          <form
            key={tab}
            className="panel mb-7 flex flex-wrap items-end gap-4 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              go(1);
              setSearch(
                String(new FormData(e.currentTarget).get("search")).trim(),
              );
            }}
          >
            {tab !== "Upcoming" && tab !== "History" && (
              <label className="min-w-0 grow">
                Schedule date · IST
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => {
                    go(1);
                    setDate(e.target.value);
                  }}
                />
              </label>
            )}
            {tab !== "Checked in" && tab !== "History" && (
              <label className="min-w-0 grow">
                Status
                <select
                  value={status}
                  onChange={(e) => {
                    go(1);
                    setStatus(e.target.value);
                  }}
                >
                  <option value="">All statuses</option>
                  {Object.entries(labels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="min-w-0 grow basis-56">
              Search appointments
              <input
                type="search"
                name="search"
                maxLength={100}
                placeholder="Patient, doctor or specialty"
              />
            </label>
            <button className="btn">
              <Search size={17} />
              Search
            </button>
          </form>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl">
              {tab === "History"
                ? "Consultation history"
                : tab === "Upcoming"
                  ? "Upcoming schedule"
                  : tab === "Checked in"
                    ? "Checked-in patients"
                    : date === today
                      ? "Today’s appointments"
                      : "Appointments"}
            </h2>
            <div className="flex gap-5 text-sm text-brand">
              {tab !== "Upcoming" && tab !== "History" && date !== today && (
                <button
                  onClick={() => {
                    setDate(today);
                    go(1);
                  }}
                >
                  Today
                </button>
              )}
              <button
                className="flex items-center gap-2"
                disabled={schedule.isFetching}
                onClick={() =>
                  client.invalidateQueries({ queryKey: ["visits"] })
                }
              >
                <RefreshCw
                  size={16}
                  className={schedule.isFetching ? "animate-spin" : ""}
                />
                Refresh
              </button>
            </div>
          </div>
          <Result query={schedule}>
            {({ appointments, meta }) => (
              <>
                {!appointments.length && (
                  <div className="panel p-10 text-center">
                    <CalendarDays className="mx-auto mb-4 text-brand" />
                    <h3>No matching appointments</h3>
                    <p className="mt-2">
                      Choose another date or change the filters.
                    </p>
                  </div>
                )}
                <div className="grid gap-4">
                  {appointments.map((v) => (
                    <article
                      key={v.id}
                      className="panel grid items-center gap-4 p-5 sm:p-6 lg:grid-cols-[145px_1fr_auto]"
                    >
                      <div>
                        {(tab === "Upcoming" ||
                          tab === "History" ||
                          dateInZone(
                            v.clinic.timezone,
                            new Date(v.scheduledAt),
                          ) !== date) && (
                          <p>
                            {dateInZone(
                              v.clinic.timezone,
                              new Date(v.scheduledAt),
                            )}
                          </p>
                        )}
                        <strong className="text-lg">
                          {new Date(v.scheduledAt).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                            timeZone: v.clinic.timezone,
                          })}
                        </strong>
                        <p className="text-xs">{v.clinic.timezone}</p>
                        {v.tokenNumber != null && (
                          <strong className="mt-2 block text-brand">
                            Token #{v.tokenNumber}
                          </strong>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-3">
                          <h3 className="text-xl">{v.patient.name}</h3>
                          <div
                            className={
                              "rounded-full px-3 py-1 text-xs font-bold " +
                              (["NO_SHOW", "CANCELLED"].includes(v.status)
                                ? "bg-slate-100 text-slate-600"
                                : "bg-teal-50 text-brand")
                            }
                          >
                            {labels[v.status]}
                          </div>
                        </div>
                        <p className="mt-2 text-sm">
                          {v.clinic.name} ·{" "}
                          {doctor
                            ? v.doctor.specialization
                            : v.doctor.user.name}
                        </p>
                        {doctor && v.reason && (
                          <p className="mt-1 text-sm">
                            Visit reason · {v.reason}
                          </p>
                        )}
                        {!doctor && v.patient.phone && (
                          <p className="text-sm">{v.patient.phone}</p>
                        )}
                      </div>
                      <div className="flex max-w-sm flex-wrap items-center gap-4 text-sm lg:justify-end">
                        <button
                          className="text-brand"
                          onClick={() => show(v.id)}
                        >
                          Details
                        </button>
                        {doctor &&
                          ["IN_PROGRESS", "COMPLETED"].includes(v.status) && (
                            <button
                              className="text-brand"
                              onClick={() => openClinical(v)}
                            >
                              Clinical records
                            </button>
                          )}
                        {allowed(role, v.status).map((step) => (
                          <button
                            key={step}
                            className={
                              step === "no-show"
                                ? "text-slate-600"
                                : "btn compact"
                            }
                            onClick={() => {
                              change.reset();
                              choose({ visit: v, step });
                            }}
                          >
                            {actions[step]}
                          </button>
                        ))}
                        {!doctor && editable(v) && (
                          <>
                            <button
                              className="text-brand"
                              onClick={() =>
                                setEdit({
                                  kind: "reschedule",
                                  visit: v,
                                  doctorId: v.doctor.id,
                                })
                              }
                            >
                              Reschedule
                            </button>
                            <button
                              className="text-rose-700"
                              onClick={() =>
                                setEdit({
                                  kind: "cancel",
                                  visit: v,
                                  doctorId: v.doctor.id,
                                })
                              }
                            >
                              Cancel
                            </button>
                          </>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
                <Pages meta={meta} go={go} />
              </>
            )}
          </Result>
        </>
      )}
      {clinical && (
        <ClinicalRecords
          doctor
          visit={clinical}
          close={() => openClinical(undefined)}
        />
      )}
      {details && <Details id={details} close={() => show(undefined)} />}
      {edit && (
        <Booking
          action={edit}
          close={() => setEdit(undefined)}
          notify={notify}
        />
      )}
      {decision && (
        <Modal
          title={actions[decision.step]}
          busy={change.isPending}
          close={() => choose(undefined)}
        >
          <strong>{decision.visit.patient.name}</strong>
          <p className="mt-2">
            {when(decision.visit)} · {decision.visit.clinic.timezone}
          </p>
          <p>
            {decision.visit.doctor.user.name} · {decision.visit.clinic.name}
          </p>
          {change.isError ? (
            <p className="mt-4" role="alert">
              {message(change.error)}
            </p>
          ) : (
            <button
              className="btn mt-6"
              disabled={change.isPending}
              onClick={() => change.mutate(decision)}
            >
              {change.isPending
                ? "Saving…"
                : "Confirm " + actions[decision.step].toLowerCase()}
            </button>
          )}
        </Modal>
      )}
      {notice && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-6 mx-auto w-fit rounded-xl bg-ink px-5 py-4 text-white shadow-lg"
        >
          {notice}
        </div>
      )}
    </div>
  );
}
