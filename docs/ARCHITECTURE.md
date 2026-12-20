# ClinicFlow Architecture

## 1. System Architecture

```mermaid
flowchart LR
  Client["React + Vite dashboards"] -->|HTTPS / HTTP-only Cookies + CSRF| API["Express 5 REST API (Port 5001)"]
  API --> MW["Middleware: Helmet, CORS, CSRF, Rate Limit, Logger, Auth/RBAC, Zod"]
  MW --> Ctrl["Controllers (Auth, Clinics, Doctors, Patients, Appointments)"]
  Ctrl --> Svc["Services + Tenant Isolation (tenant.js) + Timezone (UTC <-> Asia/Kolkata)"]
  Svc --> Prisma["Prisma ORM 7 + pg Adapter"]
  Prisma --> Neon["PostgreSQL (Neon Singapore) + GiST Exclusion Constraint"]
  Svc -.->|Phase D| Mongo["MongoDB (Clinical Notes & Audits)"]
  Svc -.->|Phase E| Redis["Redis (Queue State & Cache)"]
  API -.->|Phase E| Socket["Socket.IO (Real-Time Queue)"]
```

## 2. Role-Based Access Control (RBAC & Tenant Isolation)

```mermaid
flowchart TD
  Req["Authenticated Request (req.user)"] --> RoleCheck{"Role Check (authorize)"}
  RoleCheck -->|SUPER_ADMIN| Platform["Platform-Wide Access (All Clinics)"]
  RoleCheck -->|CLINIC_ADMIN| ClinicScopeA["ClinicMembership / clinicId Check"]
  RoleCheck -->|RECEPTIONIST| ClinicScopeB["ClinicMembership Check (Patients & Check-in)"]
  RoleCheck -->|DOCTOR| DocScope["Doctor.userId & Own Appointments Check"]
  RoleCheck -->|PATIENT| PatScope["Own Profile & Own Appointments Only"]

  ClinicScopeA -->|Match| Allow["Allow Operation"]
  ClinicScopeA -->|Mismatch| Deny["403 CROSS_CLINIC_ACCESS_DENIED"]
  ClinicScopeB -->|Match| Allow
  ClinicScopeB -->|Mismatch| Deny
  DocScope -->|Match| Allow
  DocScope -->|Mismatch| Deny403["403 FORBIDDEN"]
  PatScope -->|Match| Allow
  PatScope -->|Mismatch| Deny403
```

## 3. Authentication & Refresh Token Rotation Workflow

```mermaid
sequenceDiagram
  participant C as Client
  participant A as Express Auth API
  participant DB as PostgreSQL (User & RefreshToken)

  C->>A: POST /api/auth/register or /login
  A->>DB: Verify credentials / create PATIENT + store SHA-256(refreshToken)
  A-->>C: 200/201 + Set-Cookie (cf_access_token, cf_refresh_token HttpOnly, cf_csrf_token)

  C->>A: GET /api/auth/me (with cf_access_token cookie)
  A-->>C: 200 User profile

  C->>A: POST /api/auth/refresh (with cf_refresh_token cookie + X-CSRF-Token)
  A->>DB: Atomic updateMany where revokedAt IS NULL
  alt Atomic update count === 1
    A->>DB: Insert new rotated token (same familyId)
    A-->>C: 200 + Set-Cookie (new access, refresh & CSRF tokens)
  else Token already revoked or concurrent replay
    A->>DB: Revoke all tokens in familyId
    A-->>C: 401 TOKEN_REUSE_DETECTED + clear cookies
  end
```

## 4. Appointment Booking & Double-Booking Prevention Workflow

```mermaid
sequenceDiagram
  participant P1 as Patient Request 1
  participant P2 as Concurrent Request 2
  participant API as Appointment Service
  participant PG as PostgreSQL (btree_gist EXCLUDE)

  P1->>API: POST /api/appointments (10:00 IST)
  P2->>API: POST /api/appointments (10:00 or 10:05 IST)
  API->>API: Validate future time, doctor active & availability window (Asia/Kolkata -> UTC)
  par Concurrent Transactions
    API->>PG: TX1 INSERT Appointment [10:00, 10:15)
    API->>PG: TX2 INSERT Appointment [10:00, 10:15) or [10:05, 10:20)
  end
  PG-->>API: TX1 COMMIT OK
  PG-->>API: TX2 Error 23P01 (Appointment_no_overlapping_active_slots)
  API-->>P1: 201 Created (BOOKED)
  API-->>P2: 409 Conflict (APPOINTMENT_CONFLICT)
```

## 5. Appointment Status Lifecycle

```mermaid
stateDiagram-v2
  [*] --> BOOKED
  BOOKED --> CHECKED_IN : Receptionist / Admin Check-in (assigns tokenNumber)
  BOOKED --> CANCELLED : Patient / Receptionist / Admin
  BOOKED --> NO_SHOW : Receptionist / Doctor / Admin
  CHECKED_IN --> IN_PROGRESS : Assigned Doctor starts consultation
  CHECKED_IN --> CANCELLED : Receptionist / Admin only
  CHECKED_IN --> NO_SHOW : Receptionist / Doctor / Admin
  IN_PROGRESS --> COMPLETED : Assigned Doctor completes consultation
  COMPLETED --> [*]
  CANCELLED --> [*]
  NO_SHOW --> [*]
```

## 6. Patient portal (Phase C2)

- React Router mounts the patient portal only for a PATIENT session. Staff keep their C1 account views. Express enforces access on every request.
- Each patient session owns an in-memory TanStack Query cache keyed by the patient component's user ID. Signing out or switching users unmounts and clears it. The shared API client sends credentials and the current CSRF header for POST and PATCH, with one shared refresh on 401. Permission errors and ambiguous network failures do not trigger write retries.
- The dashboard reads all pages of `/patients/me/appointments` in scheduled order. Upcoming includes unexpired bookings and ongoing or checked-in visits. History includes terminal states and elapsed bookings. The overview shows up to three visits. Refresh reads current status and any assigned token. The dedicated Queue page shows live positions and estimates.
- Search uses paginated clinic and doctor endpoints. Slot selection uses clinic-local dates and displays local times. The write uses the chosen slot's `start.utc`. A conflict clears selection and refreshes availability. Appointment mutations invalidate visits and affected doctor slots. Profile saves replace the profile cache with the server response.

## 7. Staff dashboards (Phase C3)

The account route uses the server session to select the patient portal or the staff workspace. Staff query caches are scoped to user ID and role and cleared on unmount. Express checks authorization on each request. The staff schedule reuses the patient booking dialog for eligible cancellation and rescheduling. Status actions refresh the schedule and summary queries. The schedule retains manual refresh. The Live queue tab subscribes to Socket.IO.

Weekly hours replace the full schedule in one PUT. Window durations override the profile default. Doctor activation and pricing remain administrative actions. Consultation completion uses the appointment endpoint only. Clinical records use the separate Phase D service.

## Phase D clinical read and write path

```mermaid
flowchart LR
  UI[Doctor or patient] --> API[Express auth and RBAC]
  API --> PG[(PostgreSQL via Prisma)]
  PG -->|Appointment and verified scope| Gate{Authorized?}
  Gate -->|No| Deny[Reject]
  Gate -->|Yes| Service[Clinical service]
  Service -->|Scoped read or versioned update| Mongo[(MongoDB via Mongoose)]
  Mongo -->|Stored revisions| Audit[Reconcile audit events]
  Audit -->|Upsert missing changes| Mongo
  Service --> View[Role-specific response]
```

A clinical request reads PostgreSQL and writes only to MongoDB. Consultation completion remains an independent PostgreSQL transition. A failed save never marks a visit complete. An assigned doctor can return to a completed visit in History. No distributed transaction is assumed.

MongoDB uses unique appointment indexes, conditional version updates and a request UUID per change. A write commits the latest version and its historical predecessor in one document. If the audit write fails, a later authorized read or replay repairs missing events from the snapshots. The UI offers a reload after ambiguous failures. There is no background reconciliation worker.

## Phase E live queues

### Real-time queue architecture

```mermaid
flowchart LR
  Browser -->|HTTP read or CSRF-protected write| API[Express]
  API -->|Authorize and commit| PG[(PostgreSQL)]
  API -->|Versioned snapshots| Cache[(Local Redis)]
  API -->|After commit| Events[Socket.IO]
  Events -->|Scoped invalidation| Browser
  Browser -->|Separate clinical API| Records[Clinical service]
  Records --> Mongo[(MongoDB)]
```

### Socket.IO event workflow

```mermaid
sequenceDiagram
  participant B as Queue view
  participant S as Socket.IO
  participant A as Express
  participant P as PostgreSQL
  B->>S: Origin, access cookie and CSRF
  S->>P: Check user and active refresh family
  B->>S: queue:subscribe
  S->>P: Resolve authorized scope
  S-->>B: Subscription acknowledged
  B->>A: GET /api/queues
  A->>P: Commit authorized change
  A->>S: Doctor, clinic and affected patient IDs
  S-->>B: queue:updated with sequence only
  B->>A: Fetch current authorized snapshot
  Note over B,S: Reconnect joins again and fetches fresh state
```

### Redis cache synchronization

```mermaid
flowchart TD
  Read --> Scope[Verify scope and doctor version in PostgreSQL]
  Scope --> Key[Clinic, doctor, day, timezone and version]
  Key --> Hit{Redis hit?}
  Hit -->|Yes| Project[Apply role projection and recalculate ETA]
  Hit -->|Miss or unavailable| DB[Load visits and recent durations from PostgreSQL]
  DB -->|Best effort TTL 120 seconds| Cache[(Redis)]
  DB --> Project
  Commit[Appointment commit] --> Increment[New version makes prior keys obsolete]
  Increment --> Read
```

### Queue lifecycle

```mermaid
stateDiagram-v2
  Scheduled --> Waiting: Check in and allocate token
  Waiting --> Called: Call first eligible token
  Called --> InProgress: Start
  Waiting --> InProgress: Schedule start for head only
  InProgress --> Completed: Complete
  Scheduled --> Cancelled
  Scheduled --> NoShow
  Waiting --> Cancelled
  Waiting --> NoShow
  Called --> Cancelled
  Called --> NoShow
```

A queue belongs to one doctor and the appointment's scheduled clinic-local day. The stored day survives later timezone changes. Each check-in takes the doctor row lock and allocates one above the largest issued token for that day. Lowest eligible token wins even if appointment times differ. Cancelled and no-show tokens stay reserved. A call sets calledAt while status remains CHECKED_IN. Starting from the schedule can combine call and start for the first eligible token. PostgreSQL permits only one called or in-progress visit per doctor/day. An active visit never silently transfers to the next day. Calendar bounds use consecutive local midnights, including daylight-saving changes.

The estimate uses the rounded mean of 3–10 reliable completed durations among the doctor's ten most recent completions (1–180 minutes). Otherwise it uses the configured consultation duration. Waiting patients ahead contribute one duration each. A called patient contributes a full duration. For a started consultation, subtract elapsed time with a one-minute floor and flag overruns. The displayed estimate is not a guarantee. Actual mean wait uses today's check-in to start intervals, excluding negative or missing samples.

This prototype runs one API process. Redis caches operational data and does not distribute events between processes. A crash after commit can miss an event. Reconnect, focus or manual refresh reads authoritative state. Only disconnected visible queue views use a 30-second fallback interval.

## Phase F reporting

The staff portal loads Recharts on demand. TanStack Query separates applied filters from edits. Express resolves authorized clinics and doctors in PostgreSQL before consulting Redis. A 60-second cache key hashes role, user, filters, clinic updates and local dates, doctor activation and queue versions. Appointment transactions advance versions so a late fill under an old key cannot replace new results. Redis outages fall back to SQL.

Parameterized GROUPING SETS compute the overall, clinic, provider, local period and hourly results together. Clinic-local midnight and the next midnight convert separately to UTC for indexed scheduledAt ranges. Existing doctor and time indexes suffice for this prototype. A separate current-day query keeps historical ranges independent. Queries can observe adjacent commits. Export reuses the same report service. MongoDB holds administrative events separately from operational metrics.

## Local container boundaries

```mermaid
flowchart LR
  Browser -->|127.0.0.1 port 8080| Edge[nginx and Vite assets]
  Edge -->|REST and Socket.IO upgrade| API[Node 24 Express]
  Job[One-shot migration and grants] --> SQL[(PostgreSQL 16)]
  API -->|runtime role| SQL
  API -->|clinical documents| Mongo[(MongoDB 8)]
  API --> Cache[(Redis 7.2)]
  SQL -->|outbox rows| Worker[In-process dispatcher]
  Worker -->|deduplicate by event ID| Mongo
```

Only nginx publishes a loopback port in the persistent stack. A private app network connects nginx to Express. A separate internal network connects databases, API and migration job. PostgreSQL, MongoDB and Redis each have a named volume. The migration container runs before Express, then exits. SIGTERM drains the API, sockets and worker. nginx handles SIGQUIT. The QA override adds a temporary PostgreSQL fixture port on loopback only.
