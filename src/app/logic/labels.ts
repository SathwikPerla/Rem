import type { Consent, FlagKind, Lang, Priority, PlanItem } from '../client';

/** The patient's language as the doctor sees it: English name plus the language's own script, so the doctor can check it with the patient. */
export const LANGUAGE: Record<Lang, { en: string; native: string }> = {
  en: { en: 'English', native: 'English' },
  hi: { en: 'Hindi', native: 'हिन्दी' },
  te: { en: 'Telugu', native: 'తెలుగు' },
  ta: { en: 'Tamil', native: 'தமிழ்' },
  kn: { en: 'Kannada', native: 'ಕನ್ನಡ' },
};
export const languageLabel = (l: Lang) => (l === 'en' ? 'English' : `${LANGUAGE[l].en} · ${LANGUAGE[l].native}`);

export const CONSENT: Record<Consent, { word: string; tone: 'warn' | 'good' | 'bad' | 'neutral'; icon: 'clock' | 'check' | 'x' | 'ban' }> = {
  pending: { word: 'Waiting to agree', tone: 'warn', icon: 'clock' },
  given: { word: 'Agreed', tone: 'good', icon: 'check' },
  declined: { word: 'Declined', tone: 'bad', icon: 'x' },
  withdrawn: { word: 'Stopped', tone: 'neutral', icon: 'ban' },
};

export const PRIORITY_LABEL: Record<Priority, string> = { P0: 'Urgent', P1: 'Questions', P2: 'Missed', P3: 'Admin' };

export const KIND_LABEL: Record<FlagKind, string> = {
  emergency: 'Emergency words',
  self_harm: 'Self-harm words',
  question: 'Question',
  directed: 'Message to you',
  voice: 'Voice note',
  missed: 'Missed dose',
  streak: 'Missed doses in a row',
  delivery: 'Message not delivered',
  wrong_number: 'Wrong number',
  declined: 'Declined messages',
  opt_out: 'Stopped messages',
  data_request: 'Data request',
  no_response: 'No reply to consent',
  pause_due: 'Pause ended',
};
export const kindLabel = (k: string) => KIND_LABEL[k as FlagKind] ?? 'Other';

export const OUTCOME_LABEL = {
  called_patient: 'Called patient',
  sent_quick_reply: 'Sent quick reply',
  asked_to_visit: 'Asked to visit',
  already_handled: 'Already handled',
  no_action: 'No action needed',
  other: 'Other',
} as const;

/** "4 min ago", "3 h ago", "2 days ago". */
export function ago(iso: string, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export const clock = (iso: string, tz?: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: tz }).toUpperCase();
export const dayMonth = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
export const longDate = (iso?: string) => new Date(iso ?? Date.now()).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
export const time12 = (hhmm: string) => {
  const h = Number(hhmm.slice(0, 2));
  return `${h % 12 || 12}:${hhmm.slice(3)} ${h < 12 ? 'AM' : 'PM'}`;
};

export const firstName = (full: string) => full.trim().split(/\s+/)[0] || full;

/** One plan line for the doctor: "Metformin 500 mg · 8:00 AM, 8:30 PM · after food · 3 months". The doctor's own words, never advice. */
export function itemSummary(i: PlanItem): string {
  const parts: string[] = [];
  if (i.dose !== undefined) parts.push(`${i.dose}${i.unit ? ` ${i.unit}` : ''}`);
  if (i.listedOnly) parts.push(i.listedOnly === 'as_needed' ? 'only when needed, no reminders' : 'taper, no reminders');
  else if (i.schedule.length) parts.push(i.schedule.map((s) => time12(s.time)).join(', '));
  if (i.food === 'before') parts.push('before food');
  if (i.food === 'after') parts.push('after food');
  if (i.durationValue) parts.push(`${i.durationValue} ${i.durationUnit ?? 'day'}${i.durationValue > 1 ? 's' : ''}`);
  return parts.join(' · ');
}
