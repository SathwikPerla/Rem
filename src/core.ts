import { coreLang, type PatientLang } from '@rem/core';
import type { OrganiseResult, VisitPayload, VisitResult } from './live';
import type { ParseOutput } from './lib/parser';
import { uid } from './lib/item';
import { store } from './state';
import type { DoctorFlag, Lang, Message, Patient, Session, SessionPhoto } from './types';

/** Output hooks. The UI plugs in real speech synthesis; tests leave the default. */
export const io = {
  /** Live mode: confirmed prescriptions go to the server instead of the in-browser demo. */
  live: null as null | { sendVisit: (p: VisitPayload) => Promise<VisitResult>; undo?: (visitId: string) => Promise<'ok' | 'too_late' | 'failed'> },
  /** Server-side LLM parse (F10); null result = keep the rule parser's answer. */
  parse: null as null | ((segment: string, normalized: string, custom: string[]) => Promise<ParseOutput | null>),
  speak: async (_text: string, _lang: Lang): Promise<boolean> => true,
  /** Stop the app talking (the doctor started a new input). */
  interrupt: () => {},
  /** Live mode: sorts the transcript and any prescription photos into notes on the server (Gemini). The result is only ever a proposal. */
  organise: null as null | ((transcript: string, names: string[], extra?: { photos?: SessionPhoto[]; language?: PatientLang }) => Promise<OrganiseResult>),
  /** Listening mode (Live Rx voice): the mic hears the whole consultation, so speech only writes things down; it never commands or answers. */
  ambient: false,
  /** The read-back sheet is open: what is heard is still written down, but the cards under review do not change. */
  holdCards: false,
  /** Off during scripted Simulate runs, so each step doesn't wait for speech to finish. */
  awaitSpeech: true,
};

export const now = () => store.get().clockMs;

/** Lines kept on screen: enough for a whole consultation. */
const LOG_LINES = 500;

export function log(role: 'app' | 'doctor', text: string, noVoice = false) {
  store.set((s) => ({ log: [...s.log, { id: uid(), role, text, at: Date.now(), noVoice }].slice(-LOG_LINES) }));
}

/** The app speaks to the doctor: shown in the panel and read aloud. */
export async function say(text: string) {
  const id = uid();
  store.set((s) => ({ log: [...s.log, { id, role: 'app' as const, text, at: Date.now() }].slice(-LOG_LINES) }));
  const spoken = io.speak(text, 'en').then((ok) => {
    if (!ok) store.set((s) => ({ log: s.log.map((l) => (l.id === id ? { ...l, noVoice: true } : l)) }));
  });
  if (io.awaitSpeech) await spoken;
}

export function patchSession(p: Partial<Session> | ((s: Session) => Partial<Session>)) {
  store.set((st) => ({ session: { ...st.session, ...(typeof p === 'function' ? p(st.session) : p) } }));
}

export function getPatient(id: string | null | undefined): Patient | undefined {
  return id ? store.get().patients.find((p) => p.id === id) : undefined;
}

export function updatePatient(id: string, patch: Partial<Patient>) {
  store.set((s) => ({ patients: s.patients.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
}

/** The patient as the current session sees it: stored record + unconfirmed draft changes. */
export function sessionPatient(): Patient | undefined {
  const s = store.get().session;
  const p = getPatient(s.patientId);
  if (!p) return undefined;
  return s.phase === 'sent' || !s.draft ? p : { ...p, ...s.draft };
}

/** Before confirm, edits go to the session draft so Cancel leaves a confirmed plan untouched. */
export function editSessionPatient(patch: NonNullable<Session['draft']>) {
  const s = store.get().session;
  if (!s.patientId) return;
  if (s.phase === 'sent') updatePatient(s.patientId, patch);
  else patchSession((x) => ({ draft: { ...x.draft, ...patch } }));
}

export const partnerLang = (p: Patient): Lang => p.companion?.language ?? coreLang(p.language);

export const firstName = (p?: Patient) => p?.name.split(' ')[0] ?? 'the patient';

export function pushMessages(msgs: Omit<Message, 'id' | 'sentAt'>[], at = now()) {
  if (!msgs.length) return;
  store.set((s) => ({ messages: [...s.messages, ...msgs.map((m) => ({ ...m, id: uid(), sentAt: at }))] }));
}

export function addFlag(f: Omit<DoctorFlag, 'id' | 'at'>) {
  store.set((s) => ({ flags: [...s.flags, { ...f, id: uid(), at: now() }] }));
}
