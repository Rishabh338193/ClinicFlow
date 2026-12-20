import { validProduction } from "../../src/config/production.js";
import { describe, it, expect } from "vitest";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import env from "../../src/config/env.js";
import app from "../../src/app.js";
import {
  verifyAccessToken,
  verifyRefreshToken,
} from "../../src/utils/token.js";
import { createRateLimiter } from "../../src/middleware/rateLimiter.js";
import { passwordRules } from "../../src/validation/auth.validation.js";
import { clinicalWrite } from "../../src/validation/clinical.validation.js";

describe("Security boundaries", () => {
  it("requires secure production endpoints", () => {
    const password = randomUUID();
    const cfg = {
      CLIENT_URL: "https://clinic.example",
      JWT_ACCESS_SECRET: randomUUID(),
      JWT_REFRESH_SECRET: randomUUID(),
      DATABASE_URL: "postgresql://db.example/test?sslmode=verify-full",
      REDIS_URL: "rediss://:" + password + "@cache.example",
      MONGODB_URI:
        "mongodb://user:" + password + "@mongo.example/test?tls=true",
    };
    expect(validProduction(cfg)).toBe(true);
    for (const changes of [
      { CLIENT_URL: "http://clinic.example" },
      { DATABASE_URL: "postgresql://db.example/test" },
      { REDIS_URL: "redis://cache.example" },
      { MONGODB_URI: cfg.MONGODB_URI + "&tlsInsecure=true" },
    ])
      expect(validProduction({ ...cfg, ...changes })).toBe(false);
  });
  it("pins access and refresh algorithm, purpose, issuer, audience and expiry", () => {
    for (const [type, key, verify] of [
      ["access", env.JWT_ACCESS_SECRET, verifyAccessToken],
      ["refresh", env.JWT_REFRESH_SECRET, verifyRefreshToken],
    ]) {
      for (const override of [
        { issuer: "other" },
        { audience: "other" },
        { algorithm: "HS384" },
        { expiresIn: null },
        { type: "other" },
      ]) {
        const { type: purpose = type, ...options } = override;
        const config = {
          issuer: "clinicflow-api",
          audience: "clinicflow-client",
          expiresIn: "1m",
          ...options,
        };
        if (!config.expiresIn) delete config.expiresIn;
        const signed = jwt.sign(
          {
            type: purpose,
            sub: randomUUID(),
            familyId: randomUUID(),
            jti: randomUUID(),
          },
          key,
          config,
        );
        expect(() => verify(signed)).toThrow();
      }
    }
  });
  it("blocks missing sessions before accessing protected resources", async () => {
    for (const path of [
      "clinics",
      "appointments",
      "patients/me",
      "doctors",
      "analytics",
      "queues",
      "clinical/" + randomUUID(),
    ])
      await request(app)
        .get("/api/" + path)
        .expect(401);
  });
  it("enforces the bcrypt byte boundary", () => {
    expect(passwordRules.safeParse("Az12" + "é".repeat(34)).success).toBe(true);
    expect(passwordRules.safeParse("Az12" + "é".repeat(35)).success).toBe(
      false,
    );
  });
  it("rejects malformed and oversized JSON without reflecting content", async () => {
    for (const [body, status] of [
      ['{"marker":', 400],
      [JSON.stringify({ marker: "x".repeat(102401) }), 413],
    ]) {
      const response = await request(app)
        .post("/api/auth/login")
        .type("json")
        .send(body)
        .expect(status);
      expect(response.text).not.toContain("marker");
      expect(response.headers["cache-control"]).toContain("no-store");
      expect(response.headers["content-security-policy"]).toContain(
        "frame-ancestors 'none'",
      );
    }
  });
  it("does not trust Host as an allowed origin or reflect unmatched paths", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Host", "other.invalid")
      .set("Origin", "http://other.invalid")
      .send({})
      .expect(403);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect(
      (await request(app).get("/%3Cmark%3E").expect(404)).text,
    ).not.toContain("mark");
  });
  it("rejects document operators and client ownership fields", () => {
    const note = {
      version: 0,
      operationId: randomUUID(),
      document: "note",
      action: "save",
      fields: { chiefComplaint: "Synthetic" },
    };
    expect(clinicalWrite.safeParse(note).success).toBe(true);
    for (const extra of [
      { patientId: randomUUID() },
      { fields: { chiefComplaint: { $ne: null } } },
      { $set: {} },
    ])
      expect(clinicalWrite.safeParse({ ...note, ...extra }).success).toBe(
        false,
      );
  });
  it("shares a throttling budget across auth endpoints", async () => {
    const router = express();
    router.post(
      ["/login", "/register"],
      createRateLimiter({ max: 1, windowMs: 60000, message: "Limited" }),
      (_req, res) => res.sendStatus(204),
    );
    await request(router).post("/login").expect(204);
    const limit = await request(router).post("/register").expect(429);
    expect(limit.body.code).toBe("RATE_LIMIT_EXCEEDED");
  });
});
