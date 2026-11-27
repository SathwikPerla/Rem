import { zonedToUtc } from '@rem/core';
import { delegatePhone, isAway } from './away';
import { env } from './config';
import { db } from './db';
import type { Flag } from './generated/client';
import { opdStatus, type OpdStatus } from './hours';
import { enqueue } from './outbox';
import { sendPush } from './push';
import { audit } from './audit';
import { log } from './log';
import { render } from './templates';
import { normalizePhone } from './crypto';

/**
 * The P0 escalation ladder (PRODUCT_PLAN 9). A P0 (emergency or self-harm) flag is raised with its first alert due at once. Then:
 *   step 1  at once   alert the doctor, or the away-mode delegate while the clinic is away
 *   step 2  +5 min    re-alert
 *   step 3  +10 min   re-alert
 *   step 4  +15 min   alert the owner, every doctor and the away delegate
 *   step 5  +30 min   during clinic hours: raise an ops escalation (stored for the safety board, and an alert to OPS_ALERT_PHONE)
 * Acknowledging ("I'm on it") or resolving the flag stops the ladder. Outside clinic hours an owner who turned after-hours alerts OFF is not
 * alerted: the clock starts at opening. After hours with alerts ON there are re-alerts only: ops is raised at opening + 30 minutes.
 * Every alert is the fixed `doctor_alert` text with the clinic name and nothing else (no patient data, on any channel). The WhatsApp message is
 * a template, because a doctor's phone has no open 24-hour window. A `Notifier` is the channel: WhatsApp and web push (push.ts) are built in.
 */

export interface UrgentAlert {
  flagId: string;
  clinicId: string;
  clinicName: string;
  /** 1 to 5, the step of the ladder. */
  step: number;
  recipient: { kind: 'user'; userId: string } | { kind: 'phone'; phone: string; role: 'delegate' | 'ops' };
}

export interface Notifier {
  readonly name: string;
  notify(alert: UrgentAlert): Promise<void>;
}

/** WhatsApp, through the outbox: the `doctor_alert` template to a member's phone or to a bare number (the delegate, the ops line). */
export const whatsappNotifier: Notifier = {
  name: 'whatsapp',
  async notify(a) {
    const r = render('doctor_alert', 'en', { clinic: a.clinicName });
    const to = a.recipient.kind === 'user' ? { userId: a.recipient.userId } : { phone: a.recipient.phone };
    const who = a.recipient.kind === 'user' ? a.recipient.userId : a.recipient.phone;
    await enqueue({
      to, clinicId: a.clinicId, side: 'doctor', language: 'en', class: 'alert', text: r.text, template: { name: 'doctor_alert', params: r.params },
      idempotencyKey: `alert:${a.flagId}:${a.step}:${who}`,
    });
  },
};

/** Web push to the member's devices: one fixed sentence, no patient data (push.ts). A bare number (the delegate, ops) has no login, so only WhatsApp reaches it. */
export const pushNotifier: Notifier = {
  name: 'push',
  async notify(a) {
    if (a.recipient.kind === 'user') await sendPush(a.recipient.userId, { kind: 'urgent' });
  },
};

const notifiers: Notifier[] = [whatsappNotifier, pushNotifier];
/** Adds a channel (more than WhatsApp and web push). Every alert goes through every registered notifier. */
export const registerNotifier = (n: Notifier) => void (notifiers.includes(n) || notifiers.push(n));
export const resetNotifiers = () => void notifiers.splice(0, notifiers.length, whatsappNotifier, pushNotifier);

async function send(a: UrgentAlert) {
  for (const n of notifiers) await n.notify(a).catch((e) => log.error('alert_failed', e, { channel: n.name, flagId: a.flagId, step: a.step }));
}

const MIN = 60_000;
/** Minutes after the previous step: the gaps between steps 1-2, 2-3, 3-4 and 4-5. */
const GAP = [5 * MIN, 5 * MIN, 5 * MIN, 15 * MIN] as const;

/** When the clinic next opens, or null if it never does in the coming week. */
function nextOpening(status: OpdStatus, tz: string, now: Date): Date | null {
  if (!status.known || status.open || !status.next) return null;
  const [h, m] = status.next.time.split(':').map(Number);
  const [y, mo, d] = ymdIn(now, tz, status.next.daysAhead);
  return new Date(Math.max(zonedToUtc(y, mo, d, h, m, tz), now.getTime()));
}

function ymdIn(now: Date, tz: string, daysAhead: number): [number, number, number] {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + daysAhead));
  return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
}

type FlagRow = Pick<Flag, 'id' | 'clinicId' | 'escalationLevel' | 'nextEscalationAt' | 'createdAt'>;

export interface EscalationResult { alerts: number; deferred: number; ops: number }

/** Runs every ladder step that is due. The worker calls it every few seconds. */
export async function runEscalations(now = new Date()): Promise<EscalationResult> {
  const out: EscalationResult = { alerts: 0, deferred: 0, ops: 0 };
  const due = await db.flag.findMany({ where: { priority: 'P0', resolvedAt: null, acknowledgedAt: null, nextEscalationAt: { lte: now } }, orderBy: { nextEscalationAt: 'asc' }, take: 100 });
  for (const f of due) await step(f, now, out).catch((e) => log.error('escalation_failed', e, { flagId: f.id }));
  return out;
}

async function step(f: FlagRow, now: Date, out: EscalationResult) {
  const clinic = await db.clinic.findUniqueOrThrow({ where: { id: f.clinicId }, include: { memberships: { where: { status: 'ACTIVE', role: 'OWNER' }, include: { user: true } } } });
  const status = opdStatus(clinic, now);
  const closed = status.known && !status.open;
  const s = f.escalationLevel + 1;
  const scheduled = f.nextEscalationAt ?? now;
  const away = isAway(clinic, now);
  const delegate = delegatePhone(clinic);
  const owners = clinic.memberships.map((m) => m.user);
  // After hours an owner with alerts OFF is not woken. (The delegate, who took over on purpose, always is.)
  const reachable = owners.filter((u) => !closed || u.afterHoursAlerts);

  const claim = async (data: { escalationLevel: number; nextEscalationAt: Date | null }) =>
    (await db.flag.updateMany({ where: { id: f.id, escalationLevel: f.escalationLevel, resolvedAt: null, acknowledgedAt: null }, data })).count > 0;
  const defer = async (until: Date | null) => {
    if (until && (await db.flag.updateMany({ where: { id: f.id, escalationLevel: f.escalationLevel, resolvedAt: null, acknowledgedAt: null }, data: { nextEscalationAt: until } })).count) out.deferred++;
  };
  const base = { flagId: f.id, clinicId: clinic.id, clinicName: clinic.displayName || clinic.name || 'your clinic', step: s };
  const next = (afterStep: number) => (afterStep <= GAP.length ? new Date(scheduled.getTime() + GAP[afterStep - 1]) : null);

  if (s === 5) {
    // Ops is raised during clinic hours; otherwise at opening + 30 minutes. Unknown hours count as open (safer).
    if (closed) return defer(new Date((nextOpening(status, clinic.timezone, now) ?? new Date(now.getTime() + 60 * MIN)).getTime() + 30 * MIN));
    if (!(await claim({ escalationLevel: 5, nextEscalationAt: null }))) return;
    await db.opsEscalation.upsert({ where: { flagId: f.id }, create: { clinicId: clinic.id, flagId: f.id, afterHours: (() => { const st = opdStatus(clinic, f.createdAt); return st.known && !st.open; })() }, update: {} });
    await audit({ actorType: 'SYSTEM', clinicId: clinic.id, action: 'p0.ops_escalation', targetType: 'Flag', targetId: f.id });
    const ops = env.OPS_ALERT_PHONE ? normalizePhone(env.OPS_ALERT_PHONE) : null;
    if (ops) await send({ ...base, recipient: { kind: 'phone', phone: ops, role: 'ops' } });
    else log.warn('ops_alert_phone_not_set', { flagId: f.id });
    out.ops++;
    return;
  }

  const recipients: UrgentAlert['recipient'][] = [];
  if (s === 1 || s === 2 || s === 3) {
    if (away && delegate) recipients.push({ kind: 'phone', phone: delegate, role: 'delegate' });
    else for (const u of reachable) recipients.push({ kind: 'user', userId: u.id });
    if (s === 1 && !recipients.length && closed && !away) {
      // Alerts are off and the clinic is closed: the clock starts at opening (the interstitial shows then).
      const open = nextOpening(status, clinic.timezone, now);
      if (open) return defer(open);
    }
  } else {
    // 15 minutes: the owner, every doctor (the owner is the only doctor in the MVP) and the away delegate.
    for (const u of reachable) recipients.push({ kind: 'user', userId: u.id });
    if (away && delegate) recipients.push({ kind: 'phone', phone: delegate, role: 'delegate' });
  }
  if (!(await claim({ escalationLevel: s, nextEscalationAt: next(s) }))) return;
  for (const r of recipients) {
    await send({ ...base, recipient: r });
    out.alerts++;
  }
}

/** Resolving a flag also ends any escalation still running for it. */
export async function closeEscalation(flagId: string, now = new Date()) {
  await db.flag.updateMany({ where: { id: flagId }, data: { nextEscalationAt: null } });
  await db.opsEscalation.updateMany({ where: { flagId, resolvedAt: null }, data: { resolvedAt: now } });
}

