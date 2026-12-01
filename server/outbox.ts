import { coreLang } from '@rem/core';
import type { Lang } from '@rem/core';
import { decrypt, encrypt, waNumber } from './crypto';
import { env, pilotLanguages } from './config';
import { db } from './db';
import type { Message, MsgClass, MsgKind, Prisma, Side } from './generated/client';
import { addFlag, partnerLanguage, patientLanguage, raiseIncident } from './helpers';
import { log, redactText } from './log';
import type { PatientRec } from './people';
import { templateSendable } from './templates';
import { sentByHandOnly } from './share/offered';
import { ttsConfigured } from './tts';
import { sendSms } from './sms';
import * as wa from './whatsapp';

/**
 * The outbox (PRODUCT_PLAN 11.4, F8). Every outbound message is a Message row, written before anything is sent. Only the worker
 * (runOutbox) talks to WhatsApp; the API and the bot handlers only enqueue. The row carries everything needed to send it later:
 * the session text, the template name and its parameters (ciphertext), buttons, and what to build (voice note, records PDF, list).
 */

export type Recipient = { contactId: string } | { userId: string } | { phone: string };
export interface Button { id: string; title: string }
/** `sms`: the text goes as a plain SMS (no 24-hour window, no buttons). `twilio_wa`: the same text on WhatsApp, sent through Twilio. */
export type Attachment = 'voice' | 'records_pdf' | 'rx_pdf' | 'list' | 'sms' | 'twilio_wa';

export interface OutMessage {
  to: Recipient;
  clinicId?: string | null;
  clinicPatientId?: string | null;
  side?: Side;
  language: Lang;
  class: MsgClass;
  /** The fixed text. Inside the 24-hour window this is what is sent; for a voice note it is what is read aloud. */
  text: string;
  /** Used when the window is closed: the approved template and its ordered parameters. */
  template?: { name: string; params: string[] };
  buttons?: Button[];
  attachment?: Attachment;
  doseEventId?: string;
  reminderGroupId?: string;
  idempotencyKey?: string;
  notBefore?: Date;
  expiresAt?: Date;
}

const isUnique = (e: unknown) => e instanceof Error && 'code' in e && e.code === 'P2002';

/** Writes the outbox row. Returns null when a message with this idempotency key already exists (a retried request or replayed event). */
export async function enqueue(m: OutMessage): Promise<Message | null> {
  const data: Prisma.MessageUncheckedCreateInput = {
    clinicId: m.clinicId ?? null, clinicPatientId: m.clinicPatientId ?? null, direction: 'out', side: m.side ?? 'patient', language: m.language,
    kind: m.attachment === 'voice' ? 'audio' : m.attachment === 'records_pdf' || m.attachment === 'rx_pdf' ? 'document' : m.template ? 'template' : m.buttons?.length || m.attachment === 'list' ? 'interactive' : 'text',
    class: m.class, status: 'queued', bodyEnc: encrypt(m.text), templateName: m.template?.name, paramsEnc: m.template ? encrypt(JSON.stringify(m.template.params)) : undefined,
    buttons: m.buttons?.map((b) => b.title), buttonActions: m.buttons?.map((b) => b.id), attachment: m.attachment, doseEventId: m.doseEventId, reminderGroupId: m.reminderGroupId,
    idempotencyKey: m.idempotencyKey, notBefore: m.notBefore, expiresAt: m.expiresAt,
    ...('contactId' in m.to ? { contactId: m.to.contactId } : 'userId' in m.to ? { userId: m.to.userId } : { recipientPhoneEnc: encrypt(m.to.phone) }),
  };
  try {
    return await db.message.create({ data });
  } catch (e) {
    if (isUnique(e) && m.idempotencyKey) return null;
    throw e;
  }
}

type PatientMessage = Omit<OutMessage, 'to' | 'clinicId' | 'clinicPatientId' | 'language' | 'side'> & { language?: Lang };

/** Queues a message to a patient (or their partner) at one clinic, in their language. */
export async function sendTo(p: PatientRec, side: 'patient' | 'partner', m: PatientMessage): Promise<Message | null> {
  const contact = side === 'patient' ? p.profile.contact : p.partnerContact;
  if (!contact || contact.erasedAt) return null;
  return enqueue({ ...m, to: { contactId: contact.id }, clinicId: p.clinicId, clinicPatientId: p.id, side, language: m.language ?? (side === 'patient' ? patientLanguage(p) : partnerLanguage(p)) });
}

// ───────────────────────── sending (worker only) ─────────────────────────

const WINDOW_MS = 24 * 60 * 60 * 1000;

/** Is the person's 24-hour WhatsApp window open? (They wrote to Rem in the last 24 hours.) A courtesy message with no template is only sent while it is. */
export const windowOpen = (c: { lastInboundAt: Date | null }, now = Date.now()): boolean => !!c.lastInboundAt && now - c.lastInboundAt.getTime() < WINDOW_MS;
export const MAX_ATTEMPTS = 5;
/** A reminder is tried once more, not five times (PRODUCT_PLAN 5.3: one retry, then an admin flag). */
export const REMINDER_CLASSES: ReadonlySet<MsgClass> = new Set<MsgClass>(['dose_first', 'dose_repeat', 'partner_check']);
export const maxAttempts = (c: MsgClass) => (REMINDER_CLASSES.has(c) ? 2 : MAX_ATTEMPTS);
const NEVER_RETRY_AFTER_TIMEOUT: ReadonlySet<MsgClass> = new Set<MsgClass>(['plan', 'consent']);
/** A message left "sending" this long was claimed by a worker that died. */
const STUCK_MS = 5 * 60_000;
/** Classes the person asked for just now: allowed even while they are opted out. Everything else stops at STOP. */
const ALLOWED_WHILE_OPTED_OUT: ReadonlySet<MsgClass> = new Set<MsgClass>(['safety', 'reply']);

/** Per-sender sending rate (a token bucket). Emergency replies never use it. */
export class TokenBucket {
  private tokens: number;
  private last: number;
  constructor(private readonly perSecond: number, private readonly now: () => number = Date.now) {
    this.tokens = perSecond;
    this.last = now();
  }
  take(): boolean {
    const t = this.now();
    this.tokens = Math.min(this.perSecond, this.tokens + ((t - this.last) / 1000) * this.perSecond);
    this.last = t;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}
const defaultBucket = new TokenBucket(env.WHATSAPP_MAX_PER_SECOND);

export const backoffMs = (attempts: number) => Math.min(15_000 * 2 ** (attempts - 1), 10 * 60_000);

export interface OutboxOptions {
  now?: Date;
  /** Minimum gap between two messages to the same person. */
  spacingMs?: number;
  bucket?: TokenBucket;
  limit?: number;
  pilot?: readonly Lang[];
}
export interface OutboxResult { sent: number; retried: number; failed: number; skipped: number; expired: number }

async function claim(now: Date, spacingMs: number, limit: number): Promise<string[]> {
  return db.$transaction(async (tx) => {
    const since = new Date(now.getTime() - spacingMs);
    // Candidates, oldest first, emergency replies before anything else. SKIP LOCKED lets two workers share the queue without waiting.
    const rows = await tx.$queryRaw<{ id: string; contactId: string | null; class: MsgClass }[]>`
      SELECT m."id", m."contactId", m."class" FROM "Message" m
      WHERE m."status" = 'queued' AND m."direction" = 'out' AND m."notBefore" <= ${now}
        AND (m."class" = 'safety' OR m."contactId" IS NULL OR NOT EXISTS (
          SELECT 1 FROM "Message" r WHERE r."contactId" = m."contactId" AND r."direction" = 'out' AND r."class" <> 'safety'
            AND ((r."status" IN ('sent', 'delivered', 'read') AND r."sentAt" > ${since}) OR (r."status" = 'sending' AND r."notBefore" > ${since}))))
      ORDER BY (m."class" = 'safety') DESC, m."seq" ASC
      LIMIT ${limit * 3}
      FOR UPDATE OF m SKIP LOCKED`;
    // One message per person per pass (spacing); emergency replies are all taken.
    const seen = new Set<string>();
    const picked: string[] = [];
    for (const r of rows) {
      if (picked.length >= limit && r.class !== 'safety') continue;
      if (r.class !== 'safety' && r.contactId) {
        if (seen.has(r.contactId)) continue;
        seen.add(r.contactId);
      }
      picked.push(r.id);
    }
    if (picked.length) await tx.message.updateMany({ where: { id: { in: picked } }, data: { status: 'sending', notBefore: now } }); // notBefore doubles as the claim time
    return picked;
  });
}

async function recoverStuck(now: Date) {
  const stuck = await db.message.findMany({ where: { status: 'sending', notBefore: { lt: new Date(now.getTime() - STUCK_MS) } }, select: { id: true, class: true, clinicId: true, clinicPatientId: true } });
  for (const m of stuck) {
    // A plan or consent that may already have gone out is never sent twice: it is marked failed for a person to check.
    const unsafe = NEVER_RETRY_AFTER_TIMEOUT.has(m.class);
    const won = await db.message.updateMany({ where: { id: m.id, status: 'sending' }, data: unsafe ? { status: 'failed', error: 'unknown_outcome_after_crash' } : { status: 'queued', notBefore: now } });
    if (won.count && unsafe && m.clinicId) await addFlag({ kind: 'delivery', clinicId: m.clinicId, clinicPatientId: m.clinicPatientId, text: 'A message may or may not have been delivered. Please check with the patient before sending it again.' });
  }
}

type Loaded = Prisma.MessageGetPayload<{ include: { contact: true; user: true; clinicPatient: { include: { profile: { select: { language: true } } } } } }>;

function phoneOf(m: Loaded): string | null {
  const enc = m.contact?.phoneEnc ?? m.user?.phoneEnc ?? m.recipientPhoneEnc;
  return enc ? decrypt(enc) : null;
}

/** Why this message must not be sent at all, or null. Checked at send time, because things change between queueing and sending. */
function blocked(m: Loaded): string | null {
  if (m.contact?.erasedAt) return 'erased';
  if (m.contact?.optedOutAt && !ALLOWED_WHILE_OPTED_OUT.has(m.class)) return 'opted_out';
  if (m.clinicPatient?.numberLockedAt && m.class !== 'safety') return 'number_locked';
  // A machine-translated language: nothing Rem writes by itself goes in English instead (rule 5). The emergency reply still goes: silence is worse.
  const cp = m.clinicPatient;
  if (cp && m.class !== 'safety' && sentByHandOnly((m.side === 'partner' ? cp.partnerLanguage : null) ?? cp.profile.language)) return 'language_sent_by_hand';
  return null;
}

async function finish(m: Loaded, data: Prisma.MessageUncheckedUpdateInput) {
  await db.message.update({ where: { id: m.id }, data });
}

/** One admin flag per patient per day for delivery problems, however many messages fail. */
async function failFlag(m: Pick<Loaded, 'clinicId' | 'clinicPatientId'>, detail: string) {
  if (!m.clinicId) return;
  const text = (n: number) => `${n} message${n === 1 ? '' : 's'} could not be delivered (${detail}).`;
  await raiseIncident(`delivery:${m.clinicPatientId ?? m.clinicId}`, { kind: 'delivery', clinicId: m.clinicId, clinicPatientId: m.clinicPatientId, text: text(1) }, 24 * 3_600_000,
    (prev) => text(Number(prev.match(/^(\d+) message/)?.[1] ?? 1) + 1));
}

/**
 * A message that finally could not be delivered: one admin flag, and the phone's "run of failures" starts (or goes on). Three days of it make
 * the phone unreachable and reminders pause until the person writes again (scheduler.ts). A delivery receipt breaks the run.
 */
export async function recordDeliveryFailure(m: Pick<Loaded, 'contactId' | 'clinicId' | 'clinicPatientId'>, detail: string) {
  await failFlag(m, detail);
  if (m.contactId) await db.contact.updateMany({ where: { id: m.contactId, unreachableSince: null }, data: { unreachableSince: new Date() } });
}

async function transmit(m: Loaded, to: string, pilot: readonly Lang[]): Promise<{ result: wa.SendResult; kind: MsgKind } | { skip: string }> {
  const text = m.bodyEnc ? decrypt(m.bodyEnc) : '';
  const lang = coreLang(m.language); // anything in a machine-translated language was stopped in blocked()
  // "Listen" is shown only when text-to-speech is set up: a button must never promise a voice note we cannot send.
  const buttons = (m.buttonActions ? (m.buttonActions as string[]).map((id, i) => ({ id, title: (m.buttons as string[])[i] })) : []).filter((b) => ttsConfigured() || !b.id.endsWith(':listen'));
  const open = !!m.contact && windowOpen(m.contact);

  if (m.templateName === 'otp') return { result: await wa.sendOtpTemplate(to, JSON.parse(decrypt(m.paramsEnc!))[0]), kind: 'template' };

  if (m.attachment === 'sms' || m.attachment === 'twilio_wa') return { result: await sendSms(to, text, m.attachment === 'twilio_wa'), kind: 'text' };
  if (m.attachment === 'voice') {
    if (!open) return { skip: 'window_closed' };
    const { synthesize } = await import('./tts');
    const audio = await synthesize(text, lang);
    return audio ? { result: await wa.sendAudio(to, audio), kind: 'audio' } : { skip: 'voice_unavailable' };
  }
  if (m.attachment === 'records_pdf') {
    if (!open || !m.clinicPatientId) return { skip: 'window_closed' };
    const { buildRecordsPdf, recordsFile } = await import('./records');
    const pdf = await buildRecordsPdf(m.clinicPatientId);
    return pdf ? { result: await wa.sendDocument(to, pdf, recordsFile(lang), text), kind: 'document' } : { result: await wa.sendText(to, text), kind: 'text' };
  }
  if (m.attachment === 'rx_pdf') {
    // A document can only go inside the 24-hour window; the plan it follows opened it (or the patient just tapped "View plan").
    if (!open || !m.clinicPatientId) return { skip: 'window_closed' };
    const { buildPrescriptionPdf, prescriptionFile } = await import('./prescriptionPdf');
    const pdf = await buildPrescriptionPdf(m.clinicPatientId);
    return pdf ? { result: await wa.sendDocument(to, pdf, prescriptionFile(lang), text), kind: 'document' } : { skip: 'no_visit' };
  }
  if (open) {
    if (m.attachment === 'list') {
      const { B } = await import('./bot/strings');
      return { result: await wa.sendList(to, text, B[lang].menuButton, buttons), kind: 'interactive' };
    }
    return buttons.length ? { result: await wa.sendButtons(to, text, buttons), kind: 'interactive' } : { result: await wa.sendText(to, text), kind: 'text' };
  }
  // Window closed: an approved template in the person's own language, or nothing. Never another language (rule 5).
  if (!m.templateName) return { skip: 'window_closed_no_template' };
  const name = m.templateName as Parameters<typeof templateSendable>[0];
  if (!templateSendable(name, lang, pilot)) return { skip: 'template_not_available_in_language' };
  const params = JSON.parse(decrypt(m.paramsEnc!)) as string[];
  return { result: await wa.sendTemplate(to, m.templateName, lang, params, buttonActions(m)), kind: 'template' };
}

const buttonActions = (m: Loaded): string[] => (m.buttonActions ? (m.buttonActions as string[]) : []);

async function sendOne(id: string, now: Date, pilot: readonly Lang[], out: OutboxResult) {
  const m = await db.message.findUnique({ where: { id }, include: { contact: true, user: true, clinicPatient: { include: { profile: { select: { language: true } } } } } });
  if (!m || m.status !== 'sending') return;
  const reason = blocked(m);
  if (reason) {
    await finish(m, { status: 'skipped', error: reason });
    out.skipped++;
    return;
  }
  const phone = phoneOf(m);
  if (!phone) {
    await finish(m, { status: 'failed', error: 'no_phone' });
    out.failed++;
    return;
  }
  const tx = await transmit(m, waNumber(phone), pilot);
  if ('skip' in tx) {
    await finish(m, { status: 'skipped', error: tx.skip });
    // A message nobody will receive is a problem the clinic should hear about once; a held template in a closed window is exactly that.
    if (tx.skip.startsWith('template_not_available') || tx.skip === 'window_closed_no_template' || tx.skip === 'voice_unavailable') await failFlag(m, tx.skip);
    out.skipped++;
    return;
  }
  const r = tx.result;
  if (r.ok) {
    await finish(m, { status: 'sent', kind: tx.kind, mock: !!r.mock, waMessageId: r.mock ? null : r.id, sentAt: now, error: null, attempts: m.attempts + 1 });
    out.sent++;
    return;
  }
  const attempts = m.attempts + 1;
  const error = redactText(r.error);
  if (r.timeout && NEVER_RETRY_AFTER_TIMEOUT.has(m.class)) {
    await finish(m, { status: 'failed', error: 'timeout_unknown_outcome', attempts });
    await failFlag(m, `no answer from ${m.attachment === 'sms' ? 'the SMS service' : m.attachment === 'twilio_wa' ? 'Twilio' : 'WhatsApp'}; it may still arrive, check before sending again`);
    out.failed++;
  } else if (r.retryable && attempts < maxAttempts(m.class)) {
    await finish(m, { status: 'queued', error, attempts, notBefore: new Date(now.getTime() + backoffMs(attempts)) });
    out.retried++;
  } else {
    await finish(m, { status: 'failed', error, attempts });
    await recordDeliveryFailure(m, m.attachment === 'sms' ? 'the SMS service refused it' : m.attachment === 'twilio_wa' ? 'Twilio refused it' : 'WhatsApp refused it');
    out.failed++;
  }
}

/**
 * One pass of the sender. Called by the worker every few seconds (and by tests). Safe to run in two processes at once:
 * rows are claimed with FOR UPDATE SKIP LOCKED and marked "sending" before anything is sent.
 */
export async function runOutbox(opts: OutboxOptions = {}): Promise<OutboxResult> {
  const now = opts.now ?? new Date();
  const out: OutboxResult = { sent: 0, retried: 0, failed: 0, skipped: 0, expired: 0 };
  out.expired = (await db.message.updateMany({ where: { status: 'queued', direction: 'out', expiresAt: { lt: now } }, data: { status: 'expired' } })).count;
  await recoverStuck(now);
  const bucket = opts.bucket ?? defaultBucket;
  const ids = await claim(now, opts.spacingMs ?? env.OUTBOX_SPACING_MS, opts.limit ?? 50);
  const pilot = opts.pilot ?? pilotLanguages();
  let throttled = false;
  for (const id of ids) {
    const m = await db.message.findUnique({ where: { id }, select: { class: true } });
    if (m?.class !== 'safety' && !bucket.take()) {
      throttled = true;
      await db.message.updateMany({ where: { id, status: 'sending' }, data: { status: 'queued' } });
      continue;
    }
    try {
      await sendOne(id, now, pilot, out);
    } catch (e) {
      log.error('outbox_send_failed', e, { messageId: id });
      await db.message.updateMany({ where: { id, status: 'sending' }, data: { status: 'queued', notBefore: new Date(now.getTime() + 30_000) } });
    }
  }
  if (throttled) log.warn('outbox_rate_limited');
  return out;
}

/** Runs passes until nothing more is due (tests, and `drain` in scripts). */
export async function drainOutbox(opts: OutboxOptions = {}): Promise<OutboxResult> {
  const total: OutboxResult = { sent: 0, retried: 0, failed: 0, skipped: 0, expired: 0 };
  for (let i = 0; i < 20; i++) {
    const r = await runOutbox({ ...opts, spacingMs: opts.spacingMs ?? 0 });
    for (const k of Object.keys(total) as (keyof OutboxResult)[]) total[k] += r[k];
    if (!r.sent && !r.failed && !r.skipped && !r.expired) break;
  }
  return total;
}
