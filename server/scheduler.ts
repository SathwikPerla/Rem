import { inWindow, localParts, medLabel, type Item } from '@rem/core';
import { env } from './config';
import { hasSharing } from './consent';
import { db } from './db';
import type { Prisma } from './generated/client';
import { LATE_MIN, MISSED_MIN, PARTNER_MIN, REPEAT_MIN, hasActivePartner, minutes, patientName, raiseIncident, visitItems } from './helpers';
import { log } from './log';
import { patientInclude } from './people';
import { queueFollowupReminder, queueGroupReminder, queuePartnerCheck, queueRoutineReminder, type SlotDose } from './reminders';
import { settleGroups } from './doses';

/**
 * The reminder scheduler (PRODUCT_PLAN 5.3, F6). One pass over every ReminderGroup that is due; the worker runs it every minute. Safe to run twice
 * or after a restart: every step is a conditional update ("only if still in the state I read"), only the winner queues the message, and every
 * message carries an idempotency key.
 *
 * The timeline of one medicine slot at time T (all times after T; `speed` only compresses it for live testing):
 *   0     first reminder (even inside quiet hours: the doctor chose the time). Up to T+60 if the worker was late, showing the original time; after that undelivered.
 *   +30   one repeat, unless "Remind later" moved it, and never inside quiet hours (22:00 to 07:00 in the patient's zone)
 *   +45   one partner check, only for an opted-in partner, never inside quiet hours
 *   +120  silently marked missed (no message), counted toward a streak. A reminder that never reached the person is undelivered, not missed.
 * A repeat or a partner check that would land after a late first reminder waits for its own gap (15 min after the first for the partner,
 * 30 min for the repeat), so a late reminder is not followed straight away by its repeat.
 * Routines and follow-ups get one reminder: a routine has a Done button, no repeats and is never flagged; a follow-up is sent once.
 */

export interface Timings { repeat: number; partner: number; missed: number; late: number }
export const timings = (speed = env.REMINDER_SPEED): Timings => ({
  repeat: minutes(REPEAT_MIN, speed), partner: minutes(PARTNER_MIN, speed), missed: minutes(MISSED_MIN, speed), late: minutes(LATE_MIN, speed),
});

const BATCH = 500;
const MAX_BATCHES = 20;
const DAY = 24 * 3_600_000;
/** After this many days of failed deliveries a phone is "unreachable": reminders pause until the person writes again. */
export const UNREACHABLE_DAYS = 3;

export const inQuietHours = (p: { timezone: string; quietStart: string; quietEnd: string }, at: Date) => inWindow(at.getTime(), p.timezone, p.quietStart, p.quietEnd);

const groupInclude = { clinicPatient: { include: patientInclude }, doseEvents: { where: { status: 'pending' as const } } } satisfies Prisma.ReminderGroupInclude;
type Group = Prisma.ReminderGroupGetPayload<{ include: typeof groupInclude }>;

export interface TickResult { groups: number }

export async function tick(now = new Date(), speed = env.REMINDER_SPEED): Promise<TickResult> {
  const t = timings(speed);
  const seen: string[] = [];
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const due = await db.reminderGroup.findMany({
      where: {
        status: 'pending', nextActionAt: { lte: now }, id: { notIn: seen },
        clinicPatient: { messagingConsent: 'given', archivedAt: null, deceasedAt: null, numberLockedAt: null, profile: { contact: { optedOutAt: null, erasedAt: null } } },
      },
      include: groupInclude, orderBy: { nextActionAt: 'asc' }, take: BATCH,
    });
    if (!due.length) break;
    const visits = new Map<string, Item[]>();
    const doctors = new Map<string, string>();
    const ids = [...new Set(due.flatMap((g) => g.doseEvents.map((d) => d.visitId)))];
    for (const v of await db.visit.findMany({ where: { id: { in: ids } }, include: { doctor: { select: { name: true } } } })) {
      visits.set(v.id, visitItems(v));
      doctors.set(v.id, v.doctor.name);
    }
    for (const g of due) {
      seen.push(g.id);
      // One broken reminder (say a name too long for its template) must not stop everyone else's.
      await processGroup(g, visits, doctors, now, t).catch((e) => log.error('reminder_failed', e, { groupId: g.id }));
    }
    if (due.length < BATCH) break;
  }
  await flagUnreachable(now);
  return { groups: seen.length };
}

function rowsOf(g: Group, visits: Map<string, Item[]>): SlotDose[] {
  const rows: SlotDose[] = [];
  for (const dose of g.doseEvents) {
    const item = visits.get(dose.visitId)?.find((i) => i.id === dose.itemId);
    if (item) rows.push({ dose, item });
  }
  return rows;
}

async function processGroup(g: Group, visits: Map<string, Item[]>, doctors: Map<string, string>, now: Date, t: Timings) {
  const p = g.clinicPatient;
  const T = g.scheduledAt.getTime();
  if (!g.doseEvents.length) return void (await settleGroups([g.id]));
  const rows = rowsOf(g, visits);
  const nowMs = now.getTime();
  const contact = p.profile.contact;
  const unreachable = !!contact.unreachableSince && nowMs - contact.unreachableSince.getTime() >= UNREACHABLE_DAYS * DAY;

  // Never reached the person (the worker was down for too long, or their phone is unreachable): undelivered, not a patient miss.
  if (g.remindersSent === 0 && (unreachable || nowMs > T + t.late)) {
    return void (await finish(g, 'undelivered', 'undelivered', unreachable ? undefined : { clinicId: p.clinicId }));
  }
  if (nowMs >= T + t.missed) return void (await finalize(g));

  let sent = g.remindersSent;
  let firstSentAt = g.firstSentAt;
  let partnerNextAt = g.partnerNextAt;
  let snoozeUntil = g.snoozeUntil;

  // 1. the first reminder
  if (sent === 0 && nowMs >= T) {
    const won = await db.reminderGroup.updateMany({ where: { id: g.id, status: 'pending', remindersSent: 0 }, data: { remindersSent: g.kind === 'medicine' ? 1 : 2, firstSentAt: now } });
    if (won.count) {
      firstSentAt = now;
      await db.doseEvent.updateMany({ where: { id: { in: g.doseEvents.map((d) => d.id) } }, data: { remindersSent: 1 } });
      const expiresAt = new Date(T + (g.kind === 'medicine' ? t.late : t.missed));
      if (g.kind === 'followup') {
        await queueFollowupReminder(p, doctors.get(g.doseEvents[0].visitId) ?? '', g, expiresAt);
        return void (await finish(g, 'closed', 'closed', undefined));
      }
      if (g.kind === 'routine') await queueRoutineReminder(p, g, rows, expiresAt);
      else {
        await queueGroupReminder(p, g, rows, { repeat: false, expiresAt });
        sent = 1;
        // The partner is asked at T+45, or 15 minutes after a late first reminder, whichever is later.
        if (hasActivePartner(p)) {
          partnerNextAt = new Date(Math.max(T + t.partner, nowMs + t.partner - t.repeat));
          await db.reminderGroup.updateMany({ where: { id: g.id }, data: { partnerNextAt } });
        }
      }
    } else return; // another worker has it
  }

  // 2. one repeat
  if (g.kind === 'medicine' && sent === 1) {
    const due = snoozeUntil ? snoozeUntil.getTime() : Math.max(T + t.repeat, (firstSentAt?.getTime() ?? T) + t.repeat);
    if (nowMs >= due) {
      const won = await db.reminderGroup.updateMany({ where: { id: g.id, status: 'pending', remindersSent: 1 }, data: { remindersSent: 2, snoozeUntil: null } });
      if (won.count) {
        sent = 2;
        snoozeUntil = null;
        // Inside quiet hours there is no repeat at all (a bedtime dose never repeats).
        if (!inQuietHours(p, now)) await queueGroupReminder(p, g, rows, { repeat: true, expiresAt: new Date(T + t.missed) });
      }
    }
  }

  // 3. one partner check (only that clinic's medicines: a group belongs to one clinic)
  if (g.kind === 'medicine' && partnerNextAt && nowMs >= partnerNextAt.getTime()) {
    const won = await db.reminderGroup.updateMany({ where: { id: g.id, status: 'pending', partnerNextAt }, data: { partnerNextAt: null } });
    if (won.count) {
      partnerNextAt = null;
      if (hasActivePartner(p) && !inQuietHours(p, now)) await queuePartnerCheck(p, g, rows);
    }
  }

  const next: number[] = [T + t.missed];
  if (sent === 0) next.push(T);
  if (sent === 1 && g.kind === 'medicine') next.push(snoozeUntil ? snoozeUntil.getTime() : Math.max(T + t.repeat, (firstSentAt?.getTime() ?? T) + t.repeat));
  if (partnerNextAt) next.push(partnerNextAt.getTime());
  await db.reminderGroup.updateMany({ where: { id: g.id, status: 'pending' }, data: { nextActionAt: new Date(Math.min(...next)) } });
}

/** T+120 with nothing confirmed. */
async function finalize(g: Group) {
  const p = g.clinicPatient;
  if (g.kind !== 'medicine') return void (await finish(g, 'closed', 'closed', undefined));
  // Missed only if the first reminder really went out. If it expired in the outbox or failed, the person never saw it: undelivered.
  const reached = await db.message.count({ where: { reminderGroupId: g.id, class: 'dose_first', status: { in: ['sent', 'delivered', 'read'] } } });
  if (!reached) return void (await finish(g, 'undelivered', 'undelivered', { clinicId: p.clinicId }));
  const won = await finish(g, 'missed', 'missed', undefined);
  if (won) await checkStreak(g.id);
}

/** Settles a group and its pending doses. Returns whether this call did it (a second worker or a late reply may have got there first). */
async function finish(g: Group, group: 'missed' | 'undelivered' | 'closed', dose: 'missed' | 'undelivered' | 'closed', outage: { clinicId: string } | undefined): Promise<boolean> {
  const won = await db.reminderGroup.updateMany({ where: { id: g.id, status: 'pending' }, data: { status: group, nextActionAt: null, partnerNextAt: null } });
  if (!won.count) return false;
  await db.doseEvent.updateMany({ where: { id: { in: g.doseEvents.map((d) => d.id) }, status: 'pending' }, data: { status: dose } });
  if (outage) await noteOutage(outage.clinicId, g.doseEvents.length);
  return true;
}

/** One batched admin flag per clinic per incident (PRODUCT_PLAN 5.3): doses that could not be delivered are counted into the open flag. */
async function noteOutage(clinicId: string, doses: number) {
  const count = (previous: string) => Number(previous.match(/(\d+) reminders?/)?.[1] ?? 0) + doses;
  const text = (n: number) => `${n} reminder${n === 1 ? '' : 's'} could not be delivered on time because WhatsApp or Rem was not sending. They were not counted as missed doses.`;
  await raiseIncident(`outage:${clinicId}`, { kind: 'delivery', clinicId, text: text(doses) }, 6 * 3_600_000, (prev) => text(count(prev)));
}

// ───────────────────────── missed-dose streak ─────────────────────────

const STREAK = 3;

/**
 * Three missed slots in a row raise one Missed (P2) flag, and only while the patient shares with this clinic (rule 4). A taken slot ends the
 * streak; a slot that was undelivered, cancelled or superseded is neither a miss nor a take and is skipped over. A streak that goes on raises no second flag.
 */
export async function checkStreak(groupId: string) {
  const g = await db.reminderGroup.findUnique({ where: { id: groupId }, include: { clinicPatient: { include: patientInclude } } });
  if (!g) return;
  const p = g.clinicPatient;
  const recent = await db.reminderGroup.findMany({
    where: { clinicPatientId: p.id, kind: 'medicine', status: { in: ['taken', 'partial', 'missed'] }, scheduledAt: { lte: g.scheduledAt } },
    orderBy: { scheduledAt: 'desc' }, take: 60, include: { doseEvents: true },
  });
  const run: typeof recent = [];
  for (const r of recent) {
    if (r.status !== 'missed') break;
    run.push(r);
  }
  if (run.length < STREAK) return;
  if (!(await hasSharing(p.profileId, p.clinicId))) return;
  const breaker = recent[run.length]?.id ?? 'start';
  const shown = run.slice(0, STREAK).reverse();
  const visits = new Map<string, Item[]>();
  for (const v of await db.visit.findMany({ where: { id: { in: [...new Set(shown.flatMap((r) => r.doseEvents.map((d) => d.visitId)))] } } })) visits.set(v.id, visitItems(v));
  const names = [...new Set(shown.flatMap((r) => r.doseEvents.map((d) => visits.get(d.visitId)?.find((i) => i.id === d.itemId)).filter((i): i is Item => !!i).map((i) => medLabel(i))))];
  const when = shown.map((r) => {
    const l = localParts(r.scheduledAt.getTime(), p.timezone);
    return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][l.weekday]} ${String(l.hour).padStart(2, '0')}:${String(l.minute).padStart(2, '0')}`;
  });
  await raiseIncident(`streak:${p.id}:${breaker}`, { kind: 'streak', clinicId: p.clinicId, clinicPatientId: p.id, text: `${patientName(p)} missed ${STREAK} in a row: ${names.join(' + ')}, ${when.join(', ')}.` }, 400 * DAY);
}

// ───────────────────────── unreachable phones ─────────────────────────

/** A phone whose deliveries have failed for 3 days: one admin flag per clinic per run of failures. Reminders pause until the person writes (touchContact clears it). */
async function flagUnreachable(now: Date) {
  const since = new Date(now.getTime() - UNREACHABLE_DAYS * DAY);
  const contacts = await db.contact.findMany({ where: { unreachableSince: { lte: since } }, select: { id: true, unreachableSince: true } });
  for (const c of contacts) {
    const records = await db.clinicPatient.findMany({ where: { profile: { contactId: c.id }, archivedAt: null, messagingConsent: 'given' }, include: patientInclude });
    for (const r of records) {
      await raiseIncident(`unreachable:${c.id}:${c.unreachableSince!.getTime()}`, {
        kind: 'delivery', clinicId: r.clinicId, clinicPatientId: r.id,
        text: `${patientName(r)}'s phone could not be reached for ${UNREACHABLE_DAYS} days. Reminders are paused until they write to Rem. Please check the number.`,
      }, 400 * DAY);
    }
  }
}

