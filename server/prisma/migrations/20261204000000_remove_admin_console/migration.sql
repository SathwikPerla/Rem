-- The super admin console is removed: doctors sign up themselves and run their own clinic. Its tables and "by admin" columns go.
DROP TABLE IF EXISTS "ClinicVerification";
DROP TABLE IF EXISTS "OpsAction";
DROP TABLE IF EXISTS "SystemHeartbeat";
DROP TABLE IF EXISTS "AdminUser";
DROP TYPE IF EXISTS "VerificationOutcome";
DROP TYPE IF EXISTS "OpsActionKind";
DROP TYPE IF EXISTS "AdminRole";
ALTER TABLE "Invite" DROP COLUMN IF EXISTS "invitedByAdminId";
ALTER TABLE "DataRequest" DROP COLUMN IF EXISTS "handledByAdminId";
