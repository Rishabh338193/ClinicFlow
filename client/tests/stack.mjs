import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempDisposableSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { createKeys } from "../../ops/keys.mjs";

export function stack() {
  const cwd = fileURLToPath(new URL("../../", import.meta.url));
  const project = "clinicflow-qa-" + randomUUID();
  const temp = mkdtempDisposableSync(join(cwd, ".env.qa-"));
  const keys = join(temp.path, "keys");
  createKeys(keys);
  const compose = (...args) => {
    try {
      return execFileSync(
        "docker",
        [
          "compose",
          "--env-file",
          "/dev/null",
          "-p",
          project,
          "-f",
          "compose.stack.yaml",
          "-f",
          "ops/qa.yaml",
          ...args,
        ],
        {
          cwd,
          env: { ...process.env, CF_KEYS: keys, CF_PORT: "35173" },
          stdio: ["ignore", "pipe", "pipe"],
          maxBuffer: 8 * 1024 * 1024,
          encoding: "utf8",
        },
      ).trim();
    } catch (err) {
      // Do not forward raw logs, compose configuration, credentials or fixture data.
      const hints = String(err.stderr)
        .split("\n")
        .filter(
          (l) =>
            /failed|error|unhealthy|denied/i.test(l) &&
            !/@|password|token|secret|:\/\//i.test(l),
        )
        .slice(-3)
        .map((l) => l.slice(0, 120));
      if (args[0] === "up") {
        const log = compose("logs", "--no-color", "--tail", "30");
        for (const line of log.split("\n")) {
          const match = line.match(
            /permission denied|operation not permitted|no such file or directory|unbound variable|read-only file system|cannot execute|syntax error|not found|fatal:|P10[0-9]{2}|P30[0-9]{2}|connection refused|not authorized|invalid environment|exec format error|network is unreachable|cannot find module/i,
          );
          if (match)
            console.log(
              "QA diagnostic",
              line.split(" ")[0],
              match[0],
              line.match(/[a-z./-]+(?:sh|js|sql|conf)\b/i)?.[0] ?? "",
            );
        }
      }
      throw Error("QA Compose " + args[0] + " failed " + hints.join(" "));
    }
  };
  return {
    start() {
      compose("up", "--build", "-d", "--wait", "--wait-timeout", "150");
      const address = compose("port", "postgres", "5432");
      assert(/^127\.0\.0\.1:\d+$/.test(address));
      process.env.DATABASE_URL =
        "postgresql://cf_app:" +
        readFileSync(join(keys, "sql_app"), "utf8") +
        "@" +
        address +
        "/clinicflow";
      process.env.JWT_ACCESS_SECRET = parseEnv(
        readFileSync(join(keys, "api_env"), "utf8"),
      ).JWT_ACCESS_SECRET;
      for (const service of ["frontend", "backend"]) {
        assert.notEqual(compose("exec", "-T", service, "id", "-u"), "0");
      }
      console.log("QA Compose ready, both runtime users non-root");
    },
    stop() {
      compose("stop", "-t", "3", "redis");
    },
    async resume() {
      compose("start", "redis");
    },
    async verify(prisma, page, base, id) {
      for (
        let i = 0;
        i < 12 &&
        (await prisma.auditOutbox.count({ where: { deliveredAt: null } }));
        i++
      )
        await wait(600);
      assert(
        (await prisma.auditOutbox.count({
          where: { deliveredAt: { not: null } },
        })) > 0,
      );
      assert.equal(
        await prisma.auditOutbox.count({ where: { deliveredAt: null } }),
        0,
      );
      const request = page.request;
      // End interactive checks before deliberately taking the API offline.
      for (const context of page.context().browser().contexts())
        for (const tab of context.pages()) await tab.goto("about:blank");
      compose("restart", "backend");
      for (let i = 0; i < 25; i++) {
        const res = await fetch(base + "/api/health").catch(() => null);
        if (res?.ok) break;
        await wait(500);
      }
      assert.equal((await request.get(base + "/api/auth/me")).status(), 200);
      const response = await request.get(base + "/api/clinical/" + id);
      assert.equal(response.status(), 200);
      assert.equal(
        (await response.json()).data.prescription.medicines.length,
        2,
      );
      console.log(
        "QA Container restart, session, clinical records and outbox passed",
      );
    },
    close() {
      // Only this process's random project, never the persistent development stack.
      compose("down", "--volumes", "--timeout", "10");
      temp.remove();
    },
  };
}
