# ClinicFlow — Progress Tracker

Last updated: 2026-12-20

## Phase Status Overview

| Phase | Scope | Status | Notes |
| --- | --- | --- | --- |
| Workspace Audit | Inspect files, deps, Git, DB, npm audit | Completed | Node v26.15.1, Prisma 7.10.1, Express 5.3.0 verified |
| Phase A | Backend foundation & authentication | Completed & Committed (`d4b540b`) | 10 unit + 12 integration tests passing; CSRF + concurrent refresh hardened |
| Phase B | Database & appointment management | Completed (Checkpoint) | 8 unit + 9 integration tests passing (39/39 total); GiST double-booking prevention active |
| Phase C1 | Frontend foundation and authentication | Completed and verified | 9 client tests and 39 backend tests passed |
| Phase C2 | Patient dashboard and appointment workflows | Completed and verified | Real Chrome + local PostgreSQL, 15 client and 39 server tests passed |
| Phase C3 | Four staff dashboards | Completed and verified | 41 server tests, 17 client tests and five-role browser integration |
| Phase D | MongoDB clinical records, prescriptions and audits | Completed and verified | 49 server tests, 17 client tests, real browser integration |
| Phase E | Redis & Socket.IO real-time queue | Verified in isolation | 55 server tests, 19 client tests and four live browser dashboards |
| Phase F | Administration & Recharts analytics | Verified in isolation | 63 server tests, 19 client tests and five-role browser checks |
| Phase G | Security hardening & OWASP verification | Targeted local checks passed | 76 server, 19 client, isolated Chrome and database recovery |
| Phase H | Full testing & E2E (Playwright) | Verified locally | 89 server, 30 client, five roles, recovery and 100-VU bursts |
| Phase I | Docker, CI/CD & free-tier deployment prep | Verified locally | Hosted CI and deployment on hold |
| Phase J | Optional enhancements | Pending | — |

## Phase I predeployment — 2026-12-20
- Verified working files against checkpoint/phase-h (3285330). Main and original index preserved. Docker arm64 and both base image downloads verified. Existing Compose services and volumes stay separate.
- ARM64 and emulated AMD64 application images built with Node 24, including Vite and Prisma generation. Offline pattern scan reported no matches across working files and 418 historical objects. Runtime QA pending.
- Fresh Compose migrations succeeded, all five services healthy, non-root app containers verified. First end-to-end run flagged four 502s during intentional restart. Client 30/30, TypeScript, production build and both npm audits passed (zero reported vulnerabilities).
- Compose Chrome run passed for all five roles, eight axe views, four live dashboards, Redis recovery and cache hit, analytics, clinical records and audit delivery. Browser checks completed with zero unexpected issues. After navigating away for the planned API restart, the original authenticated context retrieved its prescription. CI YAML parsed locally and strict lint passed. Hosted runner untested.
- Full isolated regression passed 89/89 backend and 30/30 frontend, unchanged line coverage 87.14% and 21.78%. Phase E/G rehearsals, forced socket reconnect, audit outage recovery and deduplication, PostgreSQL and Mongo restores, Chrome and QA checks passed.
- Final AMD64 builds passed. README, architecture, API and docs/DEPLOYMENT.md cover the isolated demo, CI, account steps and free limits. Both app images ran on ARM64. AMD64 build only. ZAP unverified, no host executable. Remote E/G status, TLS, grants, duplicate registration disclosure, coverage and a combined hosting target remain open. No hosted run, remote change or payment. INR 0. Stop at checkpoint/phase-i-predeploy and await deployment approval.

## Phase H verification — 2026-12-20
- Confirmed tracked and non-ignored files match 94ed760. No ignored files in the index. Keep main at d4b540b and use a temporary index for Phase H.
- 79 server and 27 client tests passed after isolating the registration race fixture. Initial server service line coverage 78.88%. Eight axe views passed. One console error needs classification.
- Local k6 2.4.0 completed 10/25/50/100-VU bursts. 740 HTTP requests, 362 expected conflicts, zero unexpected results, 185/185 Socket.IO deliveries. Max sampled Node RSS 331.8 MiB.
- 82 backend tests passed with 85.15% service lines. Both database restores, process restart and authenticated prescription checks passed. The sole console error was a missing favicon (404).
- Integrated verification passed 87/87 backend, 30/30 frontend, all five Chrome roles, eight axe views and zero unexpected browser issues. TypeScript, lint, build and both npm audits passed. Compose Mongo and Redis remained healthy on loopback.

- Final run passed 89/89 server and 30/30 client tests after extending doctor and staff provisioning coverage. Phase G outbox migration defaults, uniqueness and rollback passed. V8 lines measured 87.14% backend, 88.83% services, 21.78% full frontend and 96.73% non-JSX frontend modules. Fixed favicon and UTF-8 validation. Duplicate registration now has a generic conflict code but remains distinguishable.
- Local checkpoint checkpoint/phase-h. Read docs/TEST_REPORT.md, docs/PERFORMANCE_REPORT.md, docs/RECOVERY_REPORT.md and docs/DEPLOYMENT_READINESS.md. ZAP not run. Target TLS, permissions, migrations and production recovery remain unverified. No remote operations or expenditure. Next task is review of readiness gates. Phase I requires a separate request.

## Phase G checkpoint — 2026-12-19

- Compared against checkpoint/phase-f (5272d38). Preserved the main working tree and existing staging state. Local branch checkpoint/phase-g.
- Hardened session validation, password byte limits, origin and input checks, error handling and staff access. Added transactional administrative event delivery with retry, deduplication and a super-admin backlog endpoint. Enabled pg 8.23.1 pipeline mode after tracing Prisma transaction reads.
- Passed 76/76 backend tests (63 baseline), 19/19 client tests, lint, TypeScript, production build, Prisma validation, five-role Chrome, socket expiry, four live dashboards, Redis rebuild, clinical records, analytics and real MongoDB outage recovery. Both npm audits returned zero. Isolated Phase E backfill and constraint checks passed. See docs/SECURITY_TEST_REPORT.md for findings and limits.
- Deployment requires approved Phase E and G migrations, target preflight, TLS, grants and backup recovery verification. Duplicate registration is distinguishable. Legacy passwords over 72 UTF-8 bytes require assisted recovery. No Neon access, resets, paid resources or remote push.
- Next task is to review deployment gates and remaining risks. Phase H requires a new request.

## Phase F checkpoint — 2026-12-19

- Reverified Phase E with 55 backend and 19 frontend tests, Redis recovery, four synchronized Socket.IO dashboards and clinical workflows before reporting changes.
- Added scoped PostgreSQL metrics, local calendar grouping, versioned Redis caching, lazy Recharts dashboards, staff filters and clinic contact improvements, admin CSV downloads and MongoDB audit history. See docs/API_DOCUMENTATION.md for formulas.
- Final isolated run passed 63/63 backend and 19/19 frontend tests, lint, TypeScript, production build and five-role Chrome integration. Verified fixture math, local date boundaries, missing times, access denial, cache changes, exports, audit pagination and filtering, responsive charts, real downloads, queue reconnection and Redis rebuild. MongoDB outage left PostgreSQL connected. Both npm audits reported zero vulnerabilities.
- No new migrations. Phase E migration still required outside the disposable environment. Existing pg concurrent query deprecation warning persists. Audit writes during MongoDB failure have no durable replay. No Neon access, reset, remote push or paid resources.
- Local branch checkpoint/phase-f preserves the main working tree and index.

## Phase E checkpoint — 2026-12-19

- Rechecked Phase D with 49 backend and 17 frontend tests, the build and five-role browser workflows. Existing changes were preserved on main. The C3 pg deprecation warning still needs review before pg 9.
- Added authenticated local Redis, daily doctor queues, PostgreSQL row locks and uniqueness constraints, versioned cache snapshots, estimated waits and Socket.IO invalidations with authorized rooms. Patients see their own position and turn alerts. Reception and doctors manage visits. Administrators see current operational counts and actual waits.
- Final checks passed with 55/55 server tests, 19/19 client tests, TypeScript, production build, lint, Prisma validation and Compose validation. Isolated Chrome and API tests exercised concurrent check-ins and calls, ordering, timezone boundaries, cancellations, no-shows, patient isolation, unauthorized subscriptions, four live dashboards, reconnection, Redis restart and cache rebuild, logout revocation and Phase D clinical records. The first health check raced Redis startup. A bounded initial connection wait fixed it. Corrected a nested test fixture to link its clinic explicitly.
- The migration 20261219194500_phase_e_queues was applied only to disposable PostgreSQL. Apply it to the intended development database before running the updated application there. No Neon changes, seed, reset, paid resources or remote push. Local branch checkpoint/phase-e.
- Single API process only. Live subscription is active on queue views. Other dashboard screens keep their existing refresh behavior. ETA is an estimate.

## Phase D checkpoint — 2026-12-19

- Rechecked C3 before implementation. All 41 original server tests, 17 client tests, production build and five-role browser checks passed. The existing pg concurrent-query deprecation warning remains a follow-up before pg 9.
- Local Docker Desktop runs MongoDB Community 8.0 on ARM64 at 127.0.0.1:27017 with a persistent named volume and a separate application user. Mongoose connection checks, graceful shutdown and health reporting coexist with Prisma. See README for setup and isolated verification.
- Added scoped consultations, prescriptions with multiple medicine entries, finalized patient summaries, doctor history, explicit revisions, stale-write protection, idempotent retries and audit reconciliation. General appointment responses exclude legacy notes. No automated clinical recommendations.
- Verified 49/49 backend tests including eight isolated clinical tests, 17/17 frontend tests, lint, TypeScript, production build and real Chrome flows. An initial browser selector assumed one clinic. The revised check selects the synthetic clinic explicitly. Verified revision visibility, private observations, multiple medicines, role denials, concurrent creation, audit recovery and clinical 503 responses with PostgreSQL still available.
- No blocking failures. Local prototype limit of 100 versions per clinical document. Audit repair occurs on subsequent authorized access. No Neon seed, database reset, remote push or paid resource. Local branch checkpoint/phase-d. Await explicit direction before Phase E.

## Phase C3 checkpoint — 2026-12-19

- Reverified the untouched Phase C2 checkpoint with 39/39 server tests, 15/15 client tests, a production build and the real patient Chrome flow. No outstanding browser integration failures were found.
- Delivered reception schedules, scoped patient search and check-in, assigned doctor schedules and consultation actions, profile and weekly hours, clinic administration with server-derived totals and team management, and super administrator clinic and membership controls. Shared TanStack Query, CSRF and refresh handling remain in use.
- Added doctor self-lookup and scoped membership status updates. Restricted patient records and role assignments. See docs/API_DOCUMENTATION.md and docs/SECURITY.md.
- Final checks passed with 41/41 server tests, 17/17 client tests, TypeScript, Oxlint, production build and isolated PostgreSQL health 200. Chrome covered five role logins, patient regression, clinic creation and status, staff assignment and suspension, doctor creation, reception search and visit changes, real token assignment, consultation start and completion, weekly schedule and duration changes, clinic totals, mobile layouts, cross-clinic denial and doctor isolation.
- A test originally searched for completion in the checked-in list after starting a consultation. The corrected test verifies the visit leaves that list and completes it from the schedule. The existing pg deprecation warning remains a follow-up before pg 9. No blocking issues. No Neon seed, reset, remote push or paid service.
- Local checkpoint branch is checkpoint/phase-c3. Next milestone is Phase D only after explicit instruction. No clinical notes, prescriptions or real-time queue implemented.

## Phase C2 checkpoint — 2026-12-19

- Verified C1 authentication first using Chrome and isolated PostgreSQL. Health returned HTTP 200 with database connected. Registration, login, logout, session restoration, HTTP-only cookies and refresh after access cookie removal passed.
- Added the responsive patient dashboard, upcoming and historical visits, clinic and doctor search, specialty filter, doctor profiles, available local slots, confirmations, rescheduling, cancellation and patient profile editing. Status and check-in tokens come from appointment responses. Manual refresh only. Live queue updates remain in Phase E.
- Added patient-scoped TanStack Query caching, invalidation, skeletons, empty states, retry and toast feedback. Shared API client now retains pagination metadata and supports PATCH with nullable fields and CSRF. No backend implementation changes in C2.
- Final verification passed with 15/15 client tests, 39/39 server tests, TypeScript and production build. The two-patient Chrome suite exercised real authentication, filtered discovery, booking, HTTP 409 recovery, reschedule, cancellation, history, profile persistence, HTTP 403 cross-patient rejection, a synthetic checked-in token, offline retry and layout checks at 1280, 375 and 320 px. See README for reproduction.
- No blocking failures. The pg driver warned about concurrent queries on one client during the integration run. Investigate before pg 9. Embedded PostgreSQL is a test-only beta dependency. Tests used a separate disposable local cluster. No Neon writes, demo seed, database reset, remote push or added expense.
- Next task is to confirm Phase C3 scope. Do not start it automatically.

## Phase C1 checkpoint — 2026-12-19

- Initial inspection found an empty client directory and no partial Phase C implementation. Phase A was committed. Phase B was present as uncommitted work and remains untouched.
- Added the React, TypeScript, Vite and Tailwind client with a responsive landing page, shared styles, patient registration, login, logout, session restoration and protected account navigation for all five roles. Role pages describe access only. Booking and clinic management screens remain out of scope.
- Integrated the existing /api/auth endpoints using HTTP-only session cookies, the current CSRF cookie on writes, single-flight refresh, bounded retries and browser locks where supported. No backend changes. Added persistent guidance in AGENTS.md.
- Verification passed with 39/39 server tests against the configured backend database, 9/9 client tests, strict TypeScript, Vite production build and zero reported npm audit vulnerabilities in both packages. Chrome smoke checks on the production build covered landing width at 320, 375 and 1440 px plus registration, refresh, role redirects, logout and login using mocked API responses. Live browser-to-database sign-in was not tested.
- No outstanding C1 blockers. Sandbox network and local browser restrictions were resolved for verification. No demo seed, reset or remote push.
- Next task is to agree on Phase C2 scope before implementing clinic workflows. Run npm run dev separately in server/ and client/ and visit http://localhost:5173.

## Phase B Completed Checklist

- [x] Extended Prisma schema (`PatientProfile`, `ClinicMembership`, `DoctorAvailability`, `BOOKED` enum status, clinic/doctor/appointment fields & indexes)
- [x] Applied non-destructive migrations (`20261217224028_add_booked_status`, `20261217224111_phase_b_clinic_doctor_appointment`)
- [x] PostgreSQL `btree_gist` exclusion constraint (`Appointment_no_overlapping_active_slots`) preventing identical & overlapping active bookings atomically
- [x] Clinic management APIs (`/api/clinics`) with `SUPER_ADMIN` provisioning, `CLINIC_ADMIN` updates, and staff assignment
- [x] Doctor management APIs (`/api/doctors`) with weekly availability, slot calculation in `Asia/Kolkata`, filtering, and cross-clinic guardrails
- [x] Patient management APIs (`/api/patients`) with own profile management, appointment history, and clinic-isolated staff access
- [x] Appointment management APIs (`/api/appointments`) with booking, rescheduling, cancellation, check-in token numbering, consultation lifecycle, and strict state machine
- [x] Idempotent development-only seed script (`prisma/seed.js`, not executed against cloud DB)
- [x] Automated unit & integration tests (39/39 passing across 4 test files)
- [x] Updated architecture, ER, booking, double-booking, lifecycle, and RBAC Mermaid diagrams

## Architecture Decisions Log

1. **Prisma 7 Driver Adapter (`@prisma/adapter-pg`) + Resilient IPv4 Socket Stream:** Added `createResilientPgStream` in `src/config/db.js` to prefer IPv4 and fall back cleanly if macOS `mDNSResponder` fails `.neon.tech` CNAME lookups while preserving full TLS hostname verification.
2. **Database-backed Refresh Token Rotation + Atomic `updateMany`:** Prevents concurrent refresh race conditions and detects token reuse by revoking the full `familyId`.
3. **Double-Submit CSRF + Origin Allowlist:** Protects cookie-authenticated state-changing endpoints while permitting stateless `Authorization: Bearer` API clients.
4. **PostgreSQL `btree_gist` Exclusion Constraint (`tsrange`):** Guarantees database-kernel-level protection against overlapping intervals while freeing cancelled and no-show slots via a partial index (`WHERE "status" NOT IN ('CANCELLED', 'NO_SHOW')`).
5. **Express 5 Query Validation (`req.validatedQuery`):** Express 5 exposes `req.query` as a read-only getter, so `validate(..., "query")` stores parsed parameters on `req.validatedQuery`.
