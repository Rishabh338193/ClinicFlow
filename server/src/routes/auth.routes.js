import { portfolio } from "../config/env.js";
import { Router } from "express";
import {
  adminAccessCheck,
  getCsrf,
  getMe,
  login,
  logout,
  refresh,
  register,
} from "../controllers/auth.controller.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { authRateLimiter } from "../middleware/rateLimiter.js";
import validate from "../middleware/validate.js";
import { loginSchema, registerSchema } from "../validation/auth.validation.js";

const router = Router();

router.get("/csrf", getCsrf);
if (!portfolio) router.post("/register", authRateLimiter, validate(registerSchema), register);
router.post("/login", authRateLimiter, validate(loginSchema), login);
router.post("/refresh", authRateLimiter, refresh);
router.post("/logout", logout);
router.get("/me", authenticate, getMe);
router.get("/admin-check", authenticate, authorize("CLINIC_ADMIN", "SUPER_ADMIN"), adminAccessCheck);

export default router;
