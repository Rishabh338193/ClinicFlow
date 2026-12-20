/**
 * Operational application error carrying an HTTP status code and machine-readable error code.
 */
export class AppError extends Error {
  /**
   * @param {string} message - User-safe error description.
   * @param {number} [statusCode=500] - HTTP status code.
   * @param {string} [code="INTERNAL_ERROR"] - Machine-readable error identifier.
   * @param {unknown} [details=null] - Optional structured validation or context details.
   */
  constructor(message, statusCode = 500, code = "INTERNAL_ERROR", details = null) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

export default AppError;
