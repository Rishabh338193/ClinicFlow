BEGIN;
CREATE TABLE "AuditOutbox" (
 "id" TEXT PRIMARY KEY,
 "actorId" TEXT NOT NULL,
 "clinicId" TEXT NOT NULL,
 "action" TEXT NOT NULL,
 "resourceType" TEXT NOT NULL,
 "resourceId" TEXT NOT NULL,
 "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "attempts" INTEGER NOT NULL DEFAULT 0,
 "nextAttempt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "deliveredAt" TIMESTAMP(3)
);
CREATE INDEX "AuditOutbox_deliveredAt_nextAttempt_idx" ON "AuditOutbox"("deliveredAt","nextAttempt");
COMMIT;
