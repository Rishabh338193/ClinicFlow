import { createClient } from "redis";
import env from "./env.js";
import { EventEmitter } from "node:events";
export const cacheEvents = new EventEmitter();
let client, firstConnection;
export function startRedis() {
  if (!env.REDIS_URL || client) return;
  try {
    client = createClient({
      url: env.REDIS_URL,
      disableOfflineQueue: true,
      socket: {
        connectTimeout: 1500,
        reconnectStrategy: (n) => Math.min(250 * 2 ** Math.min(n, 5), 5000),
      },
    });
    client.on("error", () => {});
    client.on("ready", () => cacheEvents.emit("change"));
    client.on("reconnecting", () => cacheEvents.emit("change"));
    firstConnection = Promise.race([
      client.connect().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 800)),
    ]);
  } catch {
    client = undefined;
  }
}
async function attempt(fn) {
  startRedis();
  if (!client?.isReady && firstConnection) await firstConnection;
  if (!client?.isReady) return null;
  let timeout;
  try {
    return await Promise.race([
      fn(client),
      new Promise((resolve) => {
        timeout = setTimeout(() => resolve(null), 500);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
export async function redisHealth() {
  if (!env.REDIS_URL) return "not_configured";
  return (await attempt((c) => c.ping())) === "PONG"
    ? "connected"
    : "unavailable";
}
export async function cached(key, load, ttl=120) {
  const value = await attempt((c) => c.get(key));
  if (value) {
    try {
      return { snapshot: JSON.parse(value), cache: "hit" };
    } catch {
      /* rebuild malformed JSON */
    }
  }
  const snapshot = await load();
  const saved = await attempt((c) =>
    c.set(key, JSON.stringify(snapshot), { EX: ttl }),
  );
  return { snapshot, cache: saved ? "rebuilt" : "unavailable" };
}
export function disconnectRedis() {
  if (client?.isOpen) client.destroy();
  client = undefined;
  firstConnection = undefined;
}
export const redisReady = () => !!client?.isReady;
