import { coreLang } from '@rem/core';
import { addFlag, getPatient, now, partnerLang, pushMessages, updatePatient } from './core';
import { classifyPartner, classifyPatient } from './lib/bot';
import { T, fill, fmtLocal, followupReminderText, medLabel, planLine, reminderLine } from './lib/i18n';
import { fmt12, uid } from './lib/item';
import { MIN, buildDoseDrafts } from './lib/schedule';
import { store } from './state';
import type { ButtonAction, DoseEvent, Item, Lang, Message, Patient, Visit } from './types';

export { MIN, DAY, ROUTINE_DAYS } from './lib/schedule';
export const REPEAT_MS = 15 * MIN;
export const MISSED_MS = 120 * MIN;

export function buildEvents(visit: Visit, patientId: string, at: number): DoseEvent[] {
  // The browser demo runs on the device's own clock, so its slots use the device's own zone.
  return buildDoseDrafts(visit.items, visit.date, at, Intl.DateTimeFormat().resolvedOptions().timeZone).map((d) => ({
    id: uid(), itemId: d.itemId, visitId: visit.id, patientId, scheduledTime: d.scheduledTime,
    status: 'pending' as const, remindersSent: 0, entry: d.entry, tracked: d.tracked,
  }));
}

export function findItem(ev: DoseEvent): Item | undefined {
  return store.get().visits.find((v) => v.id === ev.visitId)?.items.find((i) => i.id === ev.itemId);
}

const doctorName = () => store.get().doctor.name;

type NewMsg = Omit<Message, 'id' | 'sentAt'>;

function botMsg(p: Patient, to: 'patient' | 'partner', text: string, extra: Partial<NewMsg> = {}): NewMsg {
  const language = to === 'partner' ? partnerLang(p) : coreLang(p.language);
  return { to, patientId: p.id, language, text, from: 'bot', ...extra };
}

function buttons(lang: Lang, kind: 'dose' | 'routine' | 'partner'): Pick<NewMsg, 'buttons' | 'buttonActions'> {
  const s = T[lang];
  if (kind === 'partner') return { buttons: [s.yes, s.no], buttonActions: ['yes', 'no'] };
  return { buttons: [kind === 'routine' ? s.done : s.taken, s.remindLater], buttonActions: ['taken', 'later'] };
}

export function partnerIntro(p: Patient): NewMsg | null {
  if (!p.companion) return null;
  const lang = partnerLang(p);
  return botMsg(p, 'partner', fill(T[lang].partnerIntro, { partner: p.companion.name, patient: p.name, doctor: doctorName() }));
}

export function planMessages(p: Patient, visit: Visit): NewMsg[] {
  const lang = coreLang(p.language);
  const s = T[lang];
  const order = { medicine: 0, routine: 1, followup: 2 } as const;
  const items = [...visit.items].sort((a, b) => order[a.type] - order[b.type]);
  const greeting = fill(s.greeting, { patient: p.name, doctor: doctorName() });
  const lines = items.map((it, i) => `${i + 1}. ${planLine(it, lang)}`).join('\n');
  const footer = fill(s.planFooter, { taken: s.taken });
  const msgs: NewMsg[] = [
    botMsg(p, 'patient', greeting),
    botMsg(p, 'patient', `${lines}\n\n${footer}`),
    botMsg(p, 'patient', `${greeting}\n${lines}\n${footer}`, { audio: true }),
  ];
  if (p.companionOn) {
    const intro = partnerIntro(p);
    if (intro) msgs.push(intro);
  }
  return msgs;
}

// ---------- Clock and reminders ----------

function sendReminder(ev: DoseEvent, p: Patient, out: NewMsg[], at: number): DoseEvent {
  const it = findItem(ev);
  if (!it) return { ...ev, status: 'missed' };
  const lang = coreLang(p.language);
  if (!ev.tracked) {
    out.push(botMsg(p, 'patient', followupReminderText(it, doctorName(), lang)));
    return { ...ev, status: 'taken', remindersSent: 1 };
  }
  out.push(botMsg(p, 'patient', reminderLine(it, ev.entry, lang), { ...buttons(lang, it.type === 'routine' ? 'routine' : 'dose'), doseEventId: ev.id }));
  return { ...ev, remindersSent: ev.remindersSent + 1, nextAt: at + REPEAT_MS };
}

/** Process everything due at the current simulated time. */
export function tick() {
  const at = now();
  const { doseEvents, patients } = store.get();
  const out: NewMsg[] = [];
  const missed: DoseEvent[] = [];
  let changed = false;
  const next = doseEvents.map((ev) => {
    if (ev.status !== 'pending' || ev.scheduledTime > at) return ev;
    const p = patients.find((x) => x.id === ev.patientId);
    if (!p) return ev;
    if (ev.tracked && at >= ev.scheduledTime + MISSED_MS) {
      changed = true;
      missed.push(ev);
      return { ...ev, status: 'missed' as const };
    }
    let cur = ev;
    if (at >= (cur.nextAt ?? cur.scheduledTime)) {
      changed = true;
      cur = sendReminder(cur, p, out, at);
    }
    // The partner is asked 15 minutes after the dose and every 15 minutes after, whatever the patient snoozes.
    const partnerDue = cur.partnerNextAt ?? cur.scheduledTime + REPEAT_MS;
    if (cur.tracked && cur.status === 'pending' && p.companionOn && p.companion && at >= partnerDue) {
      const it = findItem(cur);
      if (it) {
        const pl = partnerLang(p);
        out.push(botMsg(p, 'partner', fill(T[pl].partnerCheck, { patient: p.name, medicine: medLabel(it, pl), time: fmtLocal(cur.entry.time, pl) }), { ...buttons(pl, 'partner'), doseEventId: cur.id }));
        cur = { ...cur, partnerNextAt: at + REPEAT_MS };
        changed = true;
      }
    }
    return cur;
  });
  if (!changed) return;
  store.set({ doseEvents: next });
  pushMessages(out, at);
  for (const ev of missed) {
    const it = findItem(ev);
    const p = getPatient(ev.patientId);
    addFlag({ kind: 'missed', patientId: ev.patientId, text: `${p?.name ?? 'Patient'} missed ${it ? medLabel(it) : 'a dose'} (${fmt12(ev.entry.time)}). No confirmation in 2 hours.` });
  }
}

/** Move the simulated clock forward, firing everything due on the way. */
export function advanceClock(ms: number) {
  const target = now() + ms;
  let t = now();
  while (t < target) {
    t = Math.min(target, t + MIN);
    store.set({ clockMs: t });
    tick();
  }
}

/** Demo mode speeds the clock up 60× only while a dose is waiting for a reply. */
export function awaitingReply(): boolean {
  return store.get().doseEvents.some((e) => e.status === 'pending' && e.tracked && e.remindersSent > 0);
}

export function nextDoseTime(): number | undefined {
  const at = now();
  return store.get().doseEvents.filter((e) => e.status === 'pending' && e.scheduledTime > at).map((e) => e.scheduledTime).sort((a, b) => a - b)[0];
}

export function jumpToNextDose(): boolean {
  const t = nextDoseTime();
  if (t === undefined) return false;
  store.set({ clockMs: t });
  tick();
  return true;
}

// ---------- Replies from the patient and partner ----------

/** Doses the patient is being reminded about right now (the latest due time). */
function activeEvents(patientId: string, partner = false): DoseEvent[] {
  const evs = store.get().doseEvents.filter((e) => e.patientId === patientId && e.status === 'pending' && e.tracked && (partner ? e.partnerNextAt !== undefined : e.remindersSent >= 1));
  if (!evs.length) return [];
  const latest = Math.max(...evs.map((e) => e.scheduledTime));
  return evs.filter((e) => e.scheduledTime === latest);
}

function confirmEvents(ids: string[], by: 'patient' | 'partner') {
  const set = new Set(ids);
  store.set((s) => ({ doseEvents: s.doseEvents.map((e) => (set.has(e.id) && e.status === 'pending' ? { ...e, status: 'taken' as const, confirmedBy: by } : e)) }));
}

function flagQuestion(p: Patient, who: 'patient' | 'partner', text: string, emergency: boolean) {
  const name = who === 'partner' ? `${p.companion?.name ?? 'Partner'} (partner of ${p.name})` : p.name;
  addFlag({ kind: emergency ? 'emergency' : 'question', patientId: p.id, text: `${name}: "${text}"` });
}

export function patientReply(patientId: string, text: string, action?: ButtonAction, doseEventId?: string) {
  const p = getPatient(patientId);
  if (!p) return;
  const lang = coreLang(p.language);
  const s = T[lang];
  pushMessages([{ to: 'patient', patientId, language: lang, text, from: 'user' }]);
  const intent = action ?? classifyPatient(text);
  const reply: NewMsg[] = [];
  const evs = doseEventId
    ? store.get().doseEvents.filter((e) => e.id === doseEventId && e.patientId === patientId && e.status === 'pending')
    : activeEvents(patientId);
  if (intent === 'self_harm' || intent === 'emergency' || intent === 'medical') {
    reply.push(botMsg(p, 'patient', fill(s.medical, { doctor: doctorName() })));
    if (intent === 'self_harm') reply.push(botMsg(p, 'patient', s.selfHarm));
    if (intent === 'self_harm' || intent === 'emergency') reply.push(botMsg(p, 'patient', s.emergency));
    flagQuestion(p, 'patient', text, intent !== 'medical');
  } else if (intent === 'share_on' || intent === 'share_off') {
    const docId = store.get().doctor.id;
    const ids = new Set(p.sharing.allowedDoctorIds);
    if (intent === 'share_on') ids.add(docId);
    else ids.delete(docId);
    updatePatient(p.id, { sharing: { allowedDoctorIds: [...ids] } });
    reply.push(botMsg(p, 'patient', fill(intent === 'share_on' ? s.shareOn : s.shareOff, { doctor: doctorName() })));
  } else if (intent === 'taken' || intent === 'yes') {
    if (!evs.length) reply.push(botMsg(p, 'patient', s.nothingDue));
    else {
      confirmEvents(evs.map((e) => e.id), 'patient');
      reply.push(botMsg(p, 'patient', s.ackTaken));
      const partnerAsked = evs.filter((e) => e.partnerNextAt !== undefined);
      if (p.companionOn && p.companion && partnerAsked.length) {
        const pl = partnerLang(p);
        for (const e of partnerAsked) {
          const it = findItem(e);
          if (it) reply.push(botMsg(p, 'partner', fill(T[pl].partnerPatientTook, { patient: p.name, medicine: medLabel(it, pl), time: fmtLocal(e.entry.time, pl) })));
        }
      }
    }
  } else if (intent === 'later') {
    if (!evs.length) reply.push(botMsg(p, 'patient', s.nothingDue));
    else {
      const ids = new Set(evs.map((e) => e.id));
      store.set((st) => ({ doseEvents: st.doseEvents.map((e) => (ids.has(e.id) ? { ...e, nextAt: now() + REPEAT_MS } : e)) }));
      reply.push(botMsg(p, 'patient', s.ackLater));
    }
  } else {
    reply.push(botMsg(p, 'patient', fill(s.unclear, { taken: s.taken, later: s.remindLater })));
    if (!action) flagQuestion(p, 'patient', text, false);
  }
  pushMessages(reply);
}

export function partnerReply(patientId: string, text: string, action?: ButtonAction, doseEventId?: string) {
  const p = getPatient(patientId);
  if (!p?.companion) return;
  const lang = partnerLang(p);
  const s = T[lang];
  pushMessages([{ to: 'partner', patientId, language: lang, text, from: 'user' }]);
  const intent = action ?? classifyPartner(text);
  const evs = doseEventId
    ? store.get().doseEvents.filter((e) => e.id === doseEventId && e.patientId === patientId && e.status === 'pending')
    : activeEvents(patientId, true);
  const reply: NewMsg[] = [];
  if (intent === 'self_harm' || intent === 'emergency' || intent === 'medical') {
    reply.push(botMsg(p, 'partner', fill(s.medical, { doctor: doctorName() })));
    if (intent === 'self_harm') reply.push(botMsg(p, 'partner', s.selfHarm));
    if (intent === 'self_harm' || intent === 'emergency') reply.push(botMsg(p, 'partner', s.emergency));
    flagQuestion(p, 'partner', text, intent !== 'medical');
  } else if (intent === 'yes' || intent === 'taken') {
    if (!evs.length) reply.push(botMsg(p, 'partner', s.nothingDue));
    else {
      confirmEvents(evs.map((e) => e.id), 'partner');
      reply.push(botMsg(p, 'partner', s.ackTaken));
    }
  } else if (intent === 'no') {
    reply.push(botMsg(p, 'partner', evs.length ? fill(s.partnerNo, { patient: p.name }) : s.nothingDue));
  } else {
    reply.push(botMsg(p, 'partner', fill(s.partnerUnclear, { yes: s.yes, no: s.no })));
    if (!action) flagQuestion(p, 'partner', text, false);
  }
  pushMessages(reply);
}

export function adherence(visit: Visit): { taken: number; scheduled: number } {
  const at = now();
  const evs = store.get().doseEvents.filter((e) => e.visitId === visit.id && e.tracked && e.scheduledTime <= at);
  return { taken: evs.filter((e) => e.status === 'taken').length, scheduled: evs.length };
}
