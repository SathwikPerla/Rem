import { T, adviceLines, bareDoctorName, fill, planLine } from '@rem/core';
import { readNotes } from './healthDetails';
import { clinicLabel } from './bot/sender';
import { ttsConfigured } from './tts';
import { env } from './config';
import { db } from './db';
import { grantSharing, recordConsent } from './consent';
import type { User, Visit } from './generated/client';
import { firstName, patientLanguage, patientName, visitItems } from './helpers';
import { sendTo, windowOpen } from './outbox';
import { afterPlanSent } from './partner';
import { createSchedule } from './schedule';
import { applySupersede } from './supersede';
import { sentByHandOnly } from './share/offered';
import { loadPatient, type PatientRec } from './people';
import { render } from './templates';
import { S } from './strings';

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

/** The consent request (PRODUCT_PLAN 5.6, frozen text): sent as the `consent_request` template, or as the same text with buttons inside the window. */
export async function sendConsentRequest(p: PatientRec, d: User, kind: 'first' | 'nudge' = 'first', key?: string) {
  const lang = patientLanguage(p);
  const r = render('consent_request', lang, { doctor: bareDoctorName(d.name), clinic: clinicLabel(p), name: firstName(patientName(p)) });
  await sendTo(p, 'patient', {
    class: 'consent', text: r.text, template: { name: 'consent_request', params: r.params },
    buttons: [
      { id: `consent:${p.id}:yes`, title: r.buttons[0] },
      { id: `consent:${p.id}:no`, title: r.buttons[1] },
      { id: `consent:${p.id}:listen`, title: r.buttons[2] },
    ],
    idempotencyKey: key ?? `consent:${p.id}:${kind}:${p.consentRequestedAt?.getTime() ?? 'first'}`,
  });
  await db.clinicPatient.update({ where: { id: p.id }, data: kind === 'first' ? { consentRequestedAt: new Date(), consentNudgedAt: null, consentFlaggedAt: null } : { consentNudgedAt: new Date() } });
}

/** The confirmed plan in the patient's language: greeting, numbered medicine lines, then the doctor's accepted "eat", "avoid" and "what to do" lines. */
export function planParts(p: PatientRec, visit: Visit, d: User) {
  const lang = patientLanguage(p);
  const s = T[lang];
  const items = visitItems(visit);
  const order = { medicine: 0, routine: 1, followup: 2 } as const;
  const sorted = [...items].sort((a, b) => order[a.type] - order[b.type]);
  const greeting = fill(s.greeting, { patient: patientName(p), doctor: d.name });
  const lines = [...sorted.map((it, i) => `${i + 1}. ${planLine(it, lang)}`), ...adviceLines(readNotes(visit.notesEnc), lang)];
  const footer = fill(s.planFooter, { taken: s.taken });
  return { lang, s, greeting, lines, footer };
}

/**
 * The message a doctor sends by hand from their own WhatsApp (click to chat): what was confirmed, laid out under WhatsApp bold headings.
 * Headings are words Rem already has in the patient's language, so nothing is added to the advice. No footer: it promises reminders and a
 * "Taken" button, which a hand-sent message does not have. The issue has no translation, so only an English-language patient gets it.
 */
export function planShareText(p: PatientRec, visit: Visit, d: User): string {
  const { lang, s, greeting } = planParts(p, visit, d);
  const rx = S[lang].rx;
  const items = visitItems(visit);
  const notes = readNotes(visit.notesEnc);
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const said = (...groups: string[]) => notes.filter((n) => groups.includes(n.group)).map((n) => `• ${cap((lang !== 'en' && n.patientText) || n.text)}`);
  const block = (title: string, lines: string[], gap = '\n') => (lines.length ? `*${title.replace(/:\s*$/, '')}*\n${lines.join(gap)}` : '');
  // planLine reads "name — how often — when — how long": the name goes in bold and each other part on its own line.
  const medicines = items.filter((it) => it.type === 'medicine').map((it, i) => {
    const [name, ...how] = planLine(it, lang).split(' — ');
    return [`*${i + 1}. ${name}*`, ...how.map((h) => `• ${h}`)].join('\n');
  });
  const routines = items.filter((it) => it.type === 'routine').map((it) => `• ${planLine(it, lang)}`);
  const date = visit.date.toLocaleDateString(`${lang}-IN`, { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
  return [
    `*${p.clinic.displayName || p.clinic.name}*\n${d.name}\n${rx.date}: ${date}`,
    greeting,
    lang === 'en' ? block(rx.issue, said('problem', 'complaints')) : '',
    block(rx.medicines, medicines, '\n\n'),
    block(s.eatHeader, said('eat')),
    block(s.avoidHeader, said('avoid')),
    block(s.adviceHeader, [...said('advice'), ...routines]),
    block(rx.followUp, items.filter((it) => it.type === 'followup').map((it) => `• ${planLine(it, lang)}`)),
  ].filter(Boolean).join('\n\n');
}

/**
 * The full plan as messages in the patient's language: numbered lines (never cut), the doctor's accepted "avoid" and "what to do" lines,
 * then a voice note when text-to-speech is set up.
 */
export async function sendPlanMessages(p: PatientRec, visit: Visit, d: User, keyPrefix = `plan:${visit.id}`) {
  const { lang, s, greeting, lines, footer } = planParts(p, visit, d);
  const chunks = planChunks(greeting, lines, footer);
  for (const [i, text] of chunks.entries()) await sendTo(p, 'patient', { class: 'plan', text, idempotencyKey: `${keyPrefix}:${i}` });
  // The prescription as a PDF, right after the plan: what the doctor confirmed, in the patient's language, to keep or show a pharmacist.
  // With RX_CHANNEL=sms it went by SMS when the plan was released (rxSms.ts), so it is not sent twice.
  if (env.RX_CHANNEL === 'whatsapp') await sendTo(p, 'patient', { class: 'plan', text: fill(S[lang].rx.caption, { doctor: d.name }), attachment: 'rx_pdf', idempotencyKey: `${keyPrefix}:pdf` });
  // The text goes to Google's text-to-speech, so it carries only what a non-reader needs to hear: the first name, the doctor and the plan.
  const spoken = fill(s.greeting, { patient: firstName(patientName(p)), doctor: d.name });
  if (ttsConfigured()) await sendTo(p, 'patient', { class: 'plan', text: [spoken, ...lines, footer].join('\n'), attachment: 'voice', idempotencyKey: `${keyPrefix}:voice` });
}

/**
 * Plan for a patient who has consented. Window open: the full plan now. Window closed: only the `plan_ready` template; the full plan
 * follows when the patient taps "View plan" (sendHeldPlan). A plan that replaces earlier medicines (F14) goes out as `plan_update` instead:
 * "Dr X has made a change to your medicine reminders", then the plan itself. Either way the schedule starts, and an approved partner flow
 * begins once the patient's window is open (partner.ts): nobody but the patient is messaged before they agree.
 */
export async function sendPlan(p: PatientRec, visit: Visit, d: User) {
  if (sentByHandOnly(p.profile.language)) return void (await applySupersede(visit.id));
  const lang = patientLanguage(p);
  const open = windowOpen(p.profile.contact);
  const replaced = (await applySupersede(visit.id)) > 0;
  if (replaced) {
    const r = render('plan_update', lang, { doctor: bareDoctorName(d.name), clinic: clinicLabel(p) });
    if (open) {
      await sendTo(p, 'patient', { class: 'info', text: r.text, idempotencyKey: `plan:${visit.id}:update` });
      await sendPlanMessages(p, visit, d);
    } else {
      await sendTo(p, 'patient', { class: 'info', text: r.text, template: { name: 'plan_update', params: r.params }, buttons: [{ id: `plan:${visit.id}`, title: r.buttons[0] }], idempotencyKey: `plan:${visit.id}:update` });
    }
  } else if (open) {
    await sendPlanMessages(p, visit, d);
  } else {
    const r = render('plan_ready', lang, { doctor: bareDoctorName(d.name), clinic: clinicLabel(p), name: firstName(patientName(p)) });
    await sendTo(p, 'patient', { class: 'plan', text: r.text, template: { name: 'plan_ready', params: r.params }, buttons: [{ id: `plan:${visit.id}`, title: r.buttons[0] }], idempotencyKey: `plan:${visit.id}:ready` });
  }
  await createSchedule(p, visit);
  await db.visit.update({ where: { id: visit.id }, data: { planSentAt: new Date() } });
  if (open) await afterPlanSent(p);
}

/** The patient tapped "View plan" (or "View") on a template: the window is open now, so the full plan goes out. */
export async function sendHeldPlan(p: PatientRec, visitId: string) {
  const visit = await db.visit.findFirst({ where: { id: visitId, clinicPatientId: p.id }, include: { doctor: true } });
  if (!visit) return;
  await sendPlanMessages(p, visit, visit.doctor);
  await afterPlanSent((await loadPatient(p.id))!);
}

/** Patient tapped "I agree": send every held plan (the patient's own agreement is what grants this clinic their history, rule 4). */
export async function onConsentGiven(p: PatientRec, waMessageId?: string) {
  await recordConsent({ profileId: p.profileId, clinicId: p.clinicId, purpose: 'MESSAGING', action: 'GIVEN', language: patientLanguage(p), channel: 'WHATSAPP_BUTTON', waMessageId });
  const updated = (await loadPatient(p.id))!;
  const held = await db.visit.findMany({ where: { clinicPatientId: p.id, planSentAt: null, status: 'active' }, include: { doctor: true }, orderBy: { date: 'asc' } });
  for (const v of held) {
    await grantSharing(p.profileId, p.clinicId, 'CONSENT_BUTTON', patientLanguage(p), 'WHATSAPP_BUTTON');
    await sendPlan(updated, v, v.doctor);
  }
  return held.length;
}
