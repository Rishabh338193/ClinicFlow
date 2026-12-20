import LiveQueue from "../queue/LiveQueue";
import ClinicalRecords from "../clinical/Records";
import { useEffect, useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { Link, NavLink, Navigate, useParams } from "react-router";
import {
  Radio,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  House,
  Hospital,
  LogOut,
  Stethoscope,
  UserRound,
} from "lucide-react";
import { logout, type User } from "../api";
import doctor from "../doctor.svg";
import {
  active,
  editable,
  profileQuery,
  visits,
  when,
  type Visit,
} from "./data";
import { Result } from "./ui";
import Directory from "./Directory";
import Booking, { type Action } from "./Booking";
import Profile from "./Profile";

const pages = [
  ["", "Overview", House],
  ["visits", "Appointments", CalendarDays],
  ["queue", "Queue", Radio],
  ["doctors", "Doctors", Stethoscope],
  ["clinics", "Clinics", Hospital],
  ["profile", "Profile", UserRound],
] as const;
export default function Portal({ user }: { user: User }) {
  // A fresh in-memory cache per authenticated patient. Never persist medical data.
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30000, retry: false, networkMode: "always" },
          mutations: { retry: false, networkMode: "always" },
        },
      }),
  );
  useEffect(() => () => client.clear(), [client]);
  return (
    <QueryClientProvider client={client}>
      <Dashboard user={user} />
    </QueryClientProvider>
  );
}

function Dashboard({ user }: { user: User }) {
  const { area = "" } = useParams();
  const [action, open] = useState<Action>();
  const [toast, notify] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const profile = useQuery(profileQuery);
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => notify(""), 4500);
      return () => clearTimeout(t);
    }
  }, [toast]);
  async function exit() {
    setBusy(true);
    try {
      await logout();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  if (!pages.some(([path]) => path === area))
    return <Navigate replace to="/account" />;
  return (
    <div className="patient mx-auto grid max-w-[1160px] items-start gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="panel flex flex-wrap items-center justify-between gap-2 p-3 lg:block lg:p-4">
        <div className="flex min-w-0 items-center gap-3 px-2 lg:mb-5 lg:mt-2">
          <div className="tile size-10 shrink-0 font-bold">
            {(profile.data?.name || user.name)[0]}
          </div>
          <div className="min-w-0">
            <strong className="block truncate">
              {profile.data?.name || user.name}
            </strong>
            <p className="text-xs">Patient account</p>
          </div>
        </div>
        <nav
          aria-label="Patient"
          className="order-last grid w-full grid-cols-3 sm:grid-cols-6 gap-1 lg:grid-cols-1"
        >
          {pages.map(([path, title, Icon]) => (
            <NavLink
              key={path}
              end
              to={path ? "/account/" + path : "/account"}
              className={({ isActive }) =>
                "flex flex-col items-center gap-1 rounded-xl py-3 text-[10px] sm:text-sm lg:flex-row lg:gap-3 lg:px-4 " +
                (isActive ? "bg-teal-50 text-brand" : "text-slate-600")
              }
            >
              <Icon size={19} />
              <span className="text-inherit max-sm:hidden">{title}</span>
              <span className="text-inherit sm:hidden">
                {path === "visits" ? "Visits" : path === "" ? "Home" : title}
              </span>
            </NavLink>
          ))}
        </nav>
        <button
          className="flex items-center gap-2 px-2 py-2 text-sm text-slate-600 lg:mt-6 lg:px-4"
          disabled={busy}
          onClick={exit}
        >
          <LogOut size={17} />
          Sign out
        </button>
        {error && <p role="alert">Sign out failed. Please try again.</p>}
      </aside>
      <div className="min-w-0">
        {area === "" && (
          <section className="hero relative mb-7 overflow-hidden rounded-3xl border border-teal-100 p-6 sm:p-9">
            <div className="relative z-10 sm:max-w-[65%]">
              <p className="mb-2 text-sm font-semibold text-brand">
                Patient dashboard
              </p>
              <h1>
                Welcome, {(profile.data?.name || user.name).split(" ")[0]}
              </h1>
              <p className="mt-2">
                Plan your next visit or manage an appointment.
              </p>
              <Link className="btn mt-6" to="/account/doctors">
                <CalendarPlus size={19} />
                Book appointment
              </Link>
            </div>
            <img
              className="absolute -bottom-5 right-1 hidden w-[34%] sm:block"
              src={doctor}
              alt=""
            />
          </section>
        )}
        {area === "queue" && <LiveQueue role="PATIENT" />}
        {(area === "" || area === "visits") && (
          <Appointments overview={!area} open={open} />
        )}
        {(area === "clinics" || area === "doctors") && (
          <Directory key={area} clinics={area === "clinics"} open={open} />
        )}
        {area === "profile" && (
          <Result query={profile}>
            {(patient) => <Profile patient={patient} notify={notify} />}
          </Result>
        )}
      </div>
      {action && (
        <Booking
          action={action}
          close={() => open(undefined)}
          notify={notify}
        />
      )}
      {toast && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-6 z-20 mx-auto flex w-fit max-w-full items-center gap-3 rounded-xl bg-ink px-5 py-4 text-white shadow-lg"
        >
          <CheckCircle2 size={20} />
          {toast}
        </div>
      )}
    </div>
  );
}

function Appointments({
  overview,
  open,
}: {
  overview: boolean;
  open: (action: Action) => void;
}) {
  const query = useQuery({ queryKey: ["visits"], queryFn: visits });
  const [clinical, openClinical] = useState<Visit>();
  const [history, setHistory] = useState(false);
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const past = !overview && history;
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        {clinical && (
          <ClinicalRecords
            visit={clinical}
            close={() => openClinical(undefined)}
          />
        )}
        {overview ? (
          <>
            <h2 className="text-2xl">Upcoming visits</h2>
            <Link className="text-sm text-brand" to="/account/visits">
              View all
            </Link>
          </>
        ) : (
          <>
            <h1>Appointments</h1>
            <Link className="btn compact" to="/account/doctors">
              Book appointment
            </Link>
          </>
        )}
      </div>
      {!overview && (
        <div className="mb-5 flex gap-2">
          {["Upcoming", "History"].map((label, i) => (
            <button
              key={label}
              className="choice"
              aria-pressed={history === !!i}
              onClick={() => setHistory(!!i)}
            >
              {label}
            </button>
          ))}
          <button
            className="ml-auto text-sm text-brand"
            disabled={query.isFetching}
            onClick={() => query.refetch()}
          >
            {query.isFetching ? "Updating…" : "Refresh"}
          </button>
        </div>
      )}
      <Result query={query}>
        {(rows) => {
          const filtered = rows.filter((v) => active(v, now) !== past);
          if (past) filtered.reverse();
          if (!filtered.length)
            return (
              <div className="panel p-9 text-center">
                <CalendarDays className="mx-auto mb-4 text-brand" size={32} />
                <h3>
                  {past ? "No previous appointments" : "No upcoming visits"}
                </h3>
                <p className="mt-2 text-sm">
                  {past
                    ? "Past and cancelled visits will appear here."
                    : "Choose a doctor and a time that works for you."}
                </p>
                {!past && (
                  <Link
                    className="mt-4 inline-block text-brand"
                    to="/account/doctors"
                  >
                    Find a doctor →
                  </Link>
                )}
              </div>
            );
          return (
            <div className="grid gap-4">
              {filtered.slice(0, overview ? 3 : undefined).map((v) => (
                <article className="panel p-5 sm:p-6" key={v.id}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <strong className="flex items-center gap-2">
                      <CalendarDays size={18} className="text-brand" />
                      {when(v)}
                    </strong>
                    <div className="flex flex-wrap gap-2">
                      {v.tokenNumber != null && (
                        <strong>Token #{v.tokenNumber}</strong>
                      )}
                      <div
                        className={
                          "rounded-full px-3 py-1 text-xs font-bold capitalize " +
                          (v.status === "CANCELLED"
                            ? "bg-rose-50 text-rose-800"
                            : "bg-teal-50 text-brand")
                        }
                      >
                        {v.status.toLowerCase().replaceAll("_", " ")}
                      </div>
                    </div>
                  </div>
                  <p className="mt-1 text-xs">{v.clinic.timezone}</p>
                  <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-slate-100 pt-4">
                    <div>
                      <h3 className="text-lg">{v.doctor.user.name}</h3>
                      <p className="text-sm">
                        {v.doctor.specialization} · {v.clinic.name}
                      </p>
                      <p className="text-sm">{v.clinic.address}</p>
                    </div>
                    {["IN_PROGRESS", "COMPLETED"].includes(v.status) && (
                      <button
                        className="btn secondary compact"
                        onClick={() => openClinical(v)}
                      >
                        Visit summary
                      </button>
                    )}
                    {!past && editable(v) && (
                      <div className="flex items-center gap-4 text-sm">
                        <button
                          className="btn secondary compact"
                          onClick={() =>
                            open({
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
                            open({
                              kind: "cancel",
                              visit: v,
                              doctorId: v.doctor.id,
                            })
                          }
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          );
        }}
      </Result>
    </>
  );
}
