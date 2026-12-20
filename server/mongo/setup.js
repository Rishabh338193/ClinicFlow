import { randomBytes } from "node:crypto";
import {
  chmodSync,
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";

function secret(file) {
  if (!existsSync(file)) {
    writeFileSync(file, randomBytes(32).toString("hex"), {
      flag: "wx",
      mode: 0o600,
    });
  }
  return readFileSync(file, "utf8").trim();
}
secret(".env.mongo-root");
const password = secret(".env.mongo-app");
const env = existsSync(".env") ? readFileSync(".env", "utf8") : "";
if (!/^\s*(?:export\s+)?MONGODB_URI\s*=/m.test(env)) {
  if (existsSync(".env")) chmodSync(".env", 0o600);
  appendFileSync(
    ".env",
    "\nMONGODB_URI=mongodb://cf_app:" +
      encodeURIComponent(password) +
      "@127.0.0.1:27017/clinicflow?authSource=clinicflow\n",
    { mode: 0o600 },
  );
}
