import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, logout, me, roles, signIn } from "./api";
import { areas, canView } from "./access";

const user = { role: "PATIENT", name: "Test" };
const ok = (data: unknown = { user }) => Response.json({ success: true, data });
const fail = (status = 401, code = "UNAUTHORIZED") =>
  Response.json({ success: false, code, message: "Denied" }, { status });
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("document", { cookie: "cf_csrf_token=initial" });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

it("bootstraps CSRF, includes cookies and uses the rotated value on logout", async () => {
  document.cookie = "";
  fetchMock
    .mockResolvedValueOnce(ok({ csrfToken: "issued" }))
    .mockResolvedValueOnce(ok())
    .mockResolvedValueOnce(ok(null));
  await signIn("register", { name: "Test" });
  document.cookie = "a=1; cf_csrf_token=rotated";
  await logout();
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "/api/auth/csrf",
    "/api/auth/register",
    "/api/auth/logout",
  ]);
  for (const [, options] of fetchMock.mock.calls)
    expect(options?.credentials).toBe("include");
  expect(fetchMock.mock.calls[1][1]?.headers).toMatchObject({
    "X-CSRF-Token": "issued",
  });
  expect(fetchMock.mock.calls[2][1]?.headers).toMatchObject({
    "X-CSRF-Token": "rotated",
  });
});
it("does not rotate on invalid credentials", async () => {
  fetchMock.mockResolvedValueOnce(fail());
  await expect(signIn("login", {})).rejects.toMatchObject({ status: 401 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it("shares one refresh and retries writes with the new CSRF cookie", async () => {
  let count = 0;
  fetchMock.mockImplementation(async (url) => {
    if (url === "/api/auth/refresh") {
      document.cookie = "cf_csrf_token=fresh";
      return ok();
    }
    return ++count <= 6 ? fail() : ok();
  });
  await Promise.all(Array.from({ length: 6 }, () => api("/example", {})));
  expect(
    fetchMock.mock.calls.filter(([url]) => url === "/api/auth/refresh"),
  ).toHaveLength(1);
  expect(count).toBe(12);
  expect(fetchMock.mock.calls.at(-1)?.[1]?.headers).toMatchObject({
    "X-CSRF-Token": "fresh",
  });
});
it("stops after one retry", async () => {
  fetchMock
    .mockResolvedValueOnce(fail())
    .mockResolvedValueOnce(ok())
    .mockResolvedValueOnce(fail());
  await expect(me()).rejects.toMatchObject({ status: 401 });
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
it("rejects all waiting requests if refresh fails", async () => {
  fetchMock.mockImplementation(async () => fail());
  const results = await Promise.allSettled([me(), me(), me()]);
  expect(results.every((r) => r.status === "rejected")).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(4);
});
it("does not refresh on a role denial", async () => {
  fetchMock.mockResolvedValueOnce(fail(403, "FORBIDDEN"));
  await expect(api("/auth/admin-check")).rejects.toMatchObject({ status: 403 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it("retries only an explicit CSRF rejection once", async () => {
  fetchMock.mockImplementation(async () => fail(403, "CSRF_TOKEN_INVALID"));
  await expect(logout()).rejects.toMatchObject({ status: 403 });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
it("does not spend refresh rate limit on anonymous visits", async () => {
  document.cookie = "";
  fetchMock.mockResolvedValueOnce(fail());
  await expect(me()).rejects.toMatchObject({ status: 401 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it("restricts each account to its own role page", () => {
  for (const role of Object.keys(roles) as (keyof typeof roles)[]) {
    for (const [other, [slug]] of Object.entries(areas))
      expect(canView(role, slug)).toBe(other === role);
  }
});

it("replays PATCH with the original nullable payload and fresh CSRF after expiry", async () => {
  fetchMock
    .mockResolvedValueOnce(fail())
    .mockImplementationOnce(async () => {
      document.cookie = "cf_csrf_token=renewed";
      return ok();
    })
    .mockResolvedValueOnce(ok());
  await api("/patients/me", { phone: null }, "PATCH");
  const options = fetchMock.mock.calls[2][1];
  expect(options?.method).toBe("PATCH");
  expect(options?.headers).toMatchObject({ "X-CSRF-Token": "renewed" });
  expect(options?.body).toBe('{"phone":null}');
});
it("does not retry a write after an uncertain network failure", async () => {
  fetchMock.mockRejectedValueOnce(new TypeError("offline"));
  await expect(api("/appointments", {})).rejects.toThrow("offline");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("downloads an authenticated export as a blob and preserves pagination", async () => {
  fetchMock
    .mockResolvedValueOnce(
      new Response("total\r\n4", {
        headers: { "content-type": "text/csv; charset=utf-8" },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ success: true, data: { items: [] }, meta: { page: 3 } }),
    );
  expect(await (await api<Blob>("/analytics/export")).text()).toBe(
    "total\r\n4",
  );
  expect(await api("/analytics/audit")).toEqual({
    items: [],
    meta: { page: 3 },
  });
});
it("does not display server diagnostics or retry an ambiguous proxy failure", async () => {
  fetchMock.mockResolvedValueOnce(
    new Response("upstream details", { status: 502 }),
  );
  await expect(api("/appointments", {})).rejects.toMatchObject({
    status: 502,
    message: "The clinic service is unavailable. Please try again.",
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it("reuses another tab's refreshed session instead of rotating twice", async () => {
  fetchMock
    .mockResolvedValueOnce(ok())
    .mockImplementationOnce(async () => {
      document.cookie = "cf_csrf_token=changed";
      return fail();
    })
    .mockResolvedValueOnce(ok())
    .mockResolvedValueOnce(ok({ visits: [] }));
  await signIn("login", {});
  expect(await api("/appointments")).toEqual({ visits: [] });
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "/api/auth/login",
    "/api/appointments",
    "/api/auth/me",
    "/api/appointments",
  ]);
});
