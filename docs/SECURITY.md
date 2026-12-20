# ClinicFlow Security Controls

## Phase A Controls
- **Password Storage:** `bcryptjs` (default cost 12) with a 72-byte UTF-8 limit. Unknown accounts use a dummy comparison at the configured cost.
- **Role Escalation Prevention:** Public registration strips unpermitted fields and hardcodes `role: "PATIENT"`.
- **JWT & Session Security:** Separate access/refresh secrets, short-lived access JWTs (`15m`), SHA-256 hashed refresh tokens in PostgreSQL, atomic concurrent-safe rotation (`updateMany where revokedAt IS NULL`), and full token-family revocation on replay detection.
- **CSRF & Cookie Security:** `httpOnly: true`, `sameSite: "lax"`, `secure: true` in production, plus `Origin`/`Referer` verification and double-submit `cf_csrf_token` / `X-CSRF-Token` validation for cookie-authenticated state-changing requests.
- **HTTP Hardening:** `helmet()`, `app.disable("x-powered-by")`, strict CORS allowlist, `100kb` JSON limit, rate limiting, and redacted request logging.

## Phase B Controls
- **Multi-Tenant Clinic Isolation (`src/utils/tenant.js`):** Staff (`CLINIC_ADMIN`, `RECEPTIONIST`, `DOCTOR`) are strictly restricted to clinics linked via active `ClinicMembership` or `Doctor.clinicId`. Cross-clinic reads or mutations fail with `403 CROSS_CLINIC_ACCESS_DENIED`.
- **IDOR Prevention on Patients & Appointments:** Patients can only view/modify their own `PatientProfile` and own appointments (`patientId === req.user.id`). Staff cannot view patients who have no appointments in their assigned clinic.
- **Never Trust Client-Supplied IDs/Roles:** Public or patient requests cannot supply another `patientId` when booking (`403 FORBIDDEN`), and `CLINIC_ADMIN` cannot provision `SUPER_ADMIN` or `CLINIC_ADMIN` roles arbitrarily.
- **Concurrency & Integrity:** PostgreSQL `btree_gist` exclusion constraint and `VALID_TRANSITIONS` state machine prevent race-condition double-booking and illegal status jumps.

## Phase C3

Active memberships must match the authenticated role. A doctor's active profile and clinic determine scope. Appointment detail and consultation changes require doctor assignment. Reception receives contact fields for patients linked to its clinics. Deactivating a receptionist membership removes access in that clinic without disabling the user's other assignments. Existing user assignments cannot rewrite global roles. The browser suite checks cross-clinic denial and a second doctor attempting to read another doctor's appointment and patient.

## Phase D clinical boundary

Only an authenticated, active assigned doctor with active clinic membership can read private history or write records for an in-progress or completed consultation. Patient access requires ownership and exposes only the last published complaint, diagnosis, follow-up, prescription and version metadata. Symptoms, observations, treatment notes, drafts and prior versions stay private. Administrative and reception roles receive no clinical privileges. General appointment responses omit the legacy notes field.

Use synthetic data only. Clinical inputs are strictly validated, including bounded medicine lists. No automatic clinical suggestions are generated. Audit entries contain identifiers and event metadata only. Operational errors omit database payloads. In-memory clinical queries are discarded when the dialog unmounts.

The local MongoDB port binds to IPv4 loopback. The application uses a database-scoped readWrite user, separate from the bootstrap administrator. Credentials live in ignored files under server/. Keep those files private. The volume survives container recreation. Changing credential files alone does not rotate users on an initialized volume. This local prototype does not provide production encryption, compliance guarantees or tamper-proof archival.

## Phase E real-time controls

Only the server chooses patient, doctor and clinic rooms. The browser supplies the CSRF value alongside its HTTP-only access cookie on a validated origin. A signed refresh-family claim binds browser access tokens to an active database session. Logout revokes that family for the socket. Expiry timers and periodic scope rechecks bound stale subscriptions. Handshake limits are 60 per source address per minute. Sockets allow up to 15 subscription messages per minute and 2 KiB per message. Disconnect removes timers and listeners.

Socket notifications carry a sequence only. HTTP performs fresh authorization and role projection. Mutations stay on the CSRF-protected API. Redis stores short-lived operational appointment IDs, statuses, tokens, timings and recent duration samples. Patient names, clinical content and credentials are excluded. Redis binds only to localhost and uses a generated password. Treat the local volume and ignored secret files as sensitive.

## Reporting and administrative events

Authorize every request before cache lookup. Match appointment and doctor clinic IDs in SQL. Reports omit patient identifiers and clinical content. Only administrators may export. Quote all CSV fields, double embedded quotes and prefix dangerous formula or control starts with an apostrophe. Keep exported operational files private.

## Phase G controls and guarantees

All protected REST requests require a live session family, including bearer requests. HS256, issuer, audience, expiry and token purpose are checked. Database role wins over access claims. Refresh hashes bind to user and family. Logout and replay revoke the family and notify sockets. Sign in again after upgrading from family-less tokens. Older credentials beyond the bcrypt byte limit need controlled recovery. Registration keeps the existing 409 conflict contract and immediate login on success, so account existence remains distinguishable.

Only the configured browser origin is accepted when Origin or Referer is supplied. Cookie writes still require a matching CSRF header. API responses use private no-store. Request logs contain a generated ID and route template. Do not add headers, raw paths, patient searches, JWTs, request bodies or SQL diagnostics to logs.

Receptionists and clinic administrators may book only patients already linked to that clinic by a visit. An initial booking can be made by the patient. Doctor availability discovery remains open to signed-in patients. Staff slot lookup checks scope. Patient directory results for non-doctor staff omit profile fields. General appointment responses omit free-text visit and cancellation reasons for reception and administrative roles.

### Administrative audit delivery

For administrator changes to clinics, membership, doctors, hours and appointments, the same SQL transaction inserts an AuditOutbox row. A failed enqueue aborts the mutation. An unchanged appointment transition emits no new event. Exports enqueue one row per selected clinic before sending the file. This records export preparation, without proof of receipt.

The worker starts on API startup and runs every five seconds. Audit listing also attempts a flush. SQL claims up to 100 due rows with SKIP LOCKED and a 90-second lease, then releases locks before network I/O. MongoDB upserts immutable event fields by unique sparse eventId. Acknowledgement precedes deliveredAt. Repeated attempts preserve one document per SQL event. Interrupted batches re-enter after lease expiry. Failed writes back off from two to 256 seconds with continued retry. Missing Mongo configuration leaves queued rows pending.

Only actor, clinic, action, resource type, identifiers and time travel to MongoDB. Administrative retrieval filters both resource and action, applies membership scope and excludes clinical events. Clinical mutations are Mongo-native. Version history supports audit reconciliation on subsequent access. Interrupted writes can leave a temporary gap until reconciliation. Read events cannot be reconstructed from versions. Neither store provides tamper-proof archival.

### Privacy

Use synthetic data. Minimize contact fields and access to visit reasons. Set written retention windows separately for records, audit events, refresh hashes, IP/user-agent metadata, exports, caches and backups before deployment. Preserve replay evidence through session expiry. Require authorized deletion or anonymization across SQL, linked Mongo documents and caches with a documented backup expiry process. Retain required audit evidence separately. No automatic deletion policy or regulatory certification is implied.

See [threat model](THREAT_MODEL.md), [verification register](SECURITY_TEST_REPORT.md) and [deployment gates](DEPLOYMENT_READINESS.md).
