import { bareDoctorName, type Lang } from '@rem/core';
import { recordConsent } from '../consent';
import { redeemConnectCode } from '../connect';
import { db } from '../db';
import { decrypt } from '../crypto';
import { pilotLanguages } from '../config';
import { addFlag, firstName, patientLanguage, patientName } from '../helpers';
import { confirmProfile, confirmedOn, mergeProvisional } from '../identity';
import { loadPatient, type PatientRec } from '../people';
import { onConsentGiven, sendConsentRequest } from '../plan';
import { sendTo, type Button } from '../outbox';
import { ttsConfigured } from '../tts';
import { S } from '../strings';
import { render } from '../templates';
import { B, LANG_OWN } from './strings';
import { fill } from './safety';
import { clinicLabel, doctorNameFor, type Say, type Sender } from './sender';

/** Everything between "a clinic wants to message you" and the person's first plan: join code, who is this for, consent, "wrong number?". */
export interface FlowCtx {
  sender: Sender;
  say: Say;
  /** The WhatsApp message id being processed (becomes the consent record's evidence). */
  messageId: string;
}

/** A name on a button, never longer than WhatsApp allows. Only dynamic names are ever shortened; fixed strings are checked by tests. */
export const fitTitle = (s: string, max: number) => ([...s].length <= max ? s : [...s].slice(0, max - 1).join('') + '…');

async function doctorUser(p: PatientRec) {
  const v = await db.visit.findFirst({ where: { clinicPatientId: p.id }, orderBy: { date: 'desc' }, include: { doctor: true } });
  if (v) return v.doctor;
  const owner = await db.membership.findFirst({ where: { clinicId: p.clinicId, role: 'OWNER', status: 'ACTIVE' }, include: { user: true }, orderBy: { createdAt: 'asc' } });
  return owner?.user ?? null;
}

/** Sends the consent question again (inside the window it carries the three buttons). */
export async function askConsent(p: PatientRec, o: { kind?: 'first' | 'nudge'; key?: string } = {}): Promise<boolean> {
  const d = await doctorUser(p);
  if (d) await sendConsentRequest(p, d, o.kind ?? 'first', o.key);
  return !!d;
}

// ───────────────── who is this for ─────────────────

/**
 * The first contact from a phone about a PROVISIONAL person. Nobody else confirmed on the phone: the person is confirmed at once. Others
 * confirmed: the holder is asked "who is this for?" with their own people as buttons plus "someone new", before any consent. Never auto-matched by name.
 * Returns true when the flow can go on to consent, false when it is waiting for the holder's answer.
 */
export async function ensureIdentity(c: FlowCtx, p: PatientRec, opts: { full?: boolean } = {}): Promise<boolean> {
  if (p.profile.status !== 'PROVISIONAL') return true;
  const others = await confirmedOn(p.profile.contactId);
  if (!others.length) return (await confirmProfile(p.profileId)) === 'ok';
  const lang = patientLanguage(p);
  const full = opts.full || others.length >= 3;
  const body = (full ? B[lang].identityFull + '\n' : '') + fill(B[lang].identityAsk, { doctor: await doctorNameFor(p), clinic: clinicLabel(p), name: patientName(p) });
  const names = others.map((o) => ({ id: o.id, title: fitTitle(firstName(o.nameEnc ? decrypt(o.nameEnc) : '?'), 20) }));
  const rows: Button[] = names.map((n) => ({ id: `who:${p.id}:${n.id}`, title: n.title }));
  if (!full && rows.length < 3) rows.push({ id: `who:${p.id}:new`, title: B[lang].identityNew });
  await c.say(body, { cp: p, lang, buttons: rows.slice(0, 3), ...(rows.length > 3 ? { attachment: 'list' as const } : {}) });
  return false;
}

/** The holder's answer to "who is this for?". */
export async function answerIdentity(c: FlowCtx, p: PatientRec, target: string) {
  if (p.profile.status !== 'PROVISIONAL') return;
  let ready: PatientRec | null;
  if (target === 'new') {
    if ((await confirmProfile(p.profileId)) === 'full') return void (await ensureIdentity(c, p, { full: true }));
    ready = await loadPatient(p.id);
  } else {
    ready = await mergeProvisional(p.id, target);
  }
  if (ready) await askConsent(ready, { key: `consent:${ready.id}:ask:${c.messageId}` });
}

// ───────────────── consent buttons ─────────────────

export async function answerConsent(c: FlowCtx, p: PatientRec, answer: 'yes' | 'no' | 'listen') {
  const lang = patientLanguage(p);
  if (p.numberLockedAt) return;
  if (p.messagingConsent !== 'pending') return void (await c.say(B[lang].alreadyNoted, { cp: p }));

  if (answer === 'no') {
    await recordConsent({ profileId: p.profileId, clinicId: p.clinicId, purpose: 'MESSAGING', action: 'DECLINED', language: lang, channel: 'WHATSAPP_BUTTON', waMessageId: c.messageId });
    await c.say(S[lang].consentDeclined, { cp: p, lang });
    await c.say(B[lang].wrongNumberAsk, { cp: p, lang, buttons: [{ id: `wn:${p.id}:wrong`, title: B[lang].wrongNumber }, { id: `wn:${p.id}:me`, title: B[lang].itsMe }] });
    await addFlag({ kind: 'declined', clinicId: p.clinicId, clinicPatientId: p.id, text: `${patientName(p)} declined to receive Rem messages.`, messageId: c.messageId });
    return;
  }
  if (!(await ensureIdentity(c, p))) return; // asked "who is this for?" first; consent follows the answer
  const fresh = (await loadPatient(p.id))!;
  if (answer === 'listen') {
    if (!ttsConfigured()) {
      // Never promise a voice note we cannot send: say so, tell the clinic, and ask the consent question again.
      await c.say(B[lang].listenUnavailable, { cp: fresh, lang });
      await addFlag({ kind: 'delivery', clinicId: fresh.clinicId, clinicPatientId: fresh.id, text: 'The patient asked to hear the consent message but audio is not set up. Please read it to them.', messageId: c.messageId });
      return void (await askConsent(fresh, { key: `consent:${fresh.id}:ask:${c.messageId}` }));
    }
    const d = await doctorUser(fresh);
    const r = render('consent_request', lang, { doctor: bareDoctorName(d?.name ?? ''), clinic: clinicLabel(fresh), name: firstName(patientName(fresh)) });
    await c.say(B[lang].listenSent, { cp: fresh, lang });
    await sendTo(fresh, 'patient', { class: 'reply', text: r.text, attachment: 'voice' });
    return void (await askConsent(fresh, { key: `consent:${fresh.id}:ask:${c.messageId}` }));
  }
  await c.say(S[lang].consentThanks, { cp: fresh, lang });
  await onConsentGiven(fresh, c.messageId);
}

/** "Is this the wrong number?" → Wrong number locks the number for this clinic and name and raises an admin flag; It's me changes nothing. */
export async function answerWrongNumber(c: FlowCtx, p: PatientRec, which: 'wrong' | 'me') {
  const lang = patientLanguage(p);
  if (which === 'me') return void (await c.say(B[lang].itsMeDone, { cp: p, lang }));
  await db.clinicPatient.update({ where: { id: p.id }, data: { numberLockedAt: new Date() } });
  await addFlag({ kind: 'wrong_number', clinicId: p.clinicId, clinicPatientId: p.id, text: `This number was reported as the wrong number for ${patientName(p)}. Nothing more will be sent to it for this patient; please check the number.`, messageId: c.messageId });
  await c.say(B[lang].wrongNumberDone, { cp: p, lang });
}

// ───────────────── JOIN <code> ─────────────────

/** "Scan to connect": `JOIN <code>`. A person already on the phone goes straight to consent; a new person picks a language first. */
export async function handleJoin(c: FlowCtx & { lang: Lang; contactId: string }, code: string) {
  const r = await redeemConnectCode(code, c.contactId);
  if (!r.ok) return void (await c.say(r.reason === 'other_number' ? B[c.lang].joinOtherNumber : B[c.lang].joinInvalid, { lang: c.lang }));
  const p = r.patient;
  const lang = patientLanguage(p);
  const brandNew = p.profile.status === 'PROVISIONAL' && (await confirmedOn(c.contactId)).length === 0;
  if (brandNew && p.messagingConsent === 'pending') {
    const rows = pilotLanguages().map((l) => ({ id: `jlang:${p.id}:${l}`, title: LANG_OWN[l] }));
    return void (await c.say(B[lang].chooseLanguage, { cp: p, lang, buttons: rows, attachment: 'list' }));
  }
  if (!(await ensureIdentity(c, p))) return;
  await askConsent((await loadPatient(p.id))!, { key: `consent:${p.id}:ask:${c.messageId}` });
}

export async function answerJoinLanguage(c: FlowCtx, p: PatientRec, lang: Lang) {
  if (p.profile.status === 'MERGED' || !pilotLanguages().includes(lang)) return;
  await db.profile.update({ where: { id: p.profileId }, data: { language: lang } });
  const fresh = (await loadPatient(p.id))!;
  if (await ensureIdentity(c, fresh)) await askConsent((await loadPatient(p.id))!, { key: `consent:${p.id}:ask:${c.messageId}` });
}
