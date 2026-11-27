import { T, classifySafety } from '@rem/core';
import { audit } from './audit';
import { findContact, isKnown, loadSender, scriptLanguage, senderLanguage } from './bot/sender';
import { flagTargets, touchContact } from './bot/safety';
import { decrypt, encrypt } from './crypto';
import { addFlag } from './helpers';
import { enqueue } from './outbox';
import { ensureContact } from './people';
import { db } from './db';
import { handleInbound } from './inbound';
import { log, redactText } from './log';
import { applyDeliveryStatus } from './messaging';
import { parseWebhook, type Inbound, type StatusUpdate } from './whatsapp';

/**
 * The webhook inbox (PRODUCT_PLAN 11.4, F8). The route verifies the signature, calls storeWebhook (every message and receipt becomes a
 * WebhookEvent row, ciphertext, deduplicated by WhatsApp's own id) and answers 200. Nothing is processed in the request: the worker
 * calls runInbox. A crash or a slow database therefore loses nothing, and Meta's redelivery of the same event is ignored.
 */
type Stored = { type: 'message'; m: Omit<Inbound, 'at'> & { at: string } } | { type: 'status'; s: StatusUpdate };

const isDeliveryStatus = (s: string): s is 'sent' | 'delivered' | 'read' | 'failed' => ['sent', 'delivered', 'read', 'failed'].includes(s);

export async function storeWebhook(body: unknown): Promise<number> {
  const { messages, statuses } = parseWebhook(body);
  const rows = [
    ...messages.map((m) => ({ externalId: `msg:${m.id}`, payloadEnc: encrypt(JSON.stringify({ type: 'message', m } satisfies { type: 'message'; m: Inbound })) })),
    // WhatsApp also sends statuses Rem does not track; they are not stored.
    ...statuses.filter((s) => isDeliveryStatus(s.status)).map((s) => ({ externalId: `st:${s.id}:${s.status}`, payloadEnc: encrypt(JSON.stringify({ type: 'status', s } satisfies Stored)) })),
  ];
  if (!rows.length) return 0;
  return (await db.webhookEvent.createMany({ data: rows, skipDuplicates: true })).count;
}

export const MAX_EVENT_ATTEMPTS = 5;

/**
 * An event that failed every attempt is parked, and a parked message must not vanish: the sender gets a safe reply (the 108 line, in their language),
 * the clinic gets a flag (P0/P1 if the words trip the safety check, otherwise a P1 "please read it"), and the audit log and the error log record it
 * for the on-call. Everything here is best effort and idempotent by event id; it never throws.
 */
async function parkedFallback(payloadEnc: string, eventId: string) {
  try {
    const e = JSON.parse(decrypt(payloadEnc)) as Stored;
    await audit({ actorType: 'SYSTEM', action: 'inbox.parked', targetType: 'WebhookEvent', targetId: eventId, metadata: { type: e.type } });
    log.error('inbox_event_parked', undefined, { eventId });
    if (e.type !== 'message') return;
    const m = { ...e.m, at: new Date(e.m.at) };
    const found = await findContact(m.from);
    if (!found) return;
    const contact = found.contact ?? (await ensureContact(found.phone));
    const sender = await loadSender(contact);
    const known = isKnown(sender);
    const lang = known ? senderLanguage(sender) : (scriptLanguage(m.text) ?? 'en');
    await touchContact(contact, m.at);
    const level = m.kind !== 'button' && m.kind !== 'reaction' ? classifySafety(m.text) : null;
    for (const t of known ? flagTargets(sender) : []) {
      await addFlag({
        kind: level === 'self_harm' ? 'self_harm' : level === 'emergency' ? 'emergency' : 'delivery', priority: level === 'self_harm' || level === 'emergency' ? 'P0' : 'P1', clinicId: t.clinicId, clinicPatientId: t.id,
        text: 'A message from this patient could not be processed automatically after several tries. Please read it in the chat and call if needed.', messageId: m.id,
      });
    }
    await enqueue({ to: { contactId: contact.id }, language: lang, class: 'safety', side: sender.people.length || !known ? 'patient' : 'partner', text: (known || lang !== 'en' ? [T[lang].emergency] : [T.en.emergency, T.hi.emergency]).join('\n'), idempotencyKey: `park:${eventId}` });
  } catch (err) {
    log.error('inbox_fallback_failed', err, { eventId });
  }
}

async function process(payloadEnc: string) {
  const e = JSON.parse(decrypt(payloadEnc)) as Stored;
  if (e.type === 'status') return applyDeliveryStatus(e.s.id, e.s.status as 'sent' | 'delivered' | 'read' | 'failed', e.s.error);
  return handleInbound({ ...e.m, at: new Date(e.m.at) });
}

/**
 * One pass of the inbox processor, oldest first. Rows are locked with FOR UPDATE SKIP LOCKED for the duration, so two workers never
 * handle the same event. A failure is counted and retried on the next pass; after MAX_EVENT_ATTEMPTS it is parked with its error.
 */
export async function runInbox(limit = 50): Promise<number> {
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; payloadEnc: string; attempts: number }[]>`
      SELECT "id", "payloadEnc", "attempts" FROM "WebhookEvent" WHERE "processedAt" IS NULL ORDER BY "receivedAt" ASC, "id" ASC LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
    for (const r of rows) {
      try {
        await process(r.payloadEnc);
        await tx.webhookEvent.update({ where: { id: r.id }, data: { processedAt: new Date(), attempts: r.attempts + 1, error: null } });
      } catch (e) {
        log.error('inbox_event_failed', e, { eventId: r.id });
        const attempts = r.attempts + 1;
        const parkedNow = attempts >= MAX_EVENT_ATTEMPTS;
        await tx.webhookEvent.update({ where: { id: r.id }, data: { attempts, error: redactText(e instanceof Error ? e.name : 'error'), ...(parkedNow ? { processedAt: new Date() } : {}) } });
        if (parkedNow) await parkedFallback(r.payloadEnc, r.id);
      }
    }
    return rows.length;
  }, { timeout: 120_000, maxWait: 10_000 });
}
