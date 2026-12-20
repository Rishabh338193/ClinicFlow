import { randomBytes } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";

const file = ".env.redis";
if (!existsSync(file))
  writeFileSync(file, randomBytes(32).toString("hex"), {
    flag: "wx",
    mode: 0o600,
  });
const config = existsSync(".env") ? readFileSync(".env", "utf8") : "";
if (!/^\s*(?:export\s+)?REDIS_URL\s*=/m.test(config)) {
  if (existsSync(".env")) chmodSync(".env", 0o600);
  const pass = readFileSync(file, "utf8").trim();
  if (!/^[a-f0-9]{64}$/.test(pass))
    throw Error("Invalid local Redis credential file");
  appendFileSync(
    ".env",
    "\nREDIS_URL=redis://:" + pass + "@127.0.0.1:6379/0\n",
    { mode: 0o600 },
  );
}
