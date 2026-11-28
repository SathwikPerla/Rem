
-- CreateEnum
CREATE TYPE "GroupKind" AS ENUM ('medicine', 'routine', 'followup');

-- CreateEnum
CREATE TYPE "PlanActionKind" AS ENUM ('doctor_stopped', 'reminders_only', 'paused', 'deceased');

-- AlterEnum
ALTER TYPE "DoseStatus" ADD VALUE 'closed';

-- AlterEnum
ALTER TYPE "FlagKind" ADD VALUE 'pause_due';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "GroupStatus" ADD VALUE 'undelivered';
ALTER TYPE "GroupStatus" ADD VALUE 'closed';

-- DropIndex
DROP INDEX "ReminderGroup_clinicPatientId_scheduledAt_key";

-- AlterTable
ALTER TABLE "ClinicPatient" ADD COLUMN     "partnerPrevContactId" TEXT,
ADD COLUMN     "partnerPrevLanguage" "Lang";

-- AlterTable
ALTER TABLE "DoseEvent" DROP COLUMN "nextAt",
DROP COLUMN "partnerNextAt",
ADD COLUMN     "holdActionId" TEXT;

-- AlterTable
ALTER TABLE "Flag" ADD COLUMN     "incidentKey" TEXT;

-- AlterTable
ALTER TABLE "ReminderGroup" ADD COLUMN     "firstSentAt" TIMESTAMP(3),
ADD COLUMN     "kind" "GroupKind" NOT NULL DEFAULT 'medicine',
ADD COLUMN     "snoozeUntil" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ItemSupersede" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "oldVisitId" TEXT NOT NULL,
    "oldItemId" TEXT NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ItemSupersede_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanAction" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "clinicPatientId" TEXT NOT NULL,
    "kind" "PlanActionKind" NOT NULL,
    "targets" JSONB NOT NULL,
    "wholePlan" BOOLEAN NOT NULL DEFAULT false,
    "pauseUntil" TIMESTAMP(3),
    "reasonEnc" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "promptedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "resolution" TEXT,

    CONSTRAINT "PlanAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpsEscalation" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "flagId" TEXT NOT NULL,
    "afterHours" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "OpsEscalation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ItemSupersede_clinicId_idx" ON "ItemSupersede"("clinicId");

-- CreateIndex
CREATE INDEX "ItemSupersede_oldVisitId_idx" ON "ItemSupersede"("oldVisitId");

-- CreateIndex
CREATE UNIQUE INDEX "ItemSupersede_visitId_itemId_oldVisitId_oldItemId_key" ON "ItemSupersede"("visitId", "itemId", "oldVisitId", "oldItemId");

-- CreateIndex
CREATE INDEX "PlanAction_clinicPatientId_idx" ON "PlanAction"("clinicPatientId");

-- CreateIndex
CREATE INDEX "PlanAction_kind_pauseUntil_promptedAt_idx" ON "PlanAction"("kind", "pauseUntil", "promptedAt");

-- CreateIndex
CREATE UNIQUE INDEX "OpsEscalation_flagId_key" ON "OpsEscalation"("flagId");

-- CreateIndex
CREATE INDEX "OpsEscalation_clinicId_resolvedAt_idx" ON "OpsEscalation"("clinicId", "resolvedAt");

-- CreateIndex
CREATE INDEX "Flag_clinicId_incidentKey_idx" ON "Flag"("clinicId", "incidentKey");

-- CreateIndex
CREATE UNIQUE INDEX "ReminderGroup_clinicPatientId_scheduledAt_kind_key" ON "ReminderGroup"("clinicPatientId", "scheduledAt", "kind");

-- AddForeignKey
ALTER TABLE "ItemSupersede" ADD CONSTRAINT "ItemSupersede_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemSupersede" ADD CONSTRAINT "ItemSupersede_oldVisitId_fkey" FOREIGN KEY ("oldVisitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanAction" ADD CONSTRAINT "PlanAction_clinicPatientId_fkey" FOREIGN KEY ("clinicPatientId") REFERENCES "ClinicPatient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

