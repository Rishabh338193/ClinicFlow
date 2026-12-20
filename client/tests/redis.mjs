import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
export async function testRedis() {
  const pass = randomBytes(32).toString("hex");
  const name = "cf-redis-test-" + randomUUID();
  const docker = (...args) =>
    execFileSync("docker", args, {
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
      env: { ...process.env, REDISCLI_AUTH: pass },
    }).trim();
  docker(
    "run",
    "-d",
    "--name",
    name,
    "--tmpfs",
    "/data",
    "-p",
    "127.0.0.1:35434:6379",
    "-e",
    "REDISCLI_AUTH",
    "redis:7.2-alpine",
    "sh",
    "-ec",
    'exec redis-server --save "" --requirepass "$REDISCLI_AUTH"',
  );
  const stop = () => docker("stop", "-t", "3", name);
  const close = () => {
    docker("rm", "-fv", name);
  };
  const ready = async () => {
    for (const delay of [150, 350, 800, 1600]) {
      await wait(delay);
      try {
        if (docker("exec", name, "redis-cli", "ping") === "PONG") return;
      } catch {
        /* starting */
      }
    }
    throw Error("Test Redis did not start");
  };
  try {
    await ready();
  } catch (error) {
    close();
    throw error;
  }
  process.env.REDIS_URL = "redis://:" + pass + "@127.0.0.1:35434";
  process.env.CLINICFLOW_QUEUE_TEST = "1";
  return {
    stop,
    close,
    start: async () => {
      docker("start", name);
      await ready();
    },
  };
}
