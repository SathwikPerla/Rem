import { describe, expect, it } from 'vitest';
import { validateLlmOutput } from './llmValidate';

const item = (o: Record<string, unknown>) => ({
  type: 'medicine', heard: 'amlodipine', name: 'Amlodipine', dose: 5, unit: 'mg',
  times: [{ slot: 'night', time: '20:30', food: 'any', quantity: null }],
  durationValue: 30, durationUnit: 'day', freq: null, notes: null, ...o,
});
const run = (items: unknown[], transcript = 'amlodipine 5 at night for 30 days') =>
  validateLlmOutput({ items, uncertain: [], commands: [] }, transcript, transcript, []);

describe('LLM output validation (rule 1)', () => {
  it('accepts output backed by the transcript', () => {
    const r = run([item({})])!;
    expect(r.items[0]).toMatchObject({ name: 'Amlodipine', dose: 5 });
    expect(r.uncertain).toEqual([]);
  });
  it('drops an invented item', () => expect(run([item({}), item({ heard: 'warfarin', name: 'Warfarin' })])!.items).toHaveLength(1));
  it('rejects heard "."', () => expect(run([item({ heard: '.' })])!.items).toHaveLength(0));
  it('marks a dose not in the transcript as uncertain', () => {
    const r = run([item({ dose: 50 })])!;
    expect(r.uncertain.some((u) => u.field === 'dose')).toBe(true);
  });
  it('marks a duration not in the transcript as uncertain', () => {
    const r = run([item({ durationValue: 90 })])!;
    expect(r.uncertain.some((u) => u.field === 'duration')).toBe(true);
  });
  it('routine names come from what was heard, notes only if spoken', () => {
    const r = run([item({ type: 'routine', heard: 'walk', name: 'Take insulin', dose: null, notes: 'inject insulin', times: [], durationValue: null, durationUnit: null })], 'walk 30 minutes')!;
    expect(r.items[0].name).toBe('Walk');
    expect(r.items[0].notes).toBeUndefined();
  });
  it('malformed output returns null', () => expect(validateLlmOutput({ items: 'x' }, 'a', 'a', [])).toBeNull());
});
