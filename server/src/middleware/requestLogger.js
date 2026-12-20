import crypto from "node:crypto";
import env from "../config/env.js";

/**
 * Logs HTTP requests and response timings without printing sensitive headers, cookies, or payloads.
 * @type {import("express").RequestHandler}
 */
export function requestLogger(req, res, next) {
  if (env.NODE_ENV === "test") {
    return next();
  }

  const requestId = crypto.randomUUID();
  const startNs = process.hrtime.bigint();
  req.requestId = String(requestId);
  res.setHeader("X-Request-Id", req.requestId);

  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
    const safePath = req.route?.path ?? "unmatched";
    console.info(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        requestId: req.requestId,
        method: req.method,
        path: safePath,
        statusCode: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
      })
    );
  });

  next();
}

export default requestLogger;
