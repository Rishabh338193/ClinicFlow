import asyncHandler from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/apiResponse.js";
import {
  REFRESH_COOKIE_NAME,
  clearAuthCookies,
  setAuthCookies,
  setCsrfCookie,
} from "../utils/token.js";
import {
  loginUser,
  logoutUser,
  refreshSession,
  registerPatient,
} from "../services/auth.service.js";

function extractRequestMeta(req) {
  return {
    userAgent: req.get("user-agent")?.slice(0,256) || null,
    ipAddress: req.ip || null,
  };
}

export const register = asyncHandler(async (req, res) => {
  const { name, email, password, phone } = req.body;
  const meta = extractRequestMeta(req);

  const { user, accessToken, refreshToken } = await registerPatient({
    name,
    email,
    password,
    phone,
    ...meta,
  });

  setAuthCookies(res, accessToken, refreshToken);

  return sendSuccess(res, {
    statusCode: 201,
    message: "Patient account registered successfully",
    data: { user },
  });
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const meta = extractRequestMeta(req);

  const { user, accessToken, refreshToken } = await loginUser({
    email,
    password,
    ...meta,
  });

  setAuthCookies(res, accessToken, refreshToken);

  return sendSuccess(res, {
    statusCode: 200,
    message: "Logged in successfully",
    data: { user },
  });
});

export const refresh = asyncHandler(async (req, res) => {
  const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
  const meta = extractRequestMeta(req);

  try {
    const { user, accessToken, refreshToken } = await refreshSession({
      rawRefreshToken,
      ...meta,
    });

    setAuthCookies(res, accessToken, refreshToken);

    return sendSuccess(res, {
      statusCode: 200,
      message: "Session refreshed successfully",
      data: { user },
    });
  } catch (err) {
    clearAuthCookies(res);
    throw err;
  }
});

export const logout = asyncHandler(async (req, res) => {
  const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
  await logoutUser({ rawRefreshToken });
  clearAuthCookies(res);

  return sendSuccess(res, {
    statusCode: 200,
    message: "Logged out successfully",
    data: null,
  });
});

export const getCsrf = asyncHandler(async (_req, res) => {
  const csrfToken = setCsrfCookie(res);
  return sendSuccess(res, {
    statusCode: 200,
    message: "CSRF token issued",
    data: { csrfToken },
  });
});

export const getMe = asyncHandler(async (req, res) => {
  return sendSuccess(res, {
    statusCode: 200,
    message: "Authenticated user retrieved",
    data: { user: req.user },
  });
});

export const adminAccessCheck = asyncHandler(async (req, res) => {
  return sendSuccess(res, {
    statusCode: 200,
    message: "Authorized admin access confirmed",
    data: {
      userId: req.user.id,
      role: req.user.role,
    },
  });
});
