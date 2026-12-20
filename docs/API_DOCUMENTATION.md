# ClinicFlow API Documentation

Use `/api` on the page origin. Local Compose exposes `http://127.0.0.1:8080/api` and the standalone API uses `http://localhost:5001/api`. The proxy also forwards `/socket.io/` upgrades. Keep the exact browser origin for cookie and CSRF checks. Use `GET /api/health` for readiness and inspect the individual store states for degraded operation.

## Standard Response Format

Success:
```json
{
  "success": true,
  "message": "Descriptive message",
  "data": {},
  "meta": {
    "page": 1,
    "limit": 10,
    "total": 25,
    "totalPages": 3,
    "hasNextPage": true,
    "hasPrevPage": false
  }
}
```

Error:
```json
{
  "success": false,
  "message": "User-safe error message",
  "code": "MACHINE_READABLE_CODE",
  "errors": []
}
```

> **CSRF Note:** State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) authenticated via HTTP-only cookies must include the `X-CSRF-Token` header matching the `cf_csrf_token` cookie. Requests authenticated with `Authorization: Bearer <token>` (without auth cookies) are exempt from CSRF double-submit checks.

---

## Health Endpoints
- `GET /api/health` — Public health check confirming API + PostgreSQL connectivity (`200` / `503`).

## Authentication Endpoints (`/api/auth`)
- `GET /api/auth/csrf` — Issues a `cf_csrf_token` cookie and JSON token.
- `POST /api/auth/register` — Registers a `PATIENT` (`201` / `400` / `409`). Ignores/strips any supplied `role`. A duplicate submission returns 409 REGISTRATION_UNAVAILABLE with no new session or cookies, including concurrent requests.
- `POST /api/auth/login` — Authenticates user and sets HTTP-only access/refresh cookies (`200` / `401` / `403`).
- `POST /api/auth/refresh` — Atomically rotates refresh token and detects token reuse (`200` / `401`).
- `POST /api/auth/logout` — Revokes the presented refresh family in PostgreSQL and clears cookies (`200`).
- `GET /api/auth/me` — Returns authenticated user (`200` / `401`).
- `GET /api/auth/admin-check` — RBAC check for `CLINIC_ADMIN` / `SUPER_ADMIN` (`200` / `403`).

---

## Clinic Endpoints (`/api/clinics`)
All clinic endpoints require authentication.
- `POST /api/clinics` (`SUPER_ADMIN`) — Creates a clinic (`name`, `address`, `phone?`, `email?`, `timezone?`).
- `GET /api/clinics` — Lists accessible clinics (paginated, searchable by `search`, filterable by `isActive`).
- `GET /api/clinics/:clinicId` — Retrieves clinic details (tenant-isolated for staff).
- `PATCH /api/clinics/:clinicId` (`SUPER_ADMIN`, assigned `CLINIC_ADMIN`) — Updates clinic details.
- `PATCH /api/clinics/:clinicId/status` (`SUPER_ADMIN`) — Activates or deactivates a clinic (`{ isActive }`).
- `POST /api/clinics/:clinicId/staff` (`SUPER_ADMIN`, assigned `CLINIC_ADMIN`) — Assigns or creates clinic staff (`RECEPTIONIST`, `CLINIC_ADMIN`).
- `GET /api/clinics/:clinicId/staff` (`SUPER_ADMIN`, assigned `CLINIC_ADMIN`, `RECEPTIONIST`) — Lists clinic staff memberships.

---

## Doctor Endpoints (`/api/doctors`)
All doctor endpoints require authentication.
- `POST /api/doctors` (`SUPER_ADMIN`, assigned `CLINIC_ADMIN`) — Creates doctor profile + clinic membership.
- `GET /api/doctors` — Lists/filters doctors (`clinicId`, `specialization`, `isAvailable`, `isActive`, `search`, `page`, `limit`, `sortBy`, `sortOrder`).
- `GET /api/doctors/:doctorId` — Retrieves doctor profile and active weekly availability.
- `PATCH /api/doctors/:doctorId` (`SUPER_ADMIN`, assigned `CLINIC_ADMIN`, own `DOCTOR`) — Updates doctor profile/status.
- `PUT /api/doctors/:doctorId/availability` (`SUPER_ADMIN`, assigned `CLINIC_ADMIN`, own `DOCTOR`) — Replaces weekly availability windows (`dayOfWeek` 0..6, `startTime`, `endTime` in clinic local time).
- `GET /api/doctors/:doctorId/slots?date=YYYY-MM-DD` — Returns computed appointment slots in the clinic's timezone (`Asia/Kolkata` by default), excluding past and actively booked intervals.

---

## Patient Endpoints (`/api/patients`)
All patient endpoints require authentication.
- `GET /api/patients/me` — Retrieves own user + `PatientProfile`.
- `PATCH /api/patients/me` — Updates own contact details and `PatientProfile` (`dateOfBirth`, `gender`, `bloodGroup`, `allergies`, `emergencyContactName`, `emergencyContactPhone`, `address`).
- `GET /api/patients/me/appointments` — Lists own appointment history (paginated/filtered).
- `GET /api/patients` (`SUPER_ADMIN`, `CLINIC_ADMIN`, `RECEPTIONIST`, `DOCTOR`) — Lists patients with appointments in the staff member's assigned clinic(s).
- `GET /api/patients/:patientId` — Retrieves a patient record (patients may only view their own ID; staff are restricted to patients of their clinic).

---

## Appointment Endpoints (`/api/appointments`)
All appointment endpoints require authentication.
- `POST /api/appointments` (`PATIENT`, `RECEPTIONIST`, `CLINIC_ADMIN`, `SUPER_ADMIN`) — Books an appointment (`doctorId`, `scheduledAt` ISO-8601 with offset/UTC, `reason?`, `patientId?` for staff). Enforces availability and PostgreSQL GiST overlap exclusion (`409 APPOINTMENT_CONFLICT`).
- `GET /api/appointments` — Lists role- and clinic-scoped appointments (`status`, `doctorId`, `clinicId`, `patientId`, `date`, `from`, `to`, `search`, `page`, `limit`, `sortBy`, `sortOrder`).
- `GET /api/appointments/:appointmentId` — Retrieves appointment details with UTC and `Asia/Kolkata` display times.
- `PATCH /api/appointments/:appointmentId/reschedule` (`PATIENT` own, `RECEPTIONIST`, `CLINIC_ADMIN`, `SUPER_ADMIN`) — Reschedules an eligible (`BOOKED`/`PENDING`/`CONFIRMED`) appointment atomically.
- `POST /api/appointments/:appointmentId/cancel` (`PATIENT` own before check-in, `RECEPTIONIST`, `CLINIC_ADMIN`, `SUPER_ADMIN`) — Cancels appointment and frees the slot.
- `POST /api/appointments/:appointmentId/check-in` (`RECEPTIONIST`, `CLINIC_ADMIN`, `SUPER_ADMIN`) — Checks patient in and assigns sequential daily `tokenNumber`.
- `POST /api/appointments/:appointmentId/start` (`DOCTOR` assigned, `CLINIC_ADMIN`, `SUPER_ADMIN`) — Transitions `CHECKED_IN` -> `IN_PROGRESS`.
- `POST /api/appointments/:appointmentId/complete` (`DOCTOR` assigned, `CLINIC_ADMIN`, `SUPER_ADMIN`) — Transitions `IN_PROGRESS` -> `COMPLETED` with optional `notes`.
- `POST /api/appointments/:appointmentId/no-show` (`RECEPTIONIST`, `DOCTOR` assigned, `CLINIC_ADMIN`, `SUPER_ADMIN`) — Marks eligible appointment as `NO_SHOW`.

## Phase C3 staff contracts

- `GET /api/doctors/me` requires DOCTOR. Returns `data.doctor` for the authenticated user, including clinic, fee, consultation duration and active weekly windows. Missing profiles return 404.
- `PATCH /api/clinics/:clinicId/staff/:membershipId/status` accepts `{ "isActive": false }` or true. Clinic administrators manage receptionist memberships in their own clinics. Super administrators can also manage clinic administrators. The route rejects self-modification, doctor memberships and out-of-scope changes. Success returns 200. Only that membership changes.
- Existing account assignments require a matching global role. Create a new account when provisioning a person without an existing account. Staff and doctor assignment endpoints cannot convert user roles.
- Reception patient reads return ID, name, phone and email. Doctor patient reads require a matching appointment with the signed-in doctor. Doctor appointment reads and transitions require an active doctor and clinic.
- Schedule date filters use Asia/Kolkata day boundaries. Staff clients display appointment times with the clinic's IANA timezone. The clinic dashboard uses pagination metadata for the selected day's totals across assigned clinics, independently of search and status filters.

## Phase D clinical records

Both routes use the existing authenticated session. PUT requires the current CSRF header for cookie clients. An appointment UUID is the only resource selector. Clinical responses use private, no-store caching.

- `GET /api/clinical/:appointmentId` returns `data.note` and `data.prescription`. Each is a versioned snapshot or null. The assigned doctor receives revision history. An owning patient receives only the latest finalized summary and prescription. Opening a draft revision leaves the previous publication visible.
- `PUT /api/clinical/:appointmentId` is doctor-only. Submit `document` (note or prescription), `action` (save, finalize or revise), `version` (0 to create, then the current version) and a fresh UUID `operationId`. Reuse the same UUID and payload when retrying an ambiguous response. Successful writes return the updated records.
- A note save supplies `fields` with required chiefComplaint and optional symptoms, observations, diagnosis, treatmentNotes and followUp. A prescription save supplies `fields.medicines` with 1–20 entries. Each requires name, dosage, frequency and duration, with optional instructions. Save replaces all draft fields.
- Finalize and revise omit fields. Finalize publishes a saved draft. Revise copies a finalized snapshot into a new draft. A prescription requires a note and can only be finalized after the consultation is finalized.
- Invalid input returns 400, missing authentication 401, forbidden access 403, missing appointment 404, stale version, premature consultation or invalid transition 409, and unavailable clinical storage 503. Reload on version conflict before merging changes. Unknown write outcomes can be reconciled by reading the record.
- `GET /api/health` retains the PostgreSQL database field and adds mongodb (connected, unavailable or not_configured). A configured database outage returns 503. Unconfigured MongoDB leaves the original PostgreSQL application usable and clinical endpoints unavailable.

## Phase E queues

- `GET /api/queues` returns queues for the current clinic-local day, updatedAt and the next rollover. Staff may filter by doctorId within their scope. Patients receive only their own entries plus the current token, position, patients ahead, estimated minutes and delay information. Position 1 is first waiting. Position 0 means called or in consultation. Staff entries include operational actions. Administrators receive aggregate counts, current state and measured average wait.
- `POST /api/queues/:doctorId/call-next` requires the assigned DOCTOR and the existing CSRF header. Send the integer snapshot version and a UUID requestId. A replay returns the original call. Stale versions, an empty queue or another active call return 409. Check-in, start, complete, cancel and no-show continue to use the appointment routes.
- Connect at `/socket.io` via WebSocket with the access cookie, matching Origin and `auth.csrf`. Send `queue:subscribe` with an empty object or a permitted staff doctorId and await the ok acknowledgement. No arbitrary room names are accepted. Refresh after acknowledgement and each newer `queue:updated` sequence. Sequences are process-local. A reconnect starts a fresh subscription. Session expiration disconnects the socket. The API client's existing single-flight refresh restores eligible sessions.
- Health reports redis as connected, unavailable or not_configured. A Redis-only outage reports degraded with HTTP 200 since queue reads and writes remain available. Snapshot cache states are hit, rebuilt or unavailable.

## Operational analytics

Authenticated GET requests under `/api/analytics` return private, no-store responses. Doctors see their active profile, clinic admins see their active memberships, and super admins may include inactive clinics. Other roles receive 403.

- `/options` returns available clinic IDs, names and timezones plus doctor IDs, names and clinic IDs.
- `?from=2026-12-01&to=2026-12-19&interval=week` returns summary, trend, clinics, doctors, hours, current, generatedAt and cache state. Both ISO dates are required, inclusive and limited to 366 days. Choose day (default), week (Monday) or month. Optional clinicId and doctorId UUIDs narrow scope. Invalid ranges return 400 and out-of-scope selections return 403.
- `/export` accepts the same parameters for administrators. Returns a CSV attachment with summary, period, clinic, doctor and local-hour rows. Read each group separately to avoid counting visits twice. Empty time cells mean unavailable. Maximum 5,000 data rows (413), ten requests per minute (429).
- `/audit` lists administrative events newest first, with pagination metadata. Administrators may filter by clinicId, action or resourceType (Clinic, Doctor, Membership, Appointment, Report). Page starts at 1, limit defaults to 10 and is capped at 50. MongoDB unavailability returns 503.

Every scheduled appointment counts once, including cancellations. Group by scheduled start in the clinic timezone. Partial weeks/months include only selected dates. Empty periods show zero visits. Status counts are exact, including PENDING. Each rate is 100 × the relevant status count divided by all visits. Wait runs from check-in to start. Consultation duration runs from start to completion for completed visits. Skip missing or negative intervals, retain zero and return sample counts. Times are minutes, median uses the continuous 50th percentile, and undefined means, medians or rates return null. Clinic activation and doctor counts describe the selected inventory.

Current counts use today's scheduled visits for active providers and clinics regardless of historical dates. Started requires a start timestamp. Checked-in visits split into waiting and called by call timestamp. In progress and completed use appointment status.

## Phase G security changes

- `GET /api/analytics/audit/status` is SUPER_ADMIN only. Returns pending count, oldest pending timestamp or null, maxAttempts and configured. Audit list results are eventually consistent.
- Access tokens require an active session family. Cookie writes require CSRF. Browser origins must match CLIENT_URL. Passwords are limited to 72 UTF-8 bytes. Invalid UUIDs, malformed JSON and oversized JSON produce 400, 400 and 413 respectively on validated API routes.
- Patient self-service endpoints require PATIENT. Receptionists and clinic admins can book for patients with prior clinic links. Administrative and reception responses omit patient profile details and free-text visit reasons. Patient-facing doctor listings omit private contact fields.
