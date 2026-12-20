import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";

export async function testMongo() {
  const name = "cf-test-" + randomUUID();
  const password = randomBytes(32).toString("hex");
  const docker = (...args) =>
    execFileSync("docker", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        MONGO_INITDB_ROOT_USERNAME: "test",
        MONGO_INITDB_ROOT_PASSWORD: password,
      },
    }).trim();
  docker(
    "run",
    "-d",
    "--rm",
    "--name",
    name,
    "--tmpfs",
    "/data/db",
    "-p",
    "127.0.0.1::27017",
    "-e",
    "MONGO_INITDB_ROOT_USERNAME",
    "-e",
    "MONGO_INITDB_ROOT_PASSWORD",
    "mongo:8.0",
  );
  const stop = () => docker("stop", "-t", "5", name);
  try {
    const endpoint = docker("port", name, "27017/tcp");
    if (!/^127\.0\.0\.1:\d+$/.test(endpoint))
      throw Error("Expected a loopback database");
    const uri =
      "mongodb://test:" +
      password +
      "@" +
      endpoint +
      "/clinicflow_test?authSource=admin";
    const { default: mongoose } =
      await import("../../server/node_modules/mongoose/index.js");
    const db = mongoose.createConnection();
    try {
      // The official image starts a temporary setup daemon before accepting external clients.
      await pause(1200);
      await db.openUri(uri, { serverSelectionTimeoutMS: 25000 });
      await db.db.command({ ping: 1 });
    } finally {
      await db.destroy();
    }
    process.env.MONGODB_URI = uri;
    process.env.CLINICFLOW_TEST_MONGO = "1";
    stop.suspend = () => docker("pause", name);
    stop.resume = () => docker("unpause", name);
    stop.backup = async () => {
      // Logical backup inside this isolated container's tmpfs. Never pass the secret in argv.
      docker(
        "exec",
        name,
        "sh",
        "-ec",
        `
        umask 077
        echo "password: $MONGO_INITDB_ROOT_PASSWORD" >/data/db/qa.yml
        mongodump --quiet --config=/data/db/qa.yml --username=test --authenticationDatabase=admin --db=clinicflow_test --archive=/data/db/qa.archive
        mongorestore --quiet --config=/data/db/qa.yml --username=test --authenticationDatabase=admin --archive=/data/db/qa.archive --nsFrom='clinicflow_test.*' --nsTo='restored.*'
      `,
      );
      const client = await mongoose.createConnection(uri).asPromise();
      try {
        const restored = client.getClient().db("restored");
        for (const name of [
          "consultationnotes",
          "prescriptions",
          "auditlogs",
        ]) {
          const all = (db) =>
            db.collection(name).find({}).sort({ _id: 1 }).toArray();
          const rows = await all(client.db);
          if (
            !rows.length ||
            JSON.stringify(rows) !== JSON.stringify(await all(restored))
          )
            throw Error("Mongo restore mismatch");
        }
        console.log("Restore Mongo archive and three collections passed");
      } finally {
        await client.destroy();
      }
    };
    return stop;
  } catch {
    stop();
    throw Error("Isolated MongoDB failed to start");
  }
}
