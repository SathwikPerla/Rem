import { bareDoctorName, fill, medLabel, type Item, type Lang } from '@rem/core';
import { R } from './bot/lifecycleStrings';
import { clinicLabel, doctorNameFor } from './bot/sender';
import { audit } from './audit';
import { encrypt } from './crypto';
import { db } from './db';
import { releaseDoses, settleGroups } from './doses';
import type { PlanAction, PlanActionKind } from './generated/client';
import { addFlag, patientLanguage, patientName, visitItems } from './helpers';
import { endSilently } from './partner';
import { sendTo, windowOpen } from './outbox';
import { loadPatient, type PatientRec } from './people';
import type { Ctx } from './policy';
import { targetsOf, type Target } from './planTargets';
import { quietHold } from './quiet';
import { render } from './templates';

/**
 * A doctor stops, pauses or ends a plan (PRODUCT_PLAN 4.2), for the whole plan or for single medicines.
 *   doctor_stopped   "Dr X has stopped Amlodipine 5 mg."  The doses are cancelled and the patient is told in a fixed message.
 *   reminders_only   "Reminders for Amlodipine have stopped. Your medicines are not changed. Ask Dr X before changing any medicine."  Doses cancelled, a different fixed message.
 *   paused           Until a date (a hospital stay). Doses are held; nothing is sent. On that date the doctor is asked "Resume or stop?" (an inbox flag).
 *   deceased         Nothing is sent to anyone. The partner link ends silently, follow-ups and open flags close, all queued messages are dropped.
 * The optional reason is stored encrypted for the doctor and never reaches the patient. The patient message goes out through the outbox as the
 * `plan_update` template (outside the 24-hour window, with a View button that shows the exact change) or as the plain fixed text inside it.
 */

export interface ActionInput {
  kind: PlanActionKind;
  wholePlan: boolean;
  targets?: Target[];
  /** paused: the day reminders come back for review. */
  until?: Date;
  reason?: string;
}
export type ActionResult =
  | { ok: true; action: PlanAction; doses: number }
  | { ok: false; error: 'nothing_to_change' | 'invalid_target' | 'until_required' | 'until_in_past' };

/** The medicines of the patient's current plans at this clinic, each with its visit: what a stop or pause can be aimed at. */
export async function currentItems(clinicPatientId: string): Promise<{ visitId: string; item: Item; status: 'active' | 'paused' | 'reminders_off' }[]> {
  const visits = await db.visit.findMany({ where: { clinicPatientId, status: 'active' }, orderBy: { date: 'asc' } });
  const actions = await db.planAction.findMany({ where: { clinicPatientId, resolvedAt: null, kind: { in: ['doctor_stopped', 'reminders_only', 'paused'] } } });
  const hit = (kind: PlanActionKind, k: string) => actions.some((a) => a.kind === kind && targetsOf(a).some((t) => `${t.visitId}:${t.itemId}` === k));
  const out: Awaited<ReturnType<typeof currentItems>> = [];
  for (const v of visits) {
    for (const item of visitItems(v)) {
      const k = `${v.id}:${item.id}`;
      if (hit('doctor_stopped', k)) continue;
      out.push({ visitId: v.id, item, status: hit('paused', k) ? 'paused' : hit('reminders_only', k) ? 'reminders_off' : 'active' });
    }
  }
  return out;
}

/** Applies a stop, pause or "deceased" and sends the fixed patient message that goes with it (none for a pause or a death). */
export async function applyPlanAction(ctx: Pick<Ctx, 'user' | 'clinic'>, p: PatientRec, input: ActionInput, now = new Date()): Promise<ActionResult> {
  const kind = input.kind;
  if (kind === 'paused' && !input.until) return { ok: false, error: 'until_required' };
  if (kind === 'paused' && input.until! <= now) return { ok: false, error: 'until_in_past' };

  const all = await currentItems(p.id);
  const wholePlan = input.wholePlan || kind === 'deceased';
  let targets: Target[];
  if (wholePlan) targets = all.map((a) => ({ visitId: a.visitId, itemId: a.item.id }));
  else {
    const wanted = input.targets ?? [];
    if (!wanted.length || wanted.some((t) => !all.some((a) => a.visitId === t.visitId && a.item.id === t.itemId))) return { ok: false, error: 'invalid_target' };
    targets = wanted;
  }
  if (!targets.length && kind !== 'deceased') return { ok: false, error: 'nothing_to_change' };

  const action = await db.planAction.create({
    data: {
      clinicId: p.clinicId, clinicPatientId: p.id, kind, targets: targets as object[], wholePlan, pauseUntil: kind === 'paused' ? input.until : null,
      reasonEnc: input.reason ? encrypt(input.reason) : null, createdByUserId: ctx.user.id,
    },
  });
  await audit({ actorType: 'USER', actorId: ctx.user.id, clinicId: p.clinicId, action: 'plan.action', targetType: 'ClinicPatient', targetId: p.id, metadata: { kind, wholePlan, items: targets.length } });

  const itemIds = (v: string) => targets.filter((t) => t.visitId === v).map((t) => t.itemId);
  const visitIds = [...new Set(targets.map((t) => t.visitId))];
  let doses = 0;

  if (kind === 'paused') {
    for (const v of visitIds) {
      const hold = await db.doseEvent.findMany({ where: { visitId: v, itemId: { in: itemIds(v) }, status: 'pending' }, select: { id: true, groupId: true } });
      await db.doseEvent.updateMany({ where: { id: { in: hold.map((d) => d.id) } }, data: { status: 'paused', holdActionId: action.id } });
      await settleGroups(hold.map((d) => d.groupId).filter((g): g is string => !!g));
      doses += hold.length;
    }
    if (wholePlan) await db.clinicPatient.update({ where: { id: p.id }, data: { pausedUntil: input.until } });
    return { ok: true, action, doses };
  }

  doses = await cancelDoses(targets, wholePlan);
  await updateVisits(p.id, visitIds, kind, now);

  if (kind === 'deceased') {
    await endLife(p, ctx.user.id, now);
    return { ok: true, action, doses };
  }
  await notify(p, kind, targets, action.id, now);
  return { ok: true, action, doses };
}

/** Cancels the pending and paused doses of the targets. Returns how many. */
async function cancelDoses(targets: Target[], wholePlan: boolean): Promise<number> {
  let n = 0;
  const groups: string[] = [];
  const visits = [...new Set(targets.map((t) => t.visitId))];
  for (const v of visits) {
    const ids = targets.filter((t) => t.visitId === v).map((t) => t.itemId);
    const doses = await db.doseEvent.findMany({ where: { visitId: v, ...(wholePlan ? {} : { itemId: { in: ids } }), status: { in: ['pending', 'paused'] } }, select: { id: true, groupId: true } });
    await db.doseEvent.updateMany({ where: { id: { in: doses.map((d) => d.id) } }, data: { status: 'cancelled', holdActionId: null } });
    groups.push(...doses.map((d) => d.groupId).filter((g): g is string => !!g));
    n += doses.length;
  }
  await settleGroups(groups);
  return n;
}

/** A visit whose every medicine is stopped becomes `stopped`; one whose every medicine has its reminders off records that. */
async function updateVisits(clinicPatientId: string, visitIds: string[], kind: PlanActionKind, now: Date) {
  const actions = await db.planAction.findMany({ where: { clinicPatientId, kind: { in: ['doctor_stopped', 'reminders_only', 'deceased'] } } });
  const covered = (kinds: PlanActionKind[], v: string, item: string) => actions.some((a) => kinds.includes(a.kind) && targetsOf(a).some((t) => t.visitId === v && t.itemId === item));
  for (const id of visitIds) {
    const visit = await db.visit.findUnique({ where: { id } });
    if (!visit) continue;
    const items = visitItems(visit);
    if (items.every((i) => covered(['doctor_stopped', 'deceased'], id, i.id))) await db.visit.update({ where: { id }, data: { status: 'stopped' } });
    else if (kind === 'reminders_only' && items.every((i) => covered(['doctor_stopped', 'reminders_only'], id, i.id))) await db.visit.update({ where: { id }, data: { remindersStoppedAt: now } });
  }
}

/** The fixed message that goes with a stop (never for a plan the patient was never sent). */
async function notify(p: PatientRec, kind: 'doctor_stopped' | 'reminders_only', targets: Target[], actionId: string, now: Date) {
  if (p.messagingConsent !== 'given') return;
  const lang: Lang = patientLanguage(p);
  const sent = await db.visit.findMany({ where: { id: { in: [...new Set(targets.map((t) => t.visitId))] }, planSentAt: { not: null } } });
  const names: string[] = [];
  for (const v of sent) for (const it of visitItems(v)) if (targets.some((t) => t.visitId === v.id && t.itemId === it.id)) names.push(medLabel(it, lang));
  if (!names.length) return;
  const doctor = bareDoctorName(await doctorNameFor(p));
  const text = fill(kind === 'doctor_stopped' ? R[lang].stoppedMedicine : R[lang].remindersStopped, { doctor, medicines: names.join(', ') });
  const key = `planaction:${actionId}`;
  const notBefore = quietHold(p, now);
  if (windowOpen(p.profile.contact, now.getTime())) return void (await sendTo(p, 'patient', { class: 'info', text, notBefore, idempotencyKey: key }));
  // Window closed: the approved `plan_update` template with a View button; the exact change follows when they tap it (bot/menu: notice replay).
  const r = render('plan_update', lang, { doctor, clinic: clinicLabel(p) });
  await sendTo(p, 'patient', { class: 'info', text, template: { name: 'plan_update', params: r.params }, buttons: [{ id: `ntc:${key}`, title: r.buttons[0] }], notBefore, idempotencyKey: key });
}

/** Deceased: nothing is sent to anyone, now or later. */
async function endLife(p: PatientRec, userId: string, now: Date) {
  await db.clinicPatient.update({ where: { id: p.id }, data: { deceasedAt: now, pausedUntil: null } });
  await db.visit.updateMany({ where: { clinicPatientId: p.id, status: { in: ['active', 'pending_send'] } }, data: { status: 'stopped' } });
  await db.doseEvent.updateMany({ where: { clinicPatientId: p.id, status: { in: ['pending', 'paused'] } }, data: { status: 'cancelled', holdActionId: null } });
  await db.reminderGroup.updateMany({ where: { clinicPatientId: p.id, status: 'pending' }, data: { status: 'cancelled', nextActionAt: null, partnerNextAt: null } });
  await db.message.updateMany({ where: { clinicPatientId: p.id, direction: 'out', status: 'queued' }, data: { status: 'skipped', error: 'deceased' } });
  await db.flag.updateMany({ where: { clinicPatientId: p.id, resolvedAt: null }, data: { resolvedAt: now, resolvedByUserId: userId, outcome: 'no_action', nextEscalationAt: null } });
  await db.connectCode.deleteMany({ where: { clinicPatientId: p.id } });
  await db.planAction.updateMany({ where: { clinicPatientId: p.id, kind: 'paused', resolvedAt: null }, data: { resolvedAt: now, resolution: 'stopped' } });
  await endSilently(p.id);
}

/** The doctor's answer to "Resume or stop?" for a pause. */
export async function resolvePause(ctx: Pick<Ctx, 'user' | 'clinic'>, actionId: string, decision: 'resume' | 'stop', now = new Date()): Promise<'resumed' | 'stopped' | 'not_found' | 'already'> {
  const action = await db.planAction.findFirst({ where: { id: actionId, clinicId: ctx.clinic.id, kind: 'paused' } });
  if (!action) return 'not_found';
  const won = await db.planAction.updateMany({ where: { id: action.id, resolvedAt: null }, data: { resolvedAt: now, resolution: decision === 'resume' ? 'resumed' : 'stopped' } });
  if (!won.count) return 'already';
  const p = (await loadPatient(action.clinicPatientId))!;
  await audit({ actorType: 'USER', actorId: ctx.user.id, clinicId: ctx.clinic.id, action: 'plan.pause.resolve', targetType: 'ClinicPatient', targetId: p.id, metadata: { decision } });
  await db.flag.updateMany({ where: { clinicPatientId: p.id, kind: 'pause_due', resolvedAt: null }, data: { resolvedAt: now, resolvedByUserId: ctx.user.id, outcome: 'other' } });
  if (action.wholePlan) await db.clinicPatient.update({ where: { id: p.id }, data: { pausedUntil: null } });
  if (decision === 'resume') {
    await releaseDoses({ holdActionId: action.id }, now);
    return 'resumed';
  }
  // Stop: the held doses are cancelled and the patient is told, as for any "Doctor stopped this medicine".
  const targets = targetsOf(action);
  const held = await db.doseEvent.findMany({ where: { holdActionId: action.id, status: 'paused' }, select: { id: true, groupId: true } });
  await db.doseEvent.updateMany({ where: { id: { in: held.map((d) => d.id) } }, data: { status: 'cancelled', holdActionId: null } });
  await settleGroups(held.map((d) => d.groupId).filter((g): g is string => !!g));
  const stop = await db.planAction.create({ data: { clinicId: ctx.clinic.id, clinicPatientId: p.id, kind: 'doctor_stopped', targets: targets as object[], wholePlan: action.wholePlan, createdByUserId: ctx.user.id } });
  await updateVisits(p.id, [...new Set(targets.map((t) => t.visitId))], 'doctor_stopped', now);
  await notify(p, 'doctor_stopped', targets, stop.id, now);
  return 'stopped';
}

/** Pauses that have reached their end date: the doctor is asked once, "Resume or stop?", through the inbox. The doses stay paused until they decide. */
export async function runPauseJobs(now = new Date()): Promise<number> {
  const due = await db.planAction.findMany({ where: { kind: 'paused', resolvedAt: null, promptedAt: null, pauseUntil: { lte: now } } });
  let n = 0;
  for (const a of due) {
    const won = await db.planAction.updateMany({ where: { id: a.id, promptedAt: null }, data: { promptedAt: now } });
    if (!won.count) continue;
    const p = await loadPatient(a.clinicPatientId);
    if (!p) continue;
    await addFlag({ kind: 'pause_due', clinicId: a.clinicId, clinicPatientId: p.id, text: `The pause for ${patientName(p)} has ended. Resume reminders or stop? (Decide in the patient's plan.)` });
    n++;
  }
  return n;
}

