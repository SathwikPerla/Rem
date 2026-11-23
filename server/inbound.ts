import { classifyPartner, classifyPatient } from '../src/lib/bot';
import { T, fill, fmtLocal, medLabel } from '../src/lib/i18n';
import type { DoseSlot, Lang } from '../src/types';
import { lookupHash, normalizePhone } from './crypto';
import { db } from './db';
import type { Patient } from './generated/client';
import { REPEAT_MIN, addFlag, itemsOf, minutes, partnerLanguage } from './helpers';
import { deliver, recordInbound, type Side } from './messaging';
import { onConsentGiven } from './plan';
import { sendRecords } from './records';
import { env } from './config';
import { S } from './strings';
import type { Inbound } from './whatsapp';


async function findSender(from: string): Promise<{ patient: Patient; side: Side } | null> {
  const phone = normalizePhone(from);
  if (!phone) return null;
  const h = lookupHash(phone);
  const asPatient = await db.patient.findUnique({ where: { phoneHash: h } });
  if (asPatient) return { patient: asPatient, side: 'patient' };
  // A partner can look after several patients: pick the one with a dose they were just asked about.
  const cands = await db.patient.findMany({ where: { companionPhoneHash: h, companionOn: true }, orderBy: { createdAt: 'desc' } });
  if (!cands.length) return null;
  const asked = await db.doseEvent.findFirst({ where: { patientId: { in: cands.map((c) => c.id) }, status: 'pending', partnerNextAt: { not: null } }, orderBy: { scheduledTime: 'desc' } });
  return { patient: cands.find((c) => c.id === asked?.patientId) ?? cands[0], side: 'partner' };
}

/** Doses the sender is being reminded about right now (the latest due time). */
async function activeEvents(patientId: string, side: Side) {
  const evs = await db.doseEvent.findMany({
    where: { patientId, status: 'pending', tracked: true, ...(side === 'partner' ? { partnerNextAt: { not: null } } : { remindersSent: { gte: 1 } }) },
  });
  if (!evs.length) return [];
  const latest = Math.max(...evs.map((e) => e.scheduledTime.getTime()));
  return evs.filter((e) => e.scheduledTime.getTime() === latest);
}

const say = (p: Patient, side: Side, text: string) =>
  deliver(p, side, { template: 'notice', text }, side === 'patient' ? (p.language as Lang) : partnerLanguage(p));

async function doctorOf(patientId: string) {
  return (await db.visit.findFirst({ where: { patientId }, orderBy: { date: 'desc' }, include: { doctor: true } }))?.doctor;
}

/** Handles one inbound WhatsApp message (button tap or text). Everything is tied to the sender's verified number. */
export async function handleInbound(m: Inbound): Promise<void> {
  const who = await findSender(m.from);
  if (!who) return; // unknown number: never reply to strangers
  const { patient: p0, side } = who;
  const label = m.kind === 'button' ? m.text : m.text;
  if (!(await recordInbound(p0, side, label || `[${m.kind}]`, m.id))) return; // duplicate delivery
  const stamp = side === 'patient' ? { lastInboundAt: m.at } : { partnerInboundAt: m.at };
  const p = await db.patient.update({ where: { id: p0.id }, data: stamp });
  const lang = (side === 'patient' ? p.language : partnerLanguage(p)) as Lang;
  const s = T[lang];
  const text = m.text.trim();

  // --- consent (patient only, button tied to this patient's own id) ---
  const consent = m.payload?.match(/^consent:([^:]+):(yes|no)$/);
  if (consent) {
    if (side !== 'patient' || consent[1] !== p.id || p.consent !== 'pending') return;
    if (consent[2] === 'yes') {
      await say(p, 'patient', S[p.language as Lang].consentThanks);
      await onConsentGiven(p);
    } else {
      await db.patient.update({ where: { id: p.id }, data: { consent: 'declined' } });
      await say(p, 'patient', S[p.language as Lang].consentDeclined);
      await addFlag({ kind: 'question', patientId: p.id, text: `${p.name} declined to receive Rem messages.` });
    }
    return;
  }

  const intentFor = (): string => {
    const pl = m.payload?.match(/^dose:([^:]+):(taken|later|yes|no)$/);
    if (pl) return pl[2];
    return side === 'patient' ? classifyPatient(text) : classifyPartner(text);
  };
  const payloadEvent = m.payload?.match(/^dose:([^:]+):/)?.[1];
  const intent = m.kind === 'audio' ? 'audio' : intentFor();

  // --- opt out / back in ---
  if (intent === 'stop') {
    if (side === 'patient') {
      await db.patient.update({ where: { id: p.id }, data: { consent: 'declined' } });
      await db.doseEvent.deleteMany({ where: { patientId: p.id, status: 'pending' } });
      await say(p, 'patient', S[lang].consentDeclined);
    } else {
      await db.patient.update({ where: { id: p.id }, data: { companionOn: false } });
      await say(p, 'partner', S[lang].consentDeclined);
    }
    await addFlag({ kind: 'question', patientId: p.id, text: `${side === 'patient' ? p.name : 'The partner of ' + p.name} sent STOP. Reminders stopped.` });
    return;
  }
  if (intent === 'start') {
    if (side === 'patient') {
      const had = await db.sharingGrant.count({ where: { patientId: p.id } });
      await db.patient.update({ where: { id: p.id }, data: { consent: had ? 'given' : 'pending' } });
      await say(p, 'patient', S[lang].restarted);
    }
    return;
  }
  if (side === 'patient' && p.consent !== 'given') return; // nothing else is processed before consent

  if (intent === 'audio') return void (await say(p, side, S[lang].audioReply));

  const evs = payloadEvent
    ? await db.doseEvent.findMany({ where: { id: payloadEvent, patientId: p.id, status: 'pending' } }) // must belong to this patient
    : await activeEvents(p.id, side);
  const doctor = await doctorOf(p.id);
  const dName = doctor?.name ?? 'the doctor';
  const who_ = side === 'partner' ? `${p.companionName ?? 'Partner'} (partner of ${p.name})` : p.name;

  if (intent === 'self_harm' || intent === 'emergency' || intent === 'medical') {
    await say(p, side, fill(s.medical, { doctor: dName }));
    if (intent !== 'medical') {
      if (intent === 'self_harm') await say(p, side, s.selfHarm);
      await say(p, side, s.emergency);
    }
    await addFlag({ kind: intent === 'medical' ? 'question' : 'emergency', patientId: p.id, text: `${who_}: "${text}"` });
    return;
  }

  if (side === 'patient' && intent === 'records') return void (await sendRecords(p));

  if (side === 'patient' && (intent === 'share_on' || intent === 'share_off')) {
    const visits = await db.visit.findMany({ where: { patientId: p.id }, include: { doctor: true } });
    const docs = [...new Map(visits.map((v) => [v.doctorId, v.doctor])).values()];
    if (intent === 'share_off') {
      await db.sharingGrant.deleteMany({ where: { patientId: p.id } });
      await say(p, 'patient', fill(s.shareOff, { doctor: docs.map((d) => d.name).join(', ') || dName }));
    } else {
      const named = docs.filter((d) => text.toLowerCase().includes(d.name.toLowerCase().replace(/^dr\.?\s*/, '')));
      if (!named.length) return void (await say(p, 'patient', fill(s.unclear, { taken: s.taken, later: s.remindLater })));
      for (const d of named) await db.sharingGrant.upsert({ where: { patientId_doctorId: { patientId: p.id, doctorId: d.id } }, create: { patientId: p.id, doctorId: d.id }, update: {} });
      await say(p, 'patient', fill(s.shareOn, { doctor: named.map((d) => d.name).join(', ') }));
    }
    return;
  }

  const confirm = async (by: 'patient' | 'partner') => {
    const ids = evs.map((e) => e.id);
    const won = await db.doseEvent.updateMany({ where: { id: { in: ids }, status: 'pending' }, data: { status: 'taken', confirmedBy: by } });
    return won.count;
  };

  if (intent === 'taken' || intent === 'yes') {
    if (!evs.length || !(await confirm(side))) return void (await say(p, side, s.nothingDue));
    await say(p, side, s.ackTaken);
    if (side === 'patient' && p.companionOn && p.companionName) {
      const pl = partnerLanguage(p);
      const visit = await db.visit.findFirst({ where: { id: evs[0].visitId } });
      for (const e of evs.filter((x) => x.partnerNextAt)) {
        const it = itemsOf(visit?.items).find((i) => i.id === e.itemId);
        if (it) await say(p, 'partner', fill(T[pl].partnerPatientTook, { patient: p.name, medicine: medLabel(it, pl), time: fmtLocal((e.entry as unknown as DoseSlot).time, pl) }));
      }
    }
    return;
  }
  if (intent === 'later' && side === 'patient') {
    if (!evs.length) return void (await say(p, side, s.nothingDue));
    await db.doseEvent.updateMany({ where: { id: { in: evs.map((e) => e.id) }, status: 'pending' }, data: { nextAt: new Date(Date.now() + minutes(REPEAT_MIN, env.REMINDER_SPEED)) } });
    return void (await say(p, side, s.ackLater));
  }
  if (intent === 'no' && side === 'partner') return void (await say(p, side, evs.length ? fill(s.partnerNo, { patient: p.name }) : s.nothingDue));

  // Anything else: ask for a button, and make sure the doctor can see it.
  await say(p, side, side === 'patient' ? fill(s.unclear, { taken: s.taken, later: s.remindLater }) : fill(s.partnerUnclear, { yes: s.yes, no: s.no }));
  if (m.kind !== 'button') await addFlag({ kind: 'question', patientId: p.id, text: `${who_}: "${text}"` });
}
