import type { StopMode } from '../client';

/**
 * The two kinds of doctor stop, and what the patient is told (PRODUCT_PLAN 4.2 Stop / pause, decision 10). They are different on
 * purpose: "stopped your medicine reminders" can be read as "stop your medicine". The patient receives these in their own language
 * from the server's fixed strings; the doctor sees the English meaning here before confirming.
 */
export const STOP_KINDS: Record<StopMode, { label: string; summary: string; confirm: string }> = {
  doctor_stopped: {
    label: 'Doctor stopped this medicine',
    summary: 'The patient is told you have stopped it.',
    confirm: 'Stop medicine and tell the patient',
  },
  reminders_only: {
    label: 'Stop reminders only',
    summary: 'Only the reminders stop. The patient is told their medicines are not changed.',
    confirm: 'Stop reminders and tell the patient',
  },
};

/** The sentence the patient gets, in English. `what` is the medicine name, or "your medicines" for all of them. */
export function patientMessage(mode: StopMode, doctor: string, what: string): string {
  const dr = `Dr ${doctor.replace(/^\s*dr\.?\s+/i, '')}`;
  return mode === 'doctor_stopped'
    ? `${dr} has stopped ${what}.`
    : `Reminders for ${what} have stopped. Your medicines are not changed. Ask ${dr} before changing any medicine.`;
}

export const PAUSE_COPY = {
  label: 'Pause until a date',
  summary: 'Reminders pause (for example during a hospital stay). On that date you are asked to resume or stop.',
  confirm: 'Pause reminders',
};

export const DECEASED_COPY = {
  label: 'Mark as deceased',
  summary: 'Nothing is sent to the patient or the helper. The helper link ends silently, and follow-ups and open flags are closed.',
  confirm: 'Mark as deceased',
};

/** A pause must end on a future date: today or earlier would pause nothing. */
export function validPauseDate(value: string, today = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return d.getTime() > start.getTime();
}
