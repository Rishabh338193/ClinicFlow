import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import env from "../config/env.js";

export const ACCESS_COOKIE_NAME = "cf_access_token";
export const REFRESH_COOKIE_NAME = "cf_refresh_token";
export const CSRF_COOKIE_NAME = "cf_csrf_token";

/**
 * Parses a duration string like "15m", "7d", "1h", or "30s" into milliseconds.
 * @param {string} duration
 * @returns {number}
 */
export function parseDurationToMs(duration) {
  const match = /^(\d+)([smhd])$/.exec(duration.trim());
  if (!match) {
    throw new Error(`Unsupported duration format: ${duration}`);
  }
  const value = Number(match[1]);
  const unit = match[2];
  const multipliers = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return value * multipliers[unit];
}

/**
 * Signs a short-lived JWT access token.
 * @param {{ sub: string, role: string }} payload
 * @returns {string}
 */
export function signAccessToken({ sub, role, familyId }) {
  return jwt.sign({ sub, role, familyId, type: "access" }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    issuer: "clinicflow-api",
    audience: "clinicflow-client",
  });
}

/**
 * Signs a long-lived JWT refresh token with a unique jti so every rotation produces a distinct hash.
 * @param {{ sub: string, familyId: string }} payload
 * @returns {string}
 */
export function signRefreshToken({ sub, familyId }) {
  return jwt.sign(
    { sub, familyId, jti: crypto.randomUUID(), type: "refresh" },
    env.JWT_REFRESH_SECRET,
    {
      expiresIn: env.JWT_REFRESH_EXPIRES_IN,
      issuer: "clinicflow-api",
      audience: "clinicflow-client",
    }
  );
}

/**
 * Verifies an access token and returns its decoded payload.
 * @param {string} token
 * @returns {jwt.JwtPayload}
 */
export function verifyAccessToken(token) {
  const claims = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ["HS256"],
    issuer: "clinicflow-api",
    audience: "clinicflow-client",
  });
  if (claims.type !== "access" || typeof claims.sub !== "string" || !Number.isInteger(claims.exp))
    throw new jwt.JsonWebTokenError("Invalid token claims");
  return claims;
}

/**
 * Verifies a refresh token and returns its decoded payload.
 * @param {string} token
 * @returns {jwt.JwtPayload}
 */
export function verifyRefreshToken(token) {
  const claims = jwt.verify(token, env.JWT_REFRESH_SECRET, {
    algorithms: ["HS256"],
    issuer: "clinicflow-api",
    audience: "clinicflow-client",
  });
  if (claims.type !== "refresh" || typeof claims.sub !== "string" || !Number.isInteger(claims.exp))
    throw new jwt.JsonWebTokenError("Invalid token claims");
  return claims;
}

/**
 * Hashes a raw token using SHA-256 before database storage.
 * @param {string} rawToken
 * @returns {string}
 */
export function hashToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

/**
 * Generates a cryptographically strong CSRF token for double-submit cookie verification.
 * @returns {string}
 */
export function generateCsrfToken() {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * Builds cookie options for authentication and CSRF cookies.
 * @param {number} maxAgeMs
 * @param {string} [cookiePath="/"]
 * @param {{ httpOnly?: boolean, nodeEnv?: string }} [options]
 * @returns {import("express").CookieOptions}
 */
export function buildCookieOptions(
  maxAgeMs,
  cookiePath = "/",
  { httpOnly = true, nodeEnv = env.NODE_ENV } = {}
) {
  const isProd = nodeEnv === "production";
  return {
    httpOnly,
    secure: isProd,
    sameSite: "lax",
    path: cookiePath,
    maxAge: maxAgeMs,
  };
}

/**
 * Attaches access, refresh, and double-submit CSRF cookies to the response.
 * @param {import("express").Response} res
 * @param {string} accessToken
 * @param {string} refreshToken
 * @returns {string} The generated CSRF token
 */
export function setAuthCookies(res, accessToken, refreshToken) {
  const accessMaxAge = parseDurationToMs(env.JWT_ACCESS_EXPIRES_IN);
  const refreshMaxAge = parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN);
  const csrfToken = generateCsrfToken();

  res.cookie(ACCESS_COOKIE_NAME, accessToken, buildCookieOptions(accessMaxAge, "/"));
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, buildCookieOptions(refreshMaxAge, "/api/auth"));
  res.cookie(
    CSRF_COOKIE_NAME,
    csrfToken,
    buildCookieOptions(refreshMaxAge, "/", { httpOnly: false })
  );

  return csrfToken;
}

/**
 * Sets a standalone CSRF cookie (e.g., via GET /api/auth/csrf).
 * @param {import("express").Response} res
 * @returns {string}
 */
export function setCsrfCookie(res) {
  const csrfToken = generateCsrfToken();
  const maxAge = parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN);
  res.cookie(CSRF_COOKIE_NAME, csrfToken, buildCookieOptions(maxAge, "/", { httpOnly: false }));
  return csrfToken;
}

/**
 * Clears authentication and CSRF cookies from the response.
 * @param {import("express").Response} res
 */
export function clearAuthCookies(res) {
  const isProd = env.NODE_ENV === "production";
  res.clearCookie(ACCESS_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
  });
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/api/auth",
  });
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: isProd,
    sameSite: "lax",
    path: "/",
  });
}
