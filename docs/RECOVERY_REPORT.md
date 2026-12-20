# Phase H recovery rehearsal

20 December 2026 · Isolated synthetic data only

## Git recovery

The original branch remained main at d4b540b. At entry, 28 tracked modifications and 103 untracked files matched the SHA-1 Git blob contents in checkpoint/phase-g at 94ed760. No ignored entries were tracked. Server environment files, generated Prisma files, coverage output and bundles were excluded. A temporary index rooted at Phase G preserves the original staging area and produces a separate checkpoint/phase-h branch. Do not clean the existing working directory.

## Reproduction

From client/ after both packages are installed, Prisma is generated, Docker is running and Chrome is available, run `npm run build`, then `node tests/browser.mjs --regression --clinical --queue --coverage --recovery`. Run load testing separately. Node 26 is used for the temporary directory lifecycle. The harness ignores application environment files, generates independent sessions, verifies the embedded PostgreSQL data directory and creates dedicated loopback MongoDB and Redis containers. All temporary database operations apply only to this run.

## Observed results

| Scenario | Verification |
| --- | --- |
| Migration chain | Applied SQL in order to fresh PostgreSQL. Rehearsed Phase E against temporary tables with clinic-midnight rollover, duplicate and invalid tokens and concurrent current visits. Phase G defaults, duplicate event ID rejection and rollback passed. No remote ledger was inspected. |
| Redis stop and restart | Patient saw degraded state. SQL returned the correct current token. After restart the cache rebuilt and subsequent read hit the cache. Malformed cached JSON was replaced with a valid expiring value. |
| Network and Socket.IO | Chrome offline mode displayed retry. Returning online restored visits. Reconnect produced a new socket and a fresh snapshot. Expiry and logout closed subscriptions. Four dashboards received live updates. |
| MongoDB interruption | Paused the disposable container while an administrator changed a clinic. The transaction and event committed, delivery failed and attempts increased. After resumption the test advanced the event's due time and flushed it. Exactly one document existed. Separate tests covered rollback, duplicate replay and expired lease reclamation. Stopping Mongo returned 503 for clinical reads while SQL profiles remained available. |
| PostgreSQL interruption | Stopped the embedded server after disconnecting Prisma. API health returned 503 and reported disconnected. Started a cold copy on the same local port. Health returned 200. |
| SQL backup | Copied the stopped cluster into a new directory. Matched an ordered fingerprint across Appointment, Doctor, User, Clinic, ClinicMembership, AuditOutbox and RefreshToken, including session state. No row contents were logged. |
| Mongo backup | Used mongodump and mongorestore inside disposable tmpfs with a fresh destination namespace. Compared all sorted documents in consultation notes, prescriptions and audit logs. |
| Backend restart | Started and shut down independent loopback API child processes on either side of the restore. The existing patient session authenticated and retrieved its finalized two-entry prescription on both. |

## Limits

These checks cover a controlled shutdown and same-version local restore. They do not establish recovery-time objectives, point-in-time recovery, failover under traffic or cross-database atomicity. The SQL and Mongo backups were separate. The restarted API used the application, sockets and outbox worker in a test listener. Production supervisor, proxy and TLS behavior remain deployment gates. See [deployment readiness](DEPLOYMENT_READINESS.md).
