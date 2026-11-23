import cron from 'node-cron';
import { T, fill, fmtLocal, followupReminderText, medLabel, reminderLine } from '../src/lib/i18n';
import type { DoseSlot, Lang } from '../src/types';
import { env } from './config';
import { db } from './db';
import { REPEAT_MIN, MISSED_MIN, addFlag, itemsOf, minutes, partnerLanguage } from './helpers';
import { deliver } from './messaging';

/**
 * One pass over everything due. Safe to run twice or after a restart: each step is a conditional
 * update ("only if still in the state I read"), and only the winner sends the message.
 */
export async function tick(now = new Date(), speed = env.REMINDER_SPEED) {
  const repeat = minutes(REPEAT_MIN, speed);
  const missedAfter = minutes(MISSED_MIN, speed);
  const due = await db.doseEvent.findMany({
    where: { status: 'pending', scheduledTime: { lte: now }, patient: { consent: 'given' } },
    include: { patient: true, visit: { include: { doctor: true } } },
    orderBy: { scheduledTime: 'asc' },
    take: 500,
  });

  for (const ev of due) {
    const p = ev.patient;
    const lang = p.language as Lang;
    const item = itemsOf(ev.visit.items).find((i) => i.id === ev.itemId);
    if (!item) continue;
    const t = ev.scheduledTime.getTime();
    const s = T[lang];

    if (ev.tracked && now.getTime() >= t + missedAfter) {
      const won = await db.doseEvent.updateMany({ where: { id: ev.id, status: 'pending' }, data: { status: 'missed' } });
      if (won.count) {
        await addFlag({ kind: 'missed', patientId: p.id, doctorId: ev.visit.doctorId, text: `${p.name} missed ${medLabel(item)} (${new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}). No confirmation in 2 hours.` });
      }
      continue;
    }

    const nextAt = ev.nextAt?.getTime() ?? t;
    let stillPending = true;
    if (now.getTime() >= nextAt) {
      const won = await db.doseEvent.updateMany({
        where: { id: ev.id, status: 'pending', remindersSent: ev.remindersSent },
        data: { remindersSent: ev.remindersSent + 1, nextAt: new Date(now.getTime() + repeat), ...(ev.tracked ? {} : { status: 'taken' }) },
      });
      if (won.count) {
        const entry = ev.entry as unknown as DoseSlot;
        if (!ev.tracked) {
          stillPending = false;
          await deliver(p, 'patient', { template: 'followup', text: followupReminderText(item, ev.visit.doctor.name, lang) });
        } else {
          await deliver(p, 'patient', {
            template: 'dose_reminder',
            text: reminderLine(item, entry, lang),
            buttons: [
              { id: `dose:${ev.id}:taken`, title: item.type === 'routine' ? s.done : s.taken },
              { id: `dose:${ev.id}:later`, title: s.remindLater },
            ],
            doseEventId: ev.id,
          });
        }
      }
    }

    // The partner is asked 15 minutes after the dose and every 15 minutes after, whatever the patient snoozes.
    const partnerAt = ev.partnerNextAt?.getTime() ?? t + repeat;
    if (stillPending && ev.tracked && p.companionOn && p.companionName && p.companionPhoneEnc && now.getTime() >= partnerAt) {
      const won = await db.doseEvent.updateMany({
        where: { id: ev.id, status: 'pending', partnerNextAt: ev.partnerNextAt },
        data: { partnerNextAt: new Date(now.getTime() + repeat) },
      });
      if (won.count) {
        const pl = partnerLanguage(p);
        const entry = ev.entry as unknown as DoseSlot;
        await deliver(p, 'partner', {
          template: 'partner_check',
          text: fill(T[pl].partnerCheck, { patient: p.name, medicine: medLabel(item, pl), time: fmtLocal(entry.time, pl) }),
          buttons: [
            { id: `dose:${ev.id}:yes`, title: T[pl].yes },
            { id: `dose:${ev.id}:no`, title: T[pl].no },
          ],
          doseEventId: ev.id,
        }, pl);
      }
    }
  }
}

let started = false;
export function startScheduler() {
  if (started) return;
  started = true;
  const run = () => tick().catch((e) => console.error('[scheduler]', e instanceof Error ? e.message : e));
  void run();
  // Every minute normally; every 5 seconds when REMINDER_SPEED is raised for live testing.
  if (env.REMINDER_SPEED > 1) setInterval(run, 5000);
  else cron.schedule('* * * * *', run);
}
