import { queueEvents } from "../realtime/events.js";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import prisma from "../config/db.js";
import env from "../config/env.js";
import AppError from "../utils/AppError.js";
import {
  hashToken,
  parseDurationToMs,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from "../utils/token.js";

const DUMMY_BCRYPT_HASH = bcrypt.hashSync(crypto.randomUUID(), env.BCRYPT_SALT_ROUNDS);

/**
 * Strips sensitive fields before returning a user object in API responses.
 * @param {object} user
 */
export function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt,
  };
}

/**
 * Registers a new patient account. Public registration always enforces the PATIENT role.
 */
export async function registerPatient({ name, email, password, phone, userAgent, ipAddress }) {
  // Hash before inserting. The unique constraint handles concurrent submissions too.
  const passwordHash = await bcrypt.hash(password, env.BCRYPT_SALT_ROUNDS);
  const familyId = crypto.randomUUID();
  const refreshExpiresAt = new Date(Date.now() + parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN));

  const result = await prisma
    .$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name,
          email,
          passwordHash,
          phone: phone || null,
          role: "PATIENT",
        },
      });

      const accessToken = signAccessToken({ sub: user.id, role: user.role, familyId });
      const refreshToken = signRefreshToken({ sub: user.id, familyId });

      await tx.refreshToken.create({
        data: {
          tokenHash: hashToken(refreshToken),
          userId: user.id,
          familyId,
          expiresAt: refreshExpiresAt,
          userAgent: userAgent || null,
          ipAddress: ipAddress || null,
        },
      });

      return { user: sanitizeUser(user), accessToken, refreshToken };
    })
    .catch((error) => {
      if (error.code !== "P2002") throw error;
      throw new AppError(
        "Unable to register. Check your details or sign in.",
        409,
        "REGISTRATION_UNAVAILABLE",
      );
    });

  return result;
}

/**
 * Authenticates a user by email and password and issues a new token family.
 */
export async function loginUser({ email, password, userAgent, ipAddress }) {
  const user = await prisma.user.findUnique({
    where: { email },
  });

  const passwordToCompare = user ? user.passwordHash : DUMMY_BCRYPT_HASH;
  const isPasswordValid = await bcrypt.compare(password, passwordToCompare);

  if (!user || !isPasswordValid) {
    throw new AppError("Invalid email or password", 401, "INVALID_CREDENTIALS");
  }

  if (!user.isActive) {
    throw new AppError("Account has been deactivated", 403, "ACCOUNT_INACTIVE");
  }

  const familyId = crypto.randomUUID();
  const accessToken = signAccessToken({ sub: user.id, role: user.role, familyId });
  const refreshToken = signRefreshToken({ sub: user.id, familyId });
  const refreshExpiresAt = new Date(Date.now() + parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN));

  await prisma.refreshToken.create({
    data: {
      tokenHash: hashToken(refreshToken),
      userId: user.id,
      familyId,
      expiresAt: refreshExpiresAt,
      userAgent: userAgent || null,
      ipAddress: ipAddress || null,
    },
  });

  return {
    user: sanitizeUser(user),
    accessToken,
    refreshToken,
  };
}

/**
 * Rotates a valid refresh token and revokes the entire token family if reuse is detected.
 */
export async function refreshSession({ rawRefreshToken, userAgent, ipAddress }) {
  if (!rawRefreshToken) {
    throw new AppError("Refresh token is required", 401, "UNAUTHORIZED");
  }

  let decoded;
  try {
    decoded = verifyRefreshToken(rawRefreshToken);
  } catch {
    throw new AppError("Invalid or expired refresh token", 401, "INVALID_REFRESH_TOKEN");
  }

  if (decoded.type !== "refresh" || !decoded.sub || !decoded.familyId) {
    throw new AppError("Invalid refresh token payload", 401, "INVALID_REFRESH_TOKEN");
  }

  const incomingHash = hashToken(rawRefreshToken);
  const storedToken = await prisma.refreshToken.findUnique({
    where: { tokenHash: incomingHash },
    include: { user: true },
  });

  if (
    !storedToken ||
    storedToken.userId !== decoded.sub ||
    storedToken.familyId !== decoded.familyId
  ) {
    throw new AppError("Refresh token not recognized", 401, "INVALID_REFRESH_TOKEN");
  }

  // Reuse detection: a previously rotated or revoked token was replayed.
  if (storedToken.revokedAt !== null) {
    await revokeFamily(storedToken.familyId);
    throw new AppError(
      "Refresh token reuse detected. Please log in again.",
      401,
      "TOKEN_REUSE_DETECTED",
    );
  }

  if (storedToken.expiresAt <= new Date()) {
    await prisma.refreshToken.update({
      where: { id: storedToken.id },
      data: { revokedAt: new Date() },
    });
    throw new AppError("Refresh token has expired", 401, "REFRESH_TOKEN_EXPIRED");
  }

  if (!storedToken.user.isActive) {
    throw new AppError("Account has been deactivated", 403, "ACCOUNT_INACTIVE");
  }

  const nextAccessToken = signAccessToken({
    familyId: storedToken.familyId,
    sub: storedToken.user.id,
    role: storedToken.user.role,
  });
  const nextRefreshToken = signRefreshToken({
    sub: storedToken.user.id,
    familyId: storedToken.familyId,
  });
  const nextTokenHash = hashToken(nextRefreshToken);
  const nextExpiresAt = new Date(Date.now() + parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN));

  const rotated = await prisma.$transaction(async (tx) => {
    const updateResult = await tx.refreshToken.updateMany({
      where: {
        id: storedToken.id,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
        replacedByTokenHash: nextTokenHash,
      },
    });

    // If count === 0, a concurrent request already rotated this token.
    if (updateResult.count === 0) {
      await tx.refreshToken.updateMany({
        where: { familyId: storedToken.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return false;
    }

    await tx.refreshToken.create({
      data: {
        tokenHash: nextTokenHash,
        userId: storedToken.user.id,
        familyId: storedToken.familyId,
        expiresAt: nextExpiresAt,
        userAgent: userAgent || null,
        ipAddress: ipAddress || null,
      },
    });

    return true;
  });

  if (!rotated) {
    queueEvents.emit("revoked", storedToken.familyId);
    throw new AppError(
      "Refresh token was already consumed. Please log in again.",
      401,
      "TOKEN_REUSE_DETECTED",
    );
  }

  return {
    user: sanitizeUser(storedToken.user),
    accessToken: nextAccessToken,
    refreshToken: nextRefreshToken,
  };
}

/**
 * Revokes the presented refresh token if active so it cannot be reused after logout.
 */
export async function logoutUser({ rawRefreshToken }) {
  if (!rawRefreshToken) {
    return;
  }

  const tokenHash = hashToken(rawRefreshToken);
  const session = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    select: { familyId: true },
  });
  if (!session) return;
  await revokeFamily(session.familyId);
}

// Wait for a concurrent rotation, then take a fresh READ COMMITTED snapshot
// so the newly inserted token is covered by logout/replay revocation too.
async function revokeFamily(familyId) {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "RefreshToken" WHERE "familyId"=${familyId} AND "revokedAt" IS NULL FOR UPDATE`;
    await tx.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });
  queueEvents.emit("revoked", familyId);
}
