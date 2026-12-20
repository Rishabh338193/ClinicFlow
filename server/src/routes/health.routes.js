import { redisHealth } from "../config/redis.js";
import { Router } from "express";
import { checkDatabaseHealth } from "../config/db.js";
import { mongoHealth } from "../config/mongo.js";

const router = Router();
router.get("/", async (_req, res) => {
  const [postgres, mongodb, redis] = await Promise.all([
    checkDatabaseHealth().then(
      () => true,
      () => false,
    ),
    mongoHealth(),
    redisHealth(),
  ]);
  const ready = postgres && mongodb !== "unavailable";
  return res.status(ready ? 200 : 503).json({
    status: ready && redis !== "unavailable" ? "ok" : "degraded",
    message: ready
      ? "ClinicFlow API is running"
      : "ClinicFlow API is running, database unavailable",
    database: postgres ? "connected" : "disconnected",
    mongodb,
    redis,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});
export default router;
