import { z } from "zod";
import AppError from "../utils/AppError.js";
const id = z.uuid();
export default function identifier(_req, _res, next, value) {
  return id.safeParse(value).success
    ? next()
    : next(new AppError("Invalid resource identifier", 400, "INVALID_ID"));
}
