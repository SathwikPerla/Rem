import { io } from './core';
import { handleDoctorText, teachWord } from './engine';
import { NOISY_BANNER } from './mic';
import { advanceClock, jumpToNextDose, MIN, partnerReply, patientReply } from './reminders';
import { emptySession, setUi, store, type UiState } from './state';

type Step =
  | { doctor: string; confidence?: number }
  | { patient: string }
  | { partner: string }
  | { advance: number }
  | { nextDose: true }
  | { banner: string }
  | { ui: Partial<UiState> }
  | { teach: [string, string] };

const PATIENT = 'New patient Ramesh Kumar, 9876543210, reminders in Telugu.';
const PLAN = 'Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months. Amlodipine 5, once at night, 30 days. Walk 30 minutes every evening.';
const sent = (companion = false): Step[] => [
  { doctor: PATIENT },
  { doctor: PLAN },
  ...(companion ? [{ doctor: 'Companion mode on, partner Lakshmi, 9123456780.' }] : []),
  { doctor: 'done' },
  { doctor: 'confirm' },
  { nextDose: true },
];

export interface Scenario {
  id: string;
  label: string;
  hint: string;
  steps: Step[];
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'noisy', label: 'Noisy room', hint: 'Speech confidence 0.5 → dose marked yellow and the noise banner shows. Say or type "10" to answer.',
    steps: [{ doctor: PATIENT }, { doctor: 'Amlodipine 5 once at night for 30 days', confidence: 0.5 }, { doctor: 'done' }, { banner: NOISY_BANNER }],
  },
  {
    id: 'soundalike', label: 'Sound-alike medicine', hint: 'Heard "Metaprolol" → asks Metoprolol or Metformin. Tap a button or say the name.',
    steps: [{ doctor: PATIENT }, { doctor: 'Metaprolol 50 once at night for 30 days' }, { doctor: 'done' }],
  },
  {
    id: 'unknown', label: 'Unknown medicine', hint: 'Red card. Type the correct name on the card; it is saved to your dictionary.',
    steps: [{ doctor: PATIENT }, { doctor: 'Zyxolin 20 mg once at night for 10 days' }, { doctor: 'done' }],
  },
  {
    id: 'duration', label: 'Missing duration', hint: 'Asks only for the duration. Say "30 days".',
    steps: [{ doctor: PATIENT }, { doctor: 'Amlodipine 5 once at night' }, { doctor: 'done' }],
  },
  {
    id: 'missingdose', label: 'Missing dose or time', hint: 'Asks only for the missing field: first the Metformin dose, then the Amlodipine time.',
    steps: [{ doctor: PATIENT }, { doctor: 'Metformin after dinner for 30 days. Amlodipine 5 for 30 days' }, { doctor: 'done' }],
  },
  {
    id: 'numbers', label: 'Numbers misheard', hint: 'Doses are read back as digits and words ("15, fifteen milligram") so fifteen vs fifty is caught.',
    steps: [{ doctor: PATIENT }, { doctor: 'Amlodipine fifteen once at night for 30 days' }, { doctor: 'done' }],
  },
  {
    id: 'contradiction', label: 'Contradiction', hint: '"Twice a day" with one time → asks "morning and night?". Say "yes".',
    steps: [{ doctor: PATIENT }, { doctor: 'Telmisartan 40 twice a day after breakfast for 30 days' }, { doctor: 'done' }],
  },
  {
    id: 'accent', label: 'Accent: teach a word', hint: 'Dictionary taught "thyro norm" → Thyronorm (Levothyroxine). See the Dictionary tab.',
    steps: [{ teach: ['thyro norm', 'Thyronorm'] }, { doctor: PATIENT }, { doctor: 'thyro norm 50 mcg before breakfast for 30 days' }, { doctor: 'done' }],
  },
  {
    id: 'micblocked', label: 'Mic blocked', hint: 'Mic is off: the type box runs the exact same flow. Reload the page to get the mic back.',
    steps: [{ ui: { speechSupported: false, micBlocked: true } }, { doctor: PATIENT }],
  },
  {
    id: 'hinglish', label: 'Hinglish dictation', hint: 'Mixed Hindi/English; English meaning shown under the transcript.',
    steps: [{ doctor: PATIENT }, { doctor: 'Metformin 500, ek goli subah khaane ke baad aur ek goli raat khaane ke baad, teen mahine. Amlodipine 5 raat ko, 30 din. Paidal chalna 30 minutes roz shaam.' }, { doctor: 'bas' }],
  },
  {
    id: 'question', label: 'Patient asks a question', hint: 'Bot never advises; the question is flagged on the Alerts tab.',
    steps: [...sent(), { patient: 'Can I skip tonight? I feel dizzy' }, { patient: 'I have chest pain' }],
  },
  {
    id: 'unclearreply', label: 'Unclear patient reply', hint: 'Patient sends "hmm" → bot asks them to tap Taken or Remind later, in Telugu.',
    steps: [...sent(), { patient: 'hmm' }],
  },
  {
    id: 'noreply', label: 'Patient never replies', hint: 'Repeats every 15 min; marked missed after 2 h and flagged.',
    steps: [...sent(), { advance: 120 * MIN }],
  },
  {
    id: 'partnerno', label: 'Partner says No', hint: 'Partner asked at +15 min; "No" keeps reminders going to both.',
    steps: [...sent(true), { advance: 15 * MIN }, { partner: 'No' }, { advance: 15 * MIN }],
  },
  {
    id: 'partnersilent', label: 'Partner never answers', hint: 'Both keep getting 15-minute reminders for 2 hours, then the dose is marked missed and flagged.',
    steps: [...sent(true), { advance: 120 * MIN }],
  },
];

let running = false;
export const scenarioRunning = () => running;

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runScenario(id: string) {
  const sc = SCENARIOS.find((s) => s.id === id);
  if (!sc || running) return;
  running = true;
  io.awaitSpeech = false;
  try {
    store.set({ session: emptySession() });
    setUi({ toast: `${sc.label}: ${sc.hint}`, banner: null });
    for (const step of sc.steps) {
      const pid = () => store.get().session.patientId ?? '';
      if ('doctor' in step) await handleDoctorText(step.doctor, step.confidence ?? 1);
      else if ('patient' in step) patientReply(pid(), step.patient);
      else if ('partner' in step) partnerReply(pid(), step.partner);
      else if ('advance' in step) advanceClock(step.advance);
      else if ('nextDose' in step) jumpToNextDose();
      else if ('banner' in step) setUi({ banner: step.banner });
      else if ('ui' in step) setUi(step.ui);
      else if ('teach' in step) teachWord(step.teach[0], step.teach[1]);
      await pause(350);
    }
  } finally {
    running = false;
    io.awaitSpeech = true;
  }
}
