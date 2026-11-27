-- P1b trust layer: invite revocation and masked display, and Today's list for the front desk.

-- AlterTable
ALTER TABLE "ClinicPatient" ADD COLUMN     "todayOn" DATE;

-- AlterTable
ALTER TABLE "Invite" ADD COLUMN     "phoneEnc" TEXT,
ADD COLUMN     "revokedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "ClinicPatient_clinicId_todayOn_idx" ON "ClinicPatient"("clinicId", "todayOn");
