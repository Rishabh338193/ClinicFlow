# Phase G threat model

ClinicFlow is a synthetic-data prototype. Protect account sessions, tenant boundaries, patient and clinical data, operational availability and the integrity of appointment and audit history.

| Boundary | Abuse to prevent | Enforced control |
| --- | --- | --- |
| Browser → Express | Stolen or replayed sessions, forged writes, client-selected privileges | Signed, expiring JWT plus active family and database role. Exact browser origin, CSRF double submit, HTTP-only cookies, throttles, Zod field allowlists |
| Browser → Socket.IO | Arbitrary room joins, stale access, event floods | Origin, access cookie, CSRF, active family and server-resolved rooms. Expiry and periodic reauthorization. Only invalidations cross this channel |
| API → PostgreSQL | Tenant crossover, concurrent state corruption, unsafe query structure | Actor-specific scope, parameter binding, row locks, state transitions, exclusion and uniqueness constraints |
| API → MongoDB | Unassigned chart reads, operator objects, content in audit events | SQL assignment and status checks, typed mutations, immutable versions, limited published summaries, identifier-only administrative events |
| API → Redis | Cross-scope cached results and stale state | Authorization before cache lookup, versioned scope keys, short expiry, SQL fallback |
| Operator → spreadsheet or logs | Formula evaluation and unintended disclosure | Export allowlist, escaped fields, rate and row limits. Route templates and generated request IDs |
| SQL outbox → MongoDB | Crash between writes, repeated delivery | Atomic enqueue, leased batches, unique event ID, replay-safe insert and pending-age monitoring |

## Role boundaries

Patients manage their own profiles and appointments, discover active clinics and see their published clinical records. Receptionists manage operational workflows and linked patient contacts in assigned clinics. Doctors access their own operational reports, assigned patients and schedules. Clinical access also requires active doctor membership. Clinic admins manage their clinics and receptionist memberships. Super admins manage platform operations and provisioning. Neither administrative role receives private clinical documents. Contact access remains sensitive.

## Assumptions and limits

The operator controls deployment, DNS, TLS termination, secrets, backups and database grants. Compromised endpoints, privileged database administrators and malicious exports outside the application remain risks. Session revocations disconnect local sockets immediately. Membership changes can take up to a minute to update idle rooms, while REST always rechecks access. A live deployment needs separate validation of proxy limits, certificates, recovery and monitoring.
