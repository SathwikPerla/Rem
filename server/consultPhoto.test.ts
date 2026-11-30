import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adviceLines, groundConsult, normalize, parseDictation, T } from '@rem/core';
import { createApp } from './app';
import { db } from './db';
import { encryptItems } from './helpers';
import { notesToStore } from './healthDetails';
import { consultHook } from './http/summary';
import { buildWorld, outTo, resetDb, seedClinic, seedPatient, tap, WORLD, type World } from './test/helpers';

/** Prescription photos read together with the transcript, and the doctor's accepted advice sent with the plan. */

const SAID = 'this is a viral fever. avoid cold drinks and oily food. drink lots of water. take paracetamol 650 three times a day';
const empty = { problem: [], complaints: [], currentMedicines: [], history: [], allergies: [], vitals: [], tests: [], eat: [], avoid: [], advice: [], lifestyle: [], followUp: [], medicines: [] };
const v = (text: string, quote: string, extra: object = {}) => ({ text, quote, source: 'voice', ...extra });
const ph = (text: string, quote: string, extra: object = {}) => ({ text, quote, source: 'photo', ...extra });
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('groundConsult with a prescription photo (rule 1: only what was said or written)', () => {
  const run = (o: object, opts = { photo: true, language: 'hi' }) => groundConsult({ ...empty, ...o }, SAID, opts);

  it('keeps the problem, avoid and advice lines the doctor said, marked as heard', () => {
    const r = run({ problem: [v('viral fever', 'this is a viral fever')], avoid: [v('avoid cold drinks and oily food', 'avoid cold drinks and oily food')], advice: [v('drink lots of water', 'drink lots of water')] });
    expect(r.notes.map((n) => `${n.group}/${n.source}: ${n.text}`)).toEqual(['problem/voice: viral fever', 'avoid/voice: avoid cold drinks and oily food', 'advice/voice: drink lots of water']);
  });
  it('keeps a line read from the photo, with what was read as its quote', () => {
    const r = run({ avoid: [ph('no curd at night', 'no curd at night')], followUp: [ph('review after 5 days', 'Review after 5 days')] });
    expect(r.notes).toEqual([
      { group: 'avoid', text: 'no curd at night', quote: 'no curd at night', source: 'photo' },
      { group: 'followUp', text: 'review after 5 days', quote: 'Review after 5 days', source: 'photo' },
    ]);
  });
  it.each([
    ['a "photo" line when no photo was sent', { advice: [ph('steam twice daily', 'steam twice daily')] }, { photo: false, language: 'hi' }],
    ['a photo line that drops the "no"', { avoid: [ph('curd at night', 'no curd at night')] }, undefined],
    ['advice the doctor never said, claimed as heard', { advice: [v('walk daily', 'walk daily')] }, undefined],
    ['a diagnosis in new words', { problem: [v('influenza', 'this is a viral fever')] }, undefined],
  ])('drops %s', (_name, o, opts) => expect(run(o, opts ?? { photo: true, language: 'hi' }).notes).toEqual([]));

  it('an instruction reworded by the model is kept in the words written, the rewording only as its "meaning"', () => {
    expect(run({ advice: [ph('steam inhalation for congestion', 'steam twice daily')] }).notes).toEqual([
      { group: 'advice', text: 'steam twice daily', quote: 'steam twice daily', source: 'photo', meaning: 'steam inhalation for congestion' },
    ]);
  });

  it('keeps the patient-language line only for avoid and advice, and not for English patients', () => {
    const o = { advice: [v('drink lots of water', 'drink lots of water', { patientText: 'खूब पानी पिएँ' })], problem: [v('viral fever', 'this is a viral fever', { patientText: 'वायरल बुखार' })] };
    expect(run(o).notes.map((n) => n.patientText)).toEqual([undefined, 'खूब पानी पिएँ']);
    expect(run(o, { photo: true, language: 'en' }).notes.every((n) => !n.patientText)).toBe(true);
  });
  it('offers medicine lines from the photo only when a photo was sent, kept apart from what was said', () => {
    const o = { medicines: [{ quote: 'take paracetamol 650 three times a day', source: 'voice' }, { quote: 'Tab Cetirizine 10 mg 0-0-1 x 5 days', source: 'photo' }] };
    const r = run(o);
    expect(r.medicineQuotes).toHaveLength(1);
    expect(r.photoMedicines).toEqual(['Tab Cetirizine 10 mg 0-0-1 x 5 days']);
    expect(run(o, { photo: false, language: 'hi' }).photoMedicines).toEqual([]);
  });
  it('the app\'s own parser reads handwritten prescription shorthand', () => {
    const it0 = parseDictation(normalize('Tab Paracetamol 650 mg 1-1-1 after food x 5 days')).items[0];
    expect(it0).toMatchObject({ name: 'Paracetamol', dose: 650, durationDays: 5 });
    expect(it0.schedule.map((s) => `${s.slot}/${s.food}`)).toEqual(['morning/after', 'afternoon/after', 'night/after']);
  });
});

describe('instructions said in Telugu mixed with English (Sarvam translit)', () => {
  const SAID_TE = 'Okay, what foods to eat? Em ledu, coconut water, curd rice ilantivi teesukuntundandi. Inka foods to avoid ante em ledu, deep fried inka ekkuva masala vesina thinakandi. Mottham weekki oka one fifty minutes meeru zone two cardio chesetattu chusukondi. Review after 5 days.';
  const run = (o: object) => groundConsult({ ...empty, ...o }, SAID_TE, { language: 'te' }).notes;

  it('each line said in Telugu is shown in English, the words said kept beside it to check', () => {
    const notes = run({
      eat: [v('eat coconut water, curd rice', 'coconut water, curd rice ilantivi teesukuntundandi')],
      avoid: [v('avoid deep fried and more masala food', 'deep fried inka ekkuva masala vesina thinakandi')],
      advice: [v('do 150 minutes zone 2 cardio a week', 'Mottham weekki oka one fifty minutes meeru zone two cardio chesetattu chusukondi')],
    });
    expect(notes.map((n) => [n.group, n.text, n.translated])).toEqual([
      ['eat', 'eat coconut water, curd rice', true], ['avoid', 'avoid deep fried and more masala food', true], ['advice', 'do 150 minutes zone 2 cardio a week', true],
    ]);
    for (const n of notes) expect(SAID_TE).toContain(n.quote);
  });
  it('clinical facts said in Hindi or Telugu are translated too, keeping the "no" and the relative', () => {
    const said = 'teen din se khansi hai. sugar nahi hai. maa ko sugar hai.';
    const r = groundConsult({ ...empty, complaints: [v('cough for 3 days', 'teen din se khansi hai')], history: [v('no sugar', 'sugar nahi hai'), v('mother has sugar', 'maa ko sugar hai')] }, said, {}).notes;
    expect(r.map((n) => n.text)).toEqual(['cough for 3 days', 'no sugar', 'mother has sugar']);
  });
  it.each([
    ['drops the "no"', 'history', 'has sugar', 'sugar nahi hai'],
    ['drops the relative', 'history', 'has sugar', 'maa ko sugar hai'],
  ])('a translation that %s is not shown', (_n, group, text, quote) => {
    expect(groundConsult({ ...empty, [group]: [v(text, quote)] }, `${quote}.`, {}).notes).toEqual([]);
  });
  it('the doctor\'s Telugu lines become English lines', () => {
    const said = 'Plant vegetarian diet paine undandi, junk food thinakandi. Two weeks tarvatha malli randi.';
    const r = groundConsult({ ...empty,
      eat: [v('Follow a plant-based vegetarian diet.', 'Plant vegetarian diet paine undandi')],
      avoid: [v('Do not eat junk food.', 'junk food thinakandi')],
      followUp: [v('Come back after 2 weeks.', 'Two weeks tarvatha malli randi')],
    }, said, {}).notes;
    expect(r.map((n) => [n.text, n.translated])).toEqual([['Follow a plant-based vegetarian diet.', true], ['Do not eat junk food.', true], ['Come back after 2 weeks.', true]]);
  });
  it('a line in words the list does not know is translated when the model says it was not English', () => {
    const r = groundConsult({ ...empty, followUp: [{ ...v('Come back after 2 weeks.', 'rendu vaaralaku tirigi ra'), said_in: 'other' }] }, 'rendu vaaralaku tirigi ra', {}).notes;
    expect(r.map((n) => n.text)).toEqual(['Come back after 2 weeks.']);
  });
  it('a translation may not bring a number the words do not have ("Mujhe headache" is not "for 3 days")', () => {
    const said = 'Mujhe teen din se fever hai. Mujhe headache.';
    const r = groundConsult({ ...empty, complaints: [v('Headache for 3 days.', 'Mujhe headache'), v('Fever for 3 days.', 'Mujhe teen din se fever hai')] }, said, {}).notes;
    expect(r.map((n) => n.text)).toEqual(['Fever for 3 days.']);
  });
  it('a duration said in the sentence just before may be carried, but not one from further away', () => {
    const said = 'Mujhe pichle teen din se achha feel nahi ho raha hai. Mujhe headache, fever aur halki cough ho rahi hai. Paanch saal pehle operation hua tha. Mujhe body pain hai.';
    const r = groundConsult({ ...empty, complaints: [
      v('Headache, fever and mild cough for 3 days.', 'Mujhe headache, fever aur halki cough ho rahi hai'),
      v('Body pain for 3 days.', 'Mujhe body pain hai'),
    ] }, said, {}).notes;
    expect(r.map((n) => n.text)).toEqual(['Headache, fever and mild cough for 3 days.']);
  });
  it('"unwell" keeps the "nahi" of "achha feel nahi"', () => {
    const said = 'Mujhe pichle teen din se achha feel nahi ho raha hai.';
    expect(groundConsult({ ...empty, complaints: [v('Feeling unwell for 3 days.', said.slice(0, -1))] }, said, {}).notes.map((n) => n.text)).toEqual(['Feeling unwell for 3 days.']);
  });
  it('English said in other words is a swap, not a translation: still dropped for clinical facts', () => {
    expect(groundConsult({ ...empty, history: [v('diabetes', 'I have sugar')] }, 'I have sugar', {}).notes).toEqual([]);
  });
  it('an instruction whose short wording lost a "no" said in front is kept in the exact words, with the "no"', () => {
    const notes = run({ eat: [v('coconut water, curd rice', 'Em ledu, coconut water, curd rice ilantivi teesukuntundandi')], avoid: [v('deep fried inka ekkuva masala vesina thinakandi', 'deep fried inka ekkuva masala vesina thinakandi')] });
    // A leading "Em ledu," is a filler ("well, nothing much"), not a "no": the English line is shown.
    expect(notes.map((n) => n.text)).toEqual(['coconut water, curd rice', 'deep fried inka ekkuva masala vesina thinakandi']);
  });
  it('the same lost "no" in a clinical fact still drops the line', () => {
    expect(groundConsult({ ...empty, allergies: [v('penicillin allergy', 'penicillin allergy')] }, 'no penicillin allergy', {}).notes).toEqual([]);
  });
  it('a meaning that drops a "no" is not shown', () => {
    const notes = groundConsult({ ...empty, avoid: [v('eat sweets', 'sweets thinakandi ledu')] }, 'sweets thinakandi ledu', { language: 'te' }).notes;
    expect(notes).toHaveLength(1);
    expect(notes[0].meaning).toBeUndefined();
  });
  it('clinical facts get no such allowance: a diagnosis in other words is still dropped', () => {
    expect(run({ problem: [v('gastritis', 'deep fried inka ekkuva masala vesina thinakandi')] })).toEqual([]);
  });
  it('a reworded line that was never said is still dropped', () => {
    expect(run({ advice: [v('walk daily', 'roju nadavandi')] })).toEqual([]);
  });
});

describe('adviceLines: what the patient gets after the medicines', () => {
  const notes = [
    { group: 'avoid' as const, text: 'avoid cold drinks', quote: 'x', patientText: 'ठंडे पेय न लें' },
    { group: 'advice' as const, text: 'drink lots of water', quote: 'x' },
    { group: 'problem' as const, text: 'viral fever', quote: 'x' },
  ];
  it('headings in the patient\'s language, the checked translation when there is one, never the record-only groups', () => {
    expect(adviceLines(notes, 'hi')).toEqual([T.hi.avoidHeader, '• ठंडे पेय न लें', T.hi.adviceHeader, '• Drink lots of water']);
    expect(adviceLines(notes, 'en')).toEqual(["Avoid:", '• Avoid cold drinks', "Doctor's advice:", '• Drink lots of water']);
    expect(adviceLines([], 'te')).toEqual([]);
  });
  it('foods to eat come first, under their own heading', () => {
    const withEat = [...notes, { group: 'eat' as const, text: 'have khichdi', quote: 'x', patientText: 'खिचड़ी लें' }];
    expect(adviceLines(withEat, 'hi').slice(0, 2)).toEqual([T.hi.eatHeader, '• खिचड़ी लें']);
  });
});

describe('POST /api/summarize with photos', () => {
  const app = createApp({ devRoutes: false });
  const ORIGIN = 'http://127.0.0.1:5173';
  let w: World;
  beforeEach(async () => { await resetDb(); w = await buildWorld({ shared: false }); consultHook.call = undefined; });
  afterEach(() => { consultHook.call = undefined; });
  const post = (b: object, cookie = w.cookies.ownerA) => request(app).post('/api/summarize').set('Origin', ORIGIN).set('Cookie', cookie).send(b);

  it('passes the photos and the patient language to the model, and works with a photo alone', async () => {
    const seen: unknown[] = [];
    consultHook.call = async (t, _s, extra) => (seen.push({ t, extra }), { ...empty, advice: [ph('steam twice daily', 'steam twice daily', { patientText: 'दिन में दो बार भाप लें' })] });
    const r = await post({ transcript: '', photos: [{ mime: 'image/png', data: PNG }], language: 'hi' }).expect(200);
    expect(r.body).toMatchObject({ ok: true, notes: [{ group: 'advice', source: 'photo', patientText: 'दिन में दो बार भाप लें' }] });
    expect(seen).toEqual([{ t: '', extra: { photos: [{ mime: 'image/png', data: PNG }], language: 'hi' } }]);
  });
  it('accepts a photo of several MB', async () => {
    consultHook.call = async () => empty;
    await post({ transcript: 'fever', photos: [{ mime: 'image/jpeg', data: 'A'.repeat(6_000_000) }] }).expect(200);
  });
  it.each([
    ['nothing to read', { transcript: '' }],
    ['a file type that is not a photo or PDF', { transcript: 'x', photos: [{ mime: 'text/html', data: PNG }] }],
    ['more than 4 photos', { transcript: 'x', photos: Array(5).fill({ mime: 'image/png', data: PNG }) }],
    ['data that is not base64', { transcript: 'x', photos: [{ mime: 'image/png', data: '<script>alert(1)</script>' }] }],
  ])('refuses %s', async (_n, b) => {
    consultHook.call = async () => empty;
    await post(b).expect(400);
  });
  it('the front desk may not send photos', async () => {
    await post({ transcript: '', photos: [{ mime: 'image/png', data: PNG }] }, w.cookies.deskA).expect(403);
  });
  it('saves accepted photo and advice notes with the visit', async () => {
    const text = 'Cetirizine 10 at night for 5 days';
    const notes = [{ group: 'avoid', text: 'no curd at night', quote: 'no curd at night', source: 'photo', patientText: 'రాత్రి పెరుగు వద్దు' }];
    await request(app).post('/api/visits').set('Origin', ORIGIN).set('Cookie', w.cookies.ownerA)
      .send({ patient: { name: WORLD.patientName, phone: WORLD.patientPhone, language: 'te' }, items: parseDictation(normalize(text)).items, transcript: text, notes }).expect(201);
    const health = (await request(app).get(`/api/patients/${w.cp.id}/detail`).set('Origin', ORIGIN).set('Cookie', w.cookies.ownerA).expect(200)).body.health;
    expect(health.visits[0].notes).toEqual(notes);
  });
});

describe('the plan on WhatsApp carries the accepted advice', () => {
  it('after the medicine lines, in the patient\'s language', async () => {
    await resetDb();
    const clinic = await seedClinic('9000000001', 'Dr. Sharma');
    const PHONE = '9876543210';
    const p = await seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, consent: 'pending', provisional: true, lang: 'hi' });
    const items = parseDictation(normalize('Paracetamol 650 1 tablet after breakfast for 5 days')).items;
    const notes = [
      { group: 'avoid' as const, text: 'avoid cold drinks', quote: 'avoid cold drinks', patientText: 'ठंडे पेय न लें' },
      { group: 'problem' as const, text: 'viral fever', quote: 'this is a viral fever' },
    ];
    await db.visit.create({ data: { clinicId: clinic.clinicId, clinicPatientId: p.id, doctorUserId: clinic.doctor.id, itemsEnc: encryptItems(items), notesEnc: notesToStore(notes) } });
    await tap(PHONE, `consent:${p.id}:yes`);
    const plan = (await outTo(PHONE)).filter((m) => m.class === 'plan').map((m) => m.text).join('\n');
    expect(plan).toContain('Paracetamol');
    expect(plan.indexOf(T.hi.avoidHeader)).toBeGreaterThan(plan.indexOf('Paracetamol'));
    expect(plan).toContain('• ठंडे पेय न लें');
    expect(plan).not.toContain('viral fever'); // the record-only groups never go to the patient
    // Then the prescription as a PDF, a real one, in the patient's language.
    const pdfMsg = (await outTo(PHONE)).find((m) => m.attachment === 'rx_pdf');
    expect(pdfMsg).toMatchObject({ class: 'plan', kind: 'document' });
    expect(pdfMsg!.text).toContain('Dr. Sharma');
    const { buildPrescriptionPdf } = await import('./prescriptionPdf');
    const buf = await buildPrescriptionPdf(p.id);
    expect(buf!.subarray(0, 4).toString()).toBe('%PDF');
    expect(buf!.length).toBeGreaterThan(5000);
  });
});
