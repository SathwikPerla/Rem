import { describe, expect, it } from 'vitest';
import { matchMedicine } from './fuzzy';
import { itemStatus, readbackText } from './item';
import { normalize } from './normalize';
import { parseDictation } from './parser';

const parse = (t: string) => parseDictation(normalize(t));

describe('rule-based parser', () => {
  it('parses the Ramesh dictation', () => {
    const { items } = parse(
      'Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months. Amlodipine 5, once at night, 30 days. Walk 30 minutes every evening.',
    );
    expect(items).toHaveLength(3);
    const [met, aml, walk] = items;
    expect(met).toMatchObject({ name: 'Metformin', dose: 500, unit: 'mg', times: ['08:00', '20:30'], food: 'after', quantity: 1, durationValue: 3, durationUnit: 'month' });
    expect(aml).toMatchObject({ name: 'Amlodipine', dose: 5, unit: 'mg', times: ['20:30'], durationValue: 30, durationUnit: 'day' });
    expect(walk).toMatchObject({ type: 'routine', name: 'Walk', dose: 30, unit: 'minutes', times: ['18:00'] });
    expect(items.map(itemStatus)).toEqual(['green', 'green', 'green']);
    expect(readbackText(items)).toBe(
      'I heard 2 medicines and 1 routine. Metformin 500, five hundred milligram, after breakfast and after dinner, 3 months. Amlodipine 5, five milligram, at night, 30 days. Walk 30 minutes every evening. Say confirm, or tell me what to change.',
    );
  });

  it('works without punctuation (how Chrome usually returns speech)', () => {
    const { items } = parse('metformin 500 milligram 1 tablet after breakfast and 1 after dinner for 3 months amlodipine 5 once at night 30 days walk 30 minutes every evening');
    expect(items.map((i) => i.name)).toEqual(['Metformin', 'Amlodipine', 'Walk']);
    expect(items[0].times).toEqual(['08:00', '20:30']);
    expect(items[1].times).toEqual(['20:30']);
  });

  it('parses Hinglish', () => {
    const { items } = parse('Metformin 500, subah khaane ke baad aur raat khaane ke baad, teen mahine');
    expect(items[0]).toMatchObject({ dose: 500, times: ['08:00', '20:30'], food: 'after', durationValue: 3, durationUnit: 'month' });
  });

  it('parses a follow-up', () => {
    const { items } = parse('Come back in 2 weeks with a sugar report');
    expect(items[0]).toMatchObject({ type: 'followup', durationValue: 2, durationUnit: 'week', notes: 'sugar report' });
  });

  it('maps brands to generics', () => {
    const { items } = parse('Pan 40 before breakfast for 14 days. Dolo 650 twice a day for 3 days');
    expect(items[0]).toMatchObject({ name: 'Pantoprazole', brand: 'Pan', dose: 40, times: ['07:30'] });
    expect(items[1]).toMatchObject({ name: 'Paracetamol', dose: 650, freq: 2 });
    expect(items[1].flags).toContain('missing:times');
    expect(items[1].proposal?.map((p) => p.slot)).toEqual(['morning', 'night']);
  });

  it('flags missing duration and contradictions', () => {
    const a = parse('Amlodipine 5 once at night')[ 'items'][0];
    expect(a.flags).toEqual(['missing:duration']);
    const b = parse('Telmisartan 40 twice a day after breakfast for 30 days').items[0];
    expect(b.flags).toContain('freq_mismatch');
  });

  it('marks unknown medicines red', () => {
    const { items } = parse('Zyxolin 20 mg once at night for 10 days');
    expect(items[0].nameState).toBe('unknown');
    expect(itemStatus(items[0])).toBe('red');
  });

  it('asks on sound-alike and risky pairs', () => {
    expect(matchMedicine('metaprolol')).toEqual({ kind: 'options', options: ['Metoprolol', 'Metformin'] });
    expect(matchMedicine('cetrizine')).toMatchObject({ kind: 'options', options: ['Cetirizine', 'Levocetirizine'] });
    expect(matchMedicine('metformin')).toEqual({ kind: 'exact', generic: 'Metformin' });
    expect(matchMedicine('insulin')).toEqual({ kind: 'options', options: ['Insulin glargine'] });
    expect(matchMedicine('amlodipin').kind).toBe('exact');
  });
});

describe('simulate: Hinglish script', () => {
  it('parses the scripted Hinglish dictation', () => {
    const { items } = parse('Metformin 500, ek goli subah khaane ke baad aur ek goli raat khaane ke baad, teen mahine. Amlodipine 5 raat ko, 30 din. Paidal chalna 30 minutes roz shaam.');
    expect(items.map((i) => [i.name, i.times])).toEqual([['Metformin', ['08:00', '20:30']], ['Amlodipine', ['20:30']], ['Walk', ['18:00']]]);
    expect(items[0]).toMatchObject({ quantity: 1, food: 'after', durationValue: 3 });
    expect(items[1]).toMatchObject({ dose: 5, durationValue: 30, durationUnit: 'day' });
  });
});

describe('Sarvam translit output (romanized Indian speech, as returned 2026-11-29)', () => {
  const card = (t: string) => parseDictation(normalize(t)).items[0];
  it('Telugu in Latin letters', () => {
    expect(card('Paracetamol 650 rojuku moodu saarlu bhojanam tharvatha aidu rojulu')).toMatchObject({ name: 'Paracetamol', dose: 650, freq: 3, durationDays: 5 });
    expect(card('Metformin 500 rojuku rendu saarlu bhojanam mundu')).toMatchObject({ name: 'Metformin', freq: 2 });
  });
  it('Hinglish; a dose said in Hindi words is left for the doctor, never guessed (rule 3)', () => {
    const c = card('Metformin paanch sau din mein do baar khane ke baad tees din');
    expect(c).toMatchObject({ name: 'Metformin', freq: 2, durationDays: 30 });
    expect(c.dose).toBeUndefined();
  });
});
