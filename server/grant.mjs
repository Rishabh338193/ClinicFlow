// Local Compose only. Exclude Prisma migration metadata from application grants.
import pg from "pg";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON
 "User","RefreshToken","Doctor","Appointment","Clinic","ClinicMembership",
 "PatientProfile","DoctorAvailability" TO cf_app`);
  await db.query('GRANT SELECT,INSERT,UPDATE ON "AuditOutbox" TO cf_app');
} finally {
  await db.end();
}
