import { type PatientLang } from '@rem/core';
import { api } from '../api';
import { io } from '../core';
import type { ParseOutput } from '../lib/parser';
import type { Item, Lang, PatientDetails, SessionPhoto } from '../types';
import type { OrganiseResult, VisitPayload, VisitResult } from '../live';

/** The Live Rx screen's contract with the server. Screens never build a request by hand. */

export interface RxPatient {
  id: string;
  name: string;
  phone: string;
  language: PatientLang;
  consent: 'pending' | 'given' | 'declined' | 'withdrawn';
  companion: { name: string; phone: string; language: Lang } | null;
}
export interface ReplaceLine { key: string; line: string }
export interface Connect { code: string; link: string | null; expiresInMinutes: number }
export interface DictEntry { heard: string; correct: string }

/** What the read-back sheet has established: sent along with the visit so the server can re-check it (rule 2). */
export const rxContext = { replacesSeen: [] as string[], optIn: false };

export async function openPatient(id: string) {
  const r = await api<{ patient: RxPatient; optedIn: boolean; details: PatientDetails }>('GET', `/api/patients/${id}/rx-header`);
  return r.ok ? r.data : null;
}

/** "Replaces: Amlodipine 5 mg from 12 Oct" lines for this plan (PRODUCT_PLAN F14). null = could not be checked. */
export async function previewReplaces(patient: { name: string; phone: string }, items: Item[]): Promise<ReplaceLine[] | null> {
  const r = await api<{ replaces: ReplaceLine[] }>('POST', '/api/visits/preview', { patient, items: items.map(wireItem) });
  return r.ok ? r.data.replaces : null;
}

export async function connectCode(patientId: string): Promise<Connect | null> {
  const r = await api<Connect>('POST', `/api/patients/${patientId}/connect-code`, {});
  return r.ok ? r.data : null;
}

/** A patient the server does not know yet (dictated "new patient") is created when the doctor needs a code for them. */
export async function ensurePatient(p: { name: string; phone: string; language: PatientLang }): Promise<{ id: string; consent: string } | 'name_mismatch' | null> {
  const r = await api<{ patient?: { id: string; consent: string }; error?: string }>('POST', '/api/patients', p);
  if (r.ok && r.data.patient) return r.data.patient;
  return r.status === 409 && r.data.error === 'name_mismatch' ? 'name_mismatch' : null;
}

/** Adds the patient to the clinic now (or finds them by number), so they are in Patients from the start of the prescription. */
export async function createPatient(p: { name: string; phone: string; language: PatientLang }): Promise<
  { ok: true; id: string; consent: string; created: boolean } | { ok: false; existingName?: string; error: string }> {
  const r = await api<{ patient?: { id: string; consent: string }; error?: string; existingName?: string }>('POST', '/api/patients', p);
  if (r.ok && r.data.patient) return { ok: true, id: r.data.patient.id, consent: r.data.patient.consent, created: r.status === 201 };
  return { ok: false, error: r.data?.error ?? 'failed', existingName: r.data?.existingName };
}

export async function patientConsent(patientId: string): Promise<string | null> {
  const r = await api<{ patient: { consent: string } }>('GET', `/api/patients/${patientId}`);
  return r.ok ? r.data.patient.consent : null;
}

export type Share = { ok: true; phone: string; text: string; translated?: boolean } | { ok: false; error: string; line?: string };

/** The confirmed plan text and number for "Send on WhatsApp". */
export async function shareVisit(visitId: string): Promise<Share> {
  const r = await api<{ phone?: string; text?: string; translated?: boolean; error?: string; line?: string }>('GET', `/api/visits/${visitId}/share`);
  if (r.ok && r.data.phone && r.data.text) return { ok: true, phone: r.data.phone, text: r.data.text, translated: r.data.translated };
  return { ok: false, error: r.data.error ?? 'failed', line: r.data.line };
}

export const loadDictionary = async () => {
  const r = await api<{ entries: DictEntry[]; share: boolean }>('GET', '/api/dictionary');
  return r.ok ? r.data : null;
};
export const saveDictionary = async (v: { entries?: DictEntry[]; share?: boolean }) => {
  const r = await api<{ entries: DictEntry[]; share: boolean }>('PUT', '/api/dictionary', v);
  return r.ok ? r.data : null;
};

/** Only the dictation segment goes out: no patient header and no phone number (the server strips them again). */
async function parseOnServer(segment: string, normalized: string, custom: string[]): Promise<ParseOutput | null> {
  const r = await api<{ source: 'llm' | 'rules'; parsed?: ParseOutput }>('POST', '/api/parse', { segment, normalized, custom });
  return r.ok && r.data.source === 'llm' ? r.data.parsed ?? null : null;
}

/** Items the server accepts: only fields the doctor's cards hold. */
const wireItem = (i: Item) => ({
  id: i.id, type: i.type, name: i.name, brand: i.brand, heardAs: i.heardAs, dose: i.dose, unit: i.unit, schedule: i.schedule,
  durationValue: i.durationValue, durationUnit: i.durationUnit, freq: i.freq, notes: i.notes, uncertain: i.uncertain, nameState: i.nameState,
  candidates: i.candidates, typed: i.typed, unsupported: i.unsupported, repeat: i.repeat, listedOnly: i.listedOnly, confidence: i.confidence,
});

async function sendVisit(p: VisitPayload): Promise<VisitResult> {
  const r = await api<{ consent?: string; planSent?: boolean; patientId?: string; visitId?: string; undoUntil?: string; error?: string; existingName?: string; needsConfirm?: boolean }>(
    'POST', '/api/visits',
    { patient: p.patient, items: p.items.map(wireItem), transcript: p.transcript.slice(-60000), details: p.details, detailsLoaded: p.detailsLoaded, notes: p.notes, confirmName: p.confirmName, optIn: rxContext.optIn || undefined, replacesSeen: rxContext.replacesSeen },
  );
  if (r.ok) return { ok: true, consent: r.data.consent ?? 'pending', planSent: !!r.data.planSent, patientId: r.data.patientId, visitId: r.data.visitId, undoUntil: r.data.undoUntil ? Date.parse(r.data.undoUntil) : undefined };
  if (r.status === 409 && r.data.error === 'name_mismatch') return { ok: false, needsConfirm: true, existingName: r.data.existingName, message: 'name_mismatch' };
  if (r.status === 409 && r.data.error === 'replaces_unconfirmed') return { ok: false, message: 'This plan replaces a medicine you have not seen yet. Read it back again, then confirm.' };
  if (r.status === 401) return { ok: false, message: 'Please log in again.' };
  if (r.status === 422) return { ok: false, message: 'Not sent. The server found a card that is not clear. Fix the yellow or red cards first.' };
  return { ok: false, message: r.status === 0 ? 'Not sent. You are offline. Your draft is kept on this screen.' : 'Not sent. The server could not accept this prescription. Your draft is kept.' };
}

async function undo(visitId: string): Promise<'ok' | 'too_late' | 'failed'> {
  const r = await api('POST', `/api/visits/${visitId}/cancel`, {});
  return r.ok ? 'ok' : r.status === 409 ? 'too_late' : 'failed';
}

async function organise(transcript: string, names: string[], extra: { photos?: SessionPhoto[]; language?: PatientLang } = {}): Promise<OrganiseResult> {
  const photos = (extra.photos ?? []).map(({ mime, data }) => ({ mime, data }));
  const r = await api<OrganiseResult>('POST', '/api/summarize', { transcript: transcript.slice(-60000), names, photos, language: extra.language });
  return r.ok ? r.data : { ok: false, reason: 'failed' };
}

/** Plugs this screen's server calls into the dictation engine. Returns the function that unplugs them. */
export function attachEngine(): () => void {
  io.live = { sendVisit, undo };
  io.parse = parseOnServer;
  io.organise = organise;
  return () => {
    io.live = null;
    io.parse = null;
    io.organise = null;
  };
}
