# ClinicFlow Learning Guide

## Phase A — Backend Foundation & Authentication (Hinglish Notes)

1. **Request-Response Lifecycle:** Express mein request middlewares ki ek chain se guzarti hai (`helmet` -> `cors` -> `requestLogger` -> `csrfProtection` -> `rateLimiter` -> `validate` -> `authenticate` -> `authorize` -> `controller` -> `service` -> `errorHandler`).
2. **Controller vs Service:** Controller HTTP layer (request params/cookies/status codes) handle karta hai, jabki service pure business logic aur database transactions rakhta hai.
3. **Password Hashing vs Encryption:** Encryption reversible hoti hai; password hashing (`bcryptjs`) one-way hoti hai.
4. **JWT Access vs Refresh Tokens:** Access token (`15m`) short-lived API access deta hai; refresh token (`7d`) DB mein hashed store hoke rotation aur reuse-detection ke saath session renew karta hai.
5. **Authentication vs Authorization:** Authentication (`401`) identity verify karta hai; Authorization (`403`) role/permissions check karta hai.
6. **HTTP-only Cookies & CSRF:** `HttpOnly` JS se access rokta hai, aur `cf_csrf_token` + `X-CSRF-Token` double-submit check + `Origin` validation cross-site request forgery rokte hain.

---

## Phase B — Database, Appointments & Double-Booking Prevention (Hinglish Notes)

1. **Primary and Foreign Keys:** Primary Key (`id` UUID) har row ko uniquely identify karti hai. Foreign Key (`clinicId`, `doctorId`, `patientId`) ek table ko dusre table ke primary key se link karke referential integrity ensure karti hai (invalid ID insert nahi ho sakti).
2. **Database Relationships:**
   - **One-to-One:** `User` <-> `PatientProfile` aur `User` <-> `Doctor` (`@unique` foreign key).
   - **One-to-Many:** `Clinic` -> `Doctor`, `Doctor` -> `DoctorAvailability`, `Doctor` -> `Appointment`.
   - **Many-to-Many (via Join Table):** `User` <-> `Clinic` via `ClinicMembership` (kyunki ek staff member kisi clinic mein specific role ke saath assign hota hai).
3. **Database Normalization:** User login data (`User`), clinic info (`Clinic`), doctor metadata (`Doctor`), aur weekly schedule (`DoctorAvailability`) ko alag tables mein rakhne se data duplication khatam hota hai aur update anomalies nahi aate.
4. **Indexes:** Indexes (`@@index([doctorId, scheduledAt])`, `@@index([clinicId, scheduledAt])`) book ki index ki tarah kaam karte hain — PostgreSQL ko puri table scan kiye bina turant matching slots aur clinic appointments mil jate hain.
5. **Transactions and Atomicity:** `prisma.$transaction` ensure karta hai ki multiple DB operations (jaise User + Doctor + ClinicMembership creation, ya check-in token assignment) "All-or-Nothing" hon — beech mein fail ho toh pura rollback ho jata hai.
6. **Race Conditions:** Jab do patients ek hi microsecond par `10:00` slot book karne ke liye request bhejte hain, dono ka app-level `SELECT` check dekh sakta hai ki slot khali hai, aur dono `INSERT` karne ki koshish karenge — isi bug ko race condition kehte hain.
7. **Double-Booking Prevention:** Sirf frontend validation ya app-level `SELECT` kaafi nahi hota. Humne PostgreSQL ke kernel level par `btree_gist` exclusion constraint (`EXCLUDE USING gist ("doctorId" WITH =, tsrange("scheduledAt", "endsAt", '[)') WITH &&) WHERE ("status" NOT IN ('CANCELLED', 'NO_SHOW'))`) lagaya hai. Isse identical aur overlapping (`10:05–10:20` vs `10:00–10:15`) dono bookings atomically block hokar `409 Conflict` deti hain, aur cancel hone par slot wapas free ho jata hai.
8. **Clinic-Level Tenant Isolation:** Har staff request par backend `getAuthorizedClinicIds(req.user)` aur `assertClinicAccess` se verify karta hai ki `CLINIC_ADMIN` ya `RECEPTIONIST` kisi dusre clinic ka doctor, patient, ya appointment access na kar sake (`403 CROSS_CLINIC_ACCESS_DENIED`).
9. **Appointment Status Transitions:** Ek strict state machine (`BOOKED -> CHECKED_IN -> IN_PROGRESS -> COMPLETED`, aur eligible states se `CANCELLED` / `NO_SHOW`) backend par enforce hoti hai taaki koi appointment check-in ke bina start na ho ya `COMPLETED` ke baad cancel na ho sake.

## Phase D — Clinical records

1. **SQL vs NoSQL** — PostgreSQL relationships aur constraints sambhalta hai. MongoDB ek consultation ke nested symptoms, medicines aur revisions ko document mein rakh sakta hai.
2. **ORM vs ODM** — Prisma ORM tables ko JavaScript objects se map karta hai. Mongoose ODM documents ko schemas se validate karta hai.
3. **Collections aur documents** — Collection related records ka group hai. Ek prescription document mein multiple medicine entries hoti hain.
4. **Flexible schema** — Optional fields badal sakte hain. Required fields, allowed actions aur size limits phir bhi enforce hote hain.
5. **Consistency** — Appointment UUID dono databases ko link karti hai. Server pehle PostgreSQL permissions check karta hai. Version checks stale saves rokte hain aur same operation ID se retry duplicate changes se bachata hai.

**Exercise** — Synthetic note finalize karo, revision draft banao aur patient view refresh karo. Purana published summary dikhna chahiye. Revision finalize karne ke baad updated summary verify karo.

## Phase E — Real-time queue

1. PostgreSQL permanent state rakhta hai. Redis se repeat reads fast hoti hain.
2. HTTP par action submit hota hai. WebSocket par server update ka signal bhejta hai.
3. Socket.IO rooms authorized users ko group karte hain. Event milne par app fresh data leti hai.
4. Cache invalidation mein naya version purani key ko obsolete bana deta hai.
5. Race condition tab hoti hai jab do requests ek hi token choose karein. Doctor row lock aur unique index duplicate rok dete hain.
6. ETA mein aage ke patients, recent duration aur current visit ka elapsed time use hota hai. Yeh estimate hai.
7. Reconnection par rooms dobara authorize hote hain aur latest snapshot load hota hai.

## Phase F — reports

- Aggregation mein PostgreSQL rows se count, average aur median nikalta hai.
- GROUP BY visits ko doctor ya week ke hisaab se baantta hai. GROUPING SETS ek query mein alag summaries deta hai.
- Index se doctor aur date ki matching rows jaldi mil sakti hain. Har extra index ki write cost hoti hai.
- Redis same scope ka result 60 seconds tak reuse karta hai. Appointment badalte hi version badalta hai aur purani key use nahi hoti.
- Line chart se trend, donut se status share aur bars se workload compare karo. Missing wait ko zero mat samjho.
- Cancellation KPI ke liye cancelled visits ko total visits se divide karke 100 se multiply karo. Zero visits par rate undefined hai.

Exercise — Ek isolated synthetic clinic ke liye same date aur doctor select karo. Ek booked visit cancel karke report refresh karo. Total same rahega, cancelled count ek badhega. CSV summary se rate verify karo.

## Phase G — security

- Authentication identity verify karta hai. Authorization decide karta hai ki us identity ko kaunsa action allowed hai.
- OWASP Top 10 common web risks ko prioritize karta hai. ASVS se controls ke verification points milte hain.
- IDOR mein resource ID se kisi aur ka record mil sakta hai. Tenant isolation har request par clinic aur ownership check karti hai.
- CSRF mein browser ka existing session misuse hota hai. XSS mein untrusted content browser mein code ban kar run hota hai.
- SQL injection query structure badalti hai. NoSQL injection unwanted operators introduce kar sakti hai. Bound parameters aur strict schemas use karo.
- Defense in depth mein validation, active session, role, ownership aur database constraints alag layers par protect karte hain.
- Transactional outbox mein business edit aur event ek SQL transaction mein save hote hain. Worker retry karta hai aur unique event ID duplicate rokta hai.

Exercise — Disposable test suite mein audit recovery test dekho. Mongo unavailable ho toh pending row, recovery ke baad deliveredAt aur second delivery ke baad exactly one event verify karo.
