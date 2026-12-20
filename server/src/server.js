import { startAuditWorker } from "./services/outbox.js";
import { attachSockets } from "./realtime/socket.js";
import { startRedis, disconnectRedis } from "./config/redis.js";
import env, { portfolio } from "./config/env.js";
import prisma from "./config/db.js";
import { disconnectMongo, mongoHealth } from "./config/mongo.js";
import app from "./app.js";

const server = app.listen(env.PORT, portfolio ? "0.0.0.0" : undefined, () => {
  console.log(`ClinicFlow server running on port ${env.PORT}`);
  console.log(`http://localhost:${env.PORT}/api/health`);
  void mongoHealth().then((status) =>
    console.log("Clinical database:", status),
  );
});
const closeSockets = attachSockets(server);
startRedis();
const stopAudit = startAuditWorker();
let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`${signal} received. Closing ClinicFlow server...`);
  closeSockets.close();
  server.close(async () => {
    await stopAudit();
    disconnectRedis();
    const results = await Promise.allSettled([
      prisma.$disconnect(),
      disconnectMongo(),
    ]);
    process.exit(
      results.some((result) => result.status === "rejected") ? 1 : 0,
    );
  });
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
