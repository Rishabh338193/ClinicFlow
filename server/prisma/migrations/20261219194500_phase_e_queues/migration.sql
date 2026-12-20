BEGIN;
ALTER TABLE "Doctor" ADD COLUMN "queueVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Appointment" ADD COLUMN "queueDay" TEXT, ADD COLUMN "calledAt" TIMESTAMP(3), ADD COLUMN "callKey" TEXT;

-- Preserve existing tokens. Refuse inconsistent historical data rather than renumbering it.
UPDATE "Appointment" AS a
SET "queueDay" = to_char((a."scheduledAt" AT TIME ZONE 'UTC') AT TIME ZONE c.timezone, 'YYYY-MM-DD')
FROM "Clinic" AS c WHERE a."clinicId"=c.id AND a."tokenNumber" IS NOT NULL;
ALTER TABLE "Appointment" ADD CONSTRAINT "queue_token_day"
 CHECK (("tokenNumber" IS NULL AND "queueDay" IS NULL) OR ("tokenNumber" IS NOT NULL AND "tokenNumber">0 AND "queueDay" IS NOT NULL));
CREATE UNIQUE INDEX "Appointment_doctorId_queueDay_tokenNumber_key" ON "Appointment"("doctorId","queueDay","tokenNumber");
CREATE UNIQUE INDEX "Appointment_callKey_key" ON "Appointment"("callKey");
CREATE UNIQUE INDEX "Appointment_one_current" ON "Appointment"("doctorId","queueDay")
 WHERE "status"='IN_PROGRESS' OR ("status"='CHECKED_IN' AND "calledAt" IS NOT NULL);
COMMIT;
