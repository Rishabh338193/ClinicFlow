import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function createKeys(directory) {
  // An exclusive, private directory keeps bind-mounted files readable to non-root containers.
  mkdirSync(directory, { mode: 0o700 });
  const save = (name, value) =>
    writeFileSync(join(directory, name), value, { flag: "wx", mode: 0o444 });
  const key = () => randomBytes(32).toString("hex");
  const app = key(),
    root = key(),
    mongo = key(),
    redis = key();
  save("sql_app", app);
  save("sql_root", root);
  save("root_password", key());
  save("app_password", mongo);
  save("redis_password", redis);
  save(
    "migration_env",
    `DATABASE_URL=postgresql://cf_migrator:${root}@postgres:5432/clinicflow\n`,
  );
  save(
    "api_env",
    [
      `DATABASE_URL=postgresql://cf_app:${app}@postgres:5432/clinicflow`,
      `MONGODB_URI=mongodb://cf_app:${mongo}@mongo:27017/clinicflow?authSource=clinicflow`,
      `REDIS_URL=redis://:${redis}@redis:6379`,
      "JWT_ACCESS_SECRET=" + key(),
      "JWT_REFRESH_SECRET=" + key(),
      "",
    ].join("\n"),
  );
}
if (import.meta.main)
  createKeys(fileURLToPath(new URL("../.env.stack", import.meta.url)));
