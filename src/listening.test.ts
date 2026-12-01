/* Listening mode: the mic hears the whole consultation. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { io } from './core';
import { addSkipped, decideNote, handleDoctorText, handleHeard, organiseNotes } from './engine';
import { itemStatus } from './lib/item';
import { extractDetails, mentionVerdict } from './lib/details';
import { groundConsult } from './lib/consult';
import { initialState, store } from './state';

const s = () => store.get().session;
const names = () => s().items.map((i) => i.name);
async function hear(...lines: string[]) {
  for (const l of lines) await handleHeard(l);
}
const patient = 'New patient Ravi Kumar, 9876501234, in Hindi.';

describe('patient details from speech', () => {
  it('takes clearly said facts', () => {
    expect(extractDetails('He is 45 years old. Weight is 72 kg, height 5 feet 7. Allergic to penicillin and sulfa. Known case of diabetes and high BP.')).toEqual({
      age: 45, weightKg: 72, heightCm: 170, allergies: ['Penicillin', 'Sulfa'], conditions: ['Diabetes', 'High blood pressure'],
    });
  });
  it.each([
    'Any allergy to penicillin?',
    'Do you have diabetes?',
    'No history of diabetes.',
    'He is not allergic to penicillin.',
    'His mother has diabetes.',
    'Take this for 2 years.',
    'Try to lose 5 kg.',
    'Do a thyroid test.',
  ])('takes nothing from "%s"', (line) => {
    expect(extractDetails(line)).toEqual({ conditions: [], allergies: [] });
  });
  it('records that there are no allergies', () => {
    expect(extractDetails('No known allergies.').allergies).toEqual(['None known']);
  });
});

describe('what a mention of a medicine means', () => {
  it.each([
    ['allergic to', 'amoxicillin 500', 'allergy'],
    ['', 'penicillin allergy hai', 'allergy'],
    ['i took', 'paracetamol 650 yesterday', 'talk'],
    ['do not take', 'paracetamol 650', 'talk'],
    ['and start', 'telmisartan 40 once daily', null],
    ['allergic to penicillin', 'metformin 500', null],
  ])('"%s | %s" -> %s', (lead, body, verdict) => expect(mentionVerdict(lead, body)).toBe(verdict));
});

describe('listening to a consultation', () => {
  beforeEach(() => {
    store.replace({ ...initialState(), onboarded: true, demoMode: false, patients: [] });
    io.ambient = true;
    io.holdCards = false;
  });

  it('keeps every word and drafts cards only from instructions', async () => {
    await hear(
      patient,
      'Good morning, how are you feeling?',
      'I have had fever since 3 days and I took paracetamol 650 yesterday.',
      'You are 34 years old and allergic to penicillin.',
      'Metformin 500 mg, 1-0-1, after food, for 30 days.',
      'The weather is very hot.',
    );
    expect(names()).toEqual(['Metformin']);
    expect(s().transcript).toContain('Good morning');
    expect(s().transcript).toContain('The weather is very hot.');
    expect(s().details).toMatchObject({ age: 34, allergies: ['Penicillin'] });
  });

  it.each(['cancel', 'bas', 'done', 'theek hai done', 'confirm', 'stop', 'discard', 'yes'])('overheard "%s" does nothing', async (word) => {
    await hear(patient, 'Metformin 500 mg, 1-0-1, after food, for 30 days.', word);
    expect(names()).toEqual(['Metformin']);
    expect(s().phase).toBe('dictating');
  });

  it('a passing mention does not wipe a finished card', async () => {
    await hear(patient, 'Metformin 500 mg, 1-0-1, after food, for 30 days.', 'Take the metformin with water.');
    expect(s().items).toHaveLength(1);
    expect(s().items[0].dose).toBe(500);
  });

  it('talk about a duration does not change a finished card', async () => {
    await hear(patient, 'Metformin 500 mg, 1-0-1, after food, for 30 days.', 'Fever for 3 days is common.', 'For 3 days rest at home.');
    expect(s().items[0].durationValue).toBe(30);
  });

  it('does not take a value for an open question from overheard talk', async () => {
    await hear(patient, 'Metformin 500 mg twice daily after food for 30 days.');
    await handleDoctorText('done');
    expect(s().pending?.kind).toBe('freq_fix');
    await hear('yes');
    expect(s().pending?.kind).toBe('freq_fix');
    await handleDoctorText('yes');
    expect(s().items[0].schedule).toHaveLength(2);
  });

  it('does not change cards while the read-back is open', async () => {
    await hear(patient, 'Metformin 500 mg, 1-0-1, after food, for 30 days.');
    io.holdCards = true;
    await hear('Amlodipine 5 mg at night for 30 days.');
    expect(names()).toEqual(['Metformin']);
    expect(s().transcript).toContain('Amlodipine');
  });
});

describe('Chrome speech: one long utterance with no punctuation', () => {
  beforeEach(async () => {
    store.replace({ ...initialState(), onboarded: true, demoMode: false, patients: [] });
    io.ambient = true;
    io.holdCards = false;
    await hear('new patient ravi kumar 9876501234 in hindi');
  });

  it.each([
    ['how are you feeling today metformin 500 mg 1-0-1 after food for 30 days', ['Metformin']],
    ['you are 34 years old allergic to penicillin metformin 500 mg 1-0-1 after food for 30 days', ['Metformin']],
    ['fever since yesterday take paracetamol 650 sos', ['Paracetamol']],
    ['i am starting you on metformin 500 mg twice daily for 30 days', ['Metformin']],
    ['stop amlodipine and start telmisartan 40 once daily for 30 days', ['Telmisartan']],
    ['he is taking metformin already add glimepiride 1 mg before breakfast for 30 days', ['Glimepiride']],
    ['penicillin allergy hai so azithromycin 500 once daily for 3 days', ['Azithromycin']],
  ])('"%s" drafts only what was prescribed', async (line, expected) => {
    await hear(line);
    expect(names()).toEqual(expected);
  });

  it.each([
    'i have had fever since 3 days and i took paracetamol 650 yesterday',
    'did you take metformin 500 twice daily',
    'he is on amlodipine 5 since last year',
    'known case of diabetes on metformin 500 twice daily',
    'main metformin 500 le raha hoon',
    'do not take paracetamol 650',
    'allergic to amoxicillin 500',
    'my husband takes metformin 500 twice daily',
  ])('"%s" drafts nothing', async (line) => {
    await hear(line);
    expect(names()).toEqual([]);
  });

  it('records the allergy even when the sentence runs on', async () => {
    await hear('you are 34 years old allergic to penicillin metformin 500 mg 1-0-1 after food for 30 days');
    expect(s().details).toMatchObject({ age: 34, allergies: ['Penicillin'] });
  });

  it("a relative's age is not the patient's", async () => {
    await hear('my son is 5 years old');
    expect(s().details?.age).toBeUndefined();
  });

  it('shows a skipped medicine so it can be added with one tap', async () => {
    await hear('i took paracetamol 650 yesterday');
    expect(s().skipped?.map((x) => x.name)).toEqual(['Paracetamol']);
    await addSkipped(s().skipped![0].id);
    expect(names()).toEqual(['Paracetamol']);
    expect(s().skipped).toEqual([]);
  });

  it('never offers to add something named as an allergy', async () => {
    await hear('allergic to amoxicillin 500');
    expect(s().skipped ?? []).toEqual([]);
  });

  it('overheard speech cannot silently change a finished card', async () => {
    await hear('amlodipine 5 mg at night for 30 days');
    await hear('amlodipine 10 mg at night for 30 days');
    expect(s().items).toHaveLength(1);
    expect(itemStatus(s().items[0])).not.toBe('green');
    expect(s().items[0]).toMatchObject({ dose: 10, heardChange: 'was 5 mg' });
  });

  it('a partial repeat keeps what the card already had', async () => {
    await hear('metformin 500 mg 1-0-1 after food for 30 days', 'take metformin 500');
    expect(s().items[0]).toMatchObject({ durationValue: 30 });
    expect(s().items[0].schedule).toHaveLength(2);
    expect(itemStatus(s().items[0])).toBe('green');
  });
});

describe('an open language question', () => {
  beforeEach(async () => {
    store.replace({ ...initialState(), onboarded: true, demoMode: false, patients: [] });
    io.ambient = true;
    await hear('new patient ravi kumar 9876501234');
  });
  it('is not answered by passing talk', async () => {
    await hear('do you understand english or not');
    expect(s().pending?.kind).toBe('patient_language');
  });
  it.each(['telugu', 'in telugu please', 'reminders in telugu'])('is answered by "%s"', async (line) => {
    await hear(line);
    expect(s().pending).toBeNull();
  });
});

describe('consultation notes (proposals only)', () => {
  const answer = {
    ok: true as const,
    notes: [{ group: 'allergies' as const, text: 'sulfa', quote: 'sulfa gives a rash' }, { group: 'complaints' as const, text: 'fever', quote: 'fever since two days' }],
    medicineQuotes: ['paracetamol 650 was given last week', 'allergic to amoxicillin 500'],
  };
  const sent: { transcript: string; names: string[] }[] = [];
  beforeEach(async () => {
    sent.length = 0;
    store.replace({ ...initialState(), onboarded: true, demoMode: false, patients: [] });
    io.ambient = true;
    io.organise = async (transcript, names) => (sent.push({ transcript, names }), answer);
    await hear('new patient ravi kumar 9876501234 in hindi', 'fever since two days and sulfa gives a rash');
  });
  afterAll(() => { io.organise = null; });

  it('change nothing until accepted', async () => {
    await organiseNotes();
    expect(s().notes?.map((n) => n.state)).toEqual(['new', 'new']);
    expect(s().details?.allergies ?? []).toEqual([]);
    expect(names()).toEqual([]);
    expect(sent[0].names).toEqual(['Ravi Kumar']);
  });
  it('an accepted allergy goes to the patient details; an ignored line does not come back', async () => {
    await organiseNotes();
    decideNote(s().notes![0].id, 'accepted');
    decideNote(s().notes![1].id, 'ignored');
    expect(s().details?.allergies).toEqual(['Sulfa']);
    await hear('nothing else');
    await organiseNotes();
    expect(s().notes?.map((n) => `${n.text}:${n.state}`)).toEqual(['sulfa:accepted', 'fever:ignored']);
  });
  it('does not send the same words twice', async () => {
    await organiseNotes();
    await organiseNotes();
    expect(sent).toHaveLength(1);
  });
  it('offers a mentioned medicine, never an allergen', async () => {
    await organiseNotes();
    expect(s().skipped?.map((k) => k.name)).toEqual(['Paracetamol']);
    expect(names()).toEqual([]);
  });
  it('drops an answer that arrives after the next patient has started', async () => {
    let release!: () => void;
    io.organise = () => new Promise((res) => { release = () => res(answer); });
    const run = organiseNotes();
    await handleDoctorText('cancel');
    release();
    await run;
    expect(s().notes).toBeUndefined();
  });
});

describe('what is said before the patient is set', () => {
  beforeEach(() => {
    store.replace({ ...initialState(), onboarded: true, demoMode: false, patients: [] });
    io.ambient = true;
    io.holdCards = false;
  });

  it('keeps the patient details once the patient is set', async () => {
    await hear('He is 45 years old. Weight is 72 kg.');
    expect(s().patientId).toBeNull();
    await handleDoctorText(patient);
    expect(s().patientId).not.toBeNull();
    expect(s().details).toMatchObject({ age: 45, weightKg: 72 });
  });

  it('turns a held medicine into a card once the patient is set', async () => {
    await handleDoctorText('Paracetamol 650 1-0-1 after food 5 days');
    expect(s().items).toEqual([]);
    await handleDoctorText(patient);
    expect(names()).toEqual(['Paracetamol']);
  });

  it('fills age, weight and height from a reading only when the doctor accepts it', () => {
    store.set((x) => ({ session: { ...x.session, notes: [{ id: 'v', group: 'vitals', text: 'Age 35, weight 70 kg, height 170 cm.', quote: 'q', source: 'voice', state: 'new' }] } }));
    expect(s().details).toBeUndefined();
    decideNote('v', 'accepted');
    expect(s().details).toMatchObject({ age: 35, weightKg: 70, heightCm: 170 });
  });
});

describe('filling the form again', () => {
  const line = (text: string, patientText?: string) => ({ group: 'advice' as const, text, quote: 'padukune mundu phone choodakandi', source: 'voice' as const, ...(patientText ? { patientText } : {}) });
  const answers = (...n: ReturnType<typeof line>[]) => { io.organise = async () => ({ ok: true, notes: n, medicineQuotes: [], photoMedicines: [] }); };
  beforeEach(() => {
    store.replace({ ...initialState(), onboarded: true, demoMode: false, patients: [] });
    store.set((x) => ({ session: { ...x.session, transcript: 'padukune mundu phone choodakandi' } }));
  });
  afterAll(() => { io.organise = null; });

  it('does not repeat an accepted line that comes back worded differently', async () => {
    answers(line('Do not look at phone before sleeping.'));
    await organiseNotes();
    decideNote(s().notes![0].id, 'accepted');
    answers(line('Do not look at the phone before sleeping.'));
    await organiseNotes(true);
    expect(s().notes!.map((n) => n.text)).toEqual(['Do not look at phone before sleeping.']);
  });

  it('translates lines accepted before the patient and language were set', async () => {
    answers(line('Do not look at phone before sleeping.'));
    await organiseNotes();
    decideNote(s().notes![0].id, 'accepted');
    answers(line('Do not look at phone before sleeping.', 'సోనే సే పహలే'));
    await handleDoctorText('New patient Ravi Kumar, 9876501234, in Telugu.');
    await new Promise((r) => setTimeout(r, 0));
    expect(s().notes).toHaveLength(1);
    expect(s().notes![0]).toMatchObject({ state: 'accepted', patientText: 'సోనే సే పహలే' });
  });
});

describe('a half hour said in Telugu', () => {
  it('keeps the English translation of "oka araganta"', () => {
    const said = 'Roju poddunne kaneesam oka araganta ayina bayata walkingki vellandi';
    const r = groundConsult({ advice: [{ text: 'Walk outside for at least half an hour every morning.', quote: said, source: 'voice', said_in: 'other' }] }, said);
    expect(r.notes[0]).toMatchObject({ text: 'Walk outside for at least half an hour every morning.', translated: true });
  });
});
