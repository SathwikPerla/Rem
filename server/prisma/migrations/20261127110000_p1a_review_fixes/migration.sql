-- AlterEnum
ALTER TYPE "DoseStatus" ADD VALUE 'undelivered';

-- AlterTable
ALTER TABLE "ClinicPatient" ADD COLUMN     "optInByUserId" TEXT;

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "unknownNoticeAt" TIMESTAMP(3),
ADD COLUMN     "unreachableSince" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Flag" ALTER COLUMN "textEnc" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "recipientPhoneEnc" TEXT,
ADD COLUMN     "userId" TEXT,
ALTER COLUMN "contactId" DROP NOT NULL,
ALTER COLUMN "bodyEnc" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Profile" ALTER COLUMN "nameEnc" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Visit" ADD COLUMN     "remindersStoppedAt" TIMESTAMP(3),
ALTER COLUMN "transcriptEnc" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────────────────────
-- Hand-written (keep when regenerating).
-- ─────────────────────────────────────────────────────────────────────────────

-- A message goes to exactly one kind of recipient: a Contact, a User, or a bare phone number.
ALTER TABLE "Message"
  ADD CONSTRAINT "Message_exactly_one_recipient"
  CHECK (num_nonnulls("contactId", "userId", "recipientPhoneEnc") = 1);

-- Retention and erasure (PRODUCT_PLAN section 9 retention table, 5.5 "Delete my data").
-- UPDATE stays blocked for good. DELETE is blocked too, except inside a transaction that sets rem.retention = 'on'
-- (SET LOCAL, see server/retention.ts). Only the retention and erasure jobs do that; request handlers never do, and every use is
-- audited. This is a guard against mistakes and stray ORM code, not against a hostile database role: separating the role is V1.
CREATE OR REPLACE FUNCTION rem_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('rem.retention', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;
