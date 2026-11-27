/**
 * Dictation regression suite (from the adversarial review). Each test encodes the CORRECT behaviour per SPEC rules
 * 1 (record only what was said) and 3 (never guess: ask or mark yellow/red).
 * "safe(item, ok)" = the item is either correct, or not green (so the doctor is asked).
 * Categories: [WRONG-GREEN] silent wrong value, [LOST] item/field lost, [INVENTED], [ASK] unnecessary question.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { handleDoctorText as say } from '../engine';
import { initialState, startOfToday, store } from '../state';
import { itemStatus } from '../lib/item';
import type { Item } from '../types';

beforeEach(() => { store.replace({ ...initialState(), clockMs: startOfToday(7) }); });

async function run(...lines: string[]): Promise<Item[]> {
  await say('New patient Ramesh Kumar, 9876543210, reminders in Telugu.');
  for (const l of lines) await say(l);
  return store.get().session.items;
}
const qtys = (it: Item) => it.schedule.map((s) => s.qty);
/** Correct, or at least flagged (not green). */
function safe(it: Item | undefined, ok: (i: Item) => boolean) {
  expect(it).toBeDefined();
  if (itemStatus(it!) === 'green') expect(ok(it!), JSON.stringify({ name: it!.name, dose: it!.dose, unit: it!.unit, times: it!.times, qty: qtys(it!), food: it!.food, dur: [it!.durationValue, it!.durationUnit] })).toBe(true);
}
const green = (it?: Item) => expect(it && itemStatus(it)).toBe('green');

describe('[WRONG-GREEN] spoken clock times', () => {
  it("9 o'clock at night -> 21:00, no qty 9", async () => { const [a] = await run("amlodipine 5 at 9 o'clock at night for 30 days"); safe(a, (i) => i.times.join() === '21:00' && !qtys(i).includes(9)); });
  it('nine thirty pm -> 21:30', async () => { const [a] = await run('amlodipine 5 at nine thirty pm for 30 days'); safe(a, (i) => i.times.join() === '21:30'); });
  it('9.30 pm -> 21:30', async () => { const [a] = await run('amlodipine 5 at 9.30 pm for 30 days'); safe(a, (i) => i.times.join() === '21:30'); });
  it('at 8 at night -> 20:00, no qty 8', async () => { const [a] = await run('amlodipine 5 at 8 at night 30 days'); safe(a, (i) => i.times.join() === '20:00' && !qtys(i).includes(8)); });
  it('ten thirty at night -> 22:30', async () => { const [a] = await run('amlodipine 5 at ten thirty at night 30 days'); safe(a, (i) => i.times.join() === '22:30' && !qtys(i).includes(40)); });
  it('answer "9 o\'clock at night" to time question', async () => { const [a] = await run('amlodipine 5 for 30 days', 'done', "9 o'clock at night"); safe(a, (i) => i.times.join() === '21:00' && !qtys(i).includes(9)); });
  it('make it nine thirty pm', async () => { const [a] = await run('metformin 500 after dinner 3 months', 'make it nine thirty pm'); safe(a, (i) => i.times.join() === '21:30'); });
  it('12 noon', async () => { const it = await run('metformin 500 at 12 noon 3 months'); expect(it).toHaveLength(1); safe(it[0], (i) => i.times.join() === '12:00'); });
});

describe('[WRONG-GREEN] stray numbers become tablet quantity', () => {
  it('ecosprin av 75 -> answer 75 must not be "75 tablets"', async () => { const [a] = await run('ecosprin av 75 at night 3 months', 'done', '75'); safe(a, (i) => !qtys(i).includes(75)); });
  it('telma am 40 -> not 40 tablets', async () => { const [a] = await run('telma am 40 morning 1 month', 'done', '40'); safe(a, (i) => !qtys(i).includes(40)); });
  it('filler between name and dose "metformin hmm 500"', async () => { const [a] = await run('metformin hmm 500 after breakfast 3 months', 'done', '500'); safe(a, (i) => !qtys(i).includes(500)); });
  it('repeated number "500 mg 500"', async () => { const [a] = await run('metformin 500 mg 500 after breakfast 3 months'); safe(a, (i) => !qtys(i).includes(500)); });
  it('split dose "500 morning and 1000 at night"', async () => { const [a] = await run('metformin 500 morning and 1000 at night 3 months'); safe(a, (i) => !qtys(i).includes(1000)); });
  it('"make it 10 mg" during dictation', async () => { const [a] = await run('amlodipine 5 at night 30 days', 'make it 10 mg'); safe(a, (i) => i.dose === 10 && !qtys(i).includes(5)); });
  it('1/2 tablet -> 0.5 not 2', async () => { const [a] = await run('amlodipine 5 1/2 tablet at night 30 days'); safe(a, (i) => i.quantity === 0.5); });
  it('one and half tablet -> 1.5', async () => { const [a] = await run('metformin 500 one and half tablet after dinner for 1 month'); safe(a, (i) => i.quantity === 1.5); });
  it('aadhi goli -> 0.5', async () => { const [a] = await run('metformin 1000 aadhi goli raat 3 mahine'); safe(a, (i) => i.quantity === 0.5); });
});

describe('[WRONG-GREEN] frequency other than daily is dropped', () => {
  // Decision 11: alternate days is now supported, so the card may be green, but only as "every other day", never as a daily plan.
  it('alternate days', async () => { const [a] = await run('prednisolone 10 alternate days morning after food for 2 weeks'); safe(a, (i) => i.repeat?.kind === 'alternate' && i.times.join() === '08:00'); });
  it('once a week -> answer morning must not be daily', async () => { const [a] = await run('vitamin d3 60000 once a week for 8 weeks', 'done', 'morning'); expect(itemStatus(a)).not.toBe('green'); });
  it('twice a week is not twice a day', async () => { const [a] = await run('methylcobalamin 1500 mcg twice a week 1 month', 'done', 'yes'); safe(a, (i) => i.times.length !== 2 || i.freq !== 2); expect(itemStatus(a)).not.toBe('green'); });
  it('once in 15 days for 3 months: duration is 3 months', async () => { const [a] = await run('vitamin d3 60000 once in 15 days 3 months', 'done', 'morning'); safe(a, (i) => i.durationValue === 3 && i.durationUnit === 'month'); expect(itemStatus(a)).not.toBe('green'); });
  it('SOS -> answer at night must not become daily', async () => { const [a] = await run('dolo 650 sos for 3 days', 'done', 'at night'); expect(itemStatus(a)).not.toBe('green'); });
  it('as needed', async () => { const [a] = await run('paracetamol 500 as needed for pain for 3 days', 'done', 'at night'); expect(itemStatus(a)).not.toBe('green'); });
});

describe('[WRONG-GREEN] invented extra doses / wrong default times', () => {
  it('at night before sleep = one dose', async () => { const [a] = await run('atorvastatin 10 at night before sleep 3 months'); safe(a, (i) => i.times.length === 1); });
  it('raat ko sone se pehle = one dose', async () => { const [a] = await run('atorvastatin 10 raat ko sone se pehle 3 mahine'); safe(a, (i) => i.times.length === 1); });
  it('morning before breakfast = one dose 07:30', async () => { const [a] = await run('pantoprazole 40 morning before breakfast 14 days'); safe(a, (i) => i.times.join() === '07:30'); });
  it('at night before dinner = one dose 20:00', async () => { const [a] = await run('glimepiride 2 at night before dinner 1 month'); safe(a, (i) => i.times.join() === '20:00'); });
  it('before breakfast and dinner -> 07:30 + 20:00', async () => { const [a] = await run('metformin 500 before breakfast and dinner 3 months'); safe(a, (i) => i.times.join() === '07:30,20:00'); });
  it('after breakfast and dinner -> both after', async () => { const [a] = await run('metformin 500 after breakfast and dinner 3 months'); safe(a, (i) => i.schedule.every((s) => s.food === 'after')); });
  it('"after food" said before the name is kept', async () => { const [a] = await run('after food metformin 500 morning and night 3 months'); safe(a, (i) => i.food === 'after'); });
  it('insulin 10 units morning, 8 units night: night dose not 10', async () => { const [a] = await run('insulin glargine 10 units before breakfast and 8 units before dinner 3 months'); expect(itemStatus(a)).not.toBe('green'); });
});

describe('[WRONG-GREEN] units, combos and number words', () => {
  it('thyronorm 25 (no unit) must not be 25 mg', async () => { const [a] = await run('thyronorm 25 morning empty stomach 3 months'); safe(a, (i) => i.unit === 'mcg'); });
  it('methylcobalamin 1500 (no unit) must not be mg', async () => { const [a] = await run('methylcobalamin 1500 after food morning 1 month'); safe(a, (i) => i.unit === 'mcg'); });
  it('montair lc is not plain montelukast', async () => { const [a] = await run('montair lc 10 at night for 10 days'); safe(a, (i) => i.name !== 'Montelukast'); });
  it('telma h is not plain telmisartan', async () => { const [a] = await run('telma h 40 morning 1 month', 'done', '40'); safe(a, (i) => i.name !== 'Telmisartan'); });
  it('dolo six fifty -> 650', async () => { const [a] = await run('dolo six fifty after food tds 3 days', 'done', 'yes'); safe(a, (i) => i.dose === 650); });
  it('zero point five mg -> 0.5, one item', async () => { const it = await run('glimepiride zero point five mg before breakfast for 1 month'); expect(it).toHaveLength(1); safe(it[0], (i) => i.dose === 0.5); });
  it('two point five -> 2.5, one item', async () => { const it = await run('amlodipine two point five at night 30 days'); expect(it).toHaveLength(1); safe(it[0], (i) => i.dose === 2.5); });
});

describe('[WRONG-GREEN] corrections silently ignored', () => {
  it('"no make it 10" changes or answers', async () => { const [a] = await run('amlodipine 5 at night 30 days'); const n = store.get().log.length; await say('no make it 10'); const replied = store.get().log.slice(n).some((l) => l.role === 'app'); expect(a && (store.get().session.items[0].dose === 10 || replied)).toBe(true); });
  it('"make it 2 months"', async () => { const [a] = await run('amlodipine 5 at night 30 days', 'make it 2 months'); expect(a.durationValue).toBe(2); });
  it('"metformin 500 sorry 1000" -> no item "Sorry"', async () => { const it = await run('metformin 500 sorry 1000 after breakfast 3 months'); expect(it.map((i) => i.name)).not.toContain('Sorry'); });
  it('"no no metformin 1000 not 500" -> single metformin', async () => { const it = await run('metformin 500 after breakfast 3 months', 'no no metformin 1000 not 500'); expect(it.filter((i) => i.name === 'Metformin')).toHaveLength(1); });
  it('change duration of amlodipine to 2 months', async () => { const [a] = await run('amlodipine 5 at night 30 days', 'change duration of amlodipine to 2 months'); expect(a.durationValue).toBe(2); });
  it('remove the second one', async () => { const it = await run('metformin 500 after breakfast 3 months', 'amlodipine 5 at night 30 days', 'remove the second one'); expect(it.map((i) => i.name)).toEqual(['Metformin']); });
  it('remove the last one', async () => { const it = await run('metformin 500 after breakfast 3 months', 'amlodipine 5 at night 30 days', 'remove the last one'); expect(it.map((i) => i.name)).toEqual(['Metformin']); });
  it('change metformin to twice daily', async () => { const [a] = await run('metformin 500 after breakfast 3 months', 'change metformin to twice daily'); expect(a.times.length === 2 || itemStatus(a) !== 'green').toBe(true); });
});

describe('[INVENTED] items from non-prescription speech', () => {
  it('"stop metformin" does not add metformin', async () => { const it = await run('stop metformin', 'amlodipine 5 at night 30 days'); expect(it.map((i) => i.name)).toEqual(['Amlodipine']); });
  it('"till next visit" is a duration, not a new follow-up', async () => { const it = await run('amlodipine 5 at night till next visit'); expect(it).toHaveLength(1); });
  it('patient chit-chat with number', async () => { const it = await run('metformin 500 after breakfast 3 months', 'patient says 2 days fever'); expect(it).toHaveLength(1); });
  it('phone number while dictating', async () => { const it = await run('metformin 500 after breakfast 3 months', 'patient phone 9876543211'); expect(it).toHaveLength(1); });
  // Known limit: a name split across speech chunks is not joined. It must never come out green.
  it('chunk split inside a name "tab amlo | dipine" is never green', async () => { const items = await run('tab amlo', 'dipine 5 at night 30 days'); expect(items.some((i) => itemStatus(i) !== 'green')).toBe(true); });
});

describe('[LOST] items or fields dropped', () => {
  it('Hindi follow-up "do hafte baad aana"', async () => { const it = await run('do hafte baad aana'); expect(it).toHaveLength(1); });
  it('pan d (no number) is not dropped', async () => { const it = await run('pan d before breakfast 14 days'); expect(it).toHaveLength(1); });
  it('"roz subah paidal chalna 30 minutes" keeps morning', async () => { const [w] = await run('roz subah paidal chalna 30 minutes'); safe(w, (i) => i.times.join() === '08:00'); });
  it('"both for 1 month" applies to both', async () => { const it = await run('telma 40 morning and amlodipine 5 night both for 1 month'); green(it[0]); });
});

describe('[ASK] supported Indian patterns that should not need a question', () => {
  const cases: [string, string, string[]][] = [
    ['1-0-1', 'metformin 500 1-0-1 after food for 3 months', ['08:00', '20:30']],
    ['1 0 1 spaced', 'metformin 500 1 0 1 after food 3 months', ['08:00', '20:30']],
    ['1-1-1', 'paracetamol 650 1-1-1 after food for 5 days', ['08:00', '13:30', '20:30']],
    ['0-0-1', 'atorvastatin 10 0-0-1 for 3 months', ['20:30']],
    ['1-0-0', 'amlodipine 5 1-0-0 for 1 month', ['08:00']],
  ];
  for (const [n, t, times] of cases) it(n, async () => { const [a] = await run(t); expect(a.times).toEqual(times); });
  it('for a week', async () => { const [a] = await run('cetirizine 10 at night for a week'); green(a); });
  it('kannada "30 dina"', async () => { const [a] = await run('amlodipine 5 ratri oota nantara 30 dina'); green(a); });
  it('nashte se pehle', async () => { const [a] = await run('pantoprazole 40 nashte se pehle 14 din'); expect(a.times).toEqual(['07:30']); });
  // Known limit: Hindi number words without a unit are not read as a dose; Rem asks instead.
  it('amlodipine paanch asks for the dose', async () => { const [a] = await run('amlodipine paanch at night 30 days'); safe(a, (i) => i.dose === 5); });
  it('qid -> yes accepted', async () => { const [a] = await run('paracetamol 500 qid 3 days', 'done', 'yes'); expect(a.times.length).toBe(4); });
  // "Every 8 hours" needs clock times the doctor did not give: blocked, not guessed.
  it('every 8 hours is blocked, not guessed', async () => { const [a] = await run('paracetamol 650 every 8 hours 3 days'); expect(itemStatus(a)).toBe('red'); });
  it('ondem (common brand)', async () => { const [a] = await run('ondem 4 at night 3 days'); expect(a.name).toBe('Ondansetron'); });
  it('answer "a week" to duration question', async () => { const [a] = await run('amlodipine 5 at night', 'done', 'a week'); green(a); });
  it('answer "half tablet" to dose question is not a dose (should ask again: OK)', async () => { const [a] = await run('amlodipine at night 30 days', 'done', 'half tablet'); expect(itemStatus(a)).not.toBe('green'); });
});

describe('[PASS] things that work (regression guard)', () => {
  const ok: [string, Partial<Item>][] = [
    ['pan 40 before breakfast for 1 month', { name: 'Pantoprazole', dose: 40, times: ['07:30'] }],
    ['thyronorm 50 mcg empty stomach in the morning for 3 months', { name: 'Levothyroxine', unit: 'mcg', times: ['07:30'] }],
    ['amlodipine 5 half tablet at night for 30 days', { quantity: 0.5, times: ['20:30'] }],
    ['insulin glargine 10 units at bedtime for 3 months', { dose: 10, unit: 'units', times: ['22:00'] }],
    ['lantus 12 units at night for 1 month', { name: 'Insulin glargine', dose: 12 }],
    ['atorvastatin 20 hs for 3 months', { times: ['22:00'] }],
    ['amlodipine 5 at 9:30 pm for 30 days', { times: ['21:30'] }],
    ['glimepiride 0.5 mg before breakfast for 1 month', { dose: 0.5 }],
    ['metformin five hundred mg after breakfast and after dinner for three months', { dose: 500, times: ['08:00', '20:30'], durationValue: 3 }],
    ['metformin 500 subah khaane ke baad aur raat khaane ke baad teen mahine', { times: ['08:00', '20:30'], food: 'after', durationValue: 3 }],
    ['metformin 500 ఉదయం భోజనం తర్వాత 3 నెలలు', { times: ['08:00'], food: 'after' }],
    ['amlodipine 5 இரவு சாப்பிட்ட பிறகு 30 நாட்கள்', { times: ['20:30'], durationValue: 30 }],
    ['amlodipine 5 ರಾತ್ರಿ ಊಟದ ನಂತರ 30 ದಿನ', { times: ['20:30'], durationValue: 30 }],
    ['azithromycin 500 od x 5 days', { durationValue: 5 }],
    ['cap omez 20 before breakfast 14 days', { name: 'Omeprazole' }],
    ['glimepiride 2 before lunch 1 month', { times: ['13:00'] }],
  ];
  for (const [t, exp] of ok) it(t, async () => { const [a] = await run(t); expect(a).toMatchObject(exp); });
  it('metaformin asks Metformin or Metoprolol', async () => { const [a] = await run('metaformin 500 after breakfast 3 months'); expect(a.candidates).toEqual(['Metformin', 'Metoprolol']); });
  it('chunks: two meds split awkwardly', async () => { const it = await run('metformin 500 after breakfast and', 'after dinner 3 months telma', '40 morning 1 month'); expect(it.map(itemStatus)).toEqual(['green', 'green']); expect(it[0].times).toEqual(['08:00', '20:30']); });
  it('filler/chit-chat ignored', async () => { const it = await run('okay so', 'hmm', 'how are you feeling today any pain', 'sugar was 180 last time', 'bp is 140 by 90', 'metformin 500 after breakfast 3 months'); expect(it).toHaveLength(1); green(it[0]); });
  it('BD -> yes', async () => { const [a] = await run('glycomet 500 bd after food for 3 months', 'done', 'yes'); expect(a.times).toEqual(['08:00', '20:30']); });
  it('change metformin to 1000 after readback', async () => { const [a] = await run('metformin 500 after breakfast 3 months', 'done', 'change metformin to 1000'); expect(a.dose).toBe(1000); });
  it('make it 9 pm', async () => { const [a] = await run('amlodipine 5 at night 30 days', 'make it 9 pm'); expect(a.times).toEqual(['21:00']); });
});
