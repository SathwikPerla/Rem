import { coreLang } from '@rem/core';
import { T, type Item } from '@rem/core';
import { db } from '../db';
import type { Sender } from './sender';
import { LATE_MIN, visitItems } from '../helpers';
import { queueGroupReminder, slotTime, type SlotDose } from '../reminders';
import { fill } from './safety';
import { R } from './lifecycleStrings';
import { B } from './strings';
import type { MenuCtx } from './menu';
import { skipGroup, snoozeGroup, takeGroup, tellPartnerPatientTook, type Awaiting } from './doses';

/** The patient's answers to a reminder (see bot/doses.ts for the rules). All of them act on a whole slot. */

export type DoseIntent = 'taken' | 'later' | 'skip';

/** "Taken" for every slot the person is being asked about. */
async function taken(c: MenuCtx, groups: Awaiting[], now: Date) {
  const rec = groups[0].rec;
  const lang = coreLang(rec.profile.language);
  let said = false;
  for (const a of groups) {
    const r = await takeGroup(a.group.id, 'patient', now);
    if (r === 'taken' || r === 'late') {
      if (!said) await c.say(T[lang].ackTaken, { cp: rec, lang });
      said = true;
      await tellPartnerPatientTook(a.group, a.rec, `r:${c.messageId}`);
    } else if (!said) {
      said = true;
      await c.say(r === 'already' ? B[lang].alreadyNoted : B[lang].reminderClosed, { cp: rec, lang });
    }
  }
}

export async function applyDose(c: MenuCtx, intent: DoseIntent, groups: Awaiting[], now = new Date()) {
  const { rec, group } = groups[0];
  const lang = coreLang(rec.profile.language);
  if (intent === 'taken') return taken(c, groups, now);
  if (intent === 'later') {
    const r = await snoozeGroup(group, rec, now);
    return void (await c.say(r === 'none' ? R[lang].noMoreReminders : fill(R[lang].remindAt, { time: slotTime(r.at, rec.timezone, lang) }), { cp: rec, lang }));
  }
  await skipGroup(group, now);
  await c.say(B[lang].noted, { cp: rec, lang });
}

/** A bare "ok" or "yes" is never counted as taken (rule 3): ask, with the two buttons. */
export async function askTaken(c: MenuCtx, groups: Awaiting[]) {
  const { group, rec } = groups[0];
  const lang = coreLang(rec.profile.language);
  const time = slotTime(group.scheduledAt, rec.timezone, lang);
  await c.say(fill(B[lang].askTaken, { time }), { cp: rec, lang, buttons: [{ id: `dose:${group.id}:taken`, title: T[lang].taken }, { id: `dose:${group.id}:no`, title: B[lang].notYet }] });
}

/** A button on a reminder. Tied to the sender: a button for a slot that is not this phone's is ignored. */
export async function doseButton(c: MenuCtx, groupId: string, action: string, sender: Sender, now = new Date()) {
  const group = await db.reminderGroup.findUnique({ where: { id: groupId }, include: { doseEvents: true } });
  const rec = group && sender.people.find((r) => r.id === group.clinicPatientId);
  if (!group || !rec || rec.messagingConsent !== 'given') return;
  const lang = coreLang(rec.profile.language);
  if (action === 'no') return void (await c.say(B[lang].noted, { cp: rec, lang }));
  const a = [{ group, rec, profileId: rec.profileId }];
  if (action === 'taken') return taken(c, a, now);
  // Remind later on a slot that has already closed or been answered never changes anything (5.5).
  if (action === 'later') {
    if (group.status === 'taken') return void (await c.say(B[lang].alreadyNoted, { cp: rec, lang }));
    if (group.status !== 'pending') return void (await c.say(B[lang].reminderClosed, { cp: rec, lang }));
    await applyDose(c, 'later', a, now);
  }
}

/** A thumbs-up or tick on a reminder means taken. */
export async function reactionToReminder(c: MenuCtx, reactedTo: string, sender: Sender, now = new Date()) {
  const msg = await db.message.findUnique({ where: { waMessageId: reactedTo }, select: { reminderGroupId: true } });
  if (msg?.reminderGroupId) await doseButton(c, msg.reminderGroupId, 'taken', sender, now);
}

/** "Hi" with a reminder waiting: resend it with its buttons. */
export async function resendReminders(groups: Awaiting[], key: string): Promise<boolean> {
  let any = false;
  for (const a of groups.filter((x) => x.group.status === 'pending')) {
    const doses = a.group.doseEvents.filter((d) => d.status === 'pending');
    const visits = new Map<string, Item[]>();
    for (const v of await db.visit.findMany({ where: { id: { in: [...new Set(doses.map((d) => d.visitId))] } } })) visits.set(v.id, visitItems(v));
    const rows: SlotDose[] = doses.flatMap((dose) => {
      const item = visits.get(dose.visitId)?.find((i) => i.id === dose.itemId);
      return item ? [{ dose, item }] : [];
    });
    if (!rows.length) continue;
    await queueGroupReminder(a.rec, a.group, rows, { repeat: true, expiresAt: new Date(Date.now() + LATE_MIN * 60_000), key: `${key}:${a.group.id}` });
    any = true;
  }
  return any;
}

