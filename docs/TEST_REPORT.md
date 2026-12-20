# Phase H verification · 20 December 2026

The verified baseline was checkpoint/phase-g at 94ed760. All runtime tests used local synthetic data. No cloud services, external application targets or remote migrations were involved.

| Check | Phase G | Phase H |
| --- | ---: | ---: |
| Server Vitest | 76 passed | 89 passed |
| Client Vitest | 19 passed | 30 passed |
| Total Vitest | 95 passed | 119 passed, 0 failed |
| Browser roles | 5 | 5 |
| Live dashboards | 4 | 4 |
| Server and client npm audits | 0 reported | 0 reported |

TypeScript, oxlint and the production build passed. The Playwright Chrome journey, recovery drills and k6 runs are separate from Vitest totals.

## Measured Vitest V8 coverage

| Included source | Lines | Branches | Functions | Statements |
| --- | ---: | ---: | ---: | ---: |
| All 58 backend JS files | 87.14% | 76.50% | 87.83% | 86.04% |
| All 11 backend services | 88.83% | 78.68% | 95.62% | 88.27% |
| Backend realtime | 82.83% | 67.24% | 71.43% | 78.38% |
| All 23 frontend TS and TSX files | 21.78% | 16.63% | 14.25% | 22.24% |
| Six frontend TS modules including API and queue hook | 96.73% | 88.00% | 94.23% | 95.38% |

Group percentages use sums of covered and total counters. All backend services crossed 80% line coverage. Authentication reached 81.69%, appointments 82.92%, analytics 91.52%, outbox 93.93% and clinical 97.61%. Branch coverage is lower. The TS subset excludes JSX components, which remain mostly covered through browser journeys. Browser and load runs do not contribute to V8 percentages. Unexecuted source files count in the overall totals. Remaining gaps include staff and patient component paths, process startup and uncommon error branches.

## Workflows and findings

- Patient registration, session restoration, expired access recovery, doctor discovery, booking conflict, rescheduling, cancellation, profile, queue, published prescription and logout passed. Concurrent registration produced one account and session. Refresh replay and concurrent rotation regression checks passed.
- Reception handled clinic patient search, check-in, token, no-show and scheduling. Doctor tests covered custom availability, call-next, start, completion, private drafts, competing edits, revisions and prescription finalization. Clinic admins managed staff, clinics, analytics and CSV. Super admins managed clinic activation, platform charts and filtered export history.
- Live tests covered unauthorized origins, missing socket CSRF, subscription scope, suspended memberships, expired and revoked sessions, server listener cleanup, reconnect and cache reconstruction. Report tests verified cached denial after membership suspension. SQL-like values, operator-shaped input, CSV formulas, cross-clinic access, CSRF and protected role tests passed.
- Eight automated axe-core 4.14.1 samples returned zero violations under WCAG 2.0 and 2.1 A/AA tags. Views included landing, registration, five role dashboards and platform reports. Checked keyboard focus, Enter validation, anchor targets, account navigation, delayed loading, empty and offline retry states, and widths including 320, 375, 768 and 1280 pixels. No unexpected monitored console errors or page exceptions remained. Intentional authorization, conflict, unavailable-service and offline resource errors are excluded. This is partial accessibility coverage on Chrome.
- Fixed a favicon 404 and inconsistent password guidance for multibyte input. The client now checks UTF-8 length. Public registration now hashes before the unique insert and returns the same REGISTRATION_UNAVAILABLE conflict for concurrent and sequential duplicates. Success still establishes a session, so status differences allow enumeration. Full concealment would require a changed signup workflow.
- Passive API header assertions checked no-store, nosniff, frame ancestors and removal of X-Powered-By. ZAP was not run. There is no scanner verdict or compliance claim.
- Production bundle output measured 91.34 kB gzipped for the entry script, 6.28 kB for CSS and 135.38 kB for the lazy analytics chunk. These are build sizes, not field load timings.

## Reproduction

Install both dependency sets with npm ci, generate Prisma locally and have Chrome plus Docker available. From client/ run the following commands on Node 26.15.1. Never use an external database for this suite.

```sh
npm run lint
npm test -- --coverage '--coverage.include=src/**/*.{ts,tsx}' '--coverage.exclude=**/*.test.{ts,tsx}' --coverage.reporter=json-summary --coverage.reporter=html
npm run build
node tests/browser.mjs --regression --clinical --queue --coverage --recovery
npm audit
npm --prefix ../server audit
```

Both packages produce ignored coverage/index.html and coverage/coverage-summary.json. See [performance](PERFORMANCE_REPORT.md), [recovery](RECOVERY_REPORT.md) and [deployment gates](DEPLOYMENT_READINESS.md).

## Learning checkpoint

- Unit test ek function ya component ko alag se check karta hai.
- Integration test API aur database ka interaction verify karta hai.
- E2E test browser mein user ka poora workflow chalata hai.
- Load test concurrent users ke saath latency, throughput aur errors measure karta hai.
- Regression test confirm karta hai ki naye changes ke baad purana behavior ab bhi sahi hai.
