// Executed by k6 only. Credentials are injected into the child environment and never printed.
import http from "k6/http";
import { Counter } from "k6/metrics";
import exec from "k6/execution";
const args = JSON.parse(__ENV.QA_BATCH);
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(args.target)) throw Error("Local only");
export const options = {
  scenarios: {
    burst: {
      executor: "per-vu-iterations",
      vus: args.n,
      iterations: 1,
      maxDuration: "30s",
    },
  },
  summaryTrendStats: ["med", "p(95)", "p(99)"],
  maxRedirects: 0,
};
const conflicts = new Counter("conflicts");
const unexpected = new Counter("unexpected");
export default function () {
  const i = exec.vu.idInTest - 1;
  const { target, method, path, ok, conflict, bodies } = args;
  const payload = bodies?.[i] ?? args.body;
  const response = http.request(
    method,
    target + "/api/" + path.replace(":id", args.ids?.[i] ?? ""),
    payload ? JSON.stringify(payload) : null,
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + args.access,
      },
      timeout: "15s",
      responseCallback: http.expectedStatuses(...(conflict ? [ok, 409] : [ok])),
    },
  );
  const rejected = conflict && response.status === 409;
  conflicts.add(rejected ? 1 : 0);
  unexpected.add(response.status === ok || rejected ? 0 : 1);
}
export function handleSummary(data) {
  const m = data.metrics;
  const d = m.http_req_duration.values;
  return {
    stdout: JSON.stringify({
      n: m.http_reqs.values.count,
      rps: m.http_reqs.values.rate,
      errors: m.unexpected.values.count,
      conflicts: m.conflicts.values.count,
      ms: [d.med, d["p(95)"], d["p(99)"]],
    }),
  };
}
