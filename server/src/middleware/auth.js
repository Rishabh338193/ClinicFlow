import prisma from "../config/db.js";
import AppError from "../utils/AppError.js";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "../utils/token.js";

/**
 * Extracts a JWT access token from HTTP-only cookies or the Authorization Bearer header.
 * @param {import("express").Request} req
 * @returns {string | null}
 */
function extractAccessToken(req) {
  const cookieToken = req.cookies?.[ACCESS_COOKIE_NAME];
  if (cookieToken) {
    return cookieToken;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim() || null;
  }

  return null;
}

/**
 * Authenticates requests via access JWT and attaches sanitized user context to req.user.
 * @type {import("express").RequestHandler}
 */
export async function authenticate(req, _res, next) {
  try {
    const token = extractAccessToken(req);
    if (!token) {
      return next(new AppError("Authentication required", 401, "UNAUTHORIZED"));
    }

    const decoded = verifyAccessToken(token);
    if (
      decoded.type !== "access" ||
      !decoded.sub ||
      typeof decoded.familyId !== "string" ||
      !decoded.familyId
    ) {
      return next(
        new AppError("Invalid authentication token", 401, "INVALID_TOKEN"),
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    if (!user) {
      return next(
        new AppError("Account no longer exists", 401, "UNAUTHORIZED"),
      );
    }

    if (!user.isActive) {
      return next(
        new AppError("Account has been deactivated", 403, "ACCOUNT_INACTIVE"),
      );
    }

    const active = await prisma.refreshToken.findFirst({
      where: {
        familyId: decoded.familyId,
        userId: user.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    if (!active)
      return next(new AppError("Session expired", 401, "UNAUTHORIZED"));
    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Restricts route access to users whose role is included in allowedRoles.
 * Must be placed after authenticate().
 * @param {...string} allowedRoles
 * @returns {import("express").RequestHandler}
 */
export function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError("Authentication required", 401, "UNAUTHORIZED"));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          "You do not have permission to perform this action",
          403,
          "FORBIDDEN",
        ),
      );
    }

    return next();
  };
}
