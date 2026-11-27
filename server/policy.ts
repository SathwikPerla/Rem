import type { Clinic, ClinicRole, User } from './generated/client';

/**
 * Who is asking, and in which clinic. Built once per request from the session (see session.ts); the membership is re-checked
 * on every request, so removing a member takes effect immediately.
 */
export interface Ctx {
  user: User;
  clinic: Clinic;
  role: ClinicRole;
  sessionId: string;
  requestId: string;
}

/**
 * Every thing a logged-in person can do. A route names its action once (guard(action)); nothing else decides access.
 * T0 = identity (name, last 4 digits, language, consent chips), T1 = this clinic's plans, T2 = activity, replies, adherence
 * (PRODUCT_PLAN section 3.2).
 */
export const ACTIONS = [
  'me.read', 'me.update', 'me.settings.update',
  'clinic.update', 'clinic.members.read', 'clinic.members.manage',
  'patient.create', 'patient.list', 'patient.read', // T0, front desk included
  'today.read', 'today.manage',
  'patient.adherence.read', 'patient.history.read', 'patient.messages.read', 'patient.replies.read', // T1 and T2: doctors only
  'visit.create', 'visit.cancel', 'dashboard.read', 'flag.resolve',
  'plan.read', 'plan.stop', // a patient's current medicines, and stopping / pausing them: doctor only
  'patient.connect', // the connect code (QR) and the recorded opt-in: doctor only
  'clinic.read', 'overview.read', 'plans.read', // the owner's settings, Today screen and a patient's own plans (T1)
  'flag.read', 'flag.acknowledge', 'flag.reply', 'push.manage', // the inbox and this device's push registration: owner only
  'visit.parse', 'dictionary.manage', 'speech.transcribe', // dictation parsing, the doctor's own dictionary and speech-to-text: owner only
  'dev.use',
] as const;
export type Action = (typeof ACTIONS)[number];

/** Front desk lite (PRODUCT_PLAN 3.1): add and find patients, run Today's list. Never medicines, adherence, messages or flags. */
const FRONT_DESK: ReadonlySet<Action> = new Set<Action>(['me.read', 'me.update', 'patient.create', 'patient.list', 'patient.read', 'today.read', 'today.manage']);

/** What the thing being acted on is, when the action depends on it. Build it from rows the tenant-scoped repo returned. */
export interface Resource {
  clinicId?: string;
  /** Does the patient currently share their history with this clinic (rule 4)? */
  shared?: boolean;
}

export type Decision = { allow: true } | { allow: false; reason: 'role' | 'other_clinic' | 'not_shared' };
const ALLOW: Decision = { allow: true };
const deny = (reason: 'role' | 'other_clinic' | 'not_shared'): Decision => ({ allow: false, reason });

/** Actions that also need the patient's consent to share with this clinic (T2). */
const NEEDS_SHARING: ReadonlySet<Action> = new Set<Action>(['patient.history.read', 'patient.replies.read']);

/**
 * Without a resource this is the role-level answer (what guard() asks before the handler runs). With a resource it also applies
 * the record-level rules: the record must belong to the caller's clinic, and T2 actions need the patient's sharing.
 */
export function can(ctx: Pick<Ctx, 'role' | 'clinic'>, action: Action, resource?: Resource): Decision {
  if (ctx.role === 'FRONT_DESK' && !FRONT_DESK.has(action)) return deny('role');
  if (ctx.role !== 'OWNER' && ctx.role !== 'FRONT_DESK') return deny('role');
  if (!resource) return ALLOW;
  if (resource.clinicId !== undefined && resource.clinicId !== ctx.clinic.id) return deny('other_clinic');
  if (NEEDS_SHARING.has(action) && resource.shared !== true) return deny('not_shared');
  return ALLOW;
}
