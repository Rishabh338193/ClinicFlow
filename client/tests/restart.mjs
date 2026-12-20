// Dedicated child process to verify session continuity across real process restarts.
import assert from "node:assert/strict";
import { once } from "node:events";
assert(
  process.send &&
    process.env.NODE_ENV === "test" &&
    process.env.DATABASE_URL.endsWith("@127.0.0.1:35432/postgres"),
);
const { default: app } = await import("../../server/src/app.js");
const { default: db } = await import("../../server/src/config/db.js");
const { disconnectMongo } = await import("../../server/src/config/mongo.js");
const { disconnectRedis } = await import("../../server/src/config/redis.js");
const { startAuditWorker } =
  await import("../../server/src/services/outbox.js");
const { attachSockets } = await import("../../server/src/realtime/socket.js");
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const sockets = attachSockets(server);
const stop = startAuditWorker();
process.once("disconnect", async () => {
  sockets.close();
  server.closeAllConnections();
  server.close();
  await stop();
  disconnectRedis();
  await Promise.all([disconnectMongo(), db.$disconnect()]);
  process.exit(0);
});
process.send(server.address().port);
