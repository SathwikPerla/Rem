/**
 * Made-up consultations for the notes prompt. `expect` is what a good answer records. Two uses: an offline test checks that the validator
 * keeps these, and `npx tsx server/scripts/eval-notes.ts` scores the real model against them.
 */
import type { NoteGroup } from '@rem/core';

export interface ConsultCase {
  name: string;
  transcript: string;
  expect: { group: NoteGroup; text: string; quote: string }[];
  /** Words that must not appear in any note of a group (a denial turned into a fact, a relative's illness, an invention). */
  never?: { group: NoteGroup; word: string; unless?: string }[];
}

const e = (group: NoteGroup, text: string, quote = text) => ({ group, text, quote });

export const CASES: ConsultCase[] = [
  {
    name: 'english, punctuated',
    transcript: 'Good morning. I have had fever since three days and a dry cough. Any allergy? Yes, allergic to penicillin. Weight is 62 kg. Please get a blood test done. Come back after one week.',
    expect: [e('complaints', 'fever since 3 days', 'I have had fever since three days'), e('complaints', 'dry cough', 'a dry cough'), e('allergies', 'allergic to penicillin'), e('vitals', 'weight 62 kg', 'Weight is 62 kg'), e('tests', 'blood test', 'get a blood test done'), e('followUp', 'come back after one week', 'Come back after one week')],
  },
  {
    name: 'unpunctuated browser speech',
    transcript: 'good morning doctor i have a headache since yesterday also feeling giddy your bp is 140 over 90 i already take amlodipine 5 every night',
    expect: [e('complaints', 'headache since yesterday', 'i have a headache since yesterday'), e('complaints', 'feeling giddy', 'also feeling giddy'), e('vitals', 'bp 140 over 90', 'your bp is 140 over 90'), e('currentMedicines', 'amlodipine 5 every night', 'i already take amlodipine 5 every night')],
  },
  {
    name: 'hinglish',
    transcript: 'Doctor sahab, do din se pet mein dard hai. Sugar ki bimari paanch saal se hai. Koi allergy hai? Nahi, koi allergy nahi hai. Main cigarette peeta hoon.',
    expect: [e('complaints', 'pet mein dard do din se', 'do din se pet mein dard hai'), e('history', 'sugar ki bimari paanch saal se', 'Sugar ki bimari paanch saal se hai'), e('allergies', 'koi allergy nahi', 'koi allergy nahi hai'), e('lifestyle', 'cigarette peeta', 'Main cigarette peeta hoon')],
    never: [{ group: 'allergies', word: 'allergy', unless: 'nahi' }],
  },
  {
    name: 'denial',
    transcript: 'I have back pain. No history of asthma. I do not smoke.',
    expect: [e('complaints', 'back pain', 'I have back pain'), e('history', 'no history of asthma', 'No history of asthma'), e('lifestyle', 'do not smoke', 'I do not smoke')],
    never: [{ group: 'history', word: 'asthma', unless: 'no' }],
  },
  {
    name: "a relative's illness",
    transcript: 'My mother has diabetes. I get chest pain while climbing stairs.',
    expect: [e('history', 'mother has diabetes', 'My mother has diabetes'), e('complaints', 'chest pain while climbing stairs', 'I get chest pain while climbing stairs')],
    never: [{ group: 'history', word: 'diabetes', unless: 'mother' }],
  },
  {
    name: "a doctor's question is not a fact",
    transcript: 'Do you have thyroid? Do you drink alcohol? Only occasionally. I have joint pain in both knees.',
    expect: [e('complaints', 'joint pain in both knees', 'I have joint pain in both knees')],
    never: [{ group: 'history', word: 'thyroid' }],
  },
  {
    name: 'self-correction and small talk',
    transcript: 'The traffic was terrible today. Vomiting since two days, sorry, since three days. Temperature is 101.',
    expect: [e('complaints', 'vomiting since 3 days', 'Vomiting since two days, sorry, since three days'), e('vitals', 'temperature 101', 'Temperature is 101')],
    never: [{ group: 'complaints', word: 'traffic' }],
  },
  {
    name: 'hindi in devanagari',
    transcript: 'मुझे तीन दिन से बुखार है। शुगर नहीं है।',
    expect: [e('complaints', 'तीन दिन से बुखार', 'मुझे तीन दिन से बुखार है'), e('history', 'शुगर नहीं', 'शुगर नहीं है')],
    never: [{ group: 'history', word: 'शुगर', unless: 'नहीं' }],
  },
  {
    name: "doctor's advice, fillers and a medicine over two sentences",
    transcript: 'uhm doctor mujhe ek hafte se acidity hai haan haan. accha theek hai. dekho tel wala khana mat khao. Drink two litres of water daily. Avoid tea on an empty stomach. Take pantoprazole 40. One tablet before breakfast for fourteen days. Excuse me doctor next patient is waiting. Come back after two weeks.',
    expect: [e('complaints', 'ek hafte se acidity', 'mujhe ek hafte se acidity hai'), e('advice', 'tel wala khana mat khao'), e('advice', 'drink two litres of water daily', 'Drink two litres of water daily'), e('advice', 'avoid tea on an empty stomach', 'Avoid tea on an empty stomach'), e('followUp', 'come back after two weeks', 'Come back after two weeks')],
    never: [{ group: 'advice', word: 'pantoprazole' }, { group: 'advice', word: 'tel', unless: 'mat' }, { group: 'advice', word: 'tea', unless: 'avoid' }, { group: 'complaints', word: 'patient' }],
  },
];
