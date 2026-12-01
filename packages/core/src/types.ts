import type { PatientLang } from './lib/languages';
export type Lang = 'en' | 'hi' | 'te' | 'ta' | 'kn';
export type Food = 'before' | 'after' | 'any';
export type Slot = 'morning' | 'afternoon' | 'evening' | 'night' | 'bedtime' | 'custom';
export type DurationUnit = 'day' | 'week' | 'month';
export type ItemType = 'medicine' | 'routine' | 'followup';

/**
 * A schedule other than "every day at the listed times" (PRODUCT_PLAN decision 11). Days of the week are 0 = Sunday to 6 = Saturday.
 * `every_hours` keeps exactly one schedule entry: the first dose time, which is asked and never guessed (rule 3).
 */
export type Repeat = { kind: 'weekly'; days: number[] } | { kind: 'alternate' } | { kind: 'every_hours'; hours: number };

/** "Listed, not reminded": shown in the plan and the read-back, never reminded. */
export type ListedOnly = 'as_needed' | 'taper';

export interface DictEntry {
  heard: string;
  correct: string;
}

export interface Doctor {
  id: string;
  name: string;
  clinic: string;
  /** BCP-47 code used for speech recognition, e.g. en-IN */
  languageProfile: string;
  personalDictionary: DictEntry[];
}

export interface Companion {
  name: string;
  phone?: string;
  /** Only set when the doctor said it; otherwise the partner follows the patient's language. */
  language?: Lang;
}

export interface Patient {
  id: string;
  name: string;
  phone?: string;
  language?: PatientLang;
  companion?: Companion;
  companionOn?: boolean;
  sharing: { allowedDoctorIds: string[] };
}

/** One dose time of an item. `time` is HH:mm (24h). */
export interface DoseSlot {
  time: string;
  slot: Slot;
  food: Food;
  qty?: number;
}

export interface Item {
  id: string;
  type: ItemType;
  name: string;
  brand?: string;
  heardAs?: string;
  /** Listening mode: overheard speech changed this card; what it said before. */
  heardChange?: string;
  dose?: number;
  unit?: string;
  quantity?: number;
  times: string[];
  food: Food;
  durationDays?: number;
  notes?: string;
  confidence: number;
  flags: string[];
  // Working fields behind the fields above.
  schedule: DoseSlot[];
  durationValue?: number;
  durationUnit?: DurationUnit;
  /** Times per day the doctor said ("twice a day"), kept until the times agree with it. */
  freq?: number;
  /** A schedule Rem still can't remind for ("monthly", "once in 15 days"), as said. Blocks Confirm until the doctor gives another schedule or removes it. */
  unsupported?: string;
  /** Weekly, alternate-day or every-N-hours. Absent means daily. */
  repeat?: Repeat;
  /** SOS / as needed / taper: listed in the plan, never reminded. */
  listedOnly?: ListedOnly;
  /** Suggested times when "twice a day" etc. don't match the times given. */
  proposal?: DoseSlot[];
  /** Fields marked low-confidence by speech or the LLM. */
  uncertain: string[];
  nameState: 'ok' | 'unknown' | 'ambiguous';
  candidates: string[];
  typed?: boolean;
}

export interface Visit {
  id: string;
  patientId: string;
  doctorId: string;
  date: number;
  transcript: string;
  items: Item[];
  confirmedAt: number;
}

export interface DoseEvent {
  id: string;
  itemId: string;
  visitId: string;
  patientId: string;
  scheduledTime: number;
  status: 'pending' | 'taken' | 'missed';
  confirmedBy?: 'patient' | 'partner';
  remindersSent: number;
  entry: DoseSlot;
  nextAt?: number;
  /** Follow-up reminders are sent once and are not counted in adherence. */
  tracked: boolean;
  /** Next time the partner is asked about this dose (independent of patient snoozes). */
  partnerNextAt?: number;
}

export type ButtonAction = 'taken' | 'later' | 'yes' | 'no';

export interface Message {
  id: string;
  to: 'patient' | 'partner';
  patientId: string;
  language: Lang;
  text: string;
  audio?: boolean;
  buttons?: string[];
  buttonActions?: ButtonAction[];
  doseEventId?: string;
  from: 'bot' | 'user';
  sentAt: number;
}

export interface DoctorFlag {
  id: string;
  kind: 'missed' | 'question' | 'emergency';
  patientId: string;
  text: string;
  at: number;
  resolved?: boolean;
}

export interface LogLine {
  id: string;
  role: 'app' | 'doctor';
  text: string;
  at: number;
  noVoice?: boolean;
}

export type Pending =
  | { kind: 'patient_phone' }
  | { kind: 'patient_language' }
  | { kind: 'partner_phone' }
  | { kind: 'confirm_partner' }
  | { kind: 'confirm_discard'; text: string }
  | { kind: 'confirm_name'; existingName: string }
  | { kind: 'field'; itemId: string; field: 'dose' | 'times' | 'duration' | 'name' | 'days' }
  | { kind: 'disambiguate'; itemId: string; options: string[] }
  | { kind: 'unknown'; itemId: string }
  | { kind: 'freq_fix'; itemId: string; proposal: DoseSlot[] }
  | { kind: 'time_target'; itemId: string; time: string };

/** What was said about the patient's health. Recorded and shown to the doctor; never used to advise. */
export interface PatientDetails {
  age?: number;
  weightKg?: number;
  heightCm?: number;
  conditions: string[];
  allergies: string[];
}

export type NoteGroup = 'problem' | 'complaints' | 'currentMedicines' | 'history' | 'allergies' | 'vitals' | 'tests' | 'eat' | 'avoid' | 'advice' | 'lifestyle' | 'followUp';
/**
 * One line of the consultation record, with the words it came from. Saved only after the doctor accepts it.
 * `source`: heard in the consultation (quote checked against the transcript) or read from the doctor's prescription photo (quote = what
 * was read; the doctor compares it with the photo). `patientText`: for lines that go to the patient ('avoid', 'advice'), the same line in
 * the patient's language, shown to the doctor before it is sent.
 */
export interface ConsultNote { group: NoteGroup; text: string; quote: string; source?: 'voice' | 'photo' | 'typed'; patientText?: string; meaning?: string; translated?: boolean }
/** `fresh`: added by the latest fill after an earlier one (the doctor spoke again), so the form can show what changed. */
export type SessionNote = ConsultNote & { id: string; state: 'new' | 'accepted' | 'ignored'; fresh?: boolean };
export interface SessionPhoto { id: string; name: string; mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf'; /** base64, no data: prefix */ data: string }

export interface Session {
  patientId: string | null;
  phase: 'idle' | 'dictating' | 'readback' | 'sent';
  items: Item[];
  transcript: string;
  pending: Pending | null;
  doneRequested: boolean;
  lastItemId?: string;
  /** Patient fields changed in this session: written to the stored patient only on confirm. */
  draft?: Partial<Pick<Patient, 'language' | 'companionOn' | 'companion' | 'phone'>>;
  /** A patient record created by this session; removed on cancel if nothing was confirmed for it. */
  createdPatientId?: string;
  /** Last dictated segment, so the next speech chunk can continue it. */
  lastSegment?: { itemId: string; text: string };
  flash?: { itemId: string; n: number };
  sentVisitId?: string;
  /** Doctor said the number really belongs to this patient (live mode). */
  confirmName?: boolean;
  /** The read-back was heard to the end or paused: only then does voice "confirm" count. */
  readbackDone?: boolean;
  /** Patient health details: from earlier visits (live mode) plus what was heard or typed now. */
  details?: PatientDetails;
  notes?: SessionNote[];
  /** `from` is what the notes were last made from (transcript and photos), so the same input is not sent twice. */
  notesRun?: { status: 'working' | 'done' | 'failed' | 'not_configured' | 'key_rejected' | 'rate_limited' | 'busy' | 'offline'; from: string };
  /** Listening mode: medicines that were mentioned (or are on the prescription photo) but not drafted, so nothing disappears unseen. */
  skipped?: { id: string; name: string; text: string; from?: 'photo' }[];
  /** Live mode only: photos or PDFs of the doctor's written prescription, read together with the transcript. Memory only, never saved. */
  photos?: SessionPhoto[];
  /** Words heard per language, as the speech service detected them clip by clip: used only to suggest the patient's reminder language. */
  heardLanguages?: Partial<Record<Lang, number>>;
  /** Medicines typed before the patient was set: they become cards as soon as the patient is set. */
  pendingMeds?: string[];
  /** Live mode: `details` includes everything saved before, so saving replaces it (a removed entry stays removed). */
  detailsLoaded?: boolean;
  /** Live mode: the server is holding the plan for the 10-second undo. */
  hold?: { visitId: string; until: number };
}
