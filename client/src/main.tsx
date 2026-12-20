import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  Navigate,
  useLocation,
} from "react-router";
import { Activity } from "lucide-react";
import { sessionEvents, me, isSignedOut, type User } from "./api";

import { Landing } from "./Landing";
import { AuthForm } from "./AuthForm";
import "./styles.css";

const demo = import.meta.env.VITE_PORTFOLIO === "1";
const StaffPortal = lazy(() => import("./staff/Portal"));
const PatientPortal = lazy(() => import("./patient/Portal"));

function useSession() {
  const [user, setUser] = useState<User | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let revision = 0;
    function update(next: User | null) {
      revision++;
      setUser(next);
      setFailed(false);
    }
    const listener = (event: Event) =>
      update((event as CustomEvent<User | null>).detail);
    async function load() {
      const current = ++revision;
      try {
        const data = await me();
        if (current === revision) update(data.user);
      } catch (error) {
        if (current === revision) {
          update(null);
          setFailed(!isSignedOut(error));
        }
      }
    }
    sessionEvents.addEventListener("change", listener);
    void load();
    const check = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", check);
    return () => {
      revision++;
      sessionEvents.removeEventListener("change", listener);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return { user, failed };
}

function App() {
  const { user, failed } = useSession();
  const { pathname, state } = useLocation();
  const home = pathname === "/";
  const next =
    typeof state?.from === "string" && /^\/account(\/[a-z]+)?$/.test(state.from)
      ? state.from
      : "/account";
  const protectedPage = user ? (
    user.role === "PATIENT" ? (
      <Suspense fallback={<p role="status">Opening dashboard…</p>}>
        <PatientPortal key={user.id} user={user} />
      </Suspense>
    ) : (
      <Suspense fallback={<p role="status">Opening schedule…</p>}>
        <StaffPortal
          key={user.id + user.role}
          name={user.name}
          role={user.role}
        />
      </Suspense>
    )
  ) : failed ? (
    <p role="alert" className="text-center">
      Could not verify your session.{" "}
      <button className="underline" onClick={() => location.reload()}>
        Retry
      </button>
    </p>
  ) : (
    <Navigate to="/login" replace state={{ from: pathname }} />
  );
  useEffect(() => {
    if (!location.hash) window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <div className="flex min-h-dvh flex-col">
      {demo && (
        <aside className="bg-teal-950 px-4 py-2 text-center text-sm font-medium text-white">
          Synthetic data · Portfolio demo only · Do not enter personal or medical information
        </aside>
      )}
      <header className="border-b border-slate-100">
        <div className="wrap flex min-h-20 items-center justify-between gap-3">
          <Link className="logo" to="/">
            <Activity size={36} />
            Clinic<span>Flow</span>
          </Link>
          {home && (
            <nav className="hidden gap-9 md:flex">
              <a href="#features">Features</a>
              <a href="#faq">FAQ</a>
            </nav>
          )}
          <div className="flex items-center gap-6">
            {user ? (
              <Link className="btn compact" to="/account">
                {"Dashboard"}
              </Link>
            ) : demo ? (
              <Link className="btn compact" to="/login">Demo sign in</Link>
            ) : (
              <>
                {home && <Link to="/login">Sign in</Link>}
                {pathname !== "/register" ? (
                  <Link
                    className={"btn compact " + (home ? "max-sm:hidden" : "")}
                    to="/register"
                  >
                    Get started
                  </Link>
                ) : (
                  <Link to="/login">Sign in</Link>
                )}
              </>
            )}
          </div>
        </div>
      </header>
      <main
        className={
          home
            ? "flex-1"
            : user?.role === "PATIENT"
              ? "flex-1 bg-slate-50 px-4 py-6"
              : "flex-1 bg-slate-50 px-4 py-12"
        }
      >
        {!home && user === undefined ? (
          <p role="status" className="text-center">
            Checking session…
          </p>
        ) : (
          <Routes>
            <Route path="/" element={<Landing signedIn={!!user} />} />
            {(["login", "register"] as const).map((mode) => (
              <Route
                key={mode}
                path={"/" + mode}
                element={
                  demo && mode === "register" ? (
                    <Navigate replace to="/login" />
                  ) : user ? (
                    <Navigate replace to={next} />
                  ) : (
                    <AuthForm key={mode} register={mode === "register"} />
                  )
                }
              />
            ))}
            <Route path="/account/:area?" element={protectedPage} />
            <Route path="*" element={<Navigate replace to="/" />} />
          </Routes>
        )}
      </main>
      <footer className="border-t border-slate-200 py-6 text-center text-sm">
        <p className="wrap">
          ClinicFlow · Educational prototype · Use fictional data only
        </p>
      </footer>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
