import { coreLang } from '@rem/core';
import { T, classifyPatient, classifySafety, fill as fillCore, medLabel, type Lang } from '@rem/core';
import { answerConsent, answerIdentity, answerJoinLanguage, answerWrongNumber, askConsent, fitTitle, handleJoin, type FlowCtx } from './bot/consentFlow';
import { classifyCommand } from './bot/intents';
import {
  askDelete, askStop, awaitMessage, choosePerson, confirmDelete, courseState, fmtDate, forwardToDoctor, removeHelper, sendMenu, sendRecords, setLanguage, setSharing,
  showHelp, showHelper, showLanguages, showPlan, showSharing, showToday, startMessageDoctor, writableClinics, type MenuCtx, type Person,
} from './bot/menu';
import { handleMedia, handleSafety, handleUnknown, touchContact, fill } from './bot/safety';
import { clinicLabel, doctorNameFor, findContact, isKnown, loadSender, personsOf, replier, scriptLanguage, senderLanguage, type Sender } from './bot/sender';
import { B } from './bot/strings';
import { applyDose, askTaken, doseButton, reactionToReminder, resendReminders } from './bot/doseReply';
import { awaitingGroups, saysNotTaken, type Awaiting } from './bot/doses';
import { handlePartner } from './bot/partnerReply';
import { patientDecides } from './partner';
import { pilotLanguages } from './config';
import { everGaveMessagingConsent, grantSharing, recordConsent, revokeAllSharing } from './consent';
import { decrypt, encrypt } from './crypto';
import { db } from './db';
import { pauseDoses, resumeDoses } from './doses';
import type { Contact } from './generated/client';
import { addFlag, partnerLanguage, patientLanguage, patientName, visitItems } from './helpers';
import { recordInbound } from './messaging';
import { ensureContact, type PatientRec } from './people';
import { sendHeldPlan } from './plan';
import { cancelErasure } from './retention';
import type { Inbound } from './whatsapp';

/**
 * One inbound WhatsApp message (button tap, list pick or text), processed by the worker (inbox.ts). Order, and why:
 *  1. Safety check on the text, before anything else: any sender, any state, unknown numbers included (F1).
 *  2. Media (voice, image, ...): every reply carries the 108 line.
 *  3. Unknown number: one fixed notice per 30 days. Never anything about a registered patient.
 *  4. Everything else is tied to the sender's verified phone and to the person and clinic the button or the words refer to.
 * Every reply is a fixed string in the person's own language (rule 5) written to the outbox.
 */

const MEDIA = new Set(['audio', 'image', 'video', 'document', 'sticker', 'location', 'contacts']);
const JOIN = /^\s*join\s+([a-z0-9]{6,12})\s*[.!]?\s*$/i;
const AWAIT_MS = 30 * 60_000;

export async function handleInbound(m: Inbound, now = new Date(), media: { audio?: Buffer } = {}): Promise<void> {
  const found = await findContact(m.from);
  if (!found) return; // not an Indian mobile number: nothing we can answer
  const { phone } = found;
  const text = m.text.trim();

  const level = m.kind !== 'button' && m.kind !== 'reaction' && text ? classifySafety(text) : null;
  if (level) return handleSafety(m, text, level, phone, found.contact, now);

  const sender = found.contact ? await loadSender(found.contact) : null;
  if (MEDIA.has(m.kind)) return handleMedia(m, phone, found.contact, media.audio, now);

  if (!sender || !isKnown(sender)) {
    const contact = found.contact ?? (await ensureContact(phone));
    await touchContact(contact, m.at);
    const join = text.match(JOIN);
    if (join) {
      const lang = scriptLanguage(text) ?? 'en';
      return void (await replier(m, { contact }, lang)(B[lang].joinInvalid, { lang }));
    }
    return handleUnknown(m, contact);
  }
  return handleKnown(m, text, sender, now);
}

// ───────────────────────── a known sender ─────────────────────────

const doseIdOf = (payload?: string) => payload?.match(/^dose:([^:]+):/)?.[1];

async function handleKnown(m: Inbound, text: string, sender: Sender, now: Date) {
  const contact = sender.contact;
  const payload = m.payload;
  const doseId = doseIdOf(payload);
  const doseCp = doseId ? (await db.reminderGroup.findUnique({ where: { id: doseId }, select: { clinicPatientId: true } }))?.clinicPatientId : undefined;
  const hint = payload?.match(/^(?:consent|who|wn|jlang|share|helper|doc|partner|pa):([^:]+)/)?.[1] ?? doseCp;
  const all = [...sender.people, ...sender.partnerOf];
  const hinted = hint ? all.find((r) => r.id === hint) : undefined;
  // A phone that is both a patient and somebody's partner: a button decides which side it is; otherwise the patient side wins.
  const side: 'patient' | 'partner' = hinted ? (sender.people.some((r) => r.id === hinted.id) ? 'patient' : 'partner') : sender.people.length ? 'patient' : 'partner';
  const lang = side === 'patient' ? senderLanguage(sender) : partnerLanguage(hinted ?? sender.partnerOf[0]);
  const focus = hinted ?? (side === 'patient' ? sender.people[0] : sender.partnerOf[0]);

  await recordInbound({ contactId: contact.id, side, language: lang, cp: focus }, m); // a duplicate row is fine: every step below is idempotent, so a retried event repeats only what is missing
  const awaiting = contact.awaiting && contact.awaitingAt && now.getTime() - contact.awaitingAt.getTime() < AWAIT_MS ? contact.awaiting : null;
  await touchContact(contact, m.at, contact.awaiting ? { awaiting: null } : {});

  const say = replier(m, sender, lang);
  const base: FlowCtx = { sender, say, messageId: m.id };
  if (side === 'partner') return handlePartner({ ...base, lang, contactId: contact.id }, m, text, hinted ?? sender.partnerOf[0], sender);
  await handlePatient({ ...base, lang, contactId: contact.id }, m, text, sender, now, awaiting, contact);
}

type PCtx = MenuCtx;

async function handlePatient(c: PCtx, m: Inbound, text: string, sender: Sender, now: Date, awaiting: string | null, contact: Contact) {
  const payload = m.payload;
  const persons = personsOf(sender);
  const byProfile = (id: string) => persons.find((p) => p.profileId === id);
  const recordOf = (id: string) => sender.people.find((r) => r.id === id);

  // ── buttons and list picks ──
  if (payload) {
    const [kind, a, b] = payload.split(':');
    switch (kind) {
      case 'consent': {
        const rec = recordOf(a);
        return void (rec && (b === 'yes' || b === 'no' || b === 'listen') && (await answerConsent(c, rec, b)));
      }
      case 'who': {
        const rec = recordOf(a);
        return void (rec && (await answerIdentity(c, rec, b)));
      }
      case 'wn': {
        const rec = recordOf(a);
        return void (rec && (b === 'wrong' || b === 'me') && (await answerWrongNumber(c, rec, b)));
      }
      case 'jlang': {
        const rec = recordOf(a);
        return void (rec && (await answerJoinLanguage(c, rec, b as Lang)));
      }
      case 'plan': {
        const visit = await db.visit.findUnique({ where: { id: a }, select: { clinicPatientId: true } });
        const own = visit && recordOf(visit.clinicPatientId);
        return void (own && own.messagingConsent === 'given' && !contact.optedOutAt && (await sendHeldPlan(own, a)));
      }
      case 'pa': {
        const rec = recordOf(a);
        const reply = rec && (b === 'yes' || b === 'no') ? await patientDecides(rec, b === 'yes', c.messageId) : null;
        return void (reply && (await c.say(reply, { cp: rec, lang: coreLang(rec!.profile.language) })));
      }
      case 'ntc': {
        // The exact words of a stop notice, shown when the patient taps View on the plan_update template.
        const notice = await db.message.findFirst({ where: { idempotencyKey: payload.slice('ntc:'.length), contactId: contact.id, direction: 'out' } });
        return void (notice?.bodyEnc && (await c.say(decrypt(notice.bodyEnc), { cp: sender.people.find((r) => r.id === notice.clinicPatientId), lang: c.lang })));
      }
      case 'menu':
        return void (await withPerson(c, persons, a));
      case 'lang': {
        const p = byProfile(a);
        return void (p && (await setLanguage(c, p, b as Lang)));
      }
      case 'person':
        return void (byProfile(a) && (await personAction(c, byProfile(a)!, b, now)));
      case 'stop':
        return void (a === 'yes' ? await stopPhone(c, sender) : await c.say(B[c.lang].noted));
      case 'del': {
        const p = byProfile(a);
        return void (p && (b === 'yes' ? await confirmDelete(c, p) : await c.say(B[p.language].deleteCancelled, { cp: p.records[0], lang: p.language })));
      }
      case 'share': {
        const rec = recordOf(a);
        return void (rec && rec.messagingConsent === 'given' && (await setSharing(c, rec, b === 'on')));
      }
      case 'helper': {
        const rec = recordOf(a);
        return void (rec && b === 'remove' && (await removeHelper(c, rec)));
      }
      case 'doc': {
        const rec = recordOf(a);
        if (!rec || rec.messagingConsent !== 'given') return;
        if (contact.awaiting?.startsWith('q:')) return void (await forwardToDoctor({ ...c, text: decrypt(contact.awaiting.slice(2)) }, rec, now, 'question'));
        return void (await awaitMessage(c, rec));
      }
      case 'dose':
        return void (await doseButton(c, a, b, sender, now));
      default:
        return;
    }
  }

  if (m.kind === 'reaction') return void (m.reactionTo && /^(👍|✅|✔️?)/u.test(m.text) && (await reactionToReminder(c, m.reactionTo, sender, now)));

  // ── "Scan to connect": JOIN <code> ──
  const join = text.match(JOIN);
  if (join && !m.forwarded) return void (await handleJoin(c, join[1]));

  // ── forwarded messages are never a command, a consent or a "taken" ──
  if (m.forwarded) return void (await c.say(with108(c.lang, B[c.lang].forwarded)));

  const cmd = classifyCommand(text);

  // ── STOP / START / CANCEL work in every state ──
  const word = classifyPatient(text);
  if (word === 'stop') return void (await stopPhone(c, sender));
  if (word === 'start') return void (await startPhone(c, sender, contact));
  if (contact.optedOutAt) {
    if (cmd === 'delete_data') return void (await withPerson(c, persons, 'delete_data'));
    if (cmd === 'cancel') return void (await cancel(c, persons));
    return void (await safetyNet(c, m, text, cmd)); // opted out: nothing else is processed, but free text still gets the 108 line
  }
  if (cmd === 'cancel') return void (await cancel(c, persons));
  if (cmd === 'delete_data' || cmd === 'language' || cmd === 'help' || cmd === 'stop_reminders') return void (await withPerson(c, persons, cmd));

  // ── before consent only consent, language, help and STOP work ──
  const consented = persons.filter((p) => p.records.some((r) => r.messagingConsent === 'given'));
  if (!consented.length) {
    const pending = sender.people.find((r) => r.messagingConsent === 'pending' && !r.numberLockedAt);
    if ((cmd === 'greeting' || cmd === 'menu') && pending) await askConsent(pending, { key: `consent:${pending.id}:ask:${m.id}` });
    else await safetyNet(c, m, text, cmd);
    return;
  }

  await languageDrift(c, text, consented[0], contact);

  if (awaiting && !cmd) {
    if (awaiting.startsWith('message:')) {
      const rec = recordOf(awaiting.slice('message:'.length));
      if (rec) return void (await forwardToDoctor({ ...c, text }, rec, now));
    }
    if (awaiting.startsWith('name:')) {
      const p = byProfile(awaiting.slice('name:'.length));
      if (p) return void (await renameProfile(c, p, text));
    }
  }

  if (cmd && cmd !== 'social' && cmd !== 'greeting' && cmd !== 'wrong_name' && cmd !== 'wrong_medicine') return void (await command(c, cmd, persons, now));
  if (cmd === 'wrong_name') {
    const p = await choosePerson(c, consented, 'wrong_name');
    return void (p && (await askName(c, p)));
  }
  if (cmd === 'wrong_medicine') return void (await wrongMedicine(c, consented, now));

  const intent = classifyPatient(text);
  if (cmd === 'greeting') return void (await greeting(c, consented, m));
  if (cmd === 'social' && intent !== 'yes') return; // thanks, 🙏: no reply when nothing is pending (5.1 principle 6)

  if (intent === 'records') return void (await withPerson(c, consented, 'records'));
  if (intent === 'share_off' || intent === 'share_on') return void (await sharingText(c, consented, intent, text));
  if (intent === 'medical') return void (await medical(c, consented, text, now));

  const events = await pendingEvents(consented, now);
  // "I didn't take it": noted, skipped, no advice (PRODUCT_PLAN 5.3). Only when exactly one person is being reminded.
  if (events.length && new Set(events.map((e) => e.profileId)).size === 1 && saysNotTaken(text)) return void (await applyDose(c, 'skip', events, now));
  if (intent === 'taken' || intent === 'yes' || intent === 'later') {
    if (!events.length) return void (await nothingPending(c, consented, intent));
    if (new Set(events.map((e) => e.profileId)).size > 1) {
      const buttons = events.filter((e, i, a) => a.findIndex((x) => x.profileId === e.profileId) === i).map((e) => ({ id: `person:${e.profileId}:${intent}`, title: shortName(consented, e.profileId) }));
      return void (await c.say(B[c.lang].whose, { lang: c.lang, buttons: buttons.slice(0, 3) }));
    }
    if (intent === 'yes') return void (await askTaken(c, events));
    return void (await applyDose(c, intent, events, now));
  }

  // Anything else. Free text of 3 words or more, or a question, is something a person at the clinic should read: one P2 "unread message" per person per day.
  if (m.kind === 'text' && (text.split(/\s+/).length >= 3 || /[?？]/.test(text))) await unread(consented[0], text);
  if (events.length) {
    const rec = events[0].rec;
    return void (await c.say(with108(patientLanguage(rec), fillCore(T[patientLanguage(rec)].unclear, { taken: T[patientLanguage(rec)].taken, later: T[patientLanguage(rec)].remindLater })), {
      cp: rec, lang: patientLanguage(rec), buttons: [{ id: `dose:${events[0].group.id}:taken`, title: T[patientLanguage(rec)].taken }, { id: `dose:${events[0].group.id}:later`, title: T[patientLanguage(rec)].remindLater }],
    }));
  }
  // "Nothing is waiting for a reply" never goes out without the 108 line: the classifier can miss a phrasing, and this reply would otherwise be the whole answer.
  await c.say(with108(c.lang, B[c.lang].nothingPending), { lang: c.lang });
}

const with108 = (lang: Lang, text: string) => `${text}\n${T[lang].emergency}`;

/** Safety net for free text the bot does not act on (no consent yet, declined, STOP): the 108 line, so a missed phrasing is never met with silence. Commands and short chatter are not answered. */
async function safetyNet(c: PCtx, m: Inbound, text: string, cmd: ReturnType<typeof classifyCommand>) {
  if (m.kind === 'text' && !cmd && text.split(/\s+/).length >= 3) await c.say(T[c.lang].emergency, { lang: c.lang });
}

const shortName = (persons: Person[], profileId: string) => {
  const n = persons.find((p) => p.profileId === profileId)?.name.split(/\s+/)[0] ?? '?';
  return [...n].length <= 20 ? n : [...n].slice(0, 19).join('') + '…';
};

// ───────────────────────── commands ─────────────────────────

type Cmd = NonNullable<ReturnType<typeof classifyCommand>>;

async function command(c: PCtx, cmd: Cmd, persons: Person[], now: Date) {
  if (cmd === 'menu' || cmd === 'greeting') {
    const consented = persons.filter((p) => p.records.some((r) => r.messagingConsent === 'given'));
    const p = await choosePerson(c, consented.length ? consented : persons, 'menu');
    return void (p && (await sendMenu(c, p)));
  }
  return withPerson(c, persons, cmd, now);
}

/** Actions that belong to one person: asks "For whom?" first when the phone holds several. */
async function withPerson(c: PCtx, persons: Person[], action: string, now = new Date()) {
  const consentFree = action === 'language' || action === 'help' || action === 'stop_reminders' || action === 'delete_data';
  const eligible = consentFree ? persons : persons.filter((p) => p.records.some((r) => r.messagingConsent === 'given'));
  if (!eligible.length) return;
  const p = await choosePerson(c, eligible, action);
  if (p) await personAction(c, p, action, now);
}

async function personAction(c: PCtx, p: Person, action: string, now = new Date()) {
  const given = { ...p, records: p.records.filter((r) => r.messagingConsent === 'given') };
  switch (action) {
    case 'menu':
      return sendMenu(c, p);
    case 'today':
      return showToday(c, given.records.length ? given : p, now);
    case 'plan':
      return showPlan(c, given);
    case 'message_doctor':
      return startMessageDoctor(c, given, now);
    case 'records':
      return sendRecords(c, given.records.length ? given : p);
    case 'sharing':
      return showSharing(c, given);
    case 'helper':
      return showHelper(c, given);
    case 'language':
      return showLanguages(c, p);
    case 'stop_reminders':
      return askStop(c, p);
    case 'help':
      return showHelp(c, p);
    case 'wrong_name':
      return askName(c, p);
    case 'delete_data':
      return askDelete(c, p);
    case 'taken':
    case 'later':
    case 'yes': {
      const evs = (await pendingEvents([p])).filter((e) => e.profileId === p.profileId);
      return evs.length ? (action === 'yes' ? askTaken(c, evs) : applyDose(c, action, evs)) : nothingPending(c, [p], action);
    }
    default:
      return;
  }
}

// ───────────────────────── STOP / START ─────────────────────────

/** STOP stops everyone on the phone, at every clinic: doses are paused (kept), consent is withdrawn, the clinics are told. */
async function stopPhone(c: PCtx, sender: Sender) {
  const recs = sender.people;
  await db.contact.update({ where: { id: sender.contact.id }, data: { optedOutAt: new Date() } });
  for (const r of recs) {
    if (r.messagingConsent === 'withdrawn') continue; // a retried STOP does not append the same decision twice
    await recordConsent({ profileId: r.profileId, clinicId: r.clinicId, purpose: 'MESSAGING', action: 'WITHDRAWN', language: patientLanguage(r), channel: 'WHATSAPP_TEXT' });
  }
  await pauseDoses(recs.map((r) => r.id));
  for (const clinicId of new Set(recs.map((r) => r.clinicId))) {
    const first = recs.find((r) => r.clinicId === clinicId)!;
    await addFlag({ kind: 'opt_out', clinicId, clinicPatientId: first.id, text: `${recs.filter((r) => r.clinicId === clinicId).map(patientName).join(' / ')} sent STOP. Reminders are paused, not deleted.`, messageId: c.messageId });
  }
  await c.say(B[c.lang].stopped, { cp: recs[0], lang: c.lang });
}

/** START restores consent from the consent record (never from the sharing grants, F3) and brings back the doses still to come. */
async function startPhone(c: PCtx, sender: Sender, contact: Contact) {
  const withdrawn = sender.people.filter((r) => r.messagingConsent === 'withdrawn');
  if (!withdrawn.length && !contact.optedOutAt) return; // nothing was stopped
  await db.contact.update({ where: { id: sender.contact.id }, data: { optedOutAt: null } });
  const back: PatientRec[] = [];
  for (const r of withdrawn) {
    if (await everGaveMessagingConsent(r.profileId, r.clinicId)) {
      await recordConsent({ profileId: r.profileId, clinicId: r.clinicId, purpose: 'MESSAGING', action: 'GIVEN', language: patientLanguage(r), channel: 'WHATSAPP_TEXT', waMessageId: c.messageId });
      back.push(r);
    } else {
      await db.clinicPatient.update({ where: { id: r.id }, data: { messagingConsent: 'pending' } });
    }
  }
  const { resumed } = await resumeDoses(back.map((r) => r.id), new Date());
  const names = new Set<string>();
  for (const d of resumed) {
    const visit = await db.visit.findUnique({ where: { id: d.visitId } });
    const it = visit ? visitItems(visit).find((i) => i.id === d.itemId) : undefined;
    const rec = back.find((r) => r.id === d.clinicPatientId);
    if (it && rec) names.add(medLabel(it, patientLanguage(rec)));
  }
  await c.say(names.size ? fill(B[c.lang].restarted, { list: [...names].join(', ') }) : B[c.lang].restartedNothing, { cp: back[0] ?? sender.people[0], lang: c.lang });
}

// ───────────────────────── erasure ─────────────────────────

async function cancel(c: PCtx, persons: Person[]) {
  const n = await cancelErasure(persons.map((p) => p.profileId));
  await c.say(n ? B[c.lang].deleteCancelled : B[c.lang].deleteNothing, { lang: c.lang });
}

// ───────────────────────── doses ─────────────────────────

/** The slots these people are being reminded about right now: per clinic record, the latest slot that was sent and is still open (bot/doses.ts). */
const pendingEvents = (persons: Person[], now = new Date()): Promise<Awaiting[]> =>
  awaitingGroups(persons.flatMap((p) => p.records.filter((r) => r.messagingConsent === 'given')), now);

async function nothingPending(c: PCtx, persons: Person[], intent: string) {
  const p = persons[0];
  const rec = p.records.find((r) => r.messagingConsent === 'given');
  if (!rec) return;
  const lang = p.language;
  if (intent === 'yes') return; // a bare "ok" with nothing waiting: no reply
  const st = await courseState(rec);
  const doctor = await doctorNameFor(rec);
  if (st.endedOn) return void (await c.say(fill(B[lang].courseEnded, { doctor, date: fmtDate(st.endedOn, rec.clinic.timezone) }), { cp: rec, lang }));
  await c.say(T[lang].nothingDue, { cp: rec, lang });
}

// ───────────────────────── questions, greetings, corrections ─────────────────────────

/** A medical question is never answered: it goes to the clinic as a Question flag, and the reply says so honestly. */
async function medical(c: PCtx, persons: Person[], text: string, now: Date) {
  const clinics: PatientRec[] = [];
  for (const p of persons) clinics.push(...(await writableClinics(p, now)));
  const lang = persons[0].language;
  if (!clinics.length) {
    // The course ended more than 90 days ago: no flag, a pointer to the clinic (5.5).
    const rec = persons[0].records.find((r) => r.messagingConsent === 'given')!;
    const st = await courseState(rec);
    return void (await c.say(fill(rec.clinic.phone ? B[lang].courseEndedContact : B[lang].courseEnded, { doctor: await doctorNameFor(rec), date: st.endedOn ? fmtDate(st.endedOn, rec.clinic.timezone) : '', clinic: clinicLabel(rec), phone: rec.clinic.phone ?? '' }), { cp: rec, lang }));
  }
  if (new Set(clinics.map((r) => r.clinicId)).size > 1) {
    await db.contact.update({ where: { id: c.contactId }, data: { awaiting: `q:${encrypt(text)}`, awaitingAt: now } });
    const buttons = await Promise.all(clinics.slice(0, 3).map(async (r) => ({ id: `doc:${r.id}`, title: fitTitle(await doctorNameFor(r), 20) })));
    return void (await c.say(B[lang].whichDoctor, { cp: clinics[0], lang, buttons }));
  }
  const rec = clinics[0];
  await forwardToDoctor({ ...c, text, lang: patientLanguage(rec) }, rec, now, 'question');
}

async function wrongMedicine(c: PCtx, persons: Person[], now: Date) {
  const rec = (await writableClinics(persons[0], now))[0] ?? persons[0].records[0];
  const lang = persons[0].language;
  await addFlag({ kind: 'question', clinicId: rec.clinicId, clinicPatientId: rec.id, text: `${patientName(rec)} says a medicine or dose in their plan is wrong.`, messageId: c.messageId });
  await c.say(fill(B[lang].medicineWrong, { doctor: await doctorNameFor(rec) }), { cp: rec, lang });
}

async function askName(c: PCtx, p: Person) {
  await db.contact.update({ where: { id: c.contactId }, data: { awaiting: `name:${p.profileId}`, awaitingAt: new Date() } });
  await c.say(B[p.language].nameAsk, { cp: p.records[0], lang: p.language });
}

/** "Type your correct name": the person's name is updated (it belongs to the person, rule 5) and each clinic is told. */
async function renameProfile(c: PCtx, p: Person, text: string) {
  const name = text.replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) return;
  await db.profile.update({ where: { id: p.profileId }, data: { nameEnc: encrypt(name) } });
  for (const r of p.records) await addFlag({ kind: 'data_request', clinicId: r.clinicId, clinicPatientId: r.id, text: 'The patient corrected their name on WhatsApp. The patient list now shows the new name.' });
  await c.say(B[p.language].nameDone, { cp: p.records[0], lang: p.language });
}

/** "Hi" with a reminder waiting: resend it with its buttons. Otherwise the main menu. */
async function greeting(c: PCtx, persons: Person[], m: Inbound) {
  if (await resendReminders(await pendingEvents(persons), `greet:${m.id}`)) return;
  const p = await choosePerson(c, persons, 'menu');
  if (p) await sendMenu(c, p);
}

/** Share on / off by typing (rule 4): "stop sharing", "share with Dr Sharma". */
async function sharingText(c: PCtx, persons: Person[], intent: 'share_on' | 'share_off', text: string) {
  const p = persons[0];
  const lang = p.language;
  const clinics = p.records.filter((r) => r.messagingConsent === 'given');
  const named = await Promise.all(clinics.map(async (r) => ({ rec: r, doctor: await doctorNameFor(r) })));
  if (intent === 'share_off') {
    await revokeAllSharing(p.profileId, lang);
    return void (await c.say(fillCore(T[lang].shareOff, { doctor: named.map((d) => d.doctor).join(', ') }), { cp: clinics[0], lang }));
  }
  const wanted = named.filter((d) => text.toLowerCase().includes(d.doctor.toLowerCase().replace(/^dr\.?\s*/, '')));
  if (!wanted.length) return void (await c.say(with108(lang, fillCore(T[lang].unclear, { taken: T[lang].taken, later: T[lang].remindLater })), { cp: clinics[0], lang }));
  for (const d of wanted) await grantSharing(p.profileId, d.rec.clinicId, 'SHARE_COMMAND', lang, 'WHATSAPP_TEXT');
  await c.say(fillCore(T[lang].shareOn, { doctor: wanted.map((d) => d.doctor).join(', ') }), { cp: wanted[0].rec, lang });
}

/** An unexpected language: after 3 messages in a row in another script, a language change is offered once (replies stay in the set language). */
async function languageDrift(c: PCtx, text: string, p: Person, contact: Contact) {
  const script = scriptLanguage(text);
  if (!script || !pilotLanguages().includes(script)) return; // never offer a language the pilot has no reviewed text for
  if (script === p.language) {
    if (contact.langDrift) await db.contact.update({ where: { id: contact.id }, data: { langDrift: 0 } });
    return;
  }
  const drift = contact.langDrift + 1;
  if (drift >= 3 && !contact.langOffered) {
    await db.contact.update({ where: { id: contact.id }, data: { langDrift: 0, langOffered: true } });
    await c.say(B[p.language].languageOffer, { cp: p.records[0], lang: p.language });
    return void (await showLanguages(c, p));
  }
  await db.contact.update({ where: { id: contact.id }, data: { langDrift: drift } });
}

/** One P2 "unread message" flag per person per day: later texts are added to it. */
async function unread(p: Person, text: string) {
  const rec = p.records[0];
  const since = new Date(Date.now() - 24 * 3_600_000);
  const open = await db.flag.findFirst({ where: { clinicPatientId: rec.id, kind: 'question', priority: 'P2', resolvedAt: null, createdAt: { gte: since } } });
  const line = `${patientName(rec)}: "${text}"`;
  if (open) {
    const prev = open.textEnc ? decrypt(open.textEnc) : '';
    await db.flag.update({ where: { id: open.id }, data: { textEnc: encrypt(`${prev}\n${line}`) } });
  } else {
    await addFlag({ kind: 'question', priority: 'P2', clinicId: rec.clinicId, clinicPatientId: rec.id, text: line });
  }
}
