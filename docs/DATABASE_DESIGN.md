# ClinicFlow Database Design

## 1. Entity-Relationship Diagram (Phase B)

```mermaid
erDiagram
  User ||--o| PatientProfile : "has optional profile"
  User ||--o| Doctor : "has optional profile"
  User ||--o{ ClinicMembership : "assigned to clinics"
  User ||--o{ Appointment : "books as patient"
  User ||--o{ RefreshToken : "owns sessions"
  Clinic ||--o{ ClinicMembership : "employs staff"
  Clinic ||--o{ Doctor : "hosts doctors"
  Clinic ||--o{ Appointment : "scopes appointments"
  Doctor ||--o{ DoctorAvailability : "defines weekly hours"
  Doctor ||--o{ Appointment : "attends"

  User {
    uuid id PK
    string name
    string email UK
    string passwordHash
    string phone
    Role role
    boolean isActive
    datetime createdAt
    datetime updatedAt
  }

  PatientProfile {
    uuid id PK
    uuid userId FK,UK
    datetime dateOfBirth
    string gender
    string bloodGroup
    string allergies
    string emergencyContactName
    string emergencyContactPhone
    string address
  }

  RefreshToken {
    uuid id PK
    string tokenHash UK
    uuid userId FK
    string familyId
    datetime expiresAt
    datetime revokedAt
    string replacedByTokenHash
  }

  Clinic {
    uuid id PK
    string name
    string address
    string phone
    string email
    string timezone
    boolean isActive
  }

  ClinicMembership {
    uuid id PK
    uuid userId FK
    uuid clinicId FK
    Role role
    boolean isActive
  }

  Doctor {
    uuid id PK
    uuid userId FK,UK
    uuid clinicId FK
    string specialization
    decimal consultationFee
    int consultationDurationMinutes
    string bio
    boolean isAvailable
    boolean isActive
  }

  DoctorAvailability {
    uuid id PK
    uuid doctorId FK
    int dayOfWeek
    string startTime
    string endTime
    int slotDurationMinutes
    boolean isActive
  }

  Appointment {
    uuid id PK
    uuid patientId FK
    uuid doctorId FK
    uuid clinicId FK
    datetime scheduledAt
    datetime endsAt
    AppointmentStatus status
    int tokenNumber
    string reason
    string notes
    datetime checkedInAt
    datetime startedAt
    datetime completedAt
    datetime cancelledAt
    string cancellationReason
  }
```

## 2. Double-Booking Prevention Design (`btree_gist` Exclusion Constraint)

PostgreSQL enforces concurrency-safe overlap prevention at the database kernel level:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Appointment"
ADD CONSTRAINT "Appointment_valid_time_range"
CHECK ("endsAt" > "scheduledAt");

ALTER TABLE "Appointment"
ADD CONSTRAINT "Appointment_no_overlapping_active_slots"
EXCLUDE USING gist (
  "doctorId" WITH =,
  tsrange("scheduledAt", "endsAt", '[)') WITH &&
)
WHERE ("status" NOT IN ('CANCELLED', 'NO_SHOW'));
```

### Strategy & Limitations
- **Why this strategy:** Unlike application-level `SELECT` before `INSERT` (which fails under concurrent race conditions) or fixed-slot unique indexes (which miss partial overlaps like `10:05–10:20` overlapping `10:00–10:15`), `EXCLUDE USING gist` with half-open `tsrange(..., '[)')` prevents both identical and partially overlapping slots atomically while allowing back-to-back slots (`10:00–10:15` followed by `10:15–10:30`).
- **Partial index advantage:** Excluding `'CANCELLED'` and `'NO_SHOW'` keeps audit history intact while immediately freeing cancelled slots for new bookings.
- **Limitations:** Requires the PostgreSQL `btree_gist` extension (supported on Neon and standard PostgreSQL, not portable to MySQL/SQLite without redesign) and enforces conflicts per `doctorId` rather than across multiple clinics for the same physical patient.

## 3. Timezone Handling

- All `DateTime` columns are stored in **UTC** (`TIMESTAMP(3)`).
- Each `Clinic` stores an IANA `timezone` (default `"Asia/Kolkata"`).
- `DoctorAvailability` schedules (`dayOfWeek`, `startTime`, `endTime`) are interpreted in the clinic's local timezone and converted to UTC via `src/utils/timezone.js` for slot generation and booking validation.

## 4. Migrations History

1. `20261217221809_init`: Initialized `Role`, `AppointmentStatus`, `User`, `Clinic`, `Doctor`, and `Appointment`.
2. `20261217223232_add_refresh_tokens`: Added `RefreshToken` table.
3. `20261217224028_add_booked_status`: Added `BOOKED` to `AppointmentStatus`.
4. `20261217224111_phase_b_clinic_doctor_appointment`: Added `PatientProfile`, `ClinicMembership`, `DoctorAvailability`, extended `Clinic`/`Doctor`/`Appointment`, indexes, and `Appointment_no_overlapping_active_slots` GiST exclusion constraint.

## Phase D clinical collections

The PostgreSQL appointment UUID is the stable link. MongoDB has no foreign key to PostgreSQL. Clinical documents also store the trusted clinic, patient and doctor UUIDs to match the complete appointment scope. Names, addresses and contact fields stay in PostgreSQL.

| Collection | Document and indexes |
| --- | --- |
| consultationnotes | Unique appointmentId, current note snapshot and ordered prior snapshots |
| prescriptions | Unique appointmentId and unique consultationId referencing the note ObjectId, versioned medicine list |
| auditlogs | Actor, clinic, resource type and ID, action, timestamp and version. Partial unique resource/version index for changes and clinic/time index for review |

Both clinical collections index clinic, doctor and update time, plus patient and current status. Each immutable prior snapshot retains its version, action, actor, operation ID and time. The prototype limits each document to 100 versions to bound embedded history. Archive planning is required before raising that limit. MongoDB timestamps track creation and latest change.
