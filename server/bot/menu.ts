import { DEFAULT_PRIVACY_URL, T, fill as fillCore, fmtLocal, medLabel, type DoseSlot, type Lang } from '@rem/core';
import { audit } from '../audit';
import { grantSharing, hasSharing, revokeSharing } from '../consent';
import { db } from '../db';
import { addFlag, firstName, partnerName, patientName, visitItems, patientLanguage } from '../helpers';
import { opdStatus } from '../hours';
import { sendTo, type Button } from '../outbox';
import { sendPlanMessages } from '../plan';
import { patientRemoves } from '../partner';
import { requestErasure } from '../retention';
import { env } from '../config';
import { S } from '../strings';
import type { PatientRec } from '../people';
import { B, LANG_OWN } from './strings';
import { fitTitle, type FlowCtx } from './consentFlow';
import { MENU_ORDER, type CommandIntent } from './intents';
import { availabilityLines } from '../away';
import { fill, hoursLines } from './safety';
import { clinicLabel, doctorNameFor } from './sender';
import { pilotLanguages } from '../config';

export interface Person { profileId: string; name: string; language: Lang; confirmed: boolean; records: PatientRec[] }
export interface MenuCtx extends FlowCtx { lang: Lang; contactId: string }

const DAY_MS = 86_400_000;

// ───────────────── the list message ─────────────────

export async function sendMenu(c: MenuCtx, person: Person) {
  const lang = person.language;
  const rows = MENU_ORDER.map((k) => ({ id: `menu:${k}`, title: B[lang].menu[menuKey(k)] }));
  await c.say(fill(B[lang].menuBody, { name: firstName(person.name) }), { cp: person.records[0], lang, buttons: rows, attachment: 'list' });
}

const menuKey = (k: CommandIntent): keyof typeof B.en.menu =>
  ({ today: 'today', plan: 'plan', message_doctor: 'messageDoctor', records: 'records', sharing: 'sharing', helper: 'helper', language: 'language', stop_reminders: 'stop', help: 'help' } as Record<string, keyof typeof B.en.menu>)[k];

/** One person for an action, or a "For whom?" question when the phone holds several. Returns null while waiting for the answer. */
export async function choosePerson(c: MenuCtx, persons: Person[], action: string): Promise<Person | null> {
  if (persons.length === 1) return persons[0];
  const lang = c.lang;
  const buttons: Button[] = persons.slice(0, 3).map((p) => ({ id: `person:${p.profileId}:${action}`, title: fitTitle(firstName(p.name), 20) }));
  await c.say(B[lang].whose, { cp: persons[0].records[0], lang, buttons });
  return null;
}

// ───────────────── course state ─────────────────

export async function courseState(rec: Pick<PatientRec, 'id'>) {
  const doses = await db.doseEvent.findMany({ where: { clinicPatientId: rec.id }, select: { status: true, scheduledTime: true } });
  const planned = await db.visit.count({ where: { clinicPatientId: rec.id, planSentAt: { not: null } } });
  const open = doses.some((d) => d.status === 'pending' || d.status === 'paused');
  const last = doses.reduce<Date | null>((m, d) => (!m || d.scheduledTime > m ? d.scheduledTime : m), null);
  return { planned: planned > 0, active: open, endedOn: !open && planned > 0 ? last : null };
}

export const fmtDate = (d: Date, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' }).format(d);

// ───────────────── menu rows ─────────────────

/** Local start and end of "today" in a time zone. */
function dayRange(tz: string, now: Date): [Date, Date] {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const guess = new Date(`${ymd}T00:00:00Z`);
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(guess);
  const n = (t: string) => Number(p.find((x) => x.type === t)!.value);
  const offset = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - guess.getTime();
  const start = new Date(guess.getTime() - offset);
  return [start, new Date(start.getTime() + DAY_MS)];
}

export async function showToday(c: MenuCtx, person: Person, now: Date) {
  const lang = person.language;
  const lines: { at: number; text: string; done: boolean }[] = [];
  for (const rec of person.records) {
    const [from, to] = dayRange(rec.timezone, now);
    const doses = await db.doseEvent.findMany({ where: { clinicPatientId: rec.id, tracked: true, scheduledTime: { gte: from, lt: to }, status: { notIn: ['paused', 'cancelled', 'superseded', 'closed', 'undelivered'] } }, include: { visit: true }, orderBy: { scheduledTime: 'asc' } });
    for (const d of doses) {
      const it = visitItems(d.visit).find((i) => i.id === d.itemId);
      if (!it) continue;
      const done = d.status === 'taken' || d.status === 'taken_late';
      const icon = done ? '✅' : d.status === 'missed' || d.status === 'skipped' ? '❌' : '⏳';
      lines.push({ at: d.scheduledTime.getTime(), done, text: `${icon} ${fmtLocal((d.entry as unknown as DoseSlot).time, lang)} · ${medLabel(it, lang)}` });
    }
  }
  lines.sort((a, b) => a.at - b.at);
  const header = fill(B[lang].todayHeader, { date: fmtDate(now, person.records[0].clinic.timezone) });
  const body = lines.length ? [header, ...lines.map((l) => l.text), ...(lines.every((l) => l.done) ? [B[lang].todayAllDone] : [])].join('\n') : `${header}\n${B[lang].todayNone}`;
  await c.say(body, { cp: person.records[0], lang });
}

/** "My plan": every active plan, in full, with a new idempotency key so a resend is really sent. */
export async function showPlan(c: MenuCtx & { messageId: string }, person: Person) {
  const lang = person.language;
  let any = false;
  for (const rec of person.records.filter((r) => r.messagingConsent === 'given')) {
    const visit = await db.visit.findFirst({ where: { clinicPatientId: rec.id, status: 'active', planSentAt: { not: null } }, orderBy: { date: 'desc' }, include: { doctor: true } });
    if (!visit) continue;
    any = true;
    await sendPlanMessages(rec, visit, visit.doctor, `resend:${c.messageId}:${visit.id}`);
  }
  if (!any) await c.say(B[lang].planNone, { cp: person.records[0], lang });
}

/** "My records": one PDF per clinic, in the patient's language, built by the worker when it sends. */
export async function sendRecords(c: MenuCtx & { messageId: string }, person: Person) {
  const lang = person.language;
  let sent = 0;
  await audit({ actorType: 'CONTACT', actorId: c.contactId, clinicId: person.records[0].clinicId, action: 'records.export', targetType: 'Profile', targetId: person.profileId });
  for (const rec of person.records) {
    if (!(await db.visit.count({ where: { clinicPatientId: rec.id } }))) continue;
    await sendTo(rec, 'patient', { class: 'reply', text: S[lang].recordsCaption, attachment: 'records_pdf', language: lang, idempotencyKey: `records:${c.messageId}:${rec.id}` });
    sent++;
  }
  if (!sent) await c.say(S[lang].recordsNone, { cp: person.records[0], lang });
}

export async function showSharing(c: MenuCtx, person: Person) {
  const lang = person.language;
  const rows: { rec: PatientRec; shared: boolean }[] = [];
  for (const rec of person.records) rows.push({ rec, shared: await hasSharing(person.profileId, rec.clinicId) });
  if (!rows.length) return void (await c.say(B[lang].sharingNone, { cp: person.records[0], lang }));
  const line = async (r: (typeof rows)[number]) => fill(B[lang].sharingOne, { doctor: await doctorNameFor(r.rec), clinic: clinicLabel(r.rec), status: r.shared ? B[lang].sharingYes : B[lang].sharingNo });
  if (rows.length === 1) {
    const r = rows[0];
    return void (await c.say(await line(r), { cp: r.rec, lang, buttons: [{ id: `share:${r.rec.id}:${r.shared ? 'off' : 'on'}`, title: r.shared ? B[lang].sharingStop : B[lang].sharingStart }] }));
  }
  const list = (await Promise.all(rows.map(async (r, i) => `${i + 1}. ${await line(r)}`))).join('\n');
  await c.say(fill(B[lang].sharingMany, { list }), { cp: rows[0].rec, lang, attachment: 'list', buttons: rows.slice(0, 10).map((r, i) => ({ id: `share:${r.rec.id}:${r.shared ? 'off' : 'on'}`, title: fitTitle(`${r.shared ? '✓' : '✗'} ${i + 1}. ${clinicLabel(r.rec)}`, 24) })) });
}

/** The patient's own choice for one clinic (rule 4). */
export async function setSharing(c: MenuCtx, rec: PatientRec, on: boolean) {
  const lang = patientLanguage(rec);
  const doctor = await doctorNameFor(rec);
  if (on) await grantSharing(rec.profileId, rec.clinicId, 'MENU', lang, 'WHATSAPP_BUTTON');
  else await revokeSharing(rec.profileId, rec.clinicId, lang);
  await c.say(fillCore(on ? T[lang].shareOn : T[lang].shareOff, { doctor }), { cp: rec, lang });
}

export async function showHelper(c: MenuCtx, person: Person) {
  const lang = person.language;
  const rec = person.records.find((r) => (r.partnerStatus === 'active' || r.partnerStatus === 'awaiting_partner') && partnerName(r));
  if (!rec) return void (await c.say(B[lang].helperNone, { cp: person.records[0], lang }));
  await c.say(fill(B[lang].helperLine, { partner: partnerName(rec)! }), { cp: rec, lang, buttons: [{ id: `helper:${rec.id}:remove`, title: B[lang].helperRemove }] });
}

/** Removing the helper: pending checks stop, the partner's number is removed and both people get a neutral note (partner.ts). */
export async function removeHelper(c: MenuCtx, rec: PatientRec) {
  const lang = patientLanguage(rec);
  const partner = partnerName(rec) ?? '';
  await patientRemoves(rec, c.messageId);
  await c.say(fill(B[lang].helperRemoved, { partner }), { cp: rec, lang });
}

export async function showLanguages(c: MenuCtx, person: Person) {
  const lang = person.language;
  await c.say(B[lang].chooseLanguage, { cp: person.records[0], lang, attachment: 'list', buttons: pilotLanguages().map((l) => ({ id: `lang:${person.profileId}:${l}`, title: LANG_OWN[l] })) });
}

/** Language belongs to the person (rule 5); the confirmation is sent in the new language. */
export async function setLanguage(c: MenuCtx, person: Person, lang: Lang) {
  if (!pilotLanguages().includes(lang)) return; // only languages with reviewed text can be chosen
  await db.profile.update({ where: { id: person.profileId }, data: { language: lang } });
  await c.say(fill(B[lang].languageChanged, { language: LANG_OWN[lang] }), { cp: person.records[0], lang });
}

export async function askStop(c: MenuCtx, person: Person) {
  const lang = person.language;
  await c.say(B[lang].stopAsk, { cp: person.records[0], lang, buttons: [{ id: 'stop:yes', title: B[lang].stopYes }, { id: 'stop:keep', title: B[lang].stopKeep }] });
}

export async function showHelp(c: MenuCtx, person: Person) {
  const lang = person.language;
  const rec = person.records[0];
  const st = opdStatus(rec.clinic);
  const hours = st.known ? (st.open ? '' : hoursLines([rec], lang, new Date()).join(' ')) : '';
  await c.say(`${fill(B[lang].helpText, { url: env.PRIVACY_URL ?? DEFAULT_PRIVACY_URL, contact: env.GRIEVANCE_CONTACT, clinic: clinicLabel(rec), phone: rec.clinic.phone ?? '', hours }).replace(/\s+\./g, '.').trim()}\n${B[lang].helpDelete}`, { cp: rec, lang });
}

// ───────────────── message my doctor ─────────────────

/** Clinics this person can still write to: an active plan, or one that ended within 90 days. */
export async function writableClinics(person: Person, now: Date): Promise<PatientRec[]> {
  const out: PatientRec[] = [];
  for (const rec of person.records.filter((r) => r.messagingConsent === 'given')) {
    const st = await courseState(rec);
    if (st.active || (st.endedOn && now.getTime() - st.endedOn.getTime() <= 90 * DAY_MS)) out.push(rec);
  }
  return out;
}

export async function startMessageDoctor(c: MenuCtx, person: Person, now: Date) {
  const lang = person.language;
  const clinics = await writableClinics(person, now);
  if (!clinics.length) return void (await c.say(B[lang].messageNone, { cp: person.records[0], lang }));
  if (clinics.length > 1) {
    const buttons: Button[] = await Promise.all(clinics.slice(0, 3).map(async (r) => ({ id: `doc:${r.id}`, title: fitTitle(await doctorNameFor(r), 20) })));
    return void (await c.say(B[lang].whichDoctor, { cp: clinics[0], lang, buttons }));
  }
  await awaitMessage(c, clinics[0]);
}

export async function awaitMessage(c: MenuCtx, rec: PatientRec) {
  const lang = patientLanguage(rec);
  await db.contact.update({ where: { id: c.contactId }, data: { awaiting: `message:${rec.id}`, awaitingAt: new Date() } });
  await c.say(fill(B[lang].typeMessage, { doctor: await doctorNameFor(rec) }), { cp: rec, lang });
}

/** Free text a patient wrote for the doctor: a P1 directed message, and an honest reply (with the clinic-hours line out of hours). */
export async function forwardToDoctor(c: MenuCtx & { text: string }, rec: PatientRec, now: Date, kind: 'directed' | 'question' = 'directed') {
  const lang = patientLanguage(rec);
  await addFlag({ kind, clinicId: rec.clinicId, clinicPatientId: rec.id, text: `${patientName(rec)}: "${c.text}"`, messageId: c.messageId });
  const doctor = await doctorNameFor(rec);
  // A medical question is never answered ("Please ask Dr X. I have told the doctor."); a message the patient chose to send says it was sent and where 108 is.
  const lines = [kind === 'question' ? `${fillCore(T[lang].medical, { doctor })}\n${T[lang].emergency}` : fill(B[lang].directedSent, { doctor }), ...(await availabilityLines([rec], lang, now))];
  await c.say(lines.join('\n'), { cp: rec, lang });
}

// ───────────────── delete my data ─────────────────

export async function askDelete(c: MenuCtx, person: Person) {
  const lang = person.language;
  await c.say(fill(B[lang].deleteAsk, { name: person.name }), { cp: person.records[0], lang, buttons: [{ id: `del:${person.profileId}:yes`, title: B[lang].deleteYes }, { id: `del:${person.profileId}:no`, title: B[lang].deleteNo }] });
}

export async function confirmDelete(c: MenuCtx, person: Person) {
  const lang = person.language;
  const open = await db.dataRequest.count({ where: { profileId: person.profileId, kind: 'ERASURE', status: { in: ['RECEIVED', 'VERIFIED'] } } });
  if (!open) {
    await requestErasure({ contactId: c.contactId, profileId: person.profileId, channel: 'whatsapp' });
    for (const rec of person.records) await addFlag({ kind: 'data_request', clinicId: rec.clinicId, clinicPatientId: rec.id, text: 'The patient asked to delete their Rem data. It will be deleted in 48 hours unless they cancel. Your own prescription record is not affected.' });
  }
  await c.say(B[lang].deleteScheduled, { cp: person.records[0], lang });
}
