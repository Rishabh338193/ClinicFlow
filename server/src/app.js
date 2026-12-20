import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import env from "./config/env.js";
import requestLogger from "./middleware/requestLogger.js";
import csrfProtection from "./middleware/csrf.js";
import { apiRateLimiter } from "./middleware/rateLimiter.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import healthRoutes from "./routes/health.routes.js";
import authRoutes from "./routes/auth.routes.js";
import clinicRoutes from "./routes/clinic.routes.js";
import doctorRoutes from "./routes/doctor.routes.js";
import patientRoutes from "./routes/patient.routes.js";
import appointmentRoutes from "./routes/appointment.routes.js";
import analyticsRoutes from "./routes/analytics.routes.js";
import queueRoutes from "./routes/queue.routes.js";
import clinicalRoutes from "./routes/clinical.routes.js";

const app = express();

app.disable("x-powered-by");

// Security headers
app.use(
  helmet({
    strictTransportSecurity:
      env.NODE_ENV === "production" ? { maxAge: 31536000 } : false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        upgradeInsecureRequests: env.NODE_ENV === "production" ? [] : null,
      },
    },
  }),
);
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

// Frontend communication allowlist
app.use(
  cors({
    origin: (origin, done) => done(null, origin === env.CLIENT_URL),
    credentials: true,
  }),
);

// Request logging (redacts headers, cookies, and payloads)
app.use(requestLogger);

// General API rate limit
app.use("/api", apiRateLimiter);

// Request parsing with safe payload limits
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

// CSRF protection for cookie-authenticated state-changing endpoints
app.use(csrfProtection);

// Routes
app.use("/api/health", healthRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/clinics", clinicRoutes);
app.use("/api/doctors", doctorRoutes);
app.use("/api/patients", patientRoutes);
app.use("/api/appointments", appointmentRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/queues", queueRoutes);
app.use("/api/clinical", clinicalRoutes);

// 404 and centralized error handling
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
