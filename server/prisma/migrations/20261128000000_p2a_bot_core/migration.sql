-- P2a bot core: outbox/inbox columns, identity (provisional profiles), connect codes, erasure and wrong-number state.
-- CreateEnum
CREATE TYPE "ProfileStatus" AS ENUM ('PROVISIONAL', 'CONFIRMED', 'MERGED');

-- AlterEnum
ALTER TYPE "DataRequestStatus" ADD VALUE 'CANCELLED';

-- AlterEnum
ALTER TYPE "FlagKind" ADD VALUE 'no_response';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "MsgClass" ADD VALUE 'safety';
ALTER TYPE "MsgClass" ADD VALUE 'reply';

-- DropIndex
DROP INDEX "Profile_contactId_idx";

-- DropIndex
DROP INDEX "Visit_joinCode_key";

-- AlterTable
ALTER TABLE "ClinicPatient" ADD COLUMN     "consentFlaggedAt" TIMESTAMP(3),
ADD COLUMN     "numberLockedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "awaiting" TEXT,
ADD COLUMN     "awaitingAt" TIMESTAMP(3),
ADD COLUMN     "langDrift" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "langOffered" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "phoneEnc" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "attachment" TEXT,
ADD COLUMN     "paramsEnc" TEXT;

-- AlterTable
ALTER TABLE "Profile" ADD COLUMN     "mergedIntoId" TEXT,
ADD COLUMN     "provisionalClinicId" TEXT,
ADD COLUMN     "status" "ProfileStatus" NOT NULL DEFAULT 'CONFIRMED';

-- AlterTable
ALTER TABLE "Visit" DROP COLUMN "joinCode",
DROP COLUMN "joinCodeExpiresAt",
DROP COLUMN "joinCodeUsedAt";

-- CreateTable
CREATE TABLE "ConnectCode" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "clinicPatientId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConnectCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ConnectCode_code_key" ON "ConnectCode"("code");

-- CreateIndex
CREATE INDEX "ConnectCode_clinicPatientId_idx" ON "ConnectCode"("clinicPatientId");

-- CreateIndex
CREATE INDEX "Profile_contactId_status_idx" ON "Profile"("contactId", "status");

-- AddForeignKey
ALTER TABLE "Profile" ADD CONSTRAINT "Profile_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectCode" ADD CONSTRAINT "ConnectCode_clinicPatientId_fkey" FOREIGN KEY ("clinicPatientId") REFERENCES "ClinicPatient"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- ─────────────────────────────────────────────────────────────────────────────
-- Hand-written (keep when regenerating).
-- ─────────────────────────────────────────────────────────────────────────────

-- Who is who (PRODUCT_PLAN decision 3). A phone holds at most 3 CONFIRMED people. A clinic that adds a patient creates a
-- PROVISIONAL profile, which does not use one of those places; a clinic can hold at most 3 provisional people per phone.
-- MERGED rows (provisional profiles the phone holder said were an existing person) count toward nothing.
-- The row lock on the contact makes concurrent inserts and promotions safe.
CREATE OR REPLACE FUNCTION rem_limit_profiles_per_contact() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."status" IS NOT DISTINCT FROM OLD."status" AND NEW."contactId" = OLD."contactId" THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM "Contact" WHERE "id" = NEW."contactId" FOR UPDATE;
  IF NEW."status" = 'CONFIRMED' AND
     (SELECT count(*) FROM "Profile" WHERE "contactId" = NEW."contactId" AND "status" = 'CONFIRMED' AND "id" <> NEW."id") >= 3 THEN
    RAISE EXCEPTION 'a phone can hold at most 3 profiles' USING ERRCODE = '23514';
  END IF;
  IF NEW."status" = 'PROVISIONAL' AND
     (SELECT count(*) FROM "Profile" WHERE "contactId" = NEW."contactId" AND "status" = 'PROVISIONAL'
        AND "provisionalClinicId" IS NOT DISTINCT FROM NEW."provisionalClinicId" AND "id" <> NEW."id") >= 3 THEN
    RAISE EXCEPTION 'a clinic can hold at most 3 profiles per phone' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Profile_limit_on_update" BEFORE UPDATE OF "status", "contactId" ON "Profile"
  FOR EACH ROW EXECUTE FUNCTION rem_limit_profiles_per_contact();
