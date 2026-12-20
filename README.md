# ClinicFlow

A five-role clinic operations platform for **synthetic demonstrations only**. Patients book visits and follow a private queue. Staff coordinate care, publish records and review operational reports. No cloud account is needed for the local stack.

| Workspace | What to try |
| --- | --- |
| Patient | Find a doctor, book a slot, track a token and view published records |
| Reception | Check in, reschedule, cancel or mark a no-show within the assigned clinic |
| Doctor | Manage hours, call the next patient, start a visit and separately finalize notes and prescriptions |
| Clinic admin | Manage staff, compare workloads, filter clinic-local reports and export CSV |
| Super admin | Manage clinic activation, compare aggregated volumes and inspect the audit backlog |

## Start an isolated local clinic

Use current Node 24 LTS (24.4+), Docker Engine or Desktop with Compose v2 or newer, and a POSIX shell. Run from the repository root with default Compose settings. Reserve the project name `clinicflow-stack` for this stack. If that name or its volumes already exist, verify ownership before starting. Never attach other database volumes.

```sh
node ops/keys.mjs
docker compose --env-file /dev/null -f compose.stack.yaml up -d --build --wait
docker compose --env-file /dev/null -f compose.stack.yaml ps -a
curl -fsS http://127.0.0.1:8080/api/health
```

Run the first command **once**. It refuses to replace the private ignored `.env.stack/` directory. Keep it protected alongside its three named data volumes. Compose mounts individual files as secrets. Do not print them. The migration job should exit with code zero. Open [ClinicFlow](http://127.0.0.1:8080) using that exact host. Register a fictitious patient. A fresh directory has no doctors. Public registration cannot create staff. Use the automated demo below to exercise all roles.

Stop with `docker compose --env-file /dev/null -f compose.stack.yaml stop`. Reuse the same keys and up command to resume. No database ports are published. The stack uses local HTTP and development API settings. It does not load server/.env or target Neon.

## Run the synthetic demo and tests

Use Chrome, Docker and a non-root account. Reserve loopback ports 35173, 35432 and 35434. Run the two browser commands sequentially.

```sh
npm --prefix server ci
npm --prefix client ci
(cd server && DATABASE_URL=postgresql://localhost/build ./node_modules/.bin/prisma generate)
npm --prefix client run lint
npm --prefix client test
npm --prefix client run build
(cd client && node tests/browser.mjs --stack)
(cd client && node tests/browser.mjs --regression --clinical --queue --coverage --recovery)
python3 ops/check-secrets.py
```

The first browser run creates a random Compose project with throwaway credentials, a loopback-only PostgreSQL fixture connection and test rate limits. It creates five-role fixtures, runs Chrome through nginx, interrupts Redis and restarts the API. It removes only that disposable project and its data. The second uses embedded PostgreSQL and disposable MongoDB and Redis for server tests, browser regression and recovery. Neither needs a seed password.

For hot reload on a **separately approved local database**, configure server/.env from server/.env.example. The original compose.yaml supports `npm --prefix server run mongo:setup`, `npm --prefix server run redis:setup` and `docker compose up -d --wait mongo redis`. Confirm schema readiness first. Run `npm --prefix server run dev` and `npm --prefix client run dev` separately. Vite proxies localhost:5173 to port 5001. Never point tests or seed tools at shared data.

## Architecture and configuration

React, TypeScript, Vite, Tailwind, TanStack Query and Recharts use same-origin REST and Socket.IO. Express 5 enforces ownership and clinic scopes. Prisma 7 and PostgreSQL own scheduling and the audit outbox. Mongoose stores clinical documents and audits in MongoDB. Redis caches rebuildable queue and analytics snapshots.

| Setting | Purpose |
| --- | --- |
| CF_PORT, CF_KEYS | Compose host port (8080) and secret directory (.env.stack). QA sets both separately |
| PORT, NODE_ENV | API port (5001) and runtime mode. The backend image defaults to production |
| CLIENT_URL | Exact browser origin without trailing slash, HTTPS in production |
| DATABASE_URL | Runtime PostgreSQL connection. Use a separate migration identity |
| MONGODB_URI, REDIS_URL | Authenticated services for the full workflow. Production requires TLS |
| JWT_ACCESS_SECRET, JWT_REFRESH_SECRET | Independent random signing keys, server only |
| JWT_ACCESS_EXPIRES_IN, JWT_REFRESH_EXPIRES_IN | Access and refresh lifetimes, normally 15m and 7d |
| BCRYPT_SALT_ROUNDS | Integer 10–14, default 12 |

Never put credentials in Vite variables, image arguments, screenshots or repository files. See [architecture](docs/ARCHITECTURE.md), [data model](docs/DATABASE_DESIGN.md), [API and metrics](docs/API_DOCUMENTATION.md), [security](docs/SECURITY.md) and [threat model](docs/THREAT_MODEL.md).

## Verification and release

The Phase H baseline recorded 89 server and 30 client tests, 87.14% backend and 21.78% client line coverage. The highest p95 in the local burst tests was 303.78 ms. Those numbers do not predict hosted performance. See [tests](docs/TEST_REPORT.md), [load measurements](docs/PERFORMANCE_REPORT.md), [recovery](docs/RECOVERY_REPORT.md) and [current results](PROGRESS.md).

[CI and hosting options](docs/DEPLOYMENT.md) · [Migration and release gates](docs/DEPLOYMENT_READINESS.md). Duplicate-registration disclosure, limited UI coverage, outstanding ZAP verification, production TLS, grants and remote migration status remain open. No compliance claim.

## Screenshots checklist

- [ ] Synthetic landing and booking screens at desktop and mobile sizes
- [ ] Side-by-side patient and reception token changes, with no identifying fields
- [ ] Doctor schedule with the clinical editor closed
- [ ] Clinic and platform charts with synthetic totals only
- [ ] Review crops and metadata for identifiers, contact details, medical content, addresses, tokens and browser tools before sharing
