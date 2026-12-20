import {
  ArrowRight,
  CalendarDays,
  Check,
  HeartPulse,
  Plus,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { Link } from "react-router";
const demo = import.meta.env.VITE_PORTFOLIO === "1";
import doctor from "./doctor.svg";

const features = [
  {
    icon: CalendarDays,
    title: "Appointment scheduling",
    text: "Find an available time with a doctor and keep track of upcoming visits.",
  },
  {
    icon: UsersRound,
    title: "Clinic coordination",
    text: "Keep reception and doctors in sync from check-in to consultation.",
  },
  {
    icon: ShieldCheck,
    title: "Role-based access",
    text: "Patients see their own information. Staff access depends on their role and clinic.",
  },
];
const questions = [
  [
    "Who can create an account?",
    "Public registration creates a patient account. Clinic staff sign in with an account provided by their administrator.",
  ],
  [
    "Can I book an appointment here?",
    "Yes. Sign in as a patient, find a doctor and choose an available time. You can reschedule or cancel before check-in.",
  ],
  [
    "Can I use my medical information?",
    "This is an educational prototype. Use fictional names and test details only. Never enter real patient information.",
  ],
];
export function Landing({ signedIn }: { signedIn: boolean }) {
  return (
    <>
      <section className="hero">
        <div className="wrap grid items-center gap-6 py-12 lg:grid-cols-2 lg:py-16">
          <div className="max-lg:text-center">
            <div className="eyebrow">
              <HeartPulse size={18} /> Clinic management platform
            </div>
            <h1 className="my-6 text-[clamp(2.9rem,6.1vw,5.35rem)] leading-[1.04] tracking-[-.06em]">
              Clinic visits,
              <br />
              <span>made simple.</span>
            </h1>
            <p className="max-w-md text-lg leading-8 max-lg:mx-auto">
              One place for patients and clinic teams to manage appointments,
              coordinate care and stay connected.
            </p>
            <div className="mt-8 flex flex-wrap gap-3 max-lg:justify-center">
              <Link className="btn" to={signedIn ? "/account" : demo ? "/login" : "/register"}>
                {signedIn ? "Open account" : demo ? "Demo sign in" : "Create patient account"}{" "}
                <ArrowRight size={18} />
              </Link>
              {!signedIn && !demo && (
                <Link className="btn secondary" to="/login">
                  Sign in
                </Link>
              )}
            </div>
          </div>
          <div
            className="relative mx-auto w-full max-w-[540px]"
            aria-hidden="true"
          >
            <img src={doctor} width="520" height="460" alt="" />
            <div className="float left-0 bottom-[13%]">
              <div className="tile">
                <CalendarDays />
              </div>
              <div>
                Appointment confirmed<small>Today · 10:30 AM</small>
              </div>
              <Check
                className="rounded-full bg-teal-600 p-1 text-white"
                size={22}
              />
            </div>
            <div className="float right-[1%] top-[19%] !rounded-full !p-3">
              <HeartPulse className="text-teal-600" size={32} />
            </div>
          </div>
        </div>
      </section>
      <section className="wrap py-16" id="features">
        <h2>From booking to check-in</h2>
        <p className="mt-3 text-center">
          What ClinicFlow is designed to support as the portal grows.
        </p>
        <div className="mt-9 grid gap-5 md:grid-cols-3">
          {features.map(({ icon: Icon, title, text }) => (
            <article key={title} className="panel p-7">
              <div className="tile">
                <Icon />
              </div>
              <h3 className="mb-2 mt-5 text-xl">{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>
      <section id="faq" className="wrap max-w-3xl pb-20 pt-8">
        <h2 className="mb-7">Frequently asked questions</h2>
        {questions.map(([q, a]) => (
          <details key={q} className="group border-b border-slate-200">
            <summary className="flex cursor-pointer items-center justify-between gap-4 py-5 font-semibold">
              {q}
              <Plus className="shrink-0 group-open:rotate-45" size={20} />
            </summary>
            <p className="pb-5">{a}</p>
          </details>
        ))}
      </section>
    </>
  );
}
