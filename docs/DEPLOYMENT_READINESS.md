# Deployment gates through Phase H

**Local verification only.** No remote migration, remote grant inspection, live credential change or remote restore was performed. Do not use real patient data.

## Environment and trust

- Use HTTPS and WSS on the exact CLIENT_URL origin without a trailing slash. Set NODE_ENV to production. Forward /api and /socket.io upgrades, strip untrusted forwarded headers and restrict direct API ingress. The application does not broadly trust proxies. Verify rate-limit keys and limits at the trusted edge. Current counters and socket broadcasts are process-local.
- The API uses Helmet, no-store and production HSTS. Configure the static host separately with CSP restricting scripts to self, objects, frames and base URIs to none, and connections to the application HTTPS/WSS endpoints. Test styles used by Recharts. Avoid exposing source maps or server environment variables.
- Configure strong independent signing secrets. Use the default 15-minute access and seven-day refresh lifetimes. Production startup expects PostgreSQL sslmode=verify-full, authenticated TLS MongoDB (or SRV) and authenticated rediss. Validate certificate chains and provider options on the actual target.
- Run migrations under a separate DDL identity. Grant the runtime identity only necessary table operations, including outbox SELECT, INSERT and UPDATE. Keep SQL in UTC. Local Mongo uses a clinicflow readWrite user. Provision indexes including the unique sparse AuditLog eventId before restricting production privileges. Restrict Redis to the cache key prefixes and commands required by the client. Local requirepass is shared authentication, not a production ACL. Keep databases private.

## Approved migration runbook

1. Confirm target identity and authorization. From server/ inspect Prisma migrate status and the migration ledger. The repository orders init, refresh tokens, BOOKED enum, Phase B, 20261219194500_phase_e_queues and 20261219235000_phase_g_audit. Remote history is unknown. Stop on drift or failed entries.
2. Before any deployment take encrypted consistent backups of PostgreSQL and MongoDB, retain a point-in-time recovery position, verify restore into isolation and record recovery objectives. Protect audit records and keys separately. Redis is reconstructible.
3. On an authorized copy run the following read-only counts. Resolve invalid zones first. Stop on any nonzero result. Check null tokens on checked-in or active visits as a separate data-quality issue. Never automatically renumber tokens.

```sql
SELECT count(*) AS invalid_zones FROM "Clinic" c
WHERE NOT EXISTS (SELECT 1 FROM pg_timezone_names z WHERE z.name=c.timezone);

WITH visits AS (
 SELECT a."doctorId", a."tokenNumber" token, a.status,
        ((a."scheduledAt" AT TIME ZONE 'UTC') AT TIME ZONE c.timezone)::date AS day,
        d."clinicId" <> a."clinicId" AS mismatch
 FROM "Appointment" a JOIN "Clinic" c ON a."clinicId"=c.id
 JOIN "Doctor" d ON d.id=a."doctorId"
)
SELECT count(*) FILTER (WHERE token<=0 OR mismatch OR
 (status IN ('CHECKED_IN','IN_PROGRESS') AND token IS NULL)) AS bad_rows,
 (SELECT count(*) FROM (SELECT 1 FROM visits WHERE token IS NOT NULL
  GROUP BY "doctorId",day,token HAVING count(*)>1) t) AS duplicate_groups,
 (SELECT count(*) FROM (SELECT 1 FROM visits WHERE status='IN_PROGRESS'
  GROUP BY "doctorId",day HAVING count(*)>1) t) AS competing_visits
FROM visits;
```

4. Rehearse on a representative isolated restore. Phase E takes strong ALTER locks, updates token rows and builds nonconcurrent indexes in one transaction. Budget downtime, free space and WAL. Drain writers and live queues. Set reviewed lock and statement timeouts. Phase G adds a new table and delivery index. Keep existing migrations immutable.
5. Only with target approval run `npx prisma migrate deploy`, then `npx prisma generate` and deploy the corresponding build. Confirm ledger, backfilled day counts, constraints, Mongo indexes, health, workflow checks and outbox delivery. Do not run reset or db push.
6. On failure keep writes paused. Inspect transaction rollback and ledger before resolving a failed migration. Prefer an approved forward correction. For unrecoverable changes restore to an isolated replacement, verify counts and reconcile subsequent writes before switching traffic. Preserve outbox IDs, reconcile clinical versions, invalidate caches and revoke old sessions after restore. Never silently discard audit backlog.

## Monitoring and recovery

Watch authenticated SUPER_ADMIN GET /api/analytics/audit/status for oldest pending time, attempts and configured state. Investigate increasing age or repeated failures. Restore Mongo connectivity, verify its unique index and observe retries. A whole failed batch can be retried. Do not delete or mark pending rows delivered to clear alerts. Review retention with the data owner before purging delivered rows.

If exposure is suspected, restrict access, preserve sanitized evidence and obtain approval to rotate affected credentials. Replace database credentials at the database and in the secret store, deploy new signing keys, revoke sessions and verify old access fails. Check repository history, bundles, logs and backups. Coordinate any history rewrite separately.

## Phase H assessment · 20 December 2026

**Ready for isolated demonstrations. Production remains gated.**

| Area | Local evidence | Required on an approved deployment target |
| --- | --- | --- |
| TLS and browser | Endpoint validation, Helmet response headers, production cookie option tests and HTTP-only browser cookies passed. | Validate certificate chains, HTTPS redirects, Secure cookies on actual HTTPS, static CSP, origin allowlist, proxy IP handling and WebSocket upgrades. |
| Database access | Authenticated Mongo and Redis on loopback. Test fixtures use isolated bootstrap identities. Existing Mongo initialization has a scoped application account. | Inspect SQL table grants separately from migration privileges, Mongo collection and index access, Redis key ACLs, encryption and secret storage. |
| Health and recovery | PostgreSQL and Mongo failures returned degraded health. Redis fell back to SQL. SQL cold copy and logical Mongo restore passed. | Monitor readiness, latency, outbox backlog and backup freshness. Validate coordinated restore, recovery objectives and drills with representative volume. |
| Migrations | Empty isolated migration chain and synthetic pre-E backfill passed. | Confirm actual Phase E and G ledger status, data compatibility, lock budget, rollback and backups. No permission for Neon changes is implied. |
| Capacity and costs | INR 0 on existing hardware using free local dependencies. All 100 concurrent test sockets received the invalidation. | Hosting needs persistent PostgreSQL and MongoDB, private Redis, a long-running worker and WebSocket-capable API. Free external capacity and availability have not been verified. No cloud resources were provisioned. |

Current limitations include a single-process socket broadcaster, process-local request counters, distinguishable duplicate registration, and an incomplete production security assessment. Local load statistics exclude TLS, external network latency and sustained multi-clinic demand. See [performance](PERFORMANCE_REPORT.md) and [recovery](RECOVERY_REPORT.md).

## Phase I release hold

See [provider limits and setup](DEPLOYMENT.md). Local Compose ran the checked-in migrations against an empty disposable PostgreSQL instance. This says nothing about the remote ledger. Treat E and G as pending verification. No cloud changes are authorized.

For an approved maintenance window, pause writers, drain queues and capture the outbox watermark. From server/ with a separately verified direct migration identity injected by a secret manager, use the locked CLI. Do not run these commands on an unapproved target.

```sh
./node_modules/.bin/prisma migrate status
# Stop for review of ledger, checks above, validated backup and explicit approval.
./node_modules/.bin/prisma migrate deploy
./node_modules/.bin/prisma migrate status
```

Before deploy use pg_dump in custom format with a protected service profile and mongodump with a protected config file. Stream backups to encrypted storage outside Git. Verify checksums and rehearse pg_restore and mongorestore into separate empty databases, checking counts, indexes, published versions, audit IDs and access restrictions. Record restore duration and acceptable data loss. Revert the application image only when schema-compatible. Otherwise follow the forward-recovery steps above.

Duplicate registration remains distinguishable from success because success creates a session. Keep rate limits and generic messages. Closing the distinction needs a separately designed verification workflow. ZAP verification remains open. Client line coverage is 21.78%. Require target TLS, least privilege, proxy-aware rate limiting, network restrictions, restore proof and an explicit release decision. The local bootstrap owner is privileged and must never become the cloud runtime identity.
