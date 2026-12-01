import type { PatientLang } from '@rem/core';
import type { ConsultNote, PatientDetails as PatientHealth } from '../types';
import { api, type ApiResult } from '../api';

/**
 * The doctor app's view of the server: the response shapes and one function per action. Screens never build a request by hand,
 * so the whole contract with the server is in this file.
 */

export type Role = 'OWNER' | 'FRONT_DESK';
/** Any language a patient can read (core lib/languages.ts). */
export type Lang = PatientLang;
export type Consent = 'pending' | 'given' | 'declined' | 'withdrawn';
export type Priority = 'P0' | 'P1' | 'P2' | 'P3';
export type FlagKind = 'emergency' | 'self_harm' | 'question' | 'directed' | 'voice' | 'missed' | 'streak' | 'delivery' | 'wrong_number' | 'declined' | 'opt_out' | 'data_request' | 'no_response' | 'pause_due';
export type Outcome = 'called_patient' | 'sent_quick_reply' | 'asked_to_visit' | 'already_handled' | 'no_action' | 'other';

export interface Me {
  doctor: { id: string; name: string; clinic: string; languageProfile?: string; speech?: 'browser' | 'wispr' | 'sarvam' };
  role: Role;
}

export type OpdWindow = { open: string; close: string };
export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type OpdHours = Partial<Record<Weekday, OpdWindow[]>>;

export interface ClinicSettings {
  id: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  timezone: string;
  languages: Lang[];
  opdHours: OpdHours;
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  setup: { complete: boolean; missing: string[] };
  offeredLanguages: Lang[];
  away: { state: 'off' | 'scheduled' | 'active'; from: string | null; until: string | null; delegate: string | null };
}

/** T0: what the front desk may see about a patient (and everyone else in the clinic). */
export interface Identity {
  id: string;
  name: string;
  last4: string;
  language: Lang;
  consent: Consent;
  sharing: boolean;
  hasPartner: boolean;
  onToday: boolean;
  /** A recorded opt-in exists (QR scan or the doctor's tick). */
  optedIn?: boolean;
}
export interface OwnerPatientRow extends Identity {
  phone: string;
  lastVisit: string | null;
  adherence: { taken: number; missed: number; scheduled: number } | null;
}

export interface FlagRow {
  id: string;
  priority: Priority;
  kind: FlagKind;
  at: string;
  text: string;
  patient: { id: string; name: string } | null;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  resolvedAt: string | null;
  outcome: Outcome | null;
  canReply: boolean;
}
export interface Inbox {
  counts: Record<Priority, number>;
  unacknowledgedUrgent: string[];
  flags: FlagRow[];
}
export interface QuickReply { key: string; label: string; preview: string }
export interface FlagDetail extends Omit<FlagRow, 'patient'> {
  patient: { id: string; name: string; phone: string; language: Lang | null; partner: { name: string | null; phone: string | null; language: Lang } | null } | null;
  windowClosesAt: string | null;
  quickReplies: QuickReply[];
  note: string | null;
}

export interface Overview {
  now: string;
  clinic: { name: string; status: ClinicSettings['status']; opd: { known: boolean; open?: boolean } };
  urgent: { open: number; unacknowledged: number; items: { id: string; at: string; acknowledged: boolean; patient: string; text: string }[] };
  inbox: Record<Priority, number>;
  today: (Identity & { planToday: boolean })[];
  sentToday: { visitId: string; patientId: string; name: string; language: Lang; consent: Consent; sent: boolean; at: string }[];
  waitingForConsent: { patientId: string; name: string; hours: number; overdue: boolean }[];
  heldPlans: { visitId: string; patientId: string; name: string; hours: number }[];
  numbers: { sent: number; missed: number; questions: number };
}

export interface PlanItem {
  id: string;
  type: 'medicine' | 'routine' | 'followup';
  name: string;
  brand?: string;
  dose?: number;
  unit?: string;
  food?: 'before' | 'after' | 'any';
  notes?: string;
  schedule: { time: string; slot: string; food: string; qty?: number }[];
  durationValue?: number;
  durationUnit?: 'day' | 'week' | 'month';
  repeat?: { kind: 'weekly'; days: number[] } | { kind: 'alternate' } | { kind: 'every_hours'; hours: number };
  listedOnly?: 'as_needed' | 'taper';
}
export interface Plan {
  id: string;
  version: number;
  status: 'pending_send' | 'active' | 'stopped' | 'superseded' | 'completed' | 'cancelled';
  supersedesId: string | null;
  date: string;
  confirmedAt: string;
  planSentAt: string | null;
  remindersStoppedAt: string | null;
  doctor: string;
  items: PlanItem[];
}
export interface DoseDay { date: string; taken: number; late: number; missed: number; pending: number; skipped: number }
export interface PatientDetail {
  patient: Identity & {
    phone: string;
    canRead: boolean;
    pausedUntil: string | null;
    pause: { actionId: string; until: string | null; due: boolean } | null;
    deceasedAt: string | null;
    partner: { status: 'none' | 'awaiting_patient' | 'awaiting_partner' | 'active' | 'stopped'; name: string | null; language: Lang } | null;
  };
  plans: Plan[];
  /** Null when the patient does not share with this clinic (T2). */
  doses: { days: DoseDay[]; totals: { taken: number; missed: number; scheduled: number } } | null;
  health: { details: PatientHealth; visits: { id: string; date: string; doctor: string; notes: ConsultNote[] }[] };
}
export interface ThreadMessage { id: string; direction: 'in' | 'out'; to: 'patient' | 'partner'; language: Lang; text: string; audio: boolean; sms?: boolean; status: string; sentAt: string }
export interface Thread { shared: boolean; messages: ThreadMessage[] }

export interface Members {
  members: { id: string; name: string; role: Role; phone: string; since: string }[];
  invites: { id: string; role: Role; phone: string; expiresAt: string; createdAt: string }[];
}
export interface Notifications { afterHoursAlerts: boolean; push: { available: boolean; devices: number } }

export type Failure = { error: string; fields?: string[]; existingName?: string; needsConfirm?: boolean };
export type Done<T = object> = { ok: true; data: T } | { ok: false; status: number; error: string; fields?: string[]; existingName?: string };

async function call<T>(method: Parameters<typeof api>[0], path: string, body?: unknown): Promise<Done<T>> {
  const r: ApiResult<T & Partial<Failure>> = await api<T & Partial<Failure>>(method, path, body);
  if (r.ok) return { ok: true, data: r.data };
  return { ok: false, status: r.status, error: r.data.error ?? (r.status === 0 ? 'offline' : 'server_error'), fields: r.data.fields, existingName: r.data.existingName };
}

export const auth = {
  requestCode: (phone: string) => call<{ code?: string }>('POST', '/api/auth/otp/request', { phone }),
  verify: (phone: string, code: string) => call<Me>('POST', '/api/auth/otp/verify', { phone, code }),
  acceptInvite: (v: { phone: string; code: string; token: string; name: string }) => call<Me>('POST', '/api/auth/invites/accept', v),
  logout: () => call('POST', '/api/auth/logout', {}),
};

export const clinic = {
  save: (c: Pick<ClinicSettings, 'name' | 'phone' | 'address' | 'city' | 'timezone' | 'languages' | 'opdHours'>) => call<{ clinic: ClinicSettings }>('PUT', '/api/clinic', c),
  setAway: (a: { from: string; until: string; delegatePhone: string }) => call('PUT', '/api/clinic/away', a),
  clearAway: () => call('DELETE', '/api/clinic/away'),
  invite: (phone: string) => call<{ id: string; token: string; expiresAt: string }>('POST', '/api/clinic/invites', { phone }),
  revokeInvite: (id: string) => call('DELETE', `/api/clinic/invites/${id}`),
  removeMember: (id: string) => call('DELETE', `/api/clinic/members/${id}`),
};

export const me = {
  setAfterHoursAlerts: (afterHoursAlerts: boolean) => call<{ afterHoursAlerts: boolean }>('PUT', '/api/me/notifications', { afterHoursAlerts }),
};

export const inbox = {
  acknowledge: (id: string) => call('POST', `/api/inbox/${id}/acknowledge`),
  resolve: (id: string, outcome: Outcome, note?: string) => call('POST', `/api/inbox/${id}/resolve`, { outcome, note }),
  quickReply: (id: string, key: string) => call<{ text: string }>('POST', `/api/inbox/${id}/quick-reply`, { key }),
};

export const patients = {
  add: (p: { name: string; phone: string; language: Lang; confirmName?: boolean }) => call<{ patient: Identity }>('POST', '/api/patients', p),
  addToToday: (patientId: string) => call('POST', '/api/today', { patientId }),
  removeFromToday: (patientId: string) => call('DELETE', `/api/today/${patientId}`),
};

/**
 * The doctor's stop, pause and deceased actions are P2b's route (server/http/plan.ts):
 *   POST /api/patients/:id/plan-actions  { kind: 'doctor_stopped' | 'reminders_only' | 'paused' | 'deceased', wholePlan, targets?: [{ visitId, itemId }], until?, reason? }
 *   POST /api/plan-actions/:id/resolve   { decision: 'resume' | 'stop' }   (the id of the open pause, from the patient detail)
 */
export type StopMode = 'doctor_stopped' | 'reminders_only';
export type Target = { visitId: string; itemId: string };
export const lifecycle = {
  stop: (id: string, v: { mode: StopMode; targets?: Target[]; reason?: string }) => call('POST', `/api/patients/${id}/plan-actions`, { kind: v.mode, wholePlan: !v.targets, targets: v.targets, reason: v.reason }),
  pause: (id: string, v: { until: string; reason?: string }) => call('POST', `/api/patients/${id}/plan-actions`, { kind: 'paused', wholePlan: true, until: v.until, reason: v.reason }),
  resolvePause: (actionId: string, decision: 'resume' | 'stop') => call('POST', `/api/plan-actions/${actionId}/resolve`, { decision }),
  deceased: (id: string, v: { reason?: string }) => call('POST', `/api/patients/${id}/plan-actions`, { kind: 'deceased', wholePlan: true, reason: v.reason }),
};

export const push = {
  config: () => call<{ enabled: boolean; publicKey: string | null }>('GET', '/api/push/config'),
  register: (subscription: unknown) => call('POST', '/api/push/devices', { subscription }),
  unregister: (endpoint: string) => call('DELETE', '/api/push/devices', { endpoint }),
  test: () => call<{ sent: number }>('POST', '/api/push/test', {}),
};

export const errorText: Record<string, string> = {
  offline: 'You are offline. Nothing was changed.',
  server_error: 'Something went wrong on our side. Nothing was changed. Please try again.',
  forbidden: 'You do not have access to this.',
  not_found: 'That could not be found.',
  invalid_phone: 'Enter a valid 10-digit mobile number.',
  invalid_code: 'That code is not right or has expired.',
  invite_pending: 'You have been invited to a clinic. Open the invite link you were sent to join it.',
  too_many_requests: 'Too many tries. Please wait a few minutes.',
  window_closed: 'It has been more than 24 hours since the patient wrote, so Rem cannot send a message. Please call instead.',
  clinic_phone_missing: 'Add the clinic phone in Clinic settings first.',
  already_resolved: 'This was already closed.',
  too_many_profiles: 'This phone already has three people on it.',
  number_locked: 'This number was marked as a wrong number for this patient. Check the number.',
  invalid_request: 'Please check the highlighted fields.',
};
export const messageFor = (error: string) => errorText[error] ?? errorText.server_error;

/** Flags raised from a patient's voice note start with this line (server: bot/voiceNote.ts). It is a machine transcript and may be wrong. */
export const VOICE_LABEL = 'Voice note · transcribed by Wispr Flow · may contain errors';
export const voiceParts = (text: string): { label: string | null; body: string } =>
  text.startsWith(`${VOICE_LABEL}\n`) ? { label: VOICE_LABEL, body: text.slice(VOICE_LABEL.length + 1) } : { label: null, body: text };
