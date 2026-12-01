import { coreLang } from '@rem/core';
import type { Lang } from '@rem/core';
import { decrypt, encrypt } from './crypto';
import { REMINDER_CLASSES, enqueue, recordDeliveryFailure } from './outbox';
import { db } from './db';
import type { Contact, MsgClass, MsgKind, MsgStatus, Prisma } from './generated/client';
import { redactText } from './log';
import type { PatientRec } from './people';
import type { Inbound, InboundKind } from './whatsapp';

export type Side = 'patient' | 'partner';

/** The phone a message to this side goes to. */
export const contactOf = (p: PatientRec, side: Side): Contact | null => (side === 'patient' ? p.profile.contact : p.partnerContact);

/** Writes one row of the message log (incoming, or an outgoing row in a finished state). Outgoing messages to send go through outbox.ts. */
export function logMessage(p: PatientRec, side: Side, m: {
  direction: 'in' | 'out'; kind: MsgKind; language: Lang; text: string; class?: MsgClass; templateName?: string;
  buttons?: { id: string; title: string }[]; doseEventId?: string; status: 'sent' | 'delivered' | 'failed'; mock?: boolean;
  waMessageId?: string; error?: string;
}) {
  const contact = contactOf(p, side);
  if (!contact) throw new Error('No phone for this recipient');
  const data: Prisma.MessageUncheckedCreateInput = {
    clinicId: p.clinicId, contactId: contact.id, clinicPatientId: p.id, direction: m.direction, side, kind: m.kind, templateName: m.templateName,
    language: m.language, bodyEnc: encrypt(m.text), class: m.class ?? 'info', status: m.status, mock: m.mock ?? false, doseEventId: m.doseEventId,
    buttons: m.buttons ? m.buttons.map((b) => b.title) : undefined, buttonActions: m.buttons ? m.buttons.map((b) => b.id) : undefined,
    waMessageId: m.waMessageId, error: m.error, sentAt: m.direction === 'out' ? new Date() : undefined,
  };
  return db.message.create({ data });
}

const KIND: Record<InboundKind, MsgKind> = { text: 'text', button: 'interactive', audio: 'audio', document: 'document', image: 'text', video: 'text', sticker: 'text', location: 'text', contacts: 'text', reaction: 'text', other: 'text' };

/**
 * Records something a known person sent. The text is encrypted (it may describe symptoms); images and audio are never downloaded,
 * only a placeholder is stored. Returns false for a duplicate delivery (the WhatsApp message id is unique).
 */
export async function recordInbound(who: { contactId: string; side: Side; language: Lang; cp?: Pick<PatientRec, 'id' | 'clinicId'> | null }, m: Pick<Inbound, 'id' | 'kind' | 'text'>): Promise<boolean> {
  try {
    await db.message.create({
      data: {
        clinicId: who.cp?.clinicId ?? null, contactId: who.contactId, clinicPatientId: who.cp?.id ?? null, direction: 'in', side: who.side, kind: KIND[m.kind], language: who.language,
        bodyEnc: encrypt(m.text || `[${m.kind}]`), class: 'info', status: 'delivered', waMessageId: m.id,
      },
    });
    return true;
  } catch (e) {
    if (e instanceof Error && 'code' in e && e.code === 'P2002') return false; // duplicate WhatsApp message id: already processed
    throw e;
  }
}

/** Which stored states a delivery receipt may move a message on from. Receipts arrive out of order: a late `sent` must not undo `delivered`. */
const ADVANCES_FROM: Record<'sent' | 'delivered' | 'read' | 'failed', MsgStatus[]> = {
  sent: ['queued', 'sending'],
  delivered: ['queued', 'sending', 'sent'],
  read: ['queued', 'sending', 'sent', 'delivered'],
  failed: ['queued', 'sending', 'sent'],
};

/** A reminder that fails after WhatsApp accepted it is sent once more, five minutes later (PRODUCT_PLAN 5.3). */
const RETRY_AFTER_MS = 5 * 60_000;
const RETRY_SUFFIX = ':retry';

/**
 * Applies a WhatsApp delivery receipt. Status only moves forward; a repeated or late receipt changes nothing. A delivered or read receipt ends the
 * run of failures for that phone. A failed reminder is retried once; any other failure (or the failure of the retry) raises the admin flag.
 */
export async function applyDeliveryStatus(waMessageId: string, status: keyof typeof ADVANCES_FROM, error?: string) {
  const moved = await db.message.updateMany({ where: { waMessageId, status: { in: ADVANCES_FROM[status] } }, data: { status, error: error ? redactText(error) : undefined } });
  if (!moved.count) return;
  const m = await db.message.findUnique({ where: { waMessageId } });
  if (!m?.contactId) return;
  if (status === 'delivered' || status === 'read') return void (await db.contact.updateMany({ where: { id: m.contactId, unreachableSince: { not: null } }, data: { unreachableSince: null } }));
  if (status !== 'failed' || m.direction !== 'out') return;
  const retried = m.idempotencyKey.endsWith(RETRY_SUFFIX);
  if (REMINDER_CLASSES.has(m.class) && !retried && m.bodyEnc) {
    await enqueue({
      to: { contactId: m.contactId }, clinicId: m.clinicId, clinicPatientId: m.clinicPatientId, side: m.side, language: coreLang(m.language), class: m.class, text: decrypt(m.bodyEnc),
      template: m.templateName && m.paramsEnc ? { name: m.templateName, params: JSON.parse(decrypt(m.paramsEnc)) as string[] } : undefined,
      buttons: m.buttons ? (m.buttons as string[]).map((title, i) => ({ id: (m.buttonActions as string[])[i], title })) : undefined,
      reminderGroupId: m.reminderGroupId ?? undefined, idempotencyKey: `${m.idempotencyKey}${RETRY_SUFFIX}`, notBefore: new Date(Date.now() + RETRY_AFTER_MS), expiresAt: m.expiresAt ?? undefined,
    });
    return;
  }
  await recordDeliveryFailure(m, 'WhatsApp could not deliver it');
}
