import { closeEscalation } from './escalation';
import type { Lang } from '@rem/core';
import { decrypt, encrypt } from './crypto';
import type { FlagKind, FlagOutcome, FlagPriority } from './generated/client';
import { flagText, hasActivePartner, partnerLanguage, partnerName, partnerPhone, patientLanguage, patientName, patientPhone } from './helpers';
import { enqueue } from './outbox';
import { patientInclude, type PatientRec } from './people';
import { sharingSet } from './patients';
import type { Ctx } from './policy';
import { QUICK_REPLY_KEYS, QUICK_REPLY_LABELS, quickReplyText, type QuickReplyKey } from './quickReplies';
import { repo } from './tenant';

/**
 * The doctor's inbox (PRODUCT_PLAN 4.2 Inbox, 9 Urgent SLA, 05-design-critique M8). A flag is first acknowledged ("I'm on it", which stops
 * the escalation clock), then resolved with an outcome. Urgent flags (P0) are never closed without an outcome.
 */

/**
 * Flags that quote what the patient did or wrote (T2). They show only while the patient shares with the clinic. Emergencies,
 * self-harm, directed messages and the admin facts (delivery, opt-out, declined, wrong number) are never hidden (PRODUCT_PLAN 3.2).
 */
export const T2_FLAGS: ReadonlySet<FlagKind> = new Set<FlagKind>(['question', 'missed', 'streak', 'voice']);

export const OUTCOMES = ['called_patient', 'sent_quick_reply', 'asked_to_visit', 'already_handled', 'no_action', 'other'] as const satisfies readonly FlagOutcome[];

const WINDOW_MS = 24 * 60 * 60 * 1000;
const DONE_DAYS = 14;
const PRIORITY_ORDER: Record<FlagPriority, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };

type FlagRow = Awaited<ReturnType<typeof loadFlags>>[number];

const loadFlags = (ctx: Ctx, where: object, take: number) =>
  repo(ctx).flag.findMany({ where, include: { clinicPatient: { include: patientInclude } }, orderBy: { createdAt: 'desc' }, take });

const windowOpen = (p: PatientRec | null | undefined, now: Date): boolean => {
  const c = p?.profile.contact;
  return !!c && !c.erasedAt && !c.optedOutAt && !!c.lastInboundAt && now.getTime() - c.lastInboundAt.getTime() < WINDOW_MS;
};

async function visible(ctx: Ctx, rows: FlagRow[]): Promise<FlagRow[]> {
  const sharing = await sharingSet(ctx, rows.flatMap((f) => (f.clinicPatient ? [f.clinicPatient.profileId] : [])));
  return rows.filter((f) => !f.clinicPatient || sharing.has(f.clinicPatient.profileId) || !T2_FLAGS.has(f.kind));
}

const personName = async (ctx: Ctx, userId: string | null): Promise<string | null> => {
  if (!userId) return null;
  const m = await repo(ctx).membership.findFirst({ where: { userId }, include: { user: true } });
  return m?.user.name ?? null;
};

function listView(f: FlagRow, now: Date, acknowledgedBy: string | null) {
  return {
    id: f.id,
    priority: f.priority,
    kind: f.kind,
    at: f.createdAt,
    text: flagText(f),
    patient: f.clinicPatient ? { id: f.clinicPatient.id, name: patientName(f.clinicPatient) } : null,
    acknowledgedAt: f.acknowledgedAt,
    acknowledgedBy,
    resolvedAt: f.resolvedAt,
    outcome: f.outcome,
    canReply: windowOpen(f.clinicPatient, now),
  };
}

export async function inboxList(ctx: Ctx, state: 'open' | 'done', now = new Date()) {
  const done = new Date(now.getTime() - DONE_DAYS * 86_400_000);
  const rows = await visible(ctx, await loadFlags(ctx, state === 'open'
    ? { resolvedAt: null, OR: [{ snoozedUntil: null }, { snoozedUntil: { lt: now } }] }
    : { resolvedAt: { gte: done } }, 200));
  rows.sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.createdAt.getTime() - a.createdAt.getTime());
  const names = new Map<string, string | null>();
  for (const id of new Set(rows.flatMap((r) => (r.acknowledgedByUserId ? [r.acknowledgedByUserId] : [])))) names.set(id, await personName(ctx, id));
  const counts = { P0: 0, P1: 0, P2: 0, P3: 0 };
  if (state === 'open') for (const f of rows) counts[f.priority]++;
  return {
    counts,
    unacknowledgedUrgent: rows.filter((f) => f.priority === 'P0' && !f.acknowledgedAt && !f.resolvedAt).map((f) => f.id),
    flags: rows.map((f) => listView(f, now, f.acknowledgedByUserId ? names.get(f.acknowledgedByUserId) ?? null : null)),
  };
}

/** One flag with what the doctor needs to act: the patient's number (a reveal, audited by the caller) and the quick replies in the patient's language. */
export async function flagDetail(ctx: Ctx, id: string, now = new Date()) {
  const [f] = await visible(ctx, await loadFlags(ctx, { id }, 1));
  if (!f) return null;
  const p = f.clinicPatient;
  const lang: Lang | null = p ? patientLanguage(p) : null;
  const open = windowOpen(p, now);
  const phone = p ? patientPhone(p) : '';
  const quick = open && lang
    ? QUICK_REPLY_KEYS.flatMap((key) => {
        const preview = quickReplyText(key, lang, { doctor: ctx.user.name, clinic: ctx.clinic.name, clinicPhone: ctx.clinic.phone });
        return preview ? [{ key, label: QUICK_REPLY_LABELS[key], preview }] : [];
      })
    : [];
  return {
    ...listView(f, now, await personName(ctx, f.acknowledgedByUserId)),
    patient: p ? { id: p.id, name: patientName(p), phone, language: lang, partner: hasActivePartner(p) ? { name: partnerName(p), phone: partnerPhone(p), language: partnerLanguage(p) } : null } : null,
    windowClosesAt: open && p?.profile.contact.lastInboundAt ? new Date(p.profile.contact.lastInboundAt.getTime() + WINDOW_MS) : null,
    quickReplies: quick,
    note: f.outcomeNoteEnc ? decrypt(f.outcomeNoteEnc) : null,
  };
}

/** "I'm on it": stops the escalation clock and records who and when. Idempotent: the first acknowledgement stands. */
export async function acknowledgeFlag(ctx: Ctx, id: string, now = new Date()): Promise<'ok' | 'not_found' | 'resolved'> {
  const r = repo(ctx);
  const f = await r.flag.findFirst({ where: { id } });
  if (!f) return 'not_found';
  if (f.resolvedAt) return 'resolved';
  if (!f.acknowledgedAt) await r.flag.update({ where: { id }, data: { acknowledgedAt: now, acknowledgedByUserId: ctx.user.id, nextEscalationAt: null } });
  await closeEscalation(id, now); // acknowledging stops the P0 ladder and closes an ops escalation (escalation.ts)
  return 'ok';
}

export type ResolveResult = 'ok' | 'not_found' | 'already_resolved';

/** Closes a flag with the outcome the doctor chose. Resolving also acknowledges: someone who closes it has plainly seen it. */
export async function resolveFlagWithOutcome(ctx: Ctx, id: string, outcome: FlagOutcome, note: string | undefined, now = new Date()): Promise<ResolveResult> {
  const r = repo(ctx);
  const f = await r.flag.findFirst({ where: { id } });
  if (!f) return 'not_found';
  if (f.resolvedAt) return 'already_resolved';
  await r.flag.update({
    where: { id },
    data: {
      resolvedAt: now, resolvedByUserId: ctx.user.id, outcome, outcomeNoteEnc: note ? encrypt(note) : null, nextEscalationAt: null,
      ...(f.acknowledgedAt ? {} : { acknowledgedAt: now, acknowledgedByUserId: ctx.user.id }),
    },
  });
  return 'ok';
}

export type QuickReplyResult = { ok: true; text: string } | { ok: false; error: 'not_found' | 'no_patient' | 'window_closed' | 'clinic_phone_missing' };

/**
 * Sends one fixed quick reply in the patient's language. Only while the patient's 24-hour window is open (they wrote to us), and the
 * doctor is acknowledged as being on it (sending a reply is plainly handling it).
 */
export async function sendQuickReply(ctx: Ctx, id: string, key: QuickReplyKey, now = new Date()): Promise<QuickReplyResult> {
  const [f] = await visible(ctx, await loadFlags(ctx, { id }, 1));
  if (!f) return { ok: false, error: 'not_found' };
  const p = f.clinicPatient;
  if (!p) return { ok: false, error: 'no_patient' };
  if (!windowOpen(p, now)) return { ok: false, error: 'window_closed' };
  const lang = patientLanguage(p);
  const text = quickReplyText(key, lang, { doctor: ctx.user.name, clinic: ctx.clinic.name, clinicPhone: ctx.clinic.phone });
  if (!text) return { ok: false, error: 'clinic_phone_missing' };
  await enqueue({ to: { contactId: p.profile.contactId }, clinicId: ctx.clinic.id, clinicPatientId: p.id, side: 'patient', language: lang, class: 'reply', text, idempotencyKey: `quickreply:${id}:${key}:${Math.floor(now.getTime() / 60_000)}` });
  await acknowledgeFlag(ctx, id, now);
  return { ok: true, text };
}
