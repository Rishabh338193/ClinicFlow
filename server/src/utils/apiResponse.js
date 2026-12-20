/**
 * Sends a standardized success response envelope.
 * @param {import("express").Response} res
 * @param {object} options
 * @param {number} [options.statusCode=200]
 * @param {string} [options.message="Success"]
 * @param {unknown} [options.data=null]
 * @param {Record<string, unknown>} [options.meta]
 */
export function sendSuccess(res, { statusCode = 200, message = "Success", data = null, meta } = {}) {
  const payload = {
    success: true,
    message,
    data,
  };
  if (meta !== undefined) {
    payload.meta = meta;
  }
  return res.status(statusCode).json(payload);
}

/**
 * Sends a standardized error response envelope.
 * @param {import("express").Response} res
 * @param {object} options
 * @param {number} [options.statusCode=500]
 * @param {string} [options.message="Internal server error"]
 * @param {string} [options.code="INTERNAL_ERROR"]
 * @param {unknown} [options.errors]
 */
export function sendError(
  res,
  { statusCode = 500, message = "Internal server error", code = "INTERNAL_ERROR", errors } = {}
) {
  const payload = {
    success: false,
    message,
    code,
  };
  if (errors !== undefined && errors !== null) {
    payload.errors = errors;
  }
  return res.status(statusCode).json(payload);
}
