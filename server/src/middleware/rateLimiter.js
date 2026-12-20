import { rateLimit } from "express-rate-limit";
import env from "../config/env.js";

/**
 * Creates a standardized JSON rate-limiter middleware.
 * @param {{ windowMs: number, max: number, message: string }} options
 */
export function createRateLimiter({ windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      message,
      code: "RATE_LIMIT_EXCEEDED",
    },
  });
}

export const apiRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === "test" ? 1000 : 200,
  message: "Too many requests from this IP. Please try again later.",
});

export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === "test" ? 200 : 20,
  message: "Too many authentication attempts. Please try again in 15 minutes.",
});
