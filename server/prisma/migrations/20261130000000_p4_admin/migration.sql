-- P4 super admin console: verification records, on-call action log, worker heartbeat.
CREATE TYPE "VerificationOutcome" AS ENUM ('VERIFIED', 'REJECTED');
CREATE TYPE "OpsActionKind" AS ENUM ('called_reached', 'called_no_answer', 'left_message', 'other');

CREATE TABLE "ClinicVerification" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "doctorName" TEXT NOT NULL,
    "registrationNumber" TEXT NOT NULL,
    "council" TEXT NOT NULL,
    "outcome" "VerificationOutcome" NOT NULL,
    "checkedByAdminId" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "ClinicVerification_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ClinicVerification_clinicId_checkedAt_idx" ON "ClinicVerification"("clinicId", "checkedAt");

CREATE TABLE "OpsAction" (
    "id" TEXT NOT NULL,
    "flagId" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "kind" "OpsActionKind" NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpsAction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OpsAction_flagId_at_idx" ON "OpsAction"("flagId", "at");

CREATE TABLE "SystemHeartbeat" (
    "name" TEXT NOT NULL,
    "beatAt" TIMESTAMP(3) NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SystemHeartbeat_pkey" PRIMARY KEY ("name")
);
