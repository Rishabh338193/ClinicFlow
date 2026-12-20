import { useState, type SubmitEvent } from "react";
import { Link } from "react-router";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { ApiError, signIn } from "./api";

export function AuthForm({ register = false }: { register?: boolean }) {
  const [visible, show] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const fields = new FormData(e.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? "");
    const body: Record<string, string> = {
      email: value("email").trim(),
      password: value("password"),
    };
    if (new TextEncoder().encode(value("password")).length > 72)
      return setError("Password cannot exceed 72 UTF-8 bytes.");
    if (register) {
      body.name = value("name").trim();
      if (body.name.length < 2)
        return setError("Enter at least two characters for your name.");
      if (value("phone").trim()) body.phone = value("phone").trim();
    }
    setPending(true);
    setError("");
    try {
      await signIn(register ? "register" : "login", body);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not connect. Please try again.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <form
      className="panel mx-auto grid max-w-md gap-5 p-6 sm:p-9"
      onSubmit={submit}
    >
      <div>
        <h1>{register ? "Create a patient account" : "Welcome back"}</h1>
        <p className="mt-2">
          {register
            ? "Use fictional details only for this demo."
            : "Sign in to your patient or staff account."}
        </p>
      </div>
      {register && (
        <label>
          Full name
          <input
            name="name"
            autoComplete="name"
            required
            minLength={2}
            maxLength={100}
          />
        </label>
      )}
      <label>
        Email address
        <input
          type="email"
          name="email"
          autoComplete="email"
          required
          maxLength={255}
        />
      </label>
      {register && (
        <label>
          Phone number (optional)
          <input
            name="phone"
            autoComplete="tel"
            type="tel"
            pattern={String.raw`\+?[0-9\s\-]{7,20}`}
            title="7 to 20 digits, spaces or hyphens with an optional leading +"
          />
        </label>
      )}
      <div>
        <label htmlFor="password">Password</label>
        <div className="relative">
          <input
            id="password"
            name="password"
            className="pr-14"
            type={visible ? "text" : "password"}
            required
            autoComplete={register ? "new-password" : "current-password"}
            minLength={register ? 8 : 1}
            maxLength={register ? 72 : undefined}
            pattern={
              register ? "(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9]).*" : undefined
            }
            aria-describedby={register ? "rules" : undefined}
          />
          <button
            type="button"
            className="absolute inset-y-0 right-0 px-4"
            aria-label={visible ? "Hide password" : "Show password"}
            onClick={() => show(!visible)}
          >
            {visible ? <EyeOff size={19} /> : <Eye size={19} />}
          </button>
        </div>
        {register && (
          <p className="mt-2 text-sm" id="rules">
            At least 8 characters with uppercase, lowercase and a number.
            Maximum 72 UTF-8 bytes.
          </p>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <button className="btn" disabled={pending}>
        {pending ? "Please wait…" : register ? "Create account" : "Sign in"}
        <ArrowRight size={18} />
      </button>
      {import.meta.env.VITE_PORTFOLIO === "1" ? (
        <p className="text-center text-sm">Access is limited to private demo accounts.</p>
      ) : (
      <p className="text-center text-sm">
        {register ? "Already registered?" : "New patient?"}{" "}
        <Link to={register ? "/login" : "/register"}>
          {register ? "Sign in" : "Create an account"}
        </Link>
      </p>
      )}
    </form>
  );
}
