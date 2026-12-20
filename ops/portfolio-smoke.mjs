// Run in the release container via stdin with networking disabled.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
const secret = () => randomBytes(36).toString("hex");
const origin = "https://demo.invalid";
Object.assign(process.env, {
  PORT: "10000",
  RENDER: "true",
  RENDER_EXTERNAL_URL: origin,
  CLIENT_URL: origin,
  DATABASE_URL: "postgresql://clinicflow_runtime:" + secret() + "@test-pooler.example.neon.tech/clinicflow_demo?sslmode=verify-full",
  MONGODB_URI: "mongodb+srv://clinicflow_app:" + secret() + "@test.mongodb.net/clinicflow_demo",
  REDIS_URL: "rediss://default:" + secret() + "@test.upstash.io:6379",
  JWT_ACCESS_SECRET: secret(),
  JWT_REFRESH_SECRET: secret(),
});
assert.notEqual(process.getuid(), 0);
const { default: app } = await import("./src/app.js");
const { setAuthCookies } = await import("./src/utils/token.js");
const options = [];
setAuthCookies({ cookie: (_name, _value, opts) => options.push(opts) }, secret(), secret());
assert.deepEqual(options.map(o => o.httpOnly), [true,true,false]);
assert(options.every(o => o.secure && o.sameSite === "lax"));
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const request = (path, opts) => fetch("http://127.0.0.1:" + server.address().port + path, opts);
try {
  assert.equal((await request("/healthz")).status, 200);
  for (const route of ["/", "/login", "/account/queue"]) {
    const page = await request(route);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-security-policy"), /wss:\/\/demo\.invalid/);
    const html = await page.text();
    const entry = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
    assert(entry && readFileSync("public"+entry, "utf8").includes("Portfolio demo only"));
    assert.equal((await request(entry)).status, 200);
  }
  for (const route of ["/api/missing", "/.env", "/assets/missing.js", "/LOGIN.md"]) {
    assert.equal((await request(route)).status, 404);
  }
  const post = (path, headers) => request("/api/auth/"+path, {method:"POST",headers});
  assert.equal((await post("register",{origin})).status,404);
  assert.equal((await post("login",{origin:"https://other.invalid"})).status,403);
  assert.equal((await post("logout",{origin,cookie:"cf_access_token="+secret()})).status,403);
  const csrf = await request("/api/auth/csrf", {headers:{origin}});
  assert.equal(csrf.headers.get("access-control-allow-origin"),origin);
  assert.equal(csrf.headers.get("access-control-allow-credentials"), "true");
  assert.equal(app.get("trust proxy"),1);
  for(let i=0;i<21;i++){
    const response=await post("login",{origin,"x-forwarded-for":"192.0.2."+i+", 198.51.100.1","content-type":"application/json"});
    if(i===20)assert.equal(response.status,429);
  }
  assert.notEqual((await post("login",{origin,"x-forwarded-for":"198.51.100.2"})).status,429);
  console.log("Portfolio smoke passed");
} finally {
  server.close();
}
