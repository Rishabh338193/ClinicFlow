import { describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import env from "../../src/config/env.js";
import AppError from "../../src/utils/AppError.js";
import {
  buildCookieOptions,
  hashToken,
  parseDurationToMs,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} from "../../src/utils/token.js";
import { loginSchema, registerSchema } from "../../src/validation/auth.validation.js";
import { authorize } from "../../src/middleware/auth.js";
import { errorHandler } from "../../src/middleware/errorHandler.js";

describe("Phase A Unit Tests", () => {
  describe("Token & Cookie utilities", () => {
    it("parses valid duration strings accurately", () => {
      expect(parseDurationToMs("15m")).toBe(15 * 60 * 1000);
      expect(parseDurationToMs("7d")).toBe(7 * 24 * 60 * 60 * 1000);
      expect(parseDurationToMs("2h")).toBe(2 * 60 * 60 * 1000);
    });

    it("signs and verifies access and refresh tokens with separate secrets", () => {
      const accessToken = signAccessToken({ sub: "user-123", role: "PATIENT" });
      const refreshToken = signRefreshToken({ sub: "user-123", familyId: "fam-1" });

      const decodedAccess = verifyAccessToken(accessToken);
      expect(decodedAccess.sub).toBe("user-123");
      expect(decodedAccess.role).toBe("PATIENT");
      expect(decodedAccess.type).toBe("access");

      const decodedRefresh = verifyRefreshToken(refreshToken);
      expect(decodedRefresh.sub).toBe("user-123");
      expect(decodedRefresh.familyId).toBe("fam-1");
      expect(decodedRefresh.type).toBe("refresh");

      expect(() => verifyRefreshToken(accessToken)).toThrow();
      expect(() => verifyAccessToken(refreshToken)).toThrow();
    });

    it("rejects expired access tokens", () => {
      const expiredToken = jwt.sign(
        { sub: "user-123", role: "PATIENT", type: "access" },
        env.JWT_ACCESS_SECRET,
        {
          expiresIn: "-1s",
          issuer: "clinicflow-api",
          audience: "clinicflow-client",
        }
      );

      expect(() => verifyAccessToken(expiredToken)).toThrow(/expired/i);
    });

    it("produces deterministic SHA-256 hashes without storing plaintext", () => {
      const h1 = hashToken("sample-token");
      const h2 = hashToken("sample-token");
      expect(h1).toBe(h2);
      expect(h1).toHaveLength(64);
      expect(h1).not.toContain("sample-token");
    });

    it("builds secure cookie options in production and lax dev cookies otherwise", () => {
      const prodOpts = buildCookieOptions(900000, "/api/auth", {
        httpOnly: true,
        nodeEnv: "production",
      });
      expect(prodOpts).toEqual({
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/api/auth",
        maxAge: 900000,
      });

      const devOpts = buildCookieOptions(900000, "/", {
        httpOnly: true,
        nodeEnv: "development",
      });
      expect(devOpts.httpOnly).toBe(true);
      expect(devOpts.secure).toBe(false);
      expect(devOpts.sameSite).toBe("lax");
    });
  });

  describe("Auth validation schemas", () => {
    it("normalizes email and strips privileged role fields on registration", () => {
      const parsed = registerSchema.parse({
        name: "  Aarav Sharma ",
        email: "Aarav.Test@Example.COM ",
        password: "Password123",
        role: "SUPER_ADMIN",
      });

      expect(parsed.name).toBe("Aarav Sharma");
      expect(parsed.email).toBe("aarav.test@example.com");
      expect(parsed.role).toBeUndefined();
    });

    it("rejects weak passwords", () => {
      const result = registerSchema.safeParse({
        name: "Test Patient",
        email: "test@example.com",
        password: "weak",
      });
      expect(result.success).toBe(false);
    });

    it("validates login payload", () => {
      const parsed = loginSchema.parse({
        email: "USER@Example.com",
        password: "Password123",
      });
      expect(parsed.email).toBe("user@example.com");
    });
  });

  describe("Authorization & Error middleware", () => {
    it("allows authorized roles and rejects unauthorized roles", () => {
      const mw = authorize("CLINIC_ADMIN", "SUPER_ADMIN");

      const nextDenied = vi.fn();
      mw({ user: { id: "1", role: "PATIENT" } }, {}, nextDenied);
      expect(nextDenied.mock.calls[0][0]).toBeInstanceOf(AppError);
      expect(nextDenied.mock.calls[0][0].statusCode).toBe(403);

      const nextAllowed = vi.fn();
      mw({ user: { id: "2", role: "CLINIC_ADMIN" } }, {}, nextAllowed);
      expect(nextAllowed).toHaveBeenCalledWith();
    });

    it("formats AppError cleanly without leaking stack traces", () => {
      const jsonMock = vi.fn();
      const statusMock = vi.fn(() => ({ json: jsonMock }));
      const res = { status: statusMock };

      errorHandler(new AppError("Access denied", 403, "FORBIDDEN"), {}, res, () => {});
      expect(statusMock).toHaveBeenCalledWith(403);
      expect(jsonMock).toHaveBeenCalledWith({
        success: false,
        message: "Access denied",
        code: "FORBIDDEN",
      });
    });
  });
});
