import { type PatientLang } from '@rem/core';
import { useSyncExternalStore } from 'react';
import { api } from './api';
import { io } from './core';
import { store } from './state';
import type { ConsultNote, Item, Lang, PatientDetails } from './types';

export interface LiveDoctor {
  id: string;
  name: string;
  clinic: string;
  languageProfile: string;
}
export interface LiveMessage {
  id: string;
  to: 'patient' | 'partner';
  direction: 'in' | 'out';
  language: Lang;
  text: string;
  audio: boolean;
  buttons: string[] | null;
  buttonActions: string[] | null;
  doseEventId: string | null;
  status: string;
  sentAt: string;
}
export interface Dashboard {
  missedToday: { id: string; patient: string; patientId: string; time: string; medicine: string }[];
  flags: { id: string; kind: 'missed' | 'question' | 'emergency'; patient: string; patientId: string; text: string; at: string }[];
  patients: { id: string; name: string; consent: string; adherence: { taken: number; missed: number; scheduled: number }; partner: { name: string; language: Lang } | null }[];
}
interface LiveState {
  mode: 'demo' | 'live';
  serverUp: boolean | null;
  whatsapp: 'live' | 'mock' | null;
  doctor: LiveDoctor | null;
  dashboard: Dashboard | null;
  messages: LiveMessage[];
  messagePatientId: string | null;
  error: string | null;
}

const KEY = 'rem:mode';
const read = (): 'demo' | 'live' => {
  try {
    return localStorage.getItem(KEY) === 'live' ? 'live' : 'demo';
  } catch {
    return 'demo';
  }
};

let state: LiveState = { mode: read(), serverUp: null, whatsapp: null, doctor: null, dashboard: null, messages: [], messagePatientId: null, error: null };
const subs = new Set<() => void>();
const set = (p: Partial<LiveState>) => {
  state = { ...state, ...p };
  subs.forEach((f) => f());
};
export const liveState = () => state;
export function useLive<T>(sel: (s: LiveState) => T): T {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => sel(state));
}

export async function setMode(mode: 'demo' | 'live') {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* ignore */
  }
  set({ mode, error: null });
  if (mode === 'live') await refresh();
  else io.live = null;
}

export async function refresh() {
  const h = await api<{ ok?: boolean; mode?: 'live' | 'mock' }>('GET', '/api/health');
  if (!h.ok) {
    set({ serverUp: false, doctor: null });
    io.live = null;
    return;
  }
  set({ serverUp: true, whatsapp: h.data.mode ?? 'mock' });
  let me = await api<{ doctor?: LiveDoctor }>('GET', '/api/me');
  // A new server account starts as "Dr.": use the name and clinic set up in this browser, so patients see the right doctor.
  if (me.ok && me.data.doctor?.name === 'Dr.') {
    const local = store.get().doctor;
    await api('PATCH', '/api/me', { name: local.name, clinic: local.clinic, languageProfile: local.languageProfile });
    me = await api<{ doctor?: LiveDoctor }>('GET', '/api/me');
  }
  set({ doctor: me.ok ? me.data.doctor ?? null : null });
  io.live = state.mode === 'live' && state.doctor ? { sendVisit } : null;
  if (state.doctor) await loadDashboard();
}

export async function requestCode(phone: string) {
  const r = await api('POST', '/api/auth/otp/request', { phone });
  set({ error: r.ok ? null : r.status === 429 ? 'Too many tries. Wait a few minutes.' : r.status === 400 ? 'Enter a valid 10-digit mobile number.' : 'Could not send the code.' });
  return r.ok;
}

export async function verifyCode(phone: string, code: string) {
  const r = await api('POST', '/api/auth/otp/verify', { phone, code });
  if (!r.ok) {
    set({ error: 'That code is not valid.' });
    return false;
  }
  await refresh();
  return true;
}

export async function logout() {
  await api('POST', '/api/auth/logout', {});
  set({ doctor: null, dashboard: null, messages: [] });
  io.live = null;
}

export async function loadDashboard() {
  const r = await api<Dashboard>('GET', '/api/dashboard');
  if (r.ok) set({ dashboard: r.data });
  else if (r.status === 401) set({ doctor: null });
}

export async function resolveFlag(id: string) {
  await api('POST', `/api/flags/${id}/resolve`, {});
  await loadDashboard();
}

export async function loadMessages(patientId: string) {
  const r = await api<{ messages: LiveMessage[] }>('GET', `/api/patients/${patientId}/messages`);
  if (r.ok) set({ messages: r.data.messages, messagePatientId: patientId });
}

export type OrganiseResult = { ok: true; notes: ConsultNote[]; medicineQuotes: string[]; photoMedicines?: string[] } | { ok: false; reason: 'not_configured' | 'key_rejected' | 'rate_limited' | 'busy' | 'failed' };

export interface VisitPayload {
  patient: { name: string; phone: string; language: PatientLang; companion?: { name: string; phone: string; language?: Lang } };
  items: Item[];
  transcript: string;
  details?: PatientDetails;
  detailsLoaded?: boolean;
  notes?: ConsultNote[];
  confirmName?: boolean;
}
export type VisitResult = { ok: true; consent: string; planSent: boolean; patientId?: string; visitId?: string; undoUntil?: number } | { ok: false; message: string; needsConfirm?: boolean; existingName?: string };

export async function sendVisit(p: VisitPayload): Promise<VisitResult> {
  const r = await api<{ consent?: string; planSent?: boolean; patientId?: string; visitId?: string; undoUntil?: string; error?: string; existingName?: string; needsConfirm?: boolean }>('POST', '/api/visits', p);
  if (r.ok) {
    if (r.data.patientId) await loadMessages(r.data.patientId);
    await loadDashboard();
    return { ok: true, consent: r.data.consent ?? 'pending', planSent: !!r.data.planSent, visitId: r.data.visitId, undoUntil: r.data.undoUntil ? Date.parse(r.data.undoUntil) : undefined };
  }
  if (r.status === 409) return { ok: false, needsConfirm: true, existingName: r.data.existingName, message: 'name_mismatch' };
  if (r.status === 401) {
    set({ doctor: null });
    return { ok: false, message: 'Please log in again.' };
  }
  if (r.status === 422) return { ok: false, message: 'The server found a card that is not clear. Fix the yellow or red cards first.' };
  return { ok: false, message: r.status === 0 ? 'The server is not reachable.' : 'The server could not accept this prescription.' };
}

export async function devInbound(from: string, text: string, payload?: string, audio?: string) {
  return api('POST', '/api/dev/inbound', { from, text, payload, audio });
}
export async function devTick() {
  const r = await api('POST', '/api/dev/tick', {});
  await loadDashboard();
  return r.ok;
}

if (typeof window !== 'undefined' && state.mode === 'live') void refresh();
