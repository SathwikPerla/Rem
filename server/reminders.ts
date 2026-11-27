import { T, bareDoctorName, fmtLocal, localParts, reminderLine, type DoseSlot, type Item, type Lang } from '@rem/core';
import { clinicLabel } from './bot/sender';
import type { DoseEvent } from './generated/client';
import { firstName, partnerLanguage, patientLanguage, patientName } from './helpers';
import { enqueue } from './outbox';
import type { PatientRec } from './people';
import { render, templateDef } from './templates';

/** A dose of a slot together with the item it belongs to. */
export interface SlotDose { dose: Pick<DoseEvent, 'id' | 'entry'>; item: Item }

/**
 * The medicine part of a reminder line ("Glycomet (Metformin) 500 mg, 1 tablet after dinner"), without the time. When the doctor said a
 * brand it is shown with the generic in brackets, because pharmacies substitute brands (PRODUCT_PLAN 5.3).
 */
export function medicineLine(it: Item, e: DoseSlot, lang: Lang): string {
  const shown = it.brand ? { ...it, name: `${it.brand} (${it.name})` } : it;
  return reminderLine(shown, e, lang).slice(fmtLocal(e.time, lang).length + 2);
}

/** The slot time in the patient's own zone, in their language ("రాత్రి 8:30"). */
export function slotTime(at: Date, tz: string, lang: Lang): string {
  const p = localParts(at.getTime(), tz);
  return fmtLocal(`${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`, lang);
}

/** The lines joined with " · " (a template variable cannot hold a line break), split into messages so no medicine is ever cut off. */
export function joinLines(lines: string[], maxLen: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const line of lines) {
    if (cur && [...cur + ' · ' + line].length > maxLen) {
      out.push(cur);
      cur = line;
    } else cur = cur ? `${cur} · ${line}` : line;
  }
  if (cur) out.push(cur);
  return out;
}

const maxOf = (name: 'dose_reminder' | 'partner_check' | 'routine_reminder', key: string) => templateDef(name).params.find((p) => p.key === key)!.maxLen;

export interface GroupRef { id: string; scheduledAt: Date }

/**
 * One reminder for a slot (PRODUCT_PLAN 5.3): every medicine due at that time in one message, through the `dose_reminder` template (a normal
 * message with Taken / Remind later buttons inside the 24-hour window, the approved template outside it). A late reminder still shows the
 * original time. The first reminder expires at T+60, the repeat at T+120: a reminder is never sent very late.
 */
export async function queueGroupReminder(p: PatientRec, g: GroupRef, rows: SlotDose[], o: { repeat: boolean; expiresAt: Date; key?: string }) {
  const lang = patientLanguage(p);
  const chunks = joinLines(rows.map((r) => medicineLine(r.item, r.dose.entry as unknown as DoseSlot, lang)), maxOf('dose_reminder', 'medicines'));
  for (const [i, medicines] of chunks.entries()) {
    const r = render('dose_reminder', lang, { name: firstName(patientName(p)), time: slotTime(g.scheduledAt, p.timezone, lang), medicines });
    await enqueue({
      to: { contactId: p.profile.contactId }, clinicId: p.clinicId, clinicPatientId: p.id, language: lang, class: o.repeat ? 'dose_repeat' : 'dose_first', text: r.text,
      template: { name: 'dose_reminder', params: r.params },
      buttons: [{ id: `dose:${g.id}:taken`, title: T[lang].taken }, { id: `dose:${g.id}:later`, title: T[lang].remindLater }],
      reminderGroupId: g.id, idempotencyKey: `${o.key ?? `group:${g.id}:${o.repeat ? 'r2' : 'r1'}`}:${i}`, expiresAt: o.expiresAt,
    });
  }
}

/** A routine (a walk, a diet): one reminder with a Done button. No repeats, never flagged. */
export async function queueRoutineReminder(p: PatientRec, g: GroupRef, rows: SlotDose[], expiresAt: Date) {
  const lang = patientLanguage(p);
  const chunks = joinLines(rows.map((r) => medicineLine(r.item, r.dose.entry as unknown as DoseSlot, lang)), maxOf('routine_reminder', 'routine'));
  for (const [i, routine] of chunks.entries()) {
    const r = render('routine_reminder', lang, { name: firstName(patientName(p)), time: slotTime(g.scheduledAt, p.timezone, lang), routine });
    await enqueue({
      to: { contactId: p.profile.contactId }, clinicId: p.clinicId, clinicPatientId: p.id, language: lang, class: 'dose_first', text: r.text,
      template: { name: 'routine_reminder', params: r.params }, buttons: [{ id: `dose:${g.id}:taken`, title: T[lang].done }],
      reminderGroupId: g.id, idempotencyKey: `group:${g.id}:r1:${i}`, expiresAt,
    });
  }
}

/** The partner's one check at T+45, listing only this clinic's medicines for the slot (PRODUCT_PLAN 6). */
export async function queuePartnerCheck(p: PatientRec, g: GroupRef, rows: SlotDose[]) {
  const pl = partnerLanguage(p);
  const chunks = joinLines(rows.map((r) => medicineLine(r.item, r.dose.entry as unknown as DoseSlot, pl)), maxOf('partner_check', 'medicines'));
  for (const [i, medicines] of chunks.entries()) {
    const r = render('partner_check', pl, { name: firstName(patientName(p)), time: slotTime(g.scheduledAt, p.timezone, pl), medicines });
    await enqueue({
      to: { contactId: p.partnerContactId! }, clinicId: p.clinicId, clinicPatientId: p.id, side: 'partner', language: pl, class: 'partner_check', text: r.text,
      template: { name: 'partner_check', params: r.params },
      buttons: [{ id: `dose:${g.id}:yes`, title: r.buttons[0] }, { id: `dose:${g.id}:no`, title: r.buttons[1] }],
      reminderGroupId: g.id, idempotencyKey: `group:${g.id}:partner:${i}`,
    });
  }
}

/** "Your visit to Dr X is tomorrow", 09:00 the day before: the fixed `followup_reminder` template, sent once. */
export function queueFollowupReminder(p: PatientRec, doctorName: string, g: GroupRef, expiresAt: Date) {
  const lang = patientLanguage(p);
  const r = render('followup_reminder', lang, { doctor: bareDoctorName(doctorName), clinic: clinicLabel(p) });
  return enqueue({
    to: { contactId: p.profile.contactId }, clinicId: p.clinicId, clinicPatientId: p.id, language: lang, class: 'info', text: r.text,
    template: { name: 'followup_reminder', params: r.params }, reminderGroupId: g.id, idempotencyKey: `group:${g.id}:followup`, expiresAt,
  });
}

