import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import prisma from "../../src/config/db.js";
import env from "../../src/config/env.js";

const testPrefix = `phasea.test.${crypto.randomUUID().slice(0, 8)}`;

function makeTestEmail(label) {
  return `${testPrefix}.${label}@clinicflow.example`;
}

function getCookieMap(setCookieHeaders = []) {
  const map = {};
  for (const header of setCookieHeaders) {
    const [pair] = header.split(";");
    const eqIdx = pair.indexOf("=");
    if (eqIdx > 0) {
      map[pair.slice(0, eqIdx).trim()] = pair.slice(eqIdx + 1).trim();
    }
  }
  return map;
}

describe("Phase A Integration Tests (PostgreSQL + Express)", () => {
  afterAll(async () => {
    await prisma.user.deleteMany({
      where: {
        email: {
          startsWith: testPrefix,
        },
      },
    });
    await prisma.$disconnect();
  });

  it("GET /api/health confirms API and Neon PostgreSQL connectivity", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.database).toBe("connected");
    expect(res.body.message).toBe("ClinicFlow API is running");
  });

  it("registers a new patient, hashes password, sets secure cookies, and enforces PATIENT role", async () => {
    const email = makeTestEmail("patient1");
    const rawPassword = "Password123";
    const res = await request(app).post("/api/auth/register").send({
      name: "Priya Verma",
      email,
      password: rawPassword,
      phone: "+91 9876543210",
      role: "SUPER_ADMIN",
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe(email);
    expect(res.body.data.user.role).toBe("PATIENT");
    expect(res.body.data.user.passwordHash).toBeUndefined();

    // Verify password is stored as a bcrypt hash, never plaintext
    const dbUser = await prisma.user.findUnique({ where: { email } });
    expect(dbUser.passwordHash).not.toBe(rawPassword);
    expect(dbUser.passwordHash).toMatch(/^\$2[aby]\$/);

    const cookies = res.headers["set-cookie"] || [];
    expect(
      cookies.some(
        (c) =>
          c.startsWith("cf_access_token=") &&
          c.includes("HttpOnly") &&
          c.includes("SameSite=Lax")
      )
    ).toBe(true);
    expect(
      cookies.some(
        (c) =>
          c.startsWith("cf_refresh_token=") &&
          c.includes("HttpOnly") &&
          c.includes("Path=/api/auth")
      )
    ).toBe(true);
    expect(cookies.some((c) => c.startsWith("cf_csrf_token="))).toBe(true);
  });

  it("prevents duplicate email registration with 409 Conflict", async () => {
    const email = makeTestEmail("patient1");
    const res = await request(app).post("/api/auth/register").send({
      name: "Duplicate User",
      email: email.toUpperCase(),
      password: "Password123",
    });

    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe("REGISTRATION_UNAVAILABLE");
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("rejects invalid registration input with 400 validation errors", async () => {
    const res = await request(app).post("/api/auth/register").send({
      name: "A",
      email: "not-an-email",
      password: "123",
    });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    expect(Array.isArray(res.body.errors)).toBe(true);
  });

  it("rejects invalid credentials on login", async () => {
    const email = makeTestEmail("patient1");
    const res = await request(app).post("/api/auth/login").send({
      email,
      password: "WrongPassword99",
    });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe("INVALID_CREDENTIALS");
  });

  it("allows login, protected route access, rejects expired tokens, and enforces RBAC", async () => {
    const email = makeTestEmail("patient2");
    await request(app).post("/api/auth/register").send({
      name: "Rohan Mehta",
      email,
      password: "Password123",
    });

    // Unauthenticated access must fail
    const unauthRes = await request(app).get("/api/auth/me");
    expect(unauthRes.status).toBe(401);

    // Tampered token must fail
    const tamperedRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", "Bearer invalid.jwt.token");
    expect(tamperedRes.status).toBe(401);

    // Expired access token must fail
    const expiredAccessToken = jwt.sign(
      { sub: "00000000-0000-0000-0000-000000000000", role: "PATIENT", type: "access" },
      env.JWT_ACCESS_SECRET,
      {
        expiresIn: "-5s",
        issuer: "clinicflow-api",
        audience: "clinicflow-client",
      }
    );
    const expiredRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${expiredAccessToken}`);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.code).toBe("INVALID_TOKEN");

    // Cookie-based authenticated session
    const agent = request.agent(app);
    const loginRes = await agent.post("/api/auth/login").send({
      email,
      password: "Password123",
    });
    expect(loginRes.status).toBe(200);

    const meRes = await agent.get("/api/auth/me");
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe(email);
    expect(meRes.body.data.user.role).toBe("PATIENT");

    // Patient must be rejected from admin-only route (403 Forbidden)
    const adminDenied = await agent.get("/api/auth/admin-check");
    expect(adminDenied.status).toBe(403);
    expect(adminDenied.body.code).toBe("FORBIDDEN");
  });

  it("allows authorized admin access on RBAC-protected endpoint", async () => {
    const email = makeTestEmail("admin1");
    await request(app).post("/api/auth/register").send({
      name: "Clinic Admin",
      email,
      password: "Password123",
    });

    await prisma.user.update({
      where: { email },
      data: { role: "CLINIC_ADMIN" },
    });

    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({
      email,
      password: "Password123",
    });

    const adminRes = await agent.get("/api/auth/admin-check");
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.data.role).toBe("CLINIC_ADMIN");
  });

  it("enforces CSRF protection on cookie-authenticated state-changing endpoints", async () => {
    const email = makeTestEmail("csrf");
    const regRes = await request(app).post("/api/auth/register").send({
      name: "CSRF Patient",
      email,
      password: "Password123",
    });

    const cookies = getCookieMap(regRes.headers["set-cookie"]);

    // Missing X-CSRF-Token header when cookies are attached -> 403
    const missingCsrf = await request(app)
      .post("/api/auth/logout")
      .set("Cookie", [
        `cf_access_token=${cookies.cf_access_token}`,
        `cf_csrf_token=${cookies.cf_csrf_token}`,
      ]);
    expect(missingCsrf.status).toBe(403);
    expect(missingCsrf.body.code).toBe("CSRF_TOKEN_INVALID");

    // Cross-origin Origin header -> 403
    const badOrigin = await request(app)
      .post("/api/auth/logout")
      .set("Origin", "https://evil-attacker.example")
      .set("X-CSRF-Token", cookies.cf_csrf_token)
      .set("Cookie", [
        `cf_access_token=${cookies.cf_access_token}`,
        `cf_csrf_token=${cookies.cf_csrf_token}`,
      ]);
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.body.code).toBe("CSRF_ORIGIN_MISMATCH");

    // Valid X-CSRF-Token + allowed origin -> 200
    const validCsrf = await request(app)
      .post("/api/auth/logout")
      .set("Origin", env.CLIENT_URL)
      .set("X-CSRF-Token", cookies.cf_csrf_token)
      .set("Cookie", [
        `cf_access_token=${cookies.cf_access_token}`,
        `cf_refresh_token=${cookies.cf_refresh_token}`,
        `cf_csrf_token=${cookies.cf_csrf_token}`,
      ]);
    expect(validCsrf.status).toBe(200);
  });

  it("rotates refresh tokens and revokes token family upon reuse detection", async () => {
    const email = makeTestEmail("rotate");
    const regRes = await request(app).post("/api/auth/register").send({
      name: "Rotation User",
      email,
      password: "Password123",
    });

    const firstCookies = getCookieMap(regRes.headers["set-cookie"]);
    const firstRefreshToken = firstCookies.cf_refresh_token;
    const firstCsrf = firstCookies.cf_csrf_token;
    expect(firstRefreshToken).toBeTruthy();

    // Legitimate refresh rotates token
    const refreshRes1 = await request(app)
      .post("/api/auth/refresh")
      .set("X-CSRF-Token", firstCsrf)
      .set("Cookie", [
        `cf_refresh_token=${firstRefreshToken}`,
        `cf_csrf_token=${firstCsrf}`,
      ]);
    expect(refreshRes1.status).toBe(200);

    const secondCookies = getCookieMap(refreshRes1.headers["set-cookie"]);
    const secondRefreshToken = secondCookies.cf_refresh_token;
    const secondCsrf = secondCookies.cf_csrf_token;
    expect(secondRefreshToken).toBeTruthy();
    expect(secondRefreshToken).not.toBe(firstRefreshToken);

    // Replaying the old (rotated) refresh token triggers reuse detection
    const replayRes = await request(app)
      .post("/api/auth/refresh")
      .set("X-CSRF-Token", firstCsrf)
      .set("Cookie", [
        `cf_refresh_token=${firstRefreshToken}`,
        `cf_csrf_token=${firstCsrf}`,
      ]);
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.code).toBe("TOKEN_REUSE_DETECTED");

    // Even the newer token in the same compromised family is now revoked
    const compromisedRes = await request(app)
      .post("/api/auth/refresh")
      .set("X-CSRF-Token", secondCsrf)
      .set("Cookie", [
        `cf_refresh_token=${secondRefreshToken}`,
        `cf_csrf_token=${secondCsrf}`,
      ]);
    expect(compromisedRes.status).toBe(401);
  });

  it("handles concurrent refresh requests safely so at most one rotation succeeds", async () => {
    const email = makeTestEmail("concurrent");
    const regRes = await request(app).post("/api/auth/register").send({
      name: "Concurrent Refresh User",
      email,
      password: "Password123",
    });

    const cookies = getCookieMap(regRes.headers["set-cookie"]);
    const cookieHeader = [
      `cf_refresh_token=${cookies.cf_refresh_token}`,
      `cf_csrf_token=${cookies.cf_csrf_token}`,
    ];

    const [r1, r2] = await Promise.all([
      request(app)
        .post("/api/auth/refresh")
        .set("X-CSRF-Token", cookies.cf_csrf_token)
        .set("Cookie", cookieHeader),
      request(app)
        .post("/api/auth/refresh")
        .set("X-CSRF-Token", cookies.cf_csrf_token)
        .set("Cookie", cookieHeader),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);
  });

  it("revokes refresh token on logout and clears cookies", async () => {
    const email = makeTestEmail("logout");
    const regRes = await request(app).post("/api/auth/register").send({
      name: "Logout User",
      email,
      password: "Password123",
    });

    const cookies = getCookieMap(regRes.headers["set-cookie"]);

    const logoutRes = await request(app)
      .post("/api/auth/logout")
      .set("X-CSRF-Token", cookies.cf_csrf_token)
      .set("Cookie", [
        `cf_refresh_token=${cookies.cf_refresh_token}`,
        `cf_csrf_token=${cookies.cf_csrf_token}`,
      ]);
    expect(logoutRes.status).toBe(200);
    await request(app).get("/api/auth/me").auth(cookies.cf_access_token,{type:"bearer"}).expect(401);

    const afterLogoutRefresh = await request(app)
      .post("/api/auth/refresh")
      .set("X-CSRF-Token", cookies.cf_csrf_token)
      .set("Cookie", [
        `cf_refresh_token=${cookies.cf_refresh_token}`,
        `cf_csrf_token=${cookies.cf_csrf_token}`,
      ]);
    expect(afterLogoutRefresh.status).toBe(401);
  });

  it("creates one account and one session under concurrent registration",async()=>{
    const email=makeTestEmail("race-signup");
    const send=()=>request(app).post("/api/auth/register").send({name:"QA Account",email,password:crypto.randomUUID()+"Az3"});
    const results=await Promise.all([send(),send()]);
    expect(results.map(r=>r.status).sort()).toEqual([201,409]);
    expect(results.find(r=>r.status===409).body.code).toBe("REGISTRATION_UNAVAILABLE");
    expect(await prisma.refreshToken.count({where:{user:{email}}})).toBe(1);
  });

  it("returns 404 JSON envelope for unknown routes", async () => {
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe("NOT_FOUND");
  });
});
