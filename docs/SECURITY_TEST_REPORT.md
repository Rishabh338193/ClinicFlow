# Phase G security verification · 2026-12-19

Scope covers the local application and disposable synthetic services. Priorities reflect the potential impact of the observed code paths. No breach or production exposure was established. This targeted review uses the [OWASP Top 10](https://owasp.org/Top10/2025/), [API Security Top 10](https://owasp.org/API-Security/editions/2023/en/0x11-t10/) and [ASVS](https://owasp.org/www-project-application-security-verification-standard/) control areas for validation, browser security, authentication, sessions, authorization, tokens, configuration, data protection and logging. It does not certify ASVS conformance or regulatory compliance.

## Prioritized register

Paths below are relative to server/src unless noted. Evidence describes the Phase F source or an observed configuration.

| Priority and area | Evidence and file | Remediation and verification |
| --- | --- | --- |
| High · access control, API1/3 | services/appointment.service.js checked the clinic of the doctor but accepted any active patient ID from clinic staff. A resulting visit could establish a patient directory link. | Require an existing same-clinic appointment for clinic staff. Unrelated booking rejected in security.integration.test.js. |
| High · data minimization, API3 | services/patient.service.js returned full patient profiles to administrators. services/appointment.service.js spread visit reasons into operational responses. | Limited directory fields and removed reasons for nonclinical staff. Checked admin response and browser workflows. |
| High · audit integrity, A09 | Controllers committed SQL before best-effort Mongo writes. Mongo downtime could permanently lose administrative events. | services/outbox.js and Phase G migration. Rollback, retry, repeated delivery and paused Mongo recovery passed. |
| Medium · authentication, API2 | middleware/auth.js skipped revocation checks for signed tokens lacking familyId. utils/token.js had no explicit HS256 restriction or required expiry. No unsigned access demonstrated. | Require live session family and pinned token checks. Invalid claims, replay, expiry and logout passed. |
| Medium · input and configuration | validation/auth.validation.js counted characters instead of bytes. middleware/csrf.js also accepted a Host-derived origin. | Shared byte checks, configured origin, CSRF checks and production endpoint validation tested. |
| Medium · authorization, API5 | Doctor slot lookup in services/doctor.service.js lacked a staff clinic check. Patient self routes lacked a patient role check. | Staff lookup now uses tenant scope and routes enforce PATIENT. Cross-site slot and admin self-route denials passed. |
| Medium · registration privacy, API2 | services/auth.service.js returns 409 and EMAIL_ALREADY_EXISTS while success creates a session. | **Residual.** Generic message, consistent hashing work and throttling reduce disclosure channels. Removing the observable difference requires a verification-first signup change. |
| Low · logging and errors | middleware/requestLogger.js used caller IDs and raw paths. errorHandler.js reflected unmatched paths and omitted 413 handling. | Generated IDs, template paths and generic JSON errors. Malformed, oversized and unmatched requests tested. |

No confirmed unresolved high or critical finding in the tested scope. Production suitability remains unverified.

## Reproduction and results

After installing dependencies, generate Prisma locally. From client/ run `npm run lint`, `npm test`, `npm run build` and `node tests/browser.mjs --regression --clinical --queue`. The harness verifies its disposable PostgreSQL directory, applies migration SQL locally and uses separate Docker MongoDB and Redis instances. Never point these fixtures at remote data.

| Check | Phase F | Phase G |
| --- | --- | --- |
| Backend Vitest | 63 passed | 76 passed |
| Client Vitest | 19 passed | 19 passed |
| Chrome roles / synchronized dashboards | 5 / 4 | 5 / 4 passed |
| npm audit, server and client | 0 reported | 0 reported |
| Prisma validation, lint, TypeScript, build | Passed | Passed |

- Security suites check signed claims, missing sessions, password bytes, CSRF, response headers, protected resources, writable field filtering, invalid IDs, JSON limits, rate limiter behavior and outbox recovery. Existing suites cover rotation races, CSV formulas, clinical authorization, tenant and cache isolation. The limiter test uses a small local budget. Production proxy behavior remains untested.
- SQL-like search text stayed literal. Invalid grouping, document operator objects and unexpected audit filters were rejected. Review found bound Prisma queries, controlled ordering, fixed validation expressions and a restricted account redirect. Chrome rendered stored markup as text. The missing-route response omitted the path. These are focused regressions, not exhaustive injection or XSS coverage.
- Chrome exercised anonymous and unauthorized socket rejection, short access expiry, reconnection, logout revocation, clinical drafts and patient publication, queues, analytics, CSV and mobile layouts. Redis restart rebuilt state. Mongo pause left a committed event pending, then one document appeared after resumption. Simulated interruption additionally checked backoff and duplicate delivery. Background process crash and long-running load remain untested.
- Phase E rehearsal used temporary pre-migration table shapes and synthetic UTC timestamps crossing clinic midnight. Backfill preserved tokens, duplicates and nonpositive tokens failed, and competing in-progress visits failed. The complete chain was also applied to empty isolated PostgreSQL. No live ledger or existing remote data was inspected.
- The trace reported “Calling client.query() when the client is already executing a query is deprecated and will be removed in pg@9.0.” Prisma PgTransaction.performIO submitted overlapping relation queries on one connection. config/db.js opts into the installed pg 8.23.1 pipeline mode. No dependency upgrade or warning filter. The warning did not recur on reruns.
- Checked 325 historical Git blobs across six pre-checkpoint commits, ignored environment paths and client/dist against local values and selected credential patterns without logging values. Matches were examples in Prisma documentation and .env.example. No confirmed secret exposure. This scan cannot exclude unknown formats. Mongo and Redis were healthy on loopback only.
- No external target, ZAP scan, production TLS handshake, backup restore, remote ACL inspection or compliance assessment was performed. Keep deployment gated by [the runbook](DEPLOYMENT_READINESS.md). Shared local Redis credentials, process-local rate limits, retried batch delays and Mongo-native audit reconciliation remain operational limitations.
