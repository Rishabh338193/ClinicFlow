import mongoose from "mongoose";
import env, { portfolio } from "./env.js";
import { models } from "../models/clinical.js";
import AppError from "../utils/AppError.js";

let flight;
export const unavailable = () =>
  new AppError(
    "Clinical records are temporarily unavailable",
    503,
    "CLINICAL_UNAVAILABLE",
  );
async function connect() {
  const db = mongoose.createConnection();
  db.on("error", () => {}); // Do not log connection strings or database payloads.
  try {
    await db.openUri(env.MONGODB_URI, {
      ...(portfolio ? { family: 4 } : {}),
      serverSelectionTimeoutMS: portfolio ? 10000 : 3000,
      connectTimeoutMS: 3000,
      socketTimeoutMS: 6000,
      maxPoolSize: 8,
      bufferCommands: false,
    });
    const collections = models(db);
    await Promise.all(Object.values(collections).map((model) => model.init()));
    return { db, ...collections };
  } catch {
    await db.destroy().catch(() => {});
    throw unavailable();
  }
}
export function clinicalDb() {
  if (!env.MONGODB_URI) throw unavailable();
  return (flight ??= connect().catch((err) => {
    flight = undefined;
    throw err;
  }));
}
export async function mongoHealth() {
  if (!env.MONGODB_URI) return "not_configured";
  try {
    const { db } = await clinicalDb();
    await db.db.command({ ping: 1 });
    return "connected";
  } catch {
    return "unavailable";
  }
}
export async function disconnectMongo() {
  const connected = await flight?.catch(() => null);
  flight = undefined;
  await connected?.db.destroy();
}
