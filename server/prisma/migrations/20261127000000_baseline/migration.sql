-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Lang" AS ENUM ('en', 'hi', 'te', 'ta', 'kn');

-- CreateEnum
CREATE TYPE "ClinicStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'OFFBOARDING', 'CLOSED');

-- CreateEnum
CREATE TYPE "ClinicRole" AS ENUM ('OWNER', 'FRONT_DESK');

-- CreateEnum
CREATE TYPE "MemberStatus" AS ENUM ('INVITED', 'ACTIVE', 'REMOVED');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('SUPER_ADMIN', 'OPS', 'SUPPORT');

-- CreateEnum
CREATE TYPE "SessionKind" AS ENUM ('WEB', 'MOBILE');

-- CreateEnum
CREATE TYPE "ConsentState" AS ENUM ('pending', 'given', 'declined', 'withdrawn');

-- CreateEnum
CREATE TYPE "ConsentPurpose" AS ENUM ('MESSAGING', 'SHARING', 'PARTNER_ROLE');

-- CreateEnum
CREATE TYPE "ConsentAction" AS ENUM ('GIVEN', 'DECLINED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ConsentChannel" AS ENUM ('WHATSAPP_BUTTON', 'WHATSAPP_TEXT', 'QR_JOIN', 'DOCTOR_TICK');

-- CreateEnum
CREATE TYPE "GrantScope" AS ENUM ('OWN', 'FULL');

-- CreateEnum
CREATE TYPE "GrantSource" AS ENUM ('CONSENT_BUTTON', 'SHARE_COMMAND', 'MENU', 'QR_JOIN');

-- CreateEnum
CREATE TYPE "OptInMethod" AS ENUM ('QR_JOIN', 'DOCTOR_TICK');

-- CreateEnum
CREATE TYPE "PartnerStatus" AS ENUM ('none', 'awaiting_patient', 'awaiting_partner', 'active', 'stopped');

-- CreateEnum
CREATE TYPE "VisitStatus" AS ENUM ('pending_send', 'active', 'stopped', 'superseded', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "DoseStatus" AS ENUM ('pending', 'taken', 'taken_late', 'skipped', 'missed', 'paused', 'superseded', 'cancelled');

-- CreateEnum
CREATE TYPE "GroupStatus" AS ENUM ('pending', 'taken', 'partial', 'missed', 'cancelled');

-- CreateEnum
CREATE TYPE "Side" AS ENUM ('patient', 'partner', 'doctor');

-- CreateEnum
CREATE TYPE "FlagPriority" AS ENUM ('P0', 'P1', 'P2', 'P3');

-- CreateEnum
CREATE TYPE "FlagKind" AS ENUM ('emergency', 'self_harm', 'question', 'directed', 'voice', 'missed', 'streak', 'delivery', 'wrong_number', 'declined', 'opt_out', 'data_request');

-- CreateEnum
CREATE TYPE "FlagOutcome" AS ENUM ('called_patient', 'sent_quick_reply', 'asked_to_visit', 'already_handled', 'no_action', 'other');

-- CreateEnum
CREATE TYPE "Direction" AS ENUM ('out', 'in');

-- CreateEnum
CREATE TYPE "MsgKind" AS ENUM ('template', 'text', 'interactive', 'audio', 'document');

-- CreateEnum
CREATE TYPE "MsgClass" AS ENUM ('dose_first', 'dose_repeat', 'partner_check', 'plan', 'consent', 'info', 'alert', 'otp');

-- CreateEnum
CREATE TYPE "MsgStatus" AS ENUM ('queued', 'sending', 'sent', 'delivered', 'read', 'failed', 'expired', 'skipped');

-- CreateEnum
CREATE TYPE "WebhookSource" AS ENUM ('whatsapp');

-- CreateEnum
CREATE TYPE "SenderStatus" AS ENUM ('active', 'standby', 'disabled');

-- CreateEnum
CREATE TYPE "TemplateCategory" AS ENUM ('UTILITY', 'AUTHENTICATION', 'MARKETING');

-- CreateEnum
CREATE TYPE "TemplateStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'PAUSED', 'DISABLED');

-- CreateEnum
CREATE TYPE "DevicePlatform" AS ENUM ('WEB', 'ANDROID', 'IOS');

-- CreateEnum
CREATE TYPE "UsageMetric" AS ENUM ('WA_UTILITY', 'WA_SERVICE', 'WA_AUTH', 'STT_SECONDS', 'LLM_IN_TOKENS', 'LLM_OUT_TOKENS', 'TTS_CHARS', 'ACTIVE_PATIENTS', 'VISITS');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('USER', 'ADMIN', 'SYSTEM', 'CONTACT');

-- CreateEnum
CREATE TYPE "DataRequestKind" AS ENUM ('ACCESS', 'CORRECTION', 'ERASURE', 'WITHDRAW_CONSENT', 'GRIEVANCE');

-- CreateEnum
CREATE TYPE "DataRequestStatus" AS ENUM ('RECEIVED', 'VERIFIED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'LEGAL_HOLD');

-- CreateTable
CREATE TABLE "Clinic" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "displayName" TEXT NOT NULL DEFAULT '',
    "phone" TEXT,
    "address" TEXT,
    "city" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "languages" "Lang"[] DEFAULT ARRAY['en']::"Lang"[],
    "opdHours" JSONB NOT NULL DEFAULT '{}',
    "status" "ClinicStatus" NOT NULL DEFAULT 'PENDING',
    "senderId" TEXT,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "awayFrom" TIMESTAMP(3),
    "awayUntil" TIMESTAMP(3),
    "awayDelegatePhoneEnc" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Clinic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "phoneHash" TEXT NOT NULL,
    "phoneEnc" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "registrationNo" TEXT,
    "languageProfile" TEXT NOT NULL DEFAULT 'en-IN',
    "personalDictionary" JSONB NOT NULL DEFAULT '[]',
    "afterHoursAlerts" BOOLEAN NOT NULL DEFAULT true,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "role" "ClinicRole" NOT NULL,
    "status" "MemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invite" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT,
    "role" "ClinicRole" NOT NULL,
    "phoneHash" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "invitedByUserId" TEXT,
    "invitedByAdminId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminUser" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "AdminRole" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clinicId" TEXT,
    "kind" "SessionKind" NOT NULL DEFAULT 'WEB',
    "deviceId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OtpCode" (
    "id" TEXT NOT NULL,
    "phoneHash" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OtpCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "platform" "DevicePlatform" NOT NULL DEFAULT 'WEB',
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "DeviceToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contact" (
    "id" TEXT NOT NULL,
    "phoneHash" TEXT NOT NULL,
    "phoneEnc" TEXT NOT NULL,
    "optedOutAt" TIMESTAMP(3),
    "lastInboundAt" TIMESTAMP(3),
    "erasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Profile" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "nameEnc" TEXT NOT NULL,
    "language" "Lang" NOT NULL,
    "erasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicPatient" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "messagingConsent" "ConsentState" NOT NULL DEFAULT 'pending',
    "consentRequestedAt" TIMESTAMP(3),
    "consentNudgedAt" TIMESTAMP(3),
    "optInMethod" "OptInMethod",
    "optInAt" TIMESTAMP(3),
    "canRead" BOOLEAN NOT NULL DEFAULT true,
    "quietStart" TEXT NOT NULL DEFAULT '22:00',
    "quietEnd" TEXT NOT NULL DEFAULT '07:00',
    "partnerStatus" "PartnerStatus" NOT NULL DEFAULT 'none',
    "partnerContactId" TEXT,
    "partnerNameEnc" TEXT,
    "partnerLanguage" "Lang",
    "partnerOptInAt" TIMESTAMP(3),
    "pausedUntil" TIMESTAMP(3),
    "deceasedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClinicPatient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsentText" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "language" "Lang" NOT NULL,
    "body" TEXT NOT NULL,
    "templateName" TEXT,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiredAt" TIMESTAMP(3),

    CONSTRAINT "ConsentText_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsentRecord" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "purpose" "ConsentPurpose" NOT NULL,
    "action" "ConsentAction" NOT NULL,
    "consentTextId" TEXT NOT NULL,
    "language" "Lang" NOT NULL,
    "channel" "ConsentChannel" NOT NULL,
    "contactId" TEXT,
    "waMessageId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SharingGrant" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "scope" "GrantScope" NOT NULL DEFAULT 'OWN',
    "source" "GrantSource" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "SharingGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Visit" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "clinicPatientId" TEXT NOT NULL,
    "doctorUserId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transcriptEnc" TEXT NOT NULL,
    "itemsEnc" TEXT NOT NULL,
    "readbackTextEnc" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "supersedesId" TEXT,
    "status" "VisitStatus" NOT NULL DEFAULT 'active',
    "idempotencyKey" TEXT,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoUntil" TIMESTAMP(3),
    "planSentAt" TIMESTAMP(3),
    "joinCode" TEXT,
    "joinCodeExpiresAt" TIMESTAMP(3),
    "joinCodeUsedAt" TIMESTAMP(3),

    CONSTRAINT "Visit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReminderGroup" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "clinicPatientId" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "status" "GroupStatus" NOT NULL DEFAULT 'pending',
    "remindersSent" INTEGER NOT NULL DEFAULT 0,
    "nextActionAt" TIMESTAMP(3),
    "partnerNextAt" TIMESTAMP(3),
    "confirmedBy" "Side",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReminderGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DoseEvent" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "clinicPatientId" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "groupId" TEXT,
    "itemId" TEXT NOT NULL,
    "scheduledTime" TIMESTAMP(3) NOT NULL,
    "status" "DoseStatus" NOT NULL DEFAULT 'pending',
    "confirmedBy" "Side",
    "confirmedAt" TIMESTAMP(3),
    "remindersSent" INTEGER NOT NULL DEFAULT 0,
    "nextAt" TIMESTAMP(3),
    "partnerNextAt" TIMESTAMP(3),
    "entry" JSONB NOT NULL,
    "tracked" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DoseEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Flag" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "clinicPatientId" TEXT,
    "priority" "FlagPriority" NOT NULL,
    "kind" "FlagKind" NOT NULL,
    "textEnc" TEXT NOT NULL,
    "messageId" TEXT,
    "assigneeUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedByUserId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByUserId" TEXT,
    "outcome" "FlagOutcome",
    "outcomeNoteEnc" TEXT,
    "snoozedUntil" TIMESTAMP(3),
    "escalationLevel" INTEGER NOT NULL DEFAULT 0,
    "nextEscalationAt" TIMESTAMP(3),

    CONSTRAINT "Flag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppSender" (
    "id" TEXT NOT NULL,
    "phoneNumberId" TEXT NOT NULL,
    "wabaId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "tokenSecretRef" TEXT NOT NULL,
    "qualityRating" TEXT,
    "messagingTier" TEXT,
    "isShared" BOOLEAN NOT NULL DEFAULT true,
    "status" "SenderStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppSender_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessageTemplate" (
    "id" TEXT NOT NULL,
    "wabaId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "language" "Lang" NOT NULL,
    "category" "TemplateCategory" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "body" TEXT NOT NULL,
    "params" JSONB NOT NULL DEFAULT '[]',
    "buttons" JSONB NOT NULL DEFAULT '[]',
    "metaTemplateId" TEXT,
    "status" "TemplateStatus" NOT NULL DEFAULT 'DRAFT',
    "rejectionReason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MessageTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "seq" BIGSERIAL NOT NULL,
    "clinicId" TEXT,
    "contactId" TEXT NOT NULL,
    "clinicPatientId" TEXT,
    "senderId" TEXT,
    "direction" "Direction" NOT NULL,
    "side" "Side" NOT NULL,
    "kind" "MsgKind" NOT NULL DEFAULT 'text',
    "templateName" TEXT,
    "language" "Lang" NOT NULL,
    "bodyEnc" TEXT NOT NULL,
    "buttons" JSONB,
    "buttonActions" JSONB,
    "class" "MsgClass" NOT NULL DEFAULT 'info',
    "status" "MsgStatus" NOT NULL DEFAULT 'queued',
    "mock" BOOLEAN NOT NULL DEFAULT false,
    "idempotencyKey" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "notBefore" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "waMessageId" TEXT,
    "errorCode" TEXT,
    "error" TEXT,
    "pricingCategory" TEXT,
    "billable" BOOLEAN,
    "doseEventId" TEXT,
    "reminderGroupId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "source" "WebhookSource" NOT NULL DEFAULT 'whatsapp',
    "externalId" TEXT,
    "payloadEnc" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsageRecord" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "metric" "UsageMetric" NOT NULL,
    "quantity" BIGINT NOT NULL DEFAULT 0,
    "costEstimatePaise" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "UsageRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorType" "ActorType" NOT NULL,
    "actorId" TEXT,
    "clinicId" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "requestId" TEXT,
    "ipHash" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataRequest" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "profileId" TEXT,
    "clinicId" TEXT,
    "kind" "DataRequestKind" NOT NULL,
    "channel" TEXT NOT NULL,
    "status" "DataRequestStatus" NOT NULL DEFAULT 'RECEIVED',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "resolutionNote" TEXT,
    "handledByAdminId" TEXT,

    CONSTRAINT "DataRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ErasureTombstone" (
    "id" TEXT NOT NULL,
    "contactIdHash" TEXT NOT NULL,
    "erasedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ErasureTombstone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeatureFlag" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "clinicId" TEXT,
    "enabled" BOOLEAN NOT NULL,

    CONSTRAINT "FeatureFlag_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Clinic_status_idx" ON "Clinic"("status");

-- CreateIndex
CREATE UNIQUE INDEX "User_phoneHash_key" ON "User"("phoneHash");

-- CreateIndex
CREATE INDEX "Membership_clinicId_role_idx" ON "Membership"("clinicId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_userId_clinicId_key" ON "Membership"("userId", "clinicId");

-- CreateIndex
CREATE UNIQUE INDEX "Invite_tokenHash_key" ON "Invite"("tokenHash");

-- CreateIndex
CREATE INDEX "Invite_phoneHash_idx" ON "Invite"("phoneHash");

-- CreateIndex
CREATE INDEX "Invite_clinicId_idx" ON "Invite"("clinicId");

-- CreateIndex
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");

-- CreateIndex
CREATE INDEX "AuthSession_userId_idx" ON "AuthSession"("userId");

-- CreateIndex
CREATE INDEX "OtpCode_phoneHash_createdAt_idx" ON "OtpCode"("phoneHash", "createdAt");

-- CreateIndex
CREATE INDEX "OtpCode_expiresAt_idx" ON "OtpCode"("expiresAt");

-- CreateIndex
CREATE INDEX "DeviceToken_userId_idx" ON "DeviceToken"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceToken_sessionId_token_key" ON "DeviceToken"("sessionId", "token");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_phoneHash_key" ON "Contact"("phoneHash");

-- CreateIndex
CREATE INDEX "Profile_contactId_idx" ON "Profile"("contactId");

-- CreateIndex
CREATE INDEX "ClinicPatient_profileId_idx" ON "ClinicPatient"("profileId");

-- CreateIndex
CREATE INDEX "ClinicPatient_partnerContactId_idx" ON "ClinicPatient"("partnerContactId");

-- CreateIndex
CREATE INDEX "ClinicPatient_clinicId_messagingConsent_idx" ON "ClinicPatient"("clinicId", "messagingConsent");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicPatient_clinicId_profileId_key" ON "ClinicPatient"("clinicId", "profileId");

-- CreateIndex
CREATE UNIQUE INDEX "ConsentText_key_version_language_key" ON "ConsentText"("key", "version", "language");

-- CreateIndex
CREATE INDEX "ConsentRecord_profileId_clinicId_purpose_at_idx" ON "ConsentRecord"("profileId", "clinicId", "purpose", "at");

-- CreateIndex
CREATE INDEX "SharingGrant_clinicId_idx" ON "SharingGrant"("clinicId");

-- CreateIndex
CREATE UNIQUE INDEX "SharingGrant_profileId_clinicId_key" ON "SharingGrant"("profileId", "clinicId");

-- CreateIndex
CREATE UNIQUE INDEX "Visit_idempotencyKey_key" ON "Visit"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Visit_joinCode_key" ON "Visit"("joinCode");

-- CreateIndex
CREATE INDEX "Visit_clinicId_date_idx" ON "Visit"("clinicId", "date");

-- CreateIndex
CREATE INDEX "Visit_clinicPatientId_date_idx" ON "Visit"("clinicPatientId", "date");

-- CreateIndex
CREATE INDEX "Visit_supersedesId_idx" ON "Visit"("supersedesId");

-- CreateIndex
CREATE INDEX "ReminderGroup_status_nextActionAt_idx" ON "ReminderGroup"("status", "nextActionAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReminderGroup_clinicPatientId_scheduledAt_key" ON "ReminderGroup"("clinicPatientId", "scheduledAt");

-- CreateIndex
CREATE INDEX "DoseEvent_status_scheduledTime_idx" ON "DoseEvent"("status", "scheduledTime");

-- CreateIndex
CREATE INDEX "DoseEvent_clinicPatientId_status_idx" ON "DoseEvent"("clinicPatientId", "status");

-- CreateIndex
CREATE INDEX "DoseEvent_visitId_idx" ON "DoseEvent"("visitId");

-- CreateIndex
CREATE INDEX "DoseEvent_groupId_idx" ON "DoseEvent"("groupId");

-- CreateIndex
CREATE INDEX "Flag_clinicId_resolvedAt_priority_idx" ON "Flag"("clinicId", "resolvedAt", "priority");

-- CreateIndex
CREATE INDEX "Flag_nextEscalationAt_idx" ON "Flag"("nextEscalationAt");

-- CreateIndex
CREATE INDEX "Flag_clinicPatientId_idx" ON "Flag"("clinicPatientId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppSender_phoneNumberId_key" ON "WhatsAppSender"("phoneNumberId");

-- CreateIndex
CREATE UNIQUE INDEX "MessageTemplate_wabaId_name_language_key" ON "MessageTemplate"("wabaId", "name", "language");

-- CreateIndex
CREATE UNIQUE INDEX "Message_idempotencyKey_key" ON "Message"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Message_waMessageId_key" ON "Message"("waMessageId");

-- CreateIndex
CREATE INDEX "Message_status_notBefore_idx" ON "Message"("status", "notBefore");

-- CreateIndex
CREATE INDEX "Message_clinicPatientId_createdAt_idx" ON "Message"("clinicPatientId", "createdAt");

-- CreateIndex
CREATE INDEX "Message_contactId_createdAt_idx" ON "Message"("contactId", "createdAt");

-- CreateIndex
CREATE INDEX "Message_doseEventId_idx" ON "Message"("doseEventId");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_externalId_key" ON "WebhookEvent"("externalId");

-- CreateIndex
CREATE INDEX "WebhookEvent_processedAt_receivedAt_idx" ON "WebhookEvent"("processedAt", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "UsageRecord_clinicId_day_metric_key" ON "UsageRecord"("clinicId", "day", "metric");

-- CreateIndex
CREATE INDEX "AuditLog_clinicId_at_idx" ON "AuditLog"("clinicId", "at");

-- CreateIndex
CREATE INDEX "AuditLog_actorType_actorId_at_idx" ON "AuditLog"("actorType", "actorId", "at");

-- CreateIndex
CREATE INDEX "DataRequest_status_dueAt_idx" ON "DataRequest"("status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "ErasureTombstone_contactIdHash_key" ON "ErasureTombstone"("contactIdHash");

-- CreateIndex
CREATE UNIQUE INDEX "FeatureFlag_key_clinicId_key" ON "FeatureFlag"("key", "clinicId");

-- AddForeignKey
ALTER TABLE "Clinic" ADD CONSTRAINT "Clinic_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "WhatsAppSender"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invite" ADD CONSTRAINT "Invite_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceToken" ADD CONSTRAINT "DeviceToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceToken" ADD CONSTRAINT "DeviceToken_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AuthSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Profile" ADD CONSTRAINT "Profile_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPatient" ADD CONSTRAINT "ClinicPatient_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPatient" ADD CONSTRAINT "ClinicPatient_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPatient" ADD CONSTRAINT "ClinicPatient_partnerContactId_fkey" FOREIGN KEY ("partnerContactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_consentTextId_fkey" FOREIGN KEY ("consentTextId") REFERENCES "ConsentText"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SharingGrant" ADD CONSTRAINT "SharingGrant_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SharingGrant" ADD CONSTRAINT "SharingGrant_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_clinicPatientId_fkey" FOREIGN KEY ("clinicPatientId") REFERENCES "ClinicPatient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_doctorUserId_fkey" FOREIGN KEY ("doctorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_supersedesId_fkey" FOREIGN KEY ("supersedesId") REFERENCES "Visit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderGroup" ADD CONSTRAINT "ReminderGroup_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderGroup" ADD CONSTRAINT "ReminderGroup_clinicPatientId_fkey" FOREIGN KEY ("clinicPatientId") REFERENCES "ClinicPatient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoseEvent" ADD CONSTRAINT "DoseEvent_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoseEvent" ADD CONSTRAINT "DoseEvent_clinicPatientId_fkey" FOREIGN KEY ("clinicPatientId") REFERENCES "ClinicPatient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoseEvent" ADD CONSTRAINT "DoseEvent_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoseEvent" ADD CONSTRAINT "DoseEvent_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ReminderGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Flag" ADD CONSTRAINT "Flag_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Flag" ADD CONSTRAINT "Flag_clinicPatientId_fkey" FOREIGN KEY ("clinicPatientId") REFERENCES "ClinicPatient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_clinicPatientId_fkey" FOREIGN KEY ("clinicPatientId") REFERENCES "ClinicPatient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "WhatsAppSender"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageRecord" ADD CONSTRAINT "UsageRecord_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatureFlag" ADD CONSTRAINT "FeatureFlag_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────────────────────
-- Hand-written: guarantees Prisma cannot express. Keep these when regenerating.
-- ─────────────────────────────────────────────────────────────────────────────

-- A phone can hold at most 3 profiles (a shared family phone). The row lock on the contact makes concurrent inserts safe.
CREATE FUNCTION rem_limit_profiles_per_contact() RETURNS trigger AS $$
BEGIN
  PERFORM 1 FROM "Contact" WHERE "id" = NEW."contactId" FOR UPDATE;
  IF (SELECT count(*) FROM "Profile" WHERE "contactId" = NEW."contactId") >= 3 THEN
    RAISE EXCEPTION 'a phone can hold at most 3 profiles' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Profile_limit_per_contact" BEFORE INSERT ON "Profile"
  FOR EACH ROW EXECUTE FUNCTION rem_limit_profiles_per_contact();

-- Consent evidence and the audit trail are append-only: no UPDATE, no DELETE.
CREATE FUNCTION rem_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ConsentRecord_append_only" BEFORE UPDATE OR DELETE ON "ConsentRecord"
  FOR EACH ROW EXECUTE FUNCTION rem_append_only();

CREATE TRIGGER "AuditLog_append_only" BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION rem_append_only();

-- One global (clinicId IS NULL) row per feature flag key; the normal unique index treats NULLs as distinct.
CREATE UNIQUE INDEX "FeatureFlag_key_global" ON "FeatureFlag"("key") WHERE "clinicId" IS NULL;

-- Quiet hours are HH:MM.
ALTER TABLE "ClinicPatient"
  ADD CONSTRAINT "ClinicPatient_quiet_hours_format"
  CHECK ("quietStart" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "quietEnd" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
