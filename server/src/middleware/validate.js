import AppError from "../utils/AppError.js";

/**
 * Validates req[source] against a Zod schema.
 * Note: In Express 5, req.query is a read-only getter, so validated query params are stored on req.validatedQuery.
 * @param {import("zod").ZodTypeAny} schema
 * @param {"body" | "query" | "params"} [source="body"]
 * @returns {import("express").RequestHandler}
 */
export function validate(schema, source = "body") {
  return (req, _res, next) => {
    const rawInput = source === "body" ? (req.body ?? {}) : req[source];
    const result = schema.safeParse(rawInput);
    if (!result.success) {
      const formatted = result.error.issues.map((issue) => ({
        field: issue.path.join(".") || source,
        message: issue.message,
      }));
      return next(new AppError("Validation failed", 400, "VALIDATION_ERROR", formatted));
    }

    if (source === "query") {
      req.validatedQuery = result.data;
    } else {
      req[source] = result.data;
    }
    return next();
  };
}

export default validate;
