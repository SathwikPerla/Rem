import { T, coreLang, type Lang, type PatientLang } from '@rem/core';
import { audit } from './audit';
import { db } from './db';
import type { ConsentAction, ConsentChannel, ConsentPurpose, ConsentState, Prisma } from './generated/client';
import { S } from './strings';
import { templateDef } from './templates';

// The wording a person saw. MESSAGING is the frozen consent_request template (PRODUCT_PLAN 5.6). Each row is versioned: a changed string becomes a new version.
const TEXT: Record<ConsentPurpose, { key: string; body: (l: Lang) => string }> = {
  MESSAGING: { key: 'messaging_consent', body: (l) => templateDef('consent_request').body[l]! },
  SHARING: { key: 'sharing', body: (l) => T[l].shareOn },
  PARTNER_ROLE: { key: 'partner_role', body: (l) => S[l].consentPartner },
};

const STATE: Record<ConsentAction, ConsentState> = { GIVEN: 'given', DECLINED: 'declined', WITHDRAWN: 'withdrawn' };

export interface ConsentInput {
  profileId: string;
  clinicId: string;
  purpose: ConsentPurpose;
  action: ConsentAction;
  language: PatientLang;
  channel: ConsentChannel;
  waMessageId?: string;
  /** Someone other than the profile's own phone gave it (the partner). */
  contactId?: string;
}

export type Tx = Prisma.TransactionClient;

/** The consent text row for this wording. If the wording changed since the last row, it becomes the next version, so a record always points at what was shown. */
async function textRow(tx: Tx, c: Pick<ConsentInput, 'purpose' | 'language'>) {
  const { key, body } = TEXT[c.purpose];
  const shown = coreLang(c.language); // consent wording exists in the five only
  const now = body(shown);
  const latest = await tx.consentText.findFirst({ where: { key, language: shown }, orderBy: { version: 'desc' } });
  if (latest && latest.body === now) return latest;
  return tx.consentText.create({ data: { key, version: (latest?.version ?? 0) + 1, language: shown, body: now } });
}

export async function append(tx: Tx, c: ConsentInput) {
  const text = await textRow(tx, c);
  const record = await tx.consentRecord.create({
    data: { profileId: c.profileId, clinicId: c.clinicId, purpose: c.purpose, action: c.action, consentTextId: text.id, language: c.language, channel: c.channel, waMessageId: c.waMessageId, contactId: c.contactId },
  });
  if (c.purpose === 'MESSAGING') {
    await tx.clinicPatient.updateMany({ where: { clinicId: c.clinicId, profileId: c.profileId }, data: { messagingConsent: STATE[c.action] } });
  }
  return record;
}

/** Every consent change is audited (ids only). The actor is the person who answered, or the system for a doctor's tick. */
async function auditConsent(c: ConsentInput, recordId: string) {
  const profile = await db.profile.findUnique({ where: { id: c.profileId }, select: { contactId: true } });
  await audit({
    actorType: c.channel === 'DOCTOR_TICK' ? 'SYSTEM' : 'CONTACT', actorId: c.contactId ?? profile?.contactId, clinicId: c.clinicId, action: 'consent.change',
    targetType: 'ConsentRecord', targetId: recordId, metadata: { purpose: c.purpose, decision: c.action, channel: c.channel, profileId: c.profileId },
  });
}

/**
 * Appends one consent decision. For MESSAGING it also updates the cache on the ClinicPatient, in the same transaction, so the
 * cache the scheduler gates on can never disagree with the record. Never edits an earlier record.
 */
export async function recordConsent(c: ConsentInput) {
  const record = await db.$transaction((tx) => append(tx, c));
  await auditConsent(c, record.id);
  return record;
}

/** Latest recorded decision, or null if the person was never asked. */
export const latestConsent = (profileId: string, clinicId: string, purpose: ConsentPurpose) =>
  db.consentRecord.findFirst({ where: { profileId, clinicId, purpose }, orderBy: [{ at: 'desc' }, { id: 'desc' }] });

/** Has this person ever said yes to messages from this clinic? (Used by START to restore consent from the record.) */
export const everGaveMessagingConsent = async (profileId: string, clinicId: string) =>
  !!(await db.consentRecord.findFirst({ where: { profileId, clinicId, purpose: 'MESSAGING', action: 'GIVEN' }, select: { id: true } }));

/** Grants a clinic access to this person's history (rule 4). Re-granting clears an earlier revoke. The grant and its record are one transaction. */
export async function grantSharing(profileId: string, clinicId: string, source: 'CONSENT_BUTTON' | 'SHARE_COMMAND' | 'MENU', language: Lang, channel: ConsentChannel) {
  const input: ConsentInput = { profileId, clinicId, purpose: 'SHARING', action: 'GIVEN', language, channel };
  const record = await db.$transaction(async (tx) => {
    const g = await tx.sharingGrant.findUnique({ where: { profileId_clinicId: { profileId, clinicId } } });
    if (g && !g.revokedAt) return null;
    await tx.sharingGrant.upsert({ where: { profileId_clinicId: { profileId, clinicId } }, create: { profileId, clinicId, source }, update: { revokedAt: null, source, createdAt: new Date() } });
    return append(tx, input);
  });
  if (record) await auditConsent(input, record.id);
}

/** Withdraws sharing from one clinic for this person (the patient's own choice, rule 4). */
export async function revokeSharing(profileId: string, clinicId: string, language: Lang) {
  const input: ConsentInput = { profileId, clinicId, purpose: 'SHARING', action: 'WITHDRAWN', language, channel: 'WHATSAPP_TEXT' };
  const done = await db.$transaction(async (tx) => {
    const g = await tx.sharingGrant.findUnique({ where: { profileId_clinicId: { profileId, clinicId } } });
    if (!g || g.revokedAt) return null;
    await tx.sharingGrant.update({ where: { id: g.id }, data: { revokedAt: new Date() } });
    return append(tx, input);
  });
  if (done) await auditConsent(input, done.id);
}

/** Withdraws sharing from every clinic for this person. All revokes and their records commit together. */
export async function revokeAllSharing(profileId: string, language: Lang) {
  const done = await db.$transaction(async (tx) => {
    const out: { input: ConsentInput; id: string }[] = [];
    for (const g of await tx.sharingGrant.findMany({ where: { profileId, revokedAt: null } })) {
      await tx.sharingGrant.update({ where: { id: g.id }, data: { revokedAt: new Date() } });
      const input: ConsentInput = { profileId, clinicId: g.clinicId, purpose: 'SHARING', action: 'WITHDRAWN', language, channel: 'WHATSAPP_TEXT' };
      out.push({ input, id: (await append(tx, input)).id });
    }
    return out;
  });
  for (const d of done) await auditConsent(d.input, d.id);
}

export const hasSharing = async (profileId: string, clinicId: string) =>
  !!(await db.sharingGrant.findFirst({ where: { profileId, clinicId, revokedAt: null }, select: { id: true } }));
