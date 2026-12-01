import { teachableWord } from './engine-guards';
import { handSend } from './lib/handSend';
import { flushNow } from './state';
import { editSessionPatient, firstName, getPatient, io, log, partnerLang, patchSession, pushMessages, say, sessionPatient, updatePatient } from './core';
import { doseLooksHigh, riskyPartner } from './data/medicines';
import { extractDetails, hasDetails, emptyDetails, isPlainContinuation, mentionVerdict, mergeDetails, sentences, trimNextLead } from './lib/details';
import { exactMatch, key, matchMedicine, similarity, titleCase } from './lib/fuzzy';
import { LANG_NAME } from './lib/i18n';
import {
  doseSpoken, durationText, fmt12Short, itemSentence, itemStatus, newItem, parseClock, readbackText, slotPhraseEn, syncItem, uid,
} from './lib/item';
import { applyDictionary, normalize, plain } from './lib/normalize';
import { extractPhone } from './lib/numbers';
import { parseDictation, parseDuration, parseEntries, parseFreq, parseWeekdays, proposalFor, reparseSegment, type ParseOutput } from './lib/parser';
import { buildEvents, partnerIntro, planMessages, tick } from './reminders';
import { emptySession, setUi, store } from './state';
import type { DoseSlot, Item, Lang, NoteGroup, Patient, Pending, SessionNote, SessionPhoto, Slot } from './types';

// ---------- small helpers ----------

const LANG_WORDS: [RegExp, Lang][] = [
  [/\benglish\b|अंग्रेज़ी|అంగ్లం|ఇంగ్లీష్/i, 'en'],
  [/\bhindi\b|हिंदी|हिन्दी/i, 'hi'],
  [/\btelugu\b|తెలుగు/i, 'te'],
  [/\btamil\b|தமிழ்/i, 'ta'],
  [/\bkannada\b|ಕನ್ನಡ/i, 'kn'],
];
export function detectLang(text: string): Lang | undefined {
  return LANG_WORDS.find(([re]) => re.test(text))?.[1];
}

const LANG_NAMES_RE = 'english|hindi|telugu|tamil|kannada';
const YES_RE = /^(yes|yeah|yep|haan|han|ha|correct|right|ok|okay|theek hai|thik hai|sahi|avunu|aam|houdu)\b/;
/**
 * Voice never sends on everyday chatter (PRODUCT_PLAN decision 9, F5): "theek hai", "okay send" and "haan" are what doctors say to staff all day.
 * Only these exact phrases confirm a send or a partner message; a discard needs the word "discard"; a same-patient answer needs "same patient".
 */
const CONFIRM_RE = /^(confirm|confirm and send)$/;
const DISCARD_RE = /^(yes )?discard( it)?$/;
const SAME_PATIENT_RE = /^(same patient|same person)$/;
const UNDO_RE = /^(undo|cancel|cancel (it|this|send|sending)|stop|stop (it|sending)|ruko)$/;
const NO_RE = /^(no|nope|nahi|nahin|wrong|not|kaadu|illai|illa)\b/;

const items = () => store.get().session.items;
const dictWords = () => store.get().doctor.personalDictionary.map((d) => d.correct);

function setItems(next: Item[]) {
  patchSession({ items: next, readbackDone: false });
}

function updateItem(id: string, fn: (it: Item) => Item, flash = true) {
  const n = (store.get().session.flash?.n ?? 0) + 1;
  patchSession((s) => ({
    items: s.items.map((it) => (it.id === id ? syncItem(fn({ ...it })) : it)),
    lastItemId: id,
    readbackDone: false,
    ...(flash ? { flash: { itemId: id, n } } : {}),
  }));
}

function getItem(id: string) {
  return items().find((i) => i.id === id);
}

const dropUncertain = (it: Item, f: string) => ({ ...it, uncertain: it.uncertain.filter((u) => u !== f && !(f === 'dose' && u === 'dose_high')) });

/**
 * Sets a dose the doctor said or typed. A dose above the usual maximum is never accepted on one entry: it stays yellow until the
 * doctor enters the SAME number a second time (a deliberate re-entry) or a different one that passes (PRODUCT_PLAN 4.2, critique M4).
 */
export function withDose(x: Item, dose: number, unit?: string): Item {
  const reentered = x.uncertain.includes('dose_high') && x.dose === dose;
  const next = { ...dropUncertain(x, 'dose'), dose, unit: unit ?? x.unit ?? 'mg' };
  const high = x.type === 'medicine' && x.nameState === 'ok' && doseLooksHigh(next.name, dose, next.unit);
  return high && !reentered ? { ...next, uncertain: [...next.uncertain, 'dose_high'] } : next;
}

const unitOf = (u?: string) => (u ? (u.startsWith('unit') ? 'units' : u === 'iu' ? 'IU' : u) : undefined);

function freqWord(n: number) {
  return n === 1 ? 'Once a day' : n === 2 ? 'Twice a day' : n === 3 ? 'Three times a day' : `${n} times a day`;
}
const SLOT_WORD: Record<Slot, string> = { morning: 'morning', afternoon: 'afternoon', evening: 'evening', night: 'night', bedtime: 'bedtime', custom: 'custom time' };
function slotList(entries: DoseSlot[]) {
  const w = entries.map((e) => (e.slot === 'custom' ? fmt12Short(e.time) : SLOT_WORD[e.slot]));
  return w.length > 1 ? w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1] : w.join('');
}

function inProgress(): boolean {
  const s = store.get().session;
  return !!s.patientId && (s.phase === 'dictating' || s.phase === 'readback');
}

// ---------- questions ----------

interface Question {
  pending: Pending;
  text: string;
}

export function nextQuestion(): Question | null {
  const s = store.get().session;
  const p = sessionPatient();
  if (!p) return null;
  const fn = firstName(p);
  if (!p.phone) return { pending: { kind: 'patient_phone' }, text: `What is ${fn}'s phone number?` };
  if (!p.language) return { pending: { kind: 'patient_language' }, text: `In which language should ${fn} get reminders: English, Hindi, Telugu, Tamil or Kannada?` };
  if (p.companionOn && p.companion && !p.companion.phone) return { pending: { kind: 'partner_phone' }, text: `What is ${p.companion.name}'s phone number?` };
  for (const it of s.items) {
    const f = it.flags;
    if (f.includes('unknown_name')) return { pending: { kind: 'unknown', itemId: it.id }, text: `I don't know "${it.heardAs ?? it.name}". Not in list, please spell or type it.` };
    if (f.includes('ambiguous_name')) {
      const [a, b] = it.candidates;
      return { pending: { kind: 'disambiguate', itemId: it.id, options: it.candidates }, text: b ? `Did you mean ${a} or ${b}?` : `Did you mean ${a}?` };
    }
    if (f.includes('unsupported_schedule')) {
      return {
        pending: { kind: 'field', itemId: it.id, field: 'times' },
        text: `${it.name} is "${it.unsupported}". Rem cannot send reminders for that yet. Please tell ${fn} directly, and say remove ${it.name}, or give daily times, a weekday, every other day, or every few hours with a first dose time.`,
      };
    }
    if (f.includes('missing:dose')) return { pending: { kind: 'field', itemId: it.id, field: 'dose' }, text: `What is the dose of ${it.name}?` };
    if (f.includes('uncertain:days')) return { pending: { kind: 'field', itemId: it.id, field: 'days' }, text: `The number of days and the weekdays for ${it.name} do not match. Which days of the week should ${fn} take it?` };
    if (f.includes('missing:days')) return { pending: { kind: 'field', itemId: it.id, field: 'days' }, text: `On which day of the week should ${fn} take ${it.name}?` };
    if (f.includes('missing:times') && it.repeat?.kind === 'every_hours') {
      return { pending: { kind: 'field', itemId: it.id, field: 'times' }, text: `At what time is the first dose of ${it.name}? For example, 6 AM.` };
    }
    if (f.includes('missing:times')) {
      if (it.proposal && it.freq) return { pending: { kind: 'freq_fix', itemId: it.id, proposal: it.proposal }, text: `${freqWord(it.freq)}: ${slotList(it.proposal)}?` };
      return { pending: { kind: 'field', itemId: it.id, field: 'times' }, text: `At what time should ${fn} take ${it.name}?` };
    }
    if (f.includes('missing:duration')) {
      return {
        pending: { kind: 'field', itemId: it.id, field: 'duration' },
        text: it.type === 'followup' ? `When should ${fn} come back?` : `For how many days should ${fn} take ${it.name}?`,
      };
    }
    if (f.includes('uncertain:dose_high')) {
      return { pending: { kind: 'field', itemId: it.id, field: 'dose' }, text: `Please say or type the ${it.name} dose again.` };
    }
    if (f.includes('uncertain:dose')) return { pending: { kind: 'field', itemId: it.id, field: 'dose' }, text: `I didn't catch the dose for ${it.name}. Please repeat.` };
    if (f.includes('uncertain:times')) return { pending: { kind: 'field', itemId: it.id, field: 'times' }, text: `I didn't catch the time for ${it.name}. Please repeat.` };
    if (f.includes('uncertain:duration')) return { pending: { kind: 'field', itemId: it.id, field: 'duration' }, text: `I didn't catch how long ${it.name} should be taken. Please repeat.` };
    if (f.includes('freq_mismatch')) {
      if (it.proposal && it.freq) return { pending: { kind: 'freq_fix', itemId: it.id, proposal: it.proposal }, text: `${freqWord(it.freq)}: ${slotList(it.proposal)}?` };
      return { pending: { kind: 'field', itemId: it.id, field: 'times' }, text: `${freqWord(it.freq ?? 0)}, but I heard ${it.schedule.length}. Which times for ${it.name}?` };
    }
  }
  return null;
}

/** After any change: ask the next open question, or read back once the doctor has said "done". */
async function afterChange() {
  const q = nextQuestion();
  if (q) {
    patchSession({ pending: q.pending });
    await say(q.text);
    return;
  }
  const s = store.get().session;
  patchSession({ pending: null });
  // A correction made during the read-back was spoken back as its own line, so it counts as heard.
  if (s.phase === 'readback' && !s.doneRequested) patchSession({ readbackDone: true });
  if (s.doneRequested) {
    patchSession({ doneRequested: false, phase: 'readback', readbackDone: false });
    await say(readbackText(s.items, recipientsText()));
    // Voice confirm is accepted only once the read-back has been heard to the end or paused (speech stops when the doctor taps Pause).
    if (store.get().session.phase === 'readback') patchSession({ readbackDone: true });
  }
}

const lastDigits = (phone?: string) => (phone ? phone.slice(-4).split('').join(' ') : 'unknown');

/** Read back where messages go: one misheard digit would send health data to a stranger. */
function recipientsText(): string {
  const p = sessionPatient();
  if (!p) return '';
  let t = `Messages go to ${p.name}, number ending ${lastDigits(p.phone)}, in ${LANG_NAME[p.language ?? 'en']}.`;
  if (p.companionOn && p.companion) t += ` Partner ${p.companion.name}, number ending ${lastDigits(p.companion.phone)}, in ${LANG_NAME[partnerLang(p)]}.`;
  return t;
}

// ---------- entry point ----------

let chain: Promise<void> = Promise.resolve();

/** Every doctor input (mic, text box, Simulate buttons) comes through here, in order. */
export function handleDoctorText(raw: string, confidence = 1): Promise<void> {
  io.interrupt();
  chain = chain.then(() => processText(raw, confidence)).catch((e) => console.error(e));
  return chain;
}

// ---------- listening mode ----------

/** The doctor tapped "Say again" or "Answer by voice": only then may the next thing heard answer the open question. */
let answerArmed = false;
export const armAnswer = () => { answerArmed = true; };

/** Everything the mic hears in listening mode comes through here, in order. */
export function handleHeard(raw: string, confidence = 1): Promise<void> {
  chain = chain.then(() => processHeard(raw, confidence)).catch((e) => console.error(e));
  return chain;
}

/** A continuation of the last card ("... once at night, 30 days"), not a new sentence that happens to mention a duration. */
const CONTINUES = /^(?:once|twice|thrice|after|before|for|at|in the|morning|night|daily|every|\d)/;
/** In a conversation a bare name is only talk: a card needs an amount, a time or a duration. */
const soundsPrescribed = (it: Item) => it.dose !== undefined || it.schedule.length > 0 || !!it.freq || it.durationValue !== undefined || !!it.listedOnly;

async function processHeard(raw: string, confidence: number) {
  const text = raw.trim();
  if (!text) return;
  log('doctor', text);
  setUi({ banner: null });
  const applied = applyDictionary(text, store.get().doctor.personalDictionary);
  const p = plain(applied);
  let s = store.get().session;
  if (/\bnew patient\b/.test(p) && (!s.patientId || !s.items.length || s.phase === 'sent')) {
    // What was heard before the patient was named belongs to this consultation too.
    const before = s.patientId ? '' : s.transcript;
    await newPatient(applied);
    s = store.get().session;
    record(before && !s.transcript ? `${before} ${applied}` : applied);
    noteDetails(applied);
    return;
  }
  if (s.phase === 'sent') return;
  record(applied);
  const armed = answerArmed;
  answerArmed = false;
  // A language is an answer only when it is plainly given ("Telugu", "reminders in Telugu"), not when it comes up in talk.
  const namesLanguage = !!detectLang(applied) && (p.split(/\s+/).length <= 3 || /\b(?:reminders?|messages?)\b/.test(p));
  const missingContact = (s.pending?.kind === 'patient_phone' && !!extractPhone(applied)) || (s.pending?.kind === 'patient_language' && namesLanguage);
  if (s.pending && (armed || missingContact) && (await answerPending(s.pending, p, normalize(applied), applied, confidence))) return;
  noteDetails(applied);
  if (!inProgress() || io.holdCards) return;
  for (const sentence of sentences(applied)) await overhear(sentence, confidence);
}

/** Drafts cards from the medicines this line prescribes; the others are listed as skipped, with a button to add them. */
async function overhear(sentence: string, confidence: number) {
  const n = normalize(sentence);
  const rules = parseDictation(n, dictWords(), { attachPrefix: false });
  if (!rules.items.length) {
    if (isPlainContinuation(sentence)) await dictation(n, sentence, confidence, true);
    return;
  }
  const question = /\?$/.test(sentence);
  const verdicts = rules.items.map((_, i) => mentionVerdict(i ? rules.segments[i - 1] : rules.prefix, rules.segments[i]));
  for (const [i, it] of rules.items.entries()) {
    const part = i + 1 < rules.items.length ? trimNextLead(rules.segments[i]) : rules.segments[i];
    const verdict = question ? 'talk' : verdicts[i];
    // Words in front of the first medicine may finish the card before it ("... once at night. Then, ...").
    const text = i === 0 && rules.prefix && CONTINUES.test(rules.prefix) && isPlainContinuation(rules.prefix) ? `${rules.prefix} ${part}` : part;
    if (!verdict && soundsPrescribed(it)) await dictation(text, text, confidence, true);
    // Something named as an allergy is never offered for adding.
    else if (verdict !== 'allergy' && it.type === 'medicine' && !items().some((x) => x.name === it.name)) skip(it.name, part);
  }
}

const MAX_SKIPPED = 5;
function skip(name: string, text: string, from?: 'photo') {
  patchSession((x) => ({ skipped: [...(x.skipped ?? []).filter((k) => k.name !== name), { id: uid(), name, text, ...(from ? { from } : {}) }].slice(-MAX_SKIPPED) }));
}

/** The doctor taps "Add" on a medicine that was heard but not drafted. */
export function addSkipped(id: string): Promise<void> {
  chain = chain.then(async () => {
    const hit = store.get().session.skipped?.find((k) => k.id === id);
    if (!hit) return;
    const s = store.get().session;
    if (!inProgress()) {
      if (s.phase === 'sent') return;
      // Before the patient is set the medicine is held, like a typed one, and becomes a card as soon as the patient is set.
      dropSkipped(id);
      patchSession((x) => ({ pendingMeds: [...(x.pendingMeds ?? []), hit.text] }));
      await say(`${hit.name} noted. It becomes a card when you set the patient.`);
      return;
    }
    dropSkipped(id);
    const transcript = store.get().session.transcript;
    // A line read from the photo is the doctor's own shorthand ("1-1-1 after food x 5 days"): normalised like speech before it is read.
    await dictation(hit.from === 'photo' ? normalize(hit.text) : hit.text, hit.text, 1);
    patchSession({ transcript });
    if (store.get().session.phase === 'readback') await afterChange();
  }).catch((e) => console.error(e));
  return chain;
}
export const dropSkipped = (id: string) => patchSession((x) => ({ skipped: (x.skipped ?? []).filter((k) => k.id !== id) }));

/**
 * Overheard speech names a medicine that already has a card. What it does not mention stays; what it changes is marked for the doctor to
 * check, because it may be the patient talking (rules 1 and 3).
 */
function overheardChange(old: Item, heard: Item): Item {
  const out: Item = { ...old };
  const was: string[] = [];
  const unclear = new Set(old.uncertain);
  if (heard.dose !== undefined && (heard.dose !== old.dose || heard.unit !== old.unit)) {
    Object.assign(out, { dose: heard.dose, unit: heard.unit });
    if (old.dose !== undefined) { unclear.add('dose'); was.push(`${old.dose} ${old.unit ?? 'mg'}`); }
  }
  const when = (x: Item) => x.schedule.map((e) => `${e.slot} ${e.time}`).join(', ');
  if (heard.schedule.length && when(heard) !== when(old)) {
    Object.assign(out, { schedule: heard.schedule, freq: undefined, proposal: undefined });
    if (old.schedule.length) { unclear.add('times'); was.push(when(old)); }
  } else if (heard.freq && old.schedule.length && heard.freq !== old.schedule.length) {
    unclear.add('times');
    was.push(`${old.schedule.length} a day, heard ${heard.freq}`);
  }
  if (heard.durationValue !== undefined && (heard.durationValue !== old.durationValue || heard.durationUnit !== old.durationUnit)) {
    Object.assign(out, { durationValue: heard.durationValue, durationUnit: heard.durationUnit, durationDays: heard.durationDays });
    if (old.durationValue !== undefined) { unclear.add('duration'); was.push(durationText(old.durationValue, old.durationUnit)); }
  }
  return syncItem({ ...out, uncertain: [...unclear], ...(was.length ? { heardChange: `was ${was.join(', ')}` } : {}) });
}

const wordCount = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
/** Typed text this long is consultation text (pasted notes, a typed conversation), not a short command. */
export const TYPED_CONSULTATION_WORDS = 6;

/** The whole conversation is kept with the visit, whether or not it made a card. */
function record(text: string) {
  patchSession((x) => ({ transcript: x.transcript ? `${x.transcript} ${text}` : text }));
}

function noteDetails(text: string) {
  const found = extractDetails(text);
  if (hasDetails(found)) patchSession((x) => ({ details: mergeDetails(x.details ?? emptyDetails(), found) }));
}

async function processText(raw: string, confidence: number) {
  const text = raw.trim();
  if (!text) return;
  log('doctor', text);
  setUi({ banner: null });
  // "no, make it 10" / "sorry, metformin 1000": the correction is what follows.
  const corrected = text.replace(/^\s*(?:(?:no|nahi|sorry|actually|correction|i mean|not that|wait)[\s,.!]+)+/i, '');
  const applied = applyDictionary(corrected || text, store.get().doctor.personalDictionary);
  const p = plain(applied);
  const n = normalize(applied);
  const s = store.get().session;

  if ((s.pending?.kind === 'confirm_partner' || s.pending?.kind === 'confirm_discard' || s.pending?.kind === 'confirm_name') && (await answerPending(s.pending, p, n, applied))) return;
  // During the 10-second hold "cancel", "undo" and "ruko" undo the send; they must not clear the screen.
  if (s.phase === 'sent' && s.hold && UNDO_RE.test(p)) return undoSend();
  if (/^(cancel|cancel (this|it|that|everything|prescription|the prescription)|discard( it)?)$/.test(p)) return cancel();
  if (/\bnew patient\b/.test(p)) {
    const cur = sessionPatient();
    if (inProgress() && s.items.length && cur) {
      patchSession({ pending: { kind: 'confirm_discard', text: applied } });
      await say(`This will discard the prescription for ${cur.name}. Say discard to start a new patient, or keep dictating.`);
      return;
    }
    return newPatient(applied);
  }
  if (/\bcompanion( mode)? (on|off)\b|\bcompanion mode\b/.test(p)) return companion(applied, p);
  const langOnly = p.match(new RegExp(`^(\\p{L}+) in (${LANG_NAMES_RE})$`, 'u'));
  if (langOnly && (await personLanguage(langOnly[1], langOnly[2]))) return;

  const isCommandVerb = /^(change|remove|delete|add|make|set|update|move|repeat|confirm|done|bas)\b/.test(p);
  const endsDone = /\b(done|bas|ho gaya|that's it|that is it|that's all|that is all|finished)$/.test(p);
  // An answer to an open question is short. Anything that names a new medicine or routine is dictation.
  const namesNewItem = !!s.pending && !['disambiguate', 'unknown'].includes(s.pending.kind) && parseDictation(n, dictWords()).items.length > 0;
  if (s.pending && !isCommandVerb && !endsDone && !namesNewItem && (await answerPending(s.pending, p, n, applied, confidence))) return;

  if (CONFIRM_RE.test(p)) return voiceConfirm();
  if (/^(repeat|say again|read again|repeat that|repeat please|please repeat)$/.test(p)) return repeat();

  const done = p.match(/^(.*?)\s*\b(done|bas|ho gaya|that's it|that is it|that's all|that is all|finished)$/);
  if (done) {
    const rest = done[1].trim();
    if (rest) await dictation(normalize(rest), rest, confidence);
    return finishDictation();
  }

  const rm = n.match(/^(?:remove|delete|drop)\s+(.+)$/);
  if (rm) return removeCmd(rm[1]);
  const add = n.match(/^add\s+(.+)$/);
  if (add) return addCmd(add[1], applied.replace(/^\s*add\s+/i, ''), confidence);
  const mk = n.match(/^(?:make|change|set|move)\s+([^\d]+?)\s+(?:(morning|afternoon|evening|night|bedtime)\s+)?(?:dose\s+)?(?:time\s+)?(?:to\s+|at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm))$/);
  if (mk) return makeTimeCmd(mk[1], mk[2] as Slot | undefined, mk[3]);
  const chOf = n.match(/^(?:change|set|update|make)\s+(?:the\s+)?(?:dose|duration|time|times)\s+(?:of|for)\s+(.+?)\s+(?:to\s+)?(\d.*|once.*|twice.*|thrice.*)$/);
  if (chOf) return changeCmd(chOf[1], chOf[2]);
  const ch = n.match(/^(?:change|set|update|make)\s+(.+?)\s+(?:dose\s+|duration\s+)?(?:to\s+)?(\d.*|once.*|twice.*|thrice.*|(?:morning|afternoon|evening|night|bedtime).*)$/)
    ?? n.match(/^(?:change|set|update|make)\s+(.+?)\s+(?:dose\s+|duration\s+)?to\s+(.+)$/);
  if (ch) return changeCmd(ch[1].replace(/\s+(dose|duration)$/, ''), ch[2]);
  if (/^stop\s+\S/.test(n) && inProgress()) {
    await say('Rem can only record what to take. To stop a medicine, tell the patient directly. Say remove and the name to delete it from this list.');
    return;
  }
  // A correction that matched nothing must not fall into dictation.
  if (/^(change|make|set|update|move|remove|delete)\b/.test(n) && inProgress()) {
    await say("Sorry, I didn't understand that change. Please say it again, for example: change Amlodipine to 10.");
    return;
  }

  if (!inProgress()) {
    // A medicine typed before the patient is set is held, and becomes a card as soon as the patient is set (never dropped silently).
    if (s.phase !== 'sent' && parseDictation(n, dictWords()).items.some((it) => it.type === 'medicine')) {
      record(applied);
      patchSession((x) => ({ pendingMeds: [...(x.pendingMeds ?? []), applied] }));
      await say('Noted. It becomes a card when you set the patient.');
      return;
    }
    // Typed or pasted consultation text before the patient is named is kept, like speech, so the form can be filled from it.
    if (s.phase !== 'sent' && wordCount(applied) >= TYPED_CONSULTATION_WORDS) {
      record(applied);
      noteDetails(applied);
      await say('Added to the conversation. Set the patient to add medicines.');
      return;
    }
    await say(s.phase === 'sent'
      ? 'The plan was sent. Say "new patient" to start the next one.'
      : 'Say "new patient" first, with the name, phone number and reminder language.');
    return;
  }
  const touched = await dictation(n, applied, confidence);
  // What was typed is part of the conversation even when it makes no card (advice, foods, the problem), so the form is filled from it too.
  if (!touched) record(applied);
  if (store.get().session.phase === 'readback') {
    if (!touched) await say("I didn't apply that. Please say it again, or say confirm.");
    else await afterChange();
  }
}

// ---------- patient and companion ----------

async function newPatient(applied: string) {
  const body = applied.replace(/^.*?new patient[\s,.:-]*/i, '');
  const phone = extractPhone(body);
  const lang = detectLang(body);
  const nameRaw = body
    .split(/[\d,.]|\b(?:reminders?|phone|number|mobile|language|in (?:english|hindi|telugu|tamil|kannada))\b/i)[0]
    .replace(/\b(name is|named|called)\b/i, '')
    .trim();
  const name = titleCase(nameRaw.toLowerCase());
  if (!name) {
    await say("Please say the patient's name.");
    return;
  }
  const st = store.get();
  let patient = phone ? st.patients.find((x) => x.phone === phone) : undefined;
  const returning = !!patient;
  if (patient) {
    patient = getPatient(patient.id)!;
  } else {
    patient = { id: uid(), name, phone, language: lang, sharing: { allowedDoctorIds: [st.doctor.id] } };
    store.set((s) => ({ patients: [...s.patients, patient!] }));
  }
  // What was heard, filled in or photographed before the patient was named belongs to this consultation: it is kept, not wiped.
  const prev = st.session;
  const carried = !prev.patientId && prev.phase !== 'sent' ? { transcript: prev.transcript, notes: prev.notes, notesRun: prev.notesRun, photos: prev.photos, skipped: prev.skipped, details: prev.details } : {};
  const held = !prev.patientId && prev.phase !== 'sent' ? prev.pendingMeds ?? [] : [];
  store.set({
    session: {
      ...emptySession(), ...carried, patientId: patient.id, phase: 'dictating',
      createdPatientId: returning ? undefined : patient.id,
      draft: returning && lang && lang !== patient.language ? { language: lang } : undefined,
    },
  });
  // Follow-ups and routines accepted before there was a patient become cards now.
  for (const n of carried.notes ?? []) if (n.state === 'accepted') void cardsFromNote(n);
  // Lines filled in before the language was known are filled again, so the patient gets them in that language.
  if (patient.language && patient.language !== 'en' && carried.notes?.length) void organiseNotes();
  const q = nextQuestion();
  if (q) {
    patchSession({ pending: q.pending });
    await say(q.text);
  } else await greetPatient(sessionPatient()!, returning);
  // Medicines typed before the patient was set become cards now, read as typed (already in the transcript, so it is not added again).
  for (const t of held) {
    const keep = store.get().session.transcript;
    await dictation(normalize(t), t, 1);
    patchSession({ transcript: keep });
  }
}

async function greetPatient(p: Patient, returning = false) {
  await say(`${returning ? 'Returning patient' : 'New patient'} ${p.name}. Reminders in ${LANG_NAME[p.language ?? 'en']}. Go ahead with the prescription.`);
}

async function companion(applied: string, p: string) {
  const patient = sessionPatient();
  if (!patient) {
    await say('Start a patient first, then turn on companion mode.');
    return;
  }
  if (/\b(off|band)\b/.test(p) && !/\bon\b/.test(p)) {
    editSessionPatient({ companionOn: false });
    await say('Companion mode off.');
    return;
  }
  const after = applied.replace(/^.*?companion( mode)?\s*(on)?[\s,.:-]*/i, '');
  const m = after.match(/(?:partner|with|is)\s+([^\d,.]+)/i);
  const name = m ? titleCase(m[1].replace(new RegExp(`\\b(in (${LANG_NAMES_RE})|phone|number|mobile)\\b.*$`, 'i'), '').trim().toLowerCase()) : patient.companion?.name;
  if (!name) {
    await say('Who is the partner? Say for example: companion mode on, partner Lakshmi, 9123456780.');
    return;
  }
  const phone = extractPhone(after) ?? (patient.companion?.name === name ? patient.companion.phone : undefined);
  const language = detectLang(after) ?? patient.companion?.language;
  editSessionPatient({ companionOn: true, companion: { name, phone, language } });
  await say(`Companion mode on. ${name} will be asked to confirm each dose.`);
  if (!phone) {
    patchSession({ pending: { kind: 'partner_phone' } });
    await say(`What is ${name}'s phone number?`);
    return;
  }
  await maybeSendPartnerIntro();
}

/** After the plan went out, a new partner is only messaged once the doctor confirms the number (rule 2). */
async function maybeSendPartnerIntro() {
  const s = store.get().session;
  const p = sessionPatient();
  if (s.phase !== 'sent' || !p?.companionOn || !p.companion?.phone) return;
  patchSession({ pending: { kind: 'confirm_partner' } });
  await say(`${p.companion.name}, number ending ${lastDigits(p.companion.phone)}, will get messages about ${p.name} in ${LANG_NAME[partnerLang(p)]}. Say confirm to send, or cancel.`);
}

async function personLanguage(who: string, langWord: string): Promise<boolean> {
  const p = sessionPatient();
  const lang = detectLang(langWord);
  if (!p || !lang) return false;
  if (p.companion && key(p.companion.name.split(' ')[0]) === key(who)) {
    editSessionPatient({ companion: { ...p.companion, language: lang } });
    await say(`${p.companion.name} will get messages in ${LANG_NAME[lang]}.`);
    await maybeSendPartnerIntro();
    return true;
  }
  if (key(firstName(p)) === key(who)) {
    editSessionPatient({ language: lang });
    await say(`${p.name} will get reminders in ${LANG_NAME[lang]}.`);
    return true;
  }
  return false;
}

// ---------- dictation ----------

function applyConfidence(it: Item, confidence: number): Item {
  const out = { ...it, confidence: confidence > 0 ? confidence : 1 };
  if (confidence > 0 && confidence < 0.7) {
    if (out.type === 'medicine' && out.dose !== undefined && !out.uncertain.includes('dose')) out.uncertain = [...out.uncertain, 'dose'];
    const partner = riskyPartner(out.name);
    if (partner && out.nameState === 'ok') {
      out.nameState = 'ambiguous';
      out.candidates = [out.name, partner];
    }
  }
  return syncItem(out);
}

async function parseChunk(n: string, applied: string, attachPrefix: boolean): Promise<ParseOutput> {
  const rules = parseDictation(n, dictWords(), { attachPrefix });
  // The LLM (on the server, PRODUCT_PLAN F10) is asked only when the rules left a medicine unknown or ambiguous.
  if (!io.parse || rules.prefix || !rules.items.some((i) => i.nameState !== 'ok')) return rules;
  const llm = await io.parse(applied, n, dictWords());
  if (!llm || llm.items.length < rules.items.length) return rules;
  // Keep the rule parser's segment text so the next speech chunk can still continue the last item.
  return llm.items.length === rules.items.length ? { ...llm, segments: rules.segments } : { ...llm, segments: llm.items.map(() => '') };
}

async function dictation(n: string, applied: string, confidence: number, overheard = false): Promise<boolean> {
  const s = store.get().session;
  // Overheard speech may only finish the last card while that card still lacks something, and only if it reads like its continuation.
  const lastCard = s.items.find((i) => i.id === s.lastSegment?.itemId);
  const mayContinue = !overheard || (!!lastCard && itemStatus(lastCard) !== 'green' && CONTINUES.test(n));
  const parsed = await parseChunk(n, applied, !s.lastSegment?.text || !mayContinue);
  if (overheard) {
    if (!mayContinue) parsed.prefix = '';
    const keep = parsed.items.map(soundsPrescribed);
    parsed.uncertain = parsed.uncertain.filter((u) => keep[u.itemIndex]).map((u) => ({ ...u, itemIndex: keep.slice(0, u.itemIndex).filter(Boolean).length }));
    parsed.segments = parsed.segments.filter((_, i) => keep[i] ?? true);
    parsed.items = parsed.items.filter((_, i) => keep[i]);
  }
  let next = [...s.items];
  let lastSegment = s.lastSegment;
  let touched: string | undefined;

  // A chunk that starts mid-item ("…once at night 30 days") continues the previous item.
  if (parsed.prefix && lastSegment?.text) {
    const prev = next.find((i) => i.id === lastSegment!.itemId);
    const joined = `${lastSegment.text} ${parsed.prefix}`;
    const merged = prev ? reparseSegment(prev, joined, dictWords()) : undefined;
    if (prev && merged) {
      const keepName = prev.nameState !== 'ok' || prev.typed ? { name: prev.name, nameState: prev.nameState, candidates: prev.candidates, typed: prev.typed, heardAs: prev.heardAs } : {};
      next = next.map((i) => (i.id === prev.id ? applyConfidence(syncItem({ ...merged, ...keepName }), Math.min(confidence || 1, prev.confidence)) : i));
      lastSegment = { itemId: prev.id, text: joined };
      touched = prev.id;
    }
  }

  const fresh = parsed.items.map((it, idx) => {
    let out = it;
    for (const u of parsed.uncertain.filter((x) => x.itemIndex === idx)) {
      if (u.field === 'name') {
        const partner = riskyPartner(out.name);
        out = { ...out, nameState: 'ambiguous', candidates: partner ? [out.name, partner] : [out.name] };
      } else if (['dose', 'times', 'duration'].includes(u.field) && !out.uncertain.includes(u.field)) {
        out = { ...out, uncertain: [...out.uncertain, u.field] };
      }
    }
    return applyConfidence(out, confidence);
  });
  // Dictating a medicine that is already on the list replaces it ("metformin 1000, not 500").
  const replaced: string[] = [];
  for (const it of fresh) {
    const dup = it.type === 'medicine' && it.nameState === 'ok' ? next.findIndex((x) => x.type === 'medicine' && x.nameState === 'ok' && x.name === it.name) : -1;
    if (dup >= 0) {
      it.id = next[dup].id;
      next[dup] = overheard ? overheardChange(next[dup], it) : it;
      replaced.push(it.name);
    } else next.push(it);
  }
  if (fresh.length) {
    const last = fresh[fresh.length - 1];
    lastSegment = { itemId: last.id, text: parsed.segments[parsed.segments.length - 1] ?? '' };
    touched = last.id;
  }
  if (!touched) return false;
  patchSession({
    items: next,
    lastSegment,
    lastItemId: touched,
    ...(overheard ? {} : { transcript: (s.transcript ? s.transcript + ' ' : '') + applied }),
    flash: { itemId: touched, n: (s.flash?.n ?? 0) + 1 },
  });
  for (const name of replaced) await say(`Updated ${name}.`);
  if (s.phase === 'readback') for (const it of fresh) if (!replaced.includes(it.name)) await say(`Added ${itemSentence(it)}`);
  return true;
}

async function finishDictation() {
  const s = store.get().session;
  if (!inProgress()) {
    await say('Say "new patient" first.');
    return;
  }
  if (!s.items.length) {
    await say("I haven't heard any medicines yet. Go ahead with the prescription.");
    return;
  }
  patchSession({ doneRequested: true });
  await afterChange();
}

// ---------- consultation notes ----------

export const acceptedNotes = (notes: SessionNote[] = []) => notes.filter((n) => n.state === 'accepted').map(({ group, text, quote, source, patientText }) => ({ group, text, quote, ...(source ? { source } : {}), ...(patientText ? { patientText } : {}) }));
const noteKey = (n: { group: string; text: string }) => `${n.group}:${n.text.toLowerCase()}`;
/** The words a line was made from: the same words filled in again (worded a little differently) are the same line. */
const quoteKey = (n: { group: string; quote: string }) => `${n.group}:${n.quote.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()}`;

/**
 * Sends what has been heard to be sorted into notes. Nothing it returns changes a card, the patient details or the record until the doctor
 * accepts it. It never blocks the prescription, and it is not queued behind speech.
 */
/** A fill still "working" after this long has been lost (a reload, a dropped answer): it never blocks the next one. */
const FILL_STALE_MS = 60_000;
let fillStarted = 0;
/** Words that arrived while a fill was running: filled as soon as it finishes, so the latest words are never left out. */
let fillAgain = false;

export async function organiseNotes(force = false): Promise<void> {
  const s = store.get().session;
  const transcript = s.transcript.trim();
  const photos = s.photos ?? [];
  // What the notes are made from: the words heard, which photos, and a patient language other than English (the lines the patient gets are
  // translated into it). The same input is not sent twice by itself; the doctor's tap always sends.
  const language = sessionPatient()?.language;
  const from = `${transcript}\u0000${photos.map((p) => p.id).join(',')}${language && language !== 'en' ? `\u0000${language}` : ''}`;
  if ((!transcript && !photos.length) || s.phase === 'sent') return;
  // The screen lost its server connection (the app was updated while open): say so instead of doing nothing.
  if (!io.organise) return patchSession({ notesRun: { status: 'offline', from } });
  if (s.notesRun?.status === 'working' && Date.now() - fillStarted < FILL_STALE_MS) { fillAgain = true; return; }
  if (!force && s.notesRun?.status === 'done' && s.notesRun.from === from) return;
  const p = sessionPatient();
  fillStarted = Date.now();
  fillAgain = false;
  patchSession({ notesRun: { status: 'working', from } });
  const r = await io.organise(transcript, [p?.name, p?.companion?.name].filter((x): x is string => !!x), { photos, language: p?.language })
    .catch((): { ok: false; reason: 'failed' } => ({ ok: false, reason: 'failed' }));
  const now = store.get().session;
  // The doctor moved on to another patient while waiting: this answer belongs to nobody on screen. (Naming the patient while waiting is the
  // same consultation: the answer is kept.) Either way the form is never left saying "Filling in…".
  if ((s.patientId && now.patientId !== s.patientId) || now.phase === 'sent') {
    if (now.notesRun?.status === 'working') patchSession({ notesRun: undefined });
    return;
  }
  if (!r.ok) return patchSession({ notesRun: { status: r.reason, from } });
  patchSession((x) => {
    const kept = (x.notes ?? []).filter((n) => n.state !== 'new');
    const known = new Set(kept.map(noteKey));
    const quoted = new Set(kept.filter((n) => n.source !== 'typed').map(quoteKey));
    // A line already checked, or typed over, gets the translation that arrives now (the patient was set after the first fill).
    const translations = new Map(r.notes.flatMap((n) => (n.patientText ? [[quoteKey(n), n.patientText] as const] : [])));
    // A proposal that comes back again keeps its id, so a line the doctor is reading or editing stays put while the form refills.
    const before = new Map((x.notes ?? []).filter((n) => n.state === 'new').map((n) => [noteKey(n), n.id]));
    // When the doctor speaks again after an earlier fill, the lines that are new this time are marked, so the update is easy to see.
    const refill = !!x.notes?.length;
    const added = r.notes.filter((n) => !known.has(noteKey(n)) && !quoted.has(quoteKey(n))).map((n): SessionNote => {
      const id = before.get(noteKey(n));
      return { ...n, id: id ?? uid(), state: 'new', ...(refill && !id ? { fresh: true } : {}) };
    });
    const checked = kept.map(({ fresh: _f, ...k }) => {
      const patientText = k.source !== 'typed' ? translations.get(quoteKey(k)) : undefined;
      return patientText ? { ...k, patientText } : k;
    });
    // Lines that stay keep their place on the form; new ones follow.
    const at = new Map((x.notes ?? []).map((n, i) => [n.id, i]));
    const place = (n: SessionNote) => at.get(n.id) ?? at.size;
    return { notesRun: { status: 'done', from }, notes: [...checked, ...added].sort((a, b) => place(a) - place(b)) };
  });
  // A medicine the model noticed that has no card is only offered, read by the app's own parser from the words said.
  for (const quote of r.medicineQuotes) {
    const found = parseDictation(normalize(quote), dictWords(), { attachPrefix: false });
    for (const [i, it] of found.items.entries()) {
      const allergy = mentionVerdict(i ? found.segments[i - 1] : found.prefix, found.segments[i]) === 'allergy' || /allerg/i.test(quote);
      const known = items().some((x) => x.name === it.name) || (store.get().session.skipped ?? []).some((k) => k.name === it.name);
      if (it.type === 'medicine' && !allergy && !known) skip(it.name, found.segments[i]);
    }
  }
  // Lines on the prescription photo: offered with what was read, so the doctor compares them with the photo before adding (rules 1 and 3).
  for (const reading of r.photoMedicines ?? []) {
    if (/allerg/i.test(reading)) continue;
    const it = parseDictation(normalize(reading), dictWords(), { attachPrefix: false }).items.find((x) => x.type === 'medicine');
    const name = it?.name ?? reading.slice(0, 40);
    const known = items().some((x) => x.name === name) || (store.get().session.skipped ?? []).some((k) => k.name === name);
    if (!known) skip(name, reading, 'photo');
  }
  if (fillAgain) { fillAgain = false; void organiseNotes(); }
}

/** Adds a prescription photo (memory only) and reads it with what was heard so far. */
export function addPhoto(photo: Omit<SessionPhoto, 'id'>) {
  patchSession((x) => ({ photos: [...(x.photos ?? []), { ...photo, id: uid() }].slice(-4) }));
  void organiseNotes();
}
export const removePhoto = (id: string) => patchSession((x) => ({ photos: (x.photos ?? []).filter((p) => p.id !== id) }));

/** Groups whose accepted lines may set a reminder: "review after 5 days" becomes a follow-up card, "walk 30 minutes every morning" a routine. */
const REMINDER_GROUPS: NoteGroup[] = ['followUp', 'advice'];

/**
 * An accepted follow-up or advice line that names a follow-up or a routine with a time becomes a card, so the patient is reminded. The
 * app's own parser reads the doctor's words (never the model), and nothing is added that is already on the list. The card is checked in the
 * read-back like any other.
 */
function cardsFromNote(note: SessionNote): Promise<void> {
  if (!REMINDER_GROUPS.includes(note.group)) return chain;
  chain = chain.then(async () => {
    if (!inProgress()) return;
    const words = normalize(note.source === 'typed' ? note.text : note.quote);
    const now = items();
    const fresh = parseDictation(words, dictWords(), { attachPrefix: false }).items
      .filter((it) => (it.type === 'followup' && it.durationValue && !now.some((x) => x.type === 'followup'))
        || (it.type === 'routine' && it.schedule.length && !now.some((x) => x.type === 'routine' && x.name === it.name)))
      .map((it) => applyConfidence(it, 1));
    if (!fresh.length) return;
    patchSession((x) => ({ items: [...x.items, ...fresh], lastItemId: fresh[fresh.length - 1].id, flash: { itemId: fresh[fresh.length - 1].id, n: (x.flash?.n ?? 0) + 1 } }));
    if (store.get().session.phase === 'readback') await afterChange();
  }).catch((e) => console.error(e));
  return chain;
}

/** The form's lines can be filled and edited from the start of the consultation, before the patient is named, until the plan is sent. */
const notesOpen = () => store.get().session.phase !== 'sent';

/**
 * The doctor corrects the transcription (a misheard word, a wrong number). The form is filled from the corrected words: they replace what
 * was heard, on screen and in the record, and the fields are filled again. Rem's own questions stay on screen.
 */
export function editTranscript(text: string) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!notesOpen() || t === store.get().session.transcript.trim()) return;
  patchSession({ transcript: t });
  store.set((st) => ({ log: [...st.log.filter((l) => l.role === 'app'), ...(t ? [{ id: uid(), role: 'doctor' as const, text: t, at: Date.now(), noVoice: true }] : [])] }));
  if (t) void organiseNotes();
}

/** A line the doctor types into a field of the prescription: the doctor's own words, accepted as written. */
export function addOwnNote(group: NoteGroup, text: string) {
  const t = text.trim().slice(0, 200);
  if (!t || !notesOpen()) return;
  const note: SessionNote = { id: uid(), group, text: t, quote: t, source: 'typed', state: 'accepted' };
  patchSession((x) => ({ notes: [...(x.notes ?? []).filter((n) => noteKey(n) !== noteKey(note)), note] }));
  void cardsFromNote(note);
}

/**
 * The doctor rewrites a filled-in line. The new words are the doctor's own (source 'typed', accepted); what was heard or read stays as the
 * quote for the record. A translation made for the old words no longer matches, so it is dropped and the line is sent as written.
 */
export function editNote(id: string, text: string) {
  const t = text.trim().slice(0, 200);
  const note = store.get().session.notes?.find((n) => n.id === id);
  if (!note || !t || !notesOpen()) return;
  const changed = t !== note.text;
  const next: SessionNote = changed ? { ...note, text: t, source: 'typed', patientText: undefined, meaning: undefined, state: 'accepted' } : { ...note, state: 'accepted' };
  patchSession((x) => ({ notes: x.notes!.map((n) => (n.id === id ? next : n)) }));
  detailsFromNote(next);
  void cardsFromNote(next);
}

/** The doctor checked the whole form and accepts every line still proposed, in one tap. */
export function acceptAllNotes() {
  for (const n of store.get().session.notes ?? []) if (n.state === 'new') decideNote(n.id, 'accepted');
}

export function decideNote(id: string, state: 'accepted' | 'ignored') {
  const note = store.get().session.notes?.find((n) => n.id === id);
  if (!note) return;
  patchSession((x) => ({ notes: x.notes!.map((n) => (n.id === id ? { ...n, state } : n)) }));
  if (state === 'accepted') {
    void cardsFromNote(note);
    detailsFromNote(note);
  }
  // An accepted allergy also belongs on the patient's details, where it is shown in red.
  if (note.group === 'allergies' && state === 'accepted') {
    patchSession((x) => ({ details: mergeDetails(x.details ?? emptyDetails(), { conditions: [], allergies: [note.text.charAt(0).toUpperCase() + note.text.slice(1)] }) }));
  }
}

/** An accepted reading that clearly names the age, weight or height fills that box on the patient's details. */
function detailsFromNote(note: SessionNote) {
  if (note.group !== 'vitals') return;
  const { age, weightKg, heightCm } = extractDetails(note.text);
  const found = { ...(age !== undefined ? { age } : {}), ...(weightKg !== undefined ? { weightKg } : {}), ...(heightCm !== undefined ? { heightCm } : {}), conditions: [], allergies: [] };
  if (hasDetails(found)) patchSession((x) => ({ details: mergeDetails(x.details ?? emptyDetails(), found) }));
}

// ---------- answering a pending question ----------

async function answerPending(pending: Pending, p: string, n: string, applied: string, confidence = 1): Promise<boolean> {
  const patient = sessionPatient();
  if (!patient) return false;
  switch (pending.kind) {
    case 'patient_phone': {
      const phone = extractPhone(applied);
      if (!phone) return false;
      const existing = store.get().patients.find((x) => x.phone === phone && x.id !== patient.id);
      if (existing) {
        const keepLang = patient.language ?? existing.language;
        if (store.get().session.createdPatientId === patient.id) store.set((s) => ({ patients: s.patients.filter((x) => x.id !== patient.id) }));
        patchSession({ patientId: existing.id, createdPatientId: undefined, pending: null, draft: keepLang && keepLang !== existing.language ? { language: keepLang } : undefined });
      } else editSessionPatient({ phone });
      const q = nextQuestion();
      if (q && (q.pending.kind === 'patient_language')) {
        patchSession({ pending: q.pending });
        await say(q.text);
      } else {
        patchSession({ pending: null });
        await greetPatient(sessionPatient()!, !!existing);
        if (store.get().session.doneRequested || items().length) await afterChange();
      }
      return true;
    }
    case 'patient_language': {
      const lang = detectLang(applied);
      if (!lang) return false;
      editSessionPatient({ language: lang });
      patchSession({ pending: null });
      await greetPatient(sessionPatient()!);
      if (items().length) await afterChange();
      return true;
    }
    case 'partner_phone': {
      const phone = extractPhone(applied);
      if (!phone || !patient.companion) return false;
      editSessionPatient({ companion: { ...patient.companion, phone } });
      patchSession({ pending: null });
      await say(`${patient.companion.name}'s number saved.`);
      await maybeSendPartnerIntro();
      if (items().length && store.get().session.phase !== 'sent') await afterChange();
      return true;
    }
    case 'confirm_name': {
      if (SAME_PATIENT_RE.test(p)) {
        patchSession({ pending: null, confirmName: true });
        await confirm();
        return true;
      }
      patchSession({ pending: null });
      return false;
    }
    case 'confirm_discard': {
      if (DISCARD_RE.test(p)) {
        const created = store.get().session.createdPatientId;
        store.set((x) => ({
          session: emptySession(),
          patients: created && !x.visits.some((v) => v.patientId === created) ? x.patients.filter((pt) => pt.id !== created) : x.patients,
        }));
        await newPatient(pending.text);
        return true;
      }
      patchSession({ pending: null });
      if (NO_RE.test(p) || /^(cancel|keep|continue)/.test(p)) {
        await say('OK, continuing with the current prescription.');
        return true;
      }
      return false;
    }
    case 'confirm_partner': {
      if (CONFIRM_RE.test(p)) {
        patchSession({ pending: null });
        if (patient.companion) {
          const intro = partnerIntro(patient);
          if (intro) pushMessages([intro]);
          await say(`Message sent to ${patient.companion.name}.`);
        }
        return true;
      }
      if (/^(cancel|no|nahi|don't send|do not send)$/.test(p)) {
        patchSession({ pending: null });
        editSessionPatient({ companionOn: false });
        await say('Not sent. Companion mode off.');
        return true;
      }
      return false;
    }
    case 'disambiguate': {
      const it = getItem(pending.itemId);
      if (!it) return false;
      // Look-alike names (critique M5): only the full name counts. "First one", "yes", "haan" and near-matches are refused, so a mishearing can never pick the answer.
      const named = pending.options.filter((o) => p.includes(key(o)));
      if (named.length === 1) {
        await chooseOption(it.id, named[0]);
        return true;
      }
      if (/\b(neither|none|no|nahi)\b/.test(p)) {
        updateItem(it.id, (x) => ({ ...x, nameState: 'unknown', candidates: [] }));
        await afterChange();
        return true;
      }
      await say(`Please say the full name: ${pending.options.join(' or ')}.`);
      return true;
    }
    case 'unknown': {
      const it = getItem(pending.itemId);
      if (!it) return false;
      // By voice, only accept spelled letters or a name already in the list, so that
      // something like "30 days" can never end up in the personal dictionary.
      const letters = p.split(' ');
      const spelled = letters.length > 2 && letters.every((l) => /^\p{L}$/u.test(l)) ? letters.join('') : null;
      const known = !/\d/.test(p) && exactMatch(p, dictWords()).kind === 'exact' ? p : null;
      const word = spelled ?? known;
      if (!word) {
        await say(`Please spell ${it.heardAs ?? 'the name'} letter by letter, or type it on the red card.`);
        return true;
      }
      await setTypedName(it.id, word);
      return true;
    }
    case 'field': {
      const it = getItem(pending.itemId);
      if (!it) return false;
      if (pending.field === 'dose') {
        const m = n.match(/(\d+(?:\.\d+)?)\s*(mg|mcg|g|iu|units?|ml)?/);
        if (!m) {
          await say(`Sorry, I didn't catch that. What is the dose of ${it.name}?`);
          return true;
        }
        updateItem(it.id, (x) => withDose(x, Number(m[1]), unitOf(m[2])));
        await say(`${it.name} dose: ${doseSpoken(getItem(it.id)!)}.`);
      } else if (pending.field === 'duration') {
        const d = parseDuration(n) ?? (it.type !== 'followup' && /^\d+$/.test(n.trim()) ? { value: Number(n.trim()), unit: 'day' as const, match: '' } : undefined);
        if (!d) {
          await say(it.type === 'followup' ? `Sorry. In how many days or weeks should ${firstName(patient)} come back?` : `Sorry. For how many days should ${firstName(patient)} take ${it.name}?`);
          return true;
        }
        updateItem(it.id, (x) => ({ ...dropUncertain(x, 'duration'), durationValue: d.value, durationUnit: d.unit }));
        await say(`${it.name}: ${durationText(d.value, d.unit)}.`);
      } else if (pending.field === 'times') {
        if (it.unsupported) {
          await say(`Rem can't send "${it.unsupported}" reminders yet. Please tell ${firstName(patient)} directly, and say remove ${it.name}.`);
          return true;
        }
        const food = /\bafter food\b/.test(n) ? 'after' : /\bbefore food\b|\bempty stomach\b/.test(n) ? 'before' : it.food;
        const { entries } = parseEntries(n.replace(/\b(after|before) food\b/g, ' '), food, it.quantity, true);
        if (!entries.length) {
          await say(`Sorry. At what time should ${firstName(patient)} take ${it.name}? For example: morning and night, or 9 PM.`);
          return true;
        }
        // Every N hours needs the first dose as a clock time: a word like "morning" would be a guess.
        if (it.repeat?.kind === 'every_hours' && (entries.length !== 1 || entries[0].slot !== 'custom')) {
          await say(`Please say the clock time of the first dose of ${it.name}, for example 6 AM.`);
          return true;
        }
        updateItem(it.id, (x) => ({ ...dropUncertain(x, 'times'), schedule: entries, freq: undefined, proposal: undefined }));
        await say(`${it.name}: ${entries.map(slotPhraseEn).join(' and ')}.`);
      } else if (pending.field === 'days') {
        const days = parseWeekdays(n);
        if (!days.length) {
          await say(`Sorry. On which day of the week should ${firstName(patient)} take ${it.name}? For example, Monday.`);
          return true;
        }
        updateItem(it.id, (x) => ({ ...dropUncertain(x, 'days'), repeat: { kind: 'weekly', days } }));
        await say(`${it.name}: every ${days.map((d) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d]).join(' and ')}.`);
      }
      // A shaky answer keeps the field yellow: the doctor repeats it, types it, or taps "keep" on the card.
      if (confidence > 0 && confidence < 0.7) {
        updateItem(it.id, (x) => ({ ...x, uncertain: [...new Set([...x.uncertain, pending.field])] }), false);
      }
      await afterChange();
      return true;
    }
    case 'freq_fix': {
      const it = getItem(pending.itemId);
      if (!it) return false;
      if (YES_RE.test(p) && !/\bsend\b/.test(p)) {
        updateItem(it.id, (x) => ({ ...x, schedule: pending.proposal, freq: pending.proposal.length, proposal: undefined }));
        await say(`${it.name}: ${pending.proposal.map(slotPhraseEn).join(' and ')}.`);
        await afterChange();
        return true;
      }
      const { entries } = parseEntries(n, it.food, it.quantity, true);
      if (entries.length) {
        updateItem(it.id, (x) => ({ ...x, schedule: entries, freq: undefined, proposal: undefined }));
        await say(`${it.name}: ${entries.map(slotPhraseEn).join(' and ')}.`);
        await afterChange();
        return true;
      }
      if (NO_RE.test(p)) {
        updateItem(it.id, (x) => ({ ...x, schedule: [], freq: undefined, proposal: undefined }));
        await afterChange();
        return true;
      }
      return false;
    }
    case 'time_target': {
      const it = getItem(pending.itemId);
      const slot = n.match(/\b(morning|afternoon|evening|night|bedtime)\b/)?.[1] as Slot | undefined;
      if (!it || !slot) return false;
      patchSession({ pending: null });
      await applyTime(it, slot, pending.time);
      return true;
    }
  }
}

// ---------- actions the UI can call directly ----------

export async function chooseOption(itemId: string, option: string) {
  const it = getItem(itemId);
  if (!it) return;
  updateItem(itemId, (x) => ({ ...dropUncertain(x, 'name'), name: option, nameState: 'ok', candidates: [] }));
  log('doctor', option);
  await say(`${option}.`);
  await afterChange();
}

export async function markUnknown(itemId: string) {
  updateItem(itemId, (x) => ({ ...x, nameState: 'unknown', candidates: [] }));
  await afterChange();
}

/** Doctor typed (or spelled) the name of a medicine not in the list. Saved to the personal dictionary. */
export async function setTypedName(itemId: string, typed: string) {
  const it = getItem(itemId);
  if (!it || !typed.trim()) return;
  const m = exactMatch(typed, dictWords());
  const fuzzy = m.kind === 'exact' ? m : matchMedicine(typed, dictWords());
  const name = fuzzy.kind === 'exact' ? fuzzy.generic : titleCase(typed.trim().toLowerCase());
  const heard = it.heardAs ?? it.name;
  if (key(heard) !== key(name)) teachWord(heard, name);
  updateItem(itemId, (x) => ({ ...x, name, nameState: 'ok', candidates: [], typed: fuzzy.kind !== 'exact', brand: fuzzy.kind === 'exact' ? fuzzy.brand : undefined }));
  await say(`${name} saved.`);
  await afterChange();
}

export { teachableWord };

export function teachWord(heard: string, correct: string): boolean {
  const h = heard.trim().toLowerCase();
  const c = correct.trim();
  if (!h || !c || !teachableWord(h) || /\d/.test(c)) return false;
  store.set((s) => ({
    doctor: { ...s.doctor, personalDictionary: [...s.doctor.personalDictionary.filter((d) => d.heard !== h), { heard: h, correct: c }] },
  }));
  return true;
}

export function forgetWord(heard: string) {
  store.set((s) => ({ doctor: { ...s.doctor, personalDictionary: s.doctor.personalDictionary.filter((d) => d.heard !== heard) } }));
}

/** "Repeat" mic icon on a yellow field: listen only for that field. */
export async function askField(itemId: string, field: 'dose' | 'times' | 'duration' | 'name') {
  const it = getItem(itemId);
  if (!it) return;
  const p = sessionPatient();
  if (field === 'name' && it.candidates.length) {
    patchSession({ pending: { kind: 'disambiguate', itemId, options: it.candidates } });
    await say(it.candidates.length > 1 ? `Did you mean ${it.candidates[0]} or ${it.candidates[1]}?` : `Did you mean ${it.candidates[0]}?`);
    return;
  }
  patchSession({ pending: field === 'name' ? { kind: 'unknown', itemId } : { kind: 'field', itemId, field } });
  const q = {
    dose: `Please repeat the dose for ${it.name}.`,
    times: `Please repeat the time for ${it.name}.`,
    duration: it.type === 'followup' ? `When should ${firstName(p)} come back?` : `For how many days should ${firstName(p)} take ${it.name}?`,
    name: 'Please spell or type the medicine name.',
  }[field];
  await say(q);
}

/** Doctor typed a dose on the card. It goes through the same plausibility re-entry as a spoken dose. */
/**
 * The doctor types what a card is missing ("1-0-1 after food for 5 days", "morning and night", "5 days", "twice a day"). Everything in
 * the text is applied at once, read by the app's own parser together with the card's name and dose; what the card already had stays.
 * Anything still unclear stays marked on the card (rule 3), and a line that cannot be read is said so, on the card's own terms.
 */
export function fillMissing(itemId: string, text: string): Promise<void> {
  chain = chain.then(async () => {
    const it = getItem(itemId);
    const typed = text.trim();
    if (!it || !typed) return;
    const base = `${it.name} ${it.dose !== undefined ? `${it.dose} ${it.unit ?? 'mg'}` : ''}`;
    const read = reparseSegment(it, normalize(`${base} ${typed}`), dictWords());
    if (!read) {
      await say(`Sorry, I could not read that for ${it.name}. Type the times and the days, for example: 1-0-1 after food for 5 days.`);
      return;
    }
    const gaveTimes = read.schedule.length > 0 || !!read.proposal;
    const gaveDays = read.durationValue !== undefined;
    updateItem(itemId, (x) => ({
      ...read,
      name: x.name, nameState: x.nameState, candidates: x.candidates, typed: x.typed, heardAs: x.heardAs, brand: x.brand,
      ...(read.dose === undefined && x.dose !== undefined ? { dose: x.dose, unit: x.unit } : {}),
      ...(!gaveTimes ? { schedule: x.schedule, freq: x.freq, proposal: x.proposal } : {}),
      ...(!gaveDays ? { durationValue: x.durationValue, durationUnit: x.durationUnit, durationDays: x.durationDays } : {}),
      uncertain: read.uncertain.filter((u) => !(u === 'times' && gaveTimes && !read.uncertain.includes('times')) && !(u === 'duration' && gaveDays)),
    }));
    // The card's open question (if any) has been answered by what was typed.
    const p = store.get().session.pending;
    if (p && 'itemId' in p && p.itemId === itemId) patchSession({ pending: null });
    log('doctor', `${it.name}: ${typed}`);
    record(`${it.name} ${typed}`);
    await afterChange();
  }).catch((e) => console.error(e));
  return chain;
}

export async function typeDose(itemId: string, text: string) {
  const it = getItem(itemId);
  const m = text.trim().replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(mg|mcg|g|iu|units?|ml)?$/i);
  if (!it || !m) return;
  updateItem(itemId, (x) => withDose(x, Number(m[1]), unitOf(m[2]?.toLowerCase())));
  log('doctor', `Typed dose ${text.trim()} for ${it.name}`);
  const cur = getItem(itemId)!;
  if (cur.uncertain.includes('dose_high')) await say(`Please type the ${it.name} dose again to confirm it.`);
  await afterChange();
}

/** Doctor confirms a value Rem marked unclear ("Yes, keep"). */
export async function acceptField(itemId: string, field: 'dose' | 'times' | 'duration') {
  const it = getItem(itemId);
  if (!it) return;
  // A dose above the usual maximum is never kept with one tap or word: it must be said or typed again.
  if (field === 'dose' && it.uncertain.includes('dose_high')) {
    await say(`Please say or type the ${it.name} dose again.`);
    return;
  }
  updateItem(itemId, (x) => dropUncertain(x, field));
  log('doctor', `Keep ${field} for ${it.name}`);
  const s = store.get().session;
  if (s.pending && 'itemId' in s.pending && s.pending.itemId === itemId) patchSession({ pending: null });
  await afterChange();
}

export function removeItem(itemId: string) {
  const it = getItem(itemId);
  setItems(items().filter((i) => i.id !== itemId));
  const s = store.get().session;
  if (s.pending && 'itemId' in s.pending && s.pending.itemId === itemId) patchSession({ pending: null });
  if (it) log('app', `Removed ${it.name}.`);
}

// ---------- corrections ----------

function findTarget(text: string): Item | undefined {
  const t = key(text.replace(/^(the)\s+/, ''));
  const list = items();
  if (['it', 'that', 'this', 'the dose'].includes(t)) return list.find((i) => i.id === store.get().session.lastItemId) ?? list[list.length - 1];
  const ord = t.match(/^(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|last)( one| 1| item| medicine)?$/);
  if (ord) {
    const idx = { first: 0, '1st': 0, second: 1, '2nd': 1, third: 2, '3rd': 2, fourth: 3, '4th': 3, fifth: 4, '5th': 4, last: list.length - 1 }[ord[1]]!;
    return list[idx];
  }
  const direct = list.find((i) => [i.name, i.heardAs, i.brand].some((x) => x && (key(x) === t || key(x).startsWith(t + ' ') || (t.length >= 4 && key(x).startsWith(t)))));
  if (direct) return direct;
  const scored = list.map((i) => ({ i, s: similarity(t, i.name) })).sort((a, b) => b.s - a.s);
  return scored[0] && scored[0].s >= 0.7 ? scored[0].i : undefined;
}

async function notFound(text: string) {
  await say(`I couldn't find ${text} in this prescription.`);
}

async function requireProgress(): Promise<boolean> {
  if (inProgress()) return true;
  await say('There is no prescription in progress.');
  return false;
}

async function removeCmd(target: string) {
  if (!(await requireProgress())) return;
  const it = findTarget(target);
  if (!it) return notFound(target);
  setItems(items().filter((i) => i.id !== it.id));
  patchSession({ pending: null });
  await say(`Removed ${it.name}.`);
  await afterChange();
}

async function addCmd(n: string, applied: string, confidence: number) {
  if (!(await requireProgress())) return;
  const before = items().length;
  patchSession({ lastSegment: undefined });
  await dictation(n, applied, confidence);
  const added = items().slice(before);
  if (!added.length) {
    await say(`Sorry, I didn't understand what to add.`);
    return;
  }
  if (store.get().session.phase !== 'readback') for (const it of added) await say(`Added ${itemSentence(it)}`);
  await afterChange();
}

async function changeCmd(target: string, value: string) {
  if (!(await requireProgress())) return;
  const it = findTarget(target);
  if (!it) return notFound(target);
  // One correction can change several things: "to 20 for 60 days", "to 10 mg at 9 PM".
  const dur = parseDuration(value);
  let rest = dur ? value.replace(dur.match, ' ') : value;
  const clock = parseClock(rest);
  if (clock) rest = rest.replace(/(?:at\s+)?\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|(?:at\s+)?\b\d{1,2}:\d{2}\b/, ' ');
  const m = rest.match(/^\s*(\d+(?:\.\d+)?)\s*(mg|mcg|g|iu|units?|ml)?\b/);
  const said: string[] = [];
  if (dur) {
    const days = dur.value * (dur.unit === 'month' ? 30 : dur.unit === 'week' ? 7 : 1);
    updateItem(it.id, (x) => ({ ...dropUncertain(x, 'duration'), durationValue: dur.value, durationUnit: dur.unit, uncertain: days > 365 ? [...dropUncertain(x, 'duration').uncertain, 'duration'] : dropUncertain(x, 'duration').uncertain }));
    said.push(`duration changed to ${durationText(dur.value, dur.unit)}`);
  }
  if (m) {
    updateItem(it.id, (x) => withDose(x, Number(m[1]), unitOf(m[2])));
    said.push(`changed to ${doseSpoken(getItem(it.id)!)}`);
  }
  if (clock && (dur || m)) {
    const cur = getItem(it.id)!;
    if (cur.schedule.length === 1) {
      updateItem(it.id, (x) => ({ ...dropUncertain(x, 'times'), schedule: x.schedule.map((e) => ({ ...e, time: clock })) }));
      said.push(`time changed to ${fmt12Short(clock)}`);
    } else {
      said.push(`(say which dose to move to ${fmt12Short(clock)})`);
    }
  }
  if (said.length) {
    await say(`${it.name} ${said.join(', ')}.`);
    return afterChange();
  }
  if (clock) return makeTimeCmd(target, undefined, value);
  const freq = parseFreq(value);
  if (freq) {
    const proposal = proposalFor(freq.n, it.food, it.quantity);
    updateItem(it.id, (x) => ({ ...x, schedule: [], freq: freq.n, proposal }));
    return afterChange();
  }
  const { entries } = parseEntries(value, it.food, it.quantity, true);
  if (entries.length) {
    updateItem(it.id, (x) => ({ ...dropUncertain(x, 'times'), schedule: entries, freq: undefined, proposal: undefined }));
    await say(`${it.name} changed to ${entries.map(slotPhraseEn).join(' and ')}.`);
    return afterChange();
  }
  await say(`Sorry, I didn't understand the change for ${it.name}.`);
}

async function makeTimeCmd(target: string, slot: Slot | undefined, timeText: string) {
  if (!(await requireProgress())) return;
  const it = findTarget(target);
  if (!it) return notFound(target);
  const time = parseClock(timeText);
  if (!time) {
    await say(`Sorry, what time for ${it.name}?`);
    return;
  }
  if (!slot && it.schedule.length > 1) {
    patchSession({ pending: { kind: 'time_target', itemId: it.id, time } });
    await say(`Which ${it.name} dose: ${slotList(it.schedule)}?`);
    return;
  }
  await applyTime(it, slot, time);
}

async function applyTime(it: Item, slot: Slot | undefined, time: string) {
  const idx = slot ? it.schedule.findIndex((e) => e.slot === slot) : 0;
  if (idx < 0) {
    await say(`${it.name} has no ${slot} dose.`);
    return;
  }
  if (!it.schedule.length) {
    updateItem(it.id, (x) => ({ ...dropUncertain(x, 'times'), schedule: [{ time, slot: 'custom', food: x.food, qty: x.quantity }] }));
  } else {
    updateItem(it.id, (x) => ({ ...dropUncertain(x, 'times'), schedule: x.schedule.map((e, i) => (i === idx ? { ...e, time } : e)) }));
  }
  const label = slot ? `${slot} dose` : it.schedule.length ? 'dose' : 'time';
  await say(`${it.name} ${label} changed to ${fmt12Short(time)}.`);
  await afterChange();
}

// ---------- read-back, confirm, cancel ----------

async function repeat() {
  const s = store.get().session;
  const q = s.pending ? nextQuestion() : null;
  if (q) return say(q.text);
  if (s.items.length && inProgress()) return say(readbackText(s.items, recipientsText()));
  return say('Nothing to repeat yet.');
}

export function confirmBlockers(): string[] {
  const s = store.get().session;
  const p = sessionPatient();
  const out: string[] = [];
  if (!p) out.push('No patient.');
  else {
    if (!p.phone) out.push('Patient phone missing.');
    if (!p.language) out.push('Reminder language missing.');
    if (p.companionOn && p.companion && !p.companion.phone) out.push('Partner phone missing.');
  }
  if (!s.items.length) out.push('No items.');
  if (s.items.some((i) => itemStatus(i) !== 'green')) out.push('Some cards still need attention.');
  if (s.phase !== 'readback') out.push('Read-back not done yet.');
  return out;
}

export async function confirm() {
  const s = store.get().session;
  if (s.phase === 'sent') return say('This plan was already sent.');
  if (!inProgress()) return say('There is no prescription to confirm.');
  if (s.pending) return afterChange();
  if (s.phase === 'dictating') return say('Say "done" first so I can read the prescription back to you.');
  const blockers = confirmBlockers();
  if (blockers.length) {
    await say(`I can't send yet. ${blockers.join(' ')}`);
    return afterChange();
  }
  const p = sessionPatient()!;
  if (s.draft) updatePatient(p.id, s.draft);
  const st = store.get();
  const at = st.clockMs;
  const visit = { id: uid(), patientId: p.id, doctorId: st.doctor.id, date: at, transcript: s.transcript, items: s.items, confirmedAt: at };
  if (io.live) {
    const comp = p.companionOn && p.companion?.phone ? { name: p.companion.name, phone: p.companion.phone, language: p.companion.language } : undefined;
    const r = await io.live.sendVisit({ patient: { name: p.name, phone: p.phone!, language: p.language!, companion: comp }, items: s.items, transcript: s.transcript, details: s.details, detailsLoaded: s.detailsLoaded, notes: acceptedNotes(s.notes), confirmName: s.confirmName });
    if (!r.ok) {
      if (r.needsConfirm) {
        patchSession({ pending: { kind: 'confirm_name', existingName: r.existingName ?? '' } });
        await say(`This number already belongs to ${r.existingName}. Say "same patient" to use it, or cancel and check the number.`);
      } else await say(r.message);
      return;
    }
    if (s.draft) updatePatient(p.id, s.draft);
    const until = r.undoUntil ?? 0;
    patchSession({ phase: 'sent', pending: null, doneRequested: false, draft: undefined, createdPatientId: undefined, confirmName: undefined, hold: r.visitId && until > Date.now() ? { visitId: r.visitId, until } : undefined, sentVisitId: r.visitId });
    await say(r.consent === 'declined'
      ? `${p.name} has declined messages from Rem, so nothing will be sent.`
      : `Sending to ${p.name}, number ending ${lastDigits(p.phone)}, in 10 seconds. Say cancel to stop.`);
    return;
  }
  // A new visit replaces the pending doses of the same medicines from earlier visits.
  const names = new Set(s.items.filter((i) => i.type === 'medicine').map((i) => i.name));
  store.set((x) => {
    const old = new Map(x.visits.flatMap((v) => v.items.map((i) => [`${v.id}:${i.id}`, i] as const)));
    const keep = x.doseEvents.filter((e) => !(e.patientId === p.id && e.status === 'pending' && e.tracked && names.has(old.get(`${e.visitId}:${e.itemId}`)?.name ?? '')));
    return { visits: [...x.visits, visit], doseEvents: [...keep, ...buildEvents(visit, p.id, at)] };
  });
  pushMessages(planMessages(p, visit), at);
  patchSession({ phase: 'sent', sentVisitId: visit.id, pending: null, doneRequested: false, draft: undefined, createdPatientId: undefined });
  flushNow();
  await say(`Plan sent to ${p.name} on WhatsApp in ${LANG_NAME[p.language ?? 'en']}.${p.companionOn && p.companion ? ` ${p.companion.name} has been told about their role.` : ''}`);
  tick();
}

/** Voice confirm: only on the read-back, and only once it was heard to the end or paused. */
async function voiceConfirm() {
  const s = store.get().session;
  if (s.phase === 'readback' && !s.readbackDone) return say('Please let the read-back finish, or pause it, then say confirm.');
  return confirm();
}

/** Undo during the server's 10-second hold. Nothing was sent; the prescription comes back exactly as it was. */
export async function undoSend() {
  const s = store.get().session;
  if (s.phase !== 'sent' || !s.hold) return;
  const { visitId, until } = s.hold;
  const r = until > Date.now() && io.live?.undo ? await io.live.undo(visitId) : 'too_late';
  if (r === 'ok') {
    patchSession({ phase: 'readback', hold: undefined, sentVisitId: undefined, readbackDone: false, doneRequested: false });
    return say(handSend.wasOpened()
      ? 'Cancelled. Rem will send nothing, but a message you already sent from WhatsApp stays sent. The prescription is back on screen.'
      : 'Cancelled. Nothing was sent. The prescription is back on screen.');
  }
  patchSession({ hold: undefined });
  return say(r === 'too_late' ? 'It is too late to cancel: the plan has been released.' : 'Could not cancel. Please check the connection.');
}

/** The countdown ended: the plan is released and the screen stops offering Undo. */
export function endHold() {
  if (store.get().session.hold) patchSession({ hold: undefined });
}

export async function cancel() {
  const s = store.get().session;
  if (s.phase === 'idle' || s.phase === 'sent') {
    store.set({ session: emptySession() });
    return say('Cleared.');
  }
  const created = s.createdPatientId;
  store.set((x) => ({
    session: emptySession(),
    patients: created && !x.visits.some((v) => v.patientId === created) ? x.patients.filter((p) => p.id !== created) : x.patients,
  }));
  await say('Cancelled. Nothing was sent.');
}

/** Direct button: same rules as saying "done" / "confirm". */
export function readBack() {
  return handleDoctorText('done');
}
/** The Confirm button: the same checks as saying "confirm", queued in order with everything else the doctor says. */
export function confirmButton() {
  io.interrupt();
  chain = chain.then(() => confirm()).catch((e) => console.error(e));
  return chain;
}
export function undoButton() {
  chain = chain.then(() => undoSend()).catch((e) => console.error(e));
  return chain;
}

export { newItem };
