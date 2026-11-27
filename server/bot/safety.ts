import { T, classifySafety, type Lang, type SafetyLevel } from '@rem/core';
import { db } from '../db';
import type { Contact } from '../generated/client';
import { addFlag, patientName } from '../helpers';
import { opdStatus, localTime, weekdayName } from '../hours';
import { recordInbound } from '../messaging';
import { availabilityLines } from '../away';
import { ensureContact, type PatientRec } from '../people';
import type { Inbound } from '../whatsapp';
import { B } from './strings';
import { VOICE_LABEL, transcribeVoiceNote } from './voiceNote';
import { clinicLabel, doctorNameFor, isKnown, loadSender, replier, scriptLanguage, senderLanguage, type Sender } from './sender';

/**
 * The safety-first path (PRODUCT_PLAN F1, 5.5, 9). It runs before the sender is looked up and before any consent, STOP or state check,
 * so an unknown number, a person who has not consented, one who sent STOP or declined, a finished course and an erased person
 * all get the 108 line. The reply is class `safety`: never rate limited, never held back, never waiting for a template.
 */

export const fill = (tpl: string, v: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '');

/** Marks the phone as having just written (this opens WhatsApp's 24-hour window and clears "unreachable"). */
export async function touchContact(c: Contact, at: Date, extra: { awaiting?: null } = {}) {
  await db.contact.update({ where: { id: c.id }, data: { lastInboundAt: !c.lastInboundAt || at > c.lastInboundAt ? at : c.lastInboundAt, unreachableSince: null, ...extra, ...(extra.awaiting === null ? { awaitingAt: null } : {}) } });
}

/** One clinic record per clinic that should hear about this message: the sender's own records, or the patient a partner looks after. A locked (wrong) number is never flagged. */
export function flagTargets(s: Sender): PatientRec[] {
  const all = [...s.people, ...s.partnerOf].filter((r) => !r.numberLockedAt);
  return [...new Map(all.map((r) => [r.clinicId, r])).values()];
}

/** Who the message is from, for the clinic: the person's name, or every name on a shared phone, or "partner of ...". */
function describeSender(s: Sender, target: PatientRec): string {
  const here = s.people.filter((r) => r.clinicId === target.clinicId);
  if (here.length) return here.map(patientName).join(' / ');
  return `${s.partnerOf.filter((r) => r.clinicId === target.clinicId).map(patientName).join(' / ')} (written by their helper)`;
}

/** The "clinic is closed" line for each target clinic that is out of OPD hours. Nothing is claimed when the clinic's hours are not set. */
export function hoursLines(targets: PatientRec[], lang: Lang, now: Date): string[] {
  const lines: string[] = [];
  for (const t of targets) {
    const st = opdStatus(t.clinic, now);
    if (!st.known || st.open || !st.next) continue;
    const v = { clinic: clinicLabel(t), time: localTime(st.next.time, lang) };
    lines.push(st.next.daysAhead === 0 ? fill(B[lang].closedNow, v) : fill(B[lang].closedNowDay, { ...v, day: weekdayName(st.next.weekday, lang) }));
  }
  return lines;
}

const kindOf = (level: SafetyLevel) => (level === 'self_harm' ? 'self_harm' : level === 'emergency' ? 'emergency' : 'question') as 'self_harm' | 'emergency' | 'question';

export async function handleSafety(m: Inbound, text: string, level: SafetyLevel, phone: string, existing: Contact | null, now = new Date()): Promise<void> {
  const contact = existing ?? (await ensureContact(phone));
  const sender = await loadSender(contact);
  const known = isKnown(sender);
  const targets = known ? flagTargets(sender) : [];
  const side = sender.people.length ? 'patient' : 'partner';
  const lang: Lang = known ? senderLanguage(sender) : (scriptLanguage(text) ?? 'en');

  // Durable order (P2a-02): open the window first (the reply is sent into it), then the flags and the reply, each idempotent by message id, and only
  // then the bookkeeping. A failure anywhere is retried by the inbox and repeats only what is missing: it never turns the retry into a silent duplicate.
  await touchContact(contact, m.at, { awaiting: null });

  const say = replier(m, sender, lang);
  const doctors = await Promise.all(targets.map((t) => doctorNameFor(t)));
  const lines = [T[lang].emergency];
  if (level === 'self_harm') lines.push(T[lang].selfHarm);
  if (targets.length) lines.push(fill(B[lang].sentToDoctor, { doctor: [...new Set(doctors)].join(' / ') }));
  lines.push(...(await availabilityLines(targets, lang, now)));
  // An unknown number gets 108 in the script it wrote in plus English (or English + Hindi for Latin script); nothing is stored about it.
  if (!known) lines.splice(0, 1, ...(lang === 'en' ? [T.en.emergency, T.hi.emergency] : [T[lang].emergency, T.en.emergency]), ...(level === 'self_harm' ? [T[lang].selfHarm] : []));

  for (const t of targets) {
    const prefix = (m.forwarded ? '(forwarded) ' : '') + (level === 'p1' ? 'Possible extra dose or a mention to check: ' : '');
    const label = m.transcribed ? `${VOICE_LABEL}\n` : '';
    await addFlag({ kind: kindOf(level), clinicId: t.clinicId, clinicPatientId: t.id, text: `${label}${prefix}${describeSender(sender, t)}: "${text}"`, messageId: m.id });
  }
  await say(lines.join('\n'), { cp: targets[0] ?? null, side, lang, cls: 'safety' });
  if (known) await recordInbound({ contactId: contact.id, side, language: lang, cp: targets[0] ?? sender.people[0] }, m); // a duplicate row is fine
}

/**
 * Voice notes, images, video, documents, stickers, locations and contact cards. The content cannot be screened, so every reply carries the
 * 108 line. A voice note also becomes a P1 "please call" flag (no audio is kept in the MVP). Images are never downloaded or stored.
 */
export async function handleMedia(m: Inbound, phone: string, existing: Contact | null, audio?: Buffer, now = new Date()): Promise<void> {
  const contact = existing ?? (await ensureContact(phone));
  const sender = await loadSender(contact);
  const known = isKnown(sender);
  const targets = known ? flagTargets(sender) : [];
  const side = sender.people.length ? 'patient' : 'partner';
  const lang: Lang = known ? senderLanguage(sender) : 'en';

  await touchContact(contact, m.at);
  const say = replier(m, sender, lang);
  const reply = (l: Lang) => [m.kind === 'audio' ? B[l].voiceReply : B[l].mediaReply, T[l].emergency].join('\n');
  if (!known) {
    // Anyone can send a voice note that says "my father collapsed": every media message from a stranger gets the 108 line, not one per 30 days.
    await say([reply('en'), T.hi.emergency].join('\n'), { lang: 'en', cls: 'safety' });
    return void (await handleUnknown(m, contact));
  }

  if (m.kind === 'sticker' && !(await somethingPending(sender))) return void (await recordInbound({ contactId: contact.id, side, language: lang, cp: targets[0] ?? sender.people[0] }, m)); // a sticker when nothing is waiting: ignored (5.5)
  if (m.kind === 'audio') {
    // A voice note from a known patient is transcribed (when speech-to-text is on) and the words go through the same safety check as text. They are never
    // a command (Taken, STOP, consent, menu): a misheard word must not change anything. A failure at any step keeps the "please call" flag below.
    const words = await transcribeVoiceNote(m, lang, audio);
    if (words) {
      const level = classifySafety(words);
      if (level) return handleSafety({ ...m, text: words, transcribed: true }, words, level, phone, contact, now);
      const doctors = await Promise.all(targets.map((t) => doctorNameFor(t)));
      for (const t of targets) await addFlag({ kind: 'voice', clinicId: t.clinicId, clinicPatientId: t.id, text: `${VOICE_LABEL}\n${describeSender(sender, t)}: "${words}"`, messageId: m.id });
      await say([fill(B[lang].sentToDoctor, { doctor: [...new Set(doctors)].join(' / ') }), T[lang].emergency].join('\n'), { cp: targets[0] ?? null, side, lang, cls: 'safety' });
      return void (await recordInbound({ contactId: contact.id, side, language: lang, cp: targets[0] ?? sender.people[0] }, { ...m, text: words }));
    }
    for (const t of targets) await addFlag({ kind: 'voice', clinicId: t.clinicId, clinicPatientId: t.id, text: `Voice note received from ${describeSender(sender, t)}. Please call.`, messageId: m.id });
  }
  await say(reply(lang), { cp: targets[0] ?? null, side, lang, cls: 'safety' });
  await recordInbound({ contactId: contact.id, side, language: lang, cp: targets[0] ?? sender.people[0] }, m);
}

/** Is a reminder or a consent question waiting for this phone? */
export async function somethingPending(s: Sender): Promise<boolean> {
  const ids = s.people.map((r) => r.id);
  if (s.people.some((r) => r.messagingConsent === 'pending')) return true;
  return (await db.doseEvent.count({ where: { clinicPatientId: { in: ids }, status: 'pending', tracked: true, remindersSent: { gte: 1 } } })) > 0;
}

const NOTICE_EVERY_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * A number nobody has registered: one fixed notice per 30 days, in the script they wrote in plus English. Their text is not stored.
 * Only the number (encrypted, needed to answer) and the time of the notice are kept, and the retention job deletes them after 30 days.
 */
export async function handleUnknown(m: Inbound, contact: Contact): Promise<void> {
  const lang = scriptLanguage(m.text) ?? 'en';
  const say = replier({ id: `${m.id}:unknown` }, { contact }, lang);
  const due = !contact.unknownNoticeAt || Date.now() - contact.unknownNoticeAt.getTime() >= NOTICE_EVERY_MS;
  if (due) {
    // Reply first (idempotent by message id), then remember it: a failure in between is retried without a silent duplicate.
    await say(lang === 'en' ? B.en.unknownNotice : `${B[lang].unknownNotice}\n\n${B.en.unknownNotice}`, { lang, cls: 'reply' });
    await db.contact.update({ where: { id: contact.id }, data: { unknownNoticeAt: new Date() } });
    return;
  }
  // Safety net: the classifier may miss a phrasing, and a stranger gets no other reply, so free text of 3+ words always gets the 108 line.
  if (m.kind === 'text' && m.text.trim().split(/\s+/).length >= 3) await say(lang === 'en' ? [T.en.emergency, T.hi.emergency].join('\n') : [T[lang].emergency, T.en.emergency].join('\n'), { lang, cls: 'reply' });
}
