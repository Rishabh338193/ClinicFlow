export const roles = {
  PATIENT: "Patient",
  DOCTOR: "Doctor",
  RECEPTIONIST: "Receptionist",
  CLINIC_ADMIN: "Clinic administrator",
  SUPER_ADMIN: "Super administrator",
};
export type Role = keyof typeof roles;
export type User = { id: string; name: string; email: string; role: Role };
type Session = { user: User };
type Body = Record<string, unknown>;
type Write = "POST" | "PATCH" | "PUT";

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const cookie = () =>
  document.cookie
    .split("; ")
    .find((pair) => pair.startsWith("cf_csrf_token="))
    ?.slice("cf_csrf_token=".length);
let csrfFlight: Promise<string> | undefined;
function csrf() {
  // The server replaces this cookie on every successful session change.
  return (
    cookie() ??
    (csrfFlight ??= send<{ csrfToken: string }>("/auth/csrf")
      .then((data) => data.csrfToken)
      .finally(() => {
        csrfFlight = undefined;
      }))
  );
}

async function send<T>(
  path: string,
  body?: Body,
  method: Write = "POST",
  retryCsrf = true,
): Promise<T> {
  const headers = body
    ? { "Content-Type": "application/json", "X-CSRF-Token": await csrf() }
    : undefined;
  const response = await fetch("/api" + path, {
    credentials: "include",
    cache: "no-store",
    method: body ? method : "GET",
    headers,
    body: JSON.stringify(body),
  });
  if (
    response.ok &&
    response.headers.get("content-type")?.startsWith("text/csv")
  )
    return (await response.blob()) as T;
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) {
    if (
      body &&
      retryCsrf &&
      response.status === 403 &&
      result?.code === "CSRF_TOKEN_INVALID"
    ) {
      return send(path, body, method, false);
    }
    throw new ApiError(
      response.status,
      result?.code,
      (result?.code === "VALIDATION_ERROR" && result.errors?.[0]?.message) ||
        (response.status < 500 && result?.message) ||
        "The clinic service is unavailable. Please try again.",
    );
  }
  return result.meta ? { ...result.data, meta: result.meta } : result.data;
}

let refreshFlight: Promise<void> | undefined;
let generation = 0;
let signedOut = false;
export const sessionEvents = new EventTarget();
function changed(user: User | null) {
  generation++;
  signedOut = user === null;
  sessionEvents.dispatchEvent(new CustomEvent("change", { detail: user }));
}

async function rotate(previous: string | undefined) {
  // Another tab may have refreshed while we waited for the browser lock.
  if (!cookie()) throw new ApiError(401, "UNAUTHORIZED", "Please sign in.");
  if (cookie() !== previous) {
    const { user } = await send<Session>("/auth/me");
    changed(user);
    return;
  }
  const { user } = await send<Session>("/auth/refresh", {});
  changed(user);
}

function refresh(previous: string | undefined) {
  return (refreshFlight ??= (
    navigator.locks
      ? navigator.locks.request("clinicflow-session", () => rotate(previous))
      : rotate(previous)
  )
    .catch((error) => {
      if (isSignedOut(error)) changed(null);
      throw error;
    })
    .finally(() => {
      refreshFlight = undefined;
    }));
}

export function isSignedOut(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.status === 401 || error.code === "ACCOUNT_INACTIVE")
  );
}

export async function api<T>(
  path: string,
  body?: Body,
  method: Write = "POST",
): Promise<T> {
  const version = generation;
  const previous = cookie();
  try {
    try {
      return await send<T>(path, body, method);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
      if (version === generation) await refresh(previous);
      if (signedOut) throw error;
      return await send<T>(path, body, method);
    }
  } catch (error) {
    if (isSignedOut(error) && !signedOut) changed(null);
    throw error;
  }
}

export const me = () => api<Session>("/auth/me");
export async function signIn(mode: "login" | "register", body: Body) {
  const { user } = await send<Session>("/auth/" + mode, body);
  changed(user);
}
export async function logout() {
  await refreshFlight?.catch(() => {});
  await send("/auth/logout", {});
  changed(null);
}
