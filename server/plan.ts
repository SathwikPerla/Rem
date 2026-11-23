import { T, fill, planLine } from '../src/lib/i18n';
import { buildDoseDrafts } from '../src/lib/schedule';
import type { Lang } from '../src/types';
import { db } from './db';
import type { Doctor, Patient, Visit } from './generated/client';
import { itemsOf, partnerLanguage } from './helpers';
import { deliver, sendAudioNote } from './messaging';
import { S } from './strings';
import { synthesize } from './tts';

const CHUNK = 850;

/** Plan lines grouped so no single message (or template parameter) is cut off: a medicine must never be dropped. */
export function planChunks(greeting: string, lines: string[], footer: string): string[] {
  const chunks: string[] = [];
  let cur = greeting;
  for (const line of lines) {
    if (cur.length + line.length + 1 > CHUNK && cur !== greeting) {
      chunks.push(cur);
      cur = '';
    }
    cur += (cur ? '\n' : '') + line;
  }
  cur += `\n\n${footer}`;
  chunks.push(cur);
  return chunks;
}

export async function sendConsentRequest(p: Patient, d: Doctor) {
  const lang = p.language as Lang;
  let text = fill(S[lang].consent, { doctor: d.name, clinic: d.clinic || d.name });
  if (p.companionOn && p.companionName) text += ' ' + fill(S[lang].consentPartner, { partner: p.companionName });
  await deliver(p, 'patient', {
    template: 'consent',
    text,
    buttons: [
      { id: `consent:${p.id}:yes`, title: S[lang].agree },
      { id: `consent:${p.id}:no`, title: S[lang].decline },
    ],
  });
}

/** Greeting, numbered plan, voice note, partner intro, then the reminder schedule. Only after consent (rule 4). */
export async function sendPlan(p: Patient, visit: Visit, d: Doctor) {
  const lang = p.language as Lang;
  const s = T[lang];
  const items = itemsOf(visit.items);
  const order = { medicine: 0, routine: 1, followup: 2 } as const;
  const sorted = [...items].sort((a, b) => order[a.type] - order[b.type]);
  const greeting = fill(s.greeting, { patient: p.name, doctor: d.name });
  const lines = sorted.map((it, i) => `${i + 1}. ${planLine(it, lang)}`);
  const footer = fill(s.planFooter, { taken: s.taken });
  for (const text of planChunks(greeting, lines, footer)) await deliver(p, 'patient', { template: 'plan', text });

  const voice = await synthesize([greeting, ...lines, footer].join('\n'), lang);
  if (voice) await sendAudioNote(p, voice);

  if (p.companionOn && p.companionName) {
    const pl = partnerLanguage(p);
    await deliver(p, 'partner', { template: 'partner_intro', text: fill(T[pl].partnerIntro, { partner: p.companionName, patient: p.name, doctor: d.name }) }, pl);
  }

  const now = Date.now();
  await db.doseEvent.createMany({
    data: buildDoseDrafts(items, now, now).map((x) => ({
      itemId: x.itemId, visitId: visit.id, patientId: p.id, scheduledTime: new Date(x.scheduledTime), entry: x.entry as object, tracked: x.tracked,
    })),
  });
  await db.visit.update({ where: { id: visit.id }, data: { planSent: true } });
}

/** Patient tapped "I agree": grant this doctor access to history and send every held plan. */
export async function onConsentGiven(p: Patient) {
  const updated = await db.patient.update({ where: { id: p.id }, data: { consent: 'given', consentAt: new Date() } });
  const held = await db.visit.findMany({ where: { patientId: p.id, planSent: false }, include: { doctor: true }, orderBy: { date: 'asc' } });
  for (const v of held) {
    await db.sharingGrant.upsert({ where: { patientId_doctorId: { patientId: p.id, doctorId: v.doctorId } }, create: { patientId: p.id, doctorId: v.doctorId }, update: {} });
    await sendPlan(updated, v, v.doctor);
  }
  return held.length;
}
