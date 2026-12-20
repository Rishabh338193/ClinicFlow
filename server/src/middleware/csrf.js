import crypto from "node:crypto";
import env from "../config/env.js";
import AppError from "../utils/AppError.js";
import {
  ACCESS_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
} from "../utils/token.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function normalizeOrigin(rawUrl) {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return null;
  }
}

function isAllowedOrigin(candidateUrl) {
  const candidateOrigin = normalizeOrigin(candidateUrl);
  if (!candidateOrigin) {
    return false;
  }
  return candidateOrigin === normalizeOrigin(env.CLIENT_URL);
}

function timingSafeEqualString(a, b) {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Enforces CSRF protection for cookie-authenticated state-changing requests using
 * Origin/Referer verification plus double-submit CSRF token validation.
 * @type {import("express").RequestHandler}
 */
export function csrfProtection(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  // Validate Origin/Referer whenever sent by a browser.
  const originHeader = req.get("origin");
  const refererHeader = req.get("referer");
  if (originHeader && !isAllowedOrigin(originHeader)) {
    return next(new AppError("Cross-origin request rejected", 403, "CSRF_ORIGIN_MISMATCH"));
  }
  if (!originHeader && refererHeader && !isAllowedOrigin(refererHeader)) {
    return next(new AppError("Invalid request referer", 403, "CSRF_ORIGIN_MISMATCH"));
  }

  const hasAuthCookies = Boolean(
    req.cookies?.[ACCESS_COOKIE_NAME] || req.cookies?.[REFRESH_COOKIE_NAME]
  );

  // Public login/register or stateless Authorization Bearer requests without auth cookies do not require CSRF double-submit.
  if (!hasAuthCookies) {
    return next();
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.get("x-csrf-token");

  if (!cookieToken || !headerToken || !timingSafeEqualString(cookieToken, headerToken)) {
    return next(new AppError("Missing or invalid CSRF token", 403, "CSRF_TOKEN_INVALID"));
  }

  return next();
}

export default csrfProtection;
