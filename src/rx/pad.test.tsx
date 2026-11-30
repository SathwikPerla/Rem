// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { patchSession } from '../core';
import { addOwnNote, addSkipped, decideNote, editNote, editTranscript, fillMissing, handleDoctorText, organiseNotes } from '../engine';
import { io } from '../core';
import { vi } from 'vitest';
import { initialState, store } from '../state';
import type { SessionNote } from '../types';
import NotesPanel from './NotesPanel';

/** The prescription pad: fields filled from the conversation, typed lines, and the reminders that follow from them. */
const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));
const note = (o: Partial<SessionNote>): SessionNote => ({ id: Math.random().toString(36), group: 'advice', text: 'x', quote: 'x', source: 'voice', state: 'new', ...o });

describe('the prescription pad', () => {
  beforeEach(() => {
    store.replace({ ...initialState(), onboarded: true, patients: [{ id: 'p1', name: 'Ramesh Kumar', phone: '9876543210', language: 'te', sharing: { allowedDoctorIds: [] } }] });
    patchSession({ patientId: 'p1', phase: 'dictating' });
  });
  afterEach(cleanup);

  it('shows who prescribes, for whom, and each field', () => {
    render(<NotesPanel doctorName="Dr. Sharma" />);
    expect(screen.getByText('Dr. Sharma')).toBeTruthy();
    expect(screen.getByText('Ramesh Kumar')).toBeTruthy();
    for (const f of ['Issue', 'Medicines prescribed and when to take them', 'Reminders for the patient', 'Foods to eat', 'Things to avoid', 'What to do', 'Follow-up']) expect(screen.getByRole('region', { name: f })).toBeTruthy();
  });

  it("a typed line is the doctor's own, accepted as written", () => {
    addOwnNote('eat', ' khichdi and coconut water ');
    expect(store.get().session.notes).toEqual([expect.objectContaining({ group: 'eat', text: 'khichdi and coconut water', source: 'typed', state: 'accepted' })]);
  });

  it('an accepted follow-up becomes a follow-up card, so the patient is reminded; a proposal alone does nothing', async () => {
    const n = note({ group: 'followUp', text: 'review after 5 days', quote: 'Review after 5 days', source: 'photo' });
    patchSession({ notes: [n] });
    await settle();
    expect(store.get().session.items).toEqual([]);
    decideNote(n.id, 'accepted');
    await settle();
    expect(store.get().session.items).toEqual([expect.objectContaining({ type: 'followup', durationValue: 5, durationUnit: 'day' })]);
    // Accepting a second follow-up does not add another visit.
    addOwnNote('followUp', 'come back after 2 weeks');
    await settle();
    expect(store.get().session.items.filter((i) => i.type === 'followup')).toHaveLength(1);
  });

  it('advice with a routine and a time sets a routine reminder; advice without one stays a line', async () => {
    addOwnNote('advice', 'walk 30 minutes every morning');
    addOwnNote('advice', 'drink lots of water');
    await settle();
    const items = store.get().session.items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ type: 'routine', name: 'Walk', dose: 30, unit: 'minutes' });
    render(<NotesPanel doctorName="Dr. Sharma" />);
    expect(screen.getByRole('list', { name: 'Reminder times' }).textContent).toMatch(/Walk/);
  });

  it('editing a filled-in line makes it the doctor\u2019s own words, accepted, with the old translation dropped', () => {
    const n = note({ group: 'avoid', text: 'avoid cold drinks', quote: 'avoid cold drinks', patientText: 'ఠండా పానీయాలు వద్దు' });
    patchSession({ notes: [n] });
    editNote(n.id, 'avoid cold drinks and ice cream');
    expect(store.get().session.notes![0]).toMatchObject({ text: 'avoid cold drinks and ice cream', quote: 'avoid cold drinks', source: 'typed', state: 'accepted', patientText: undefined });
  });

  it('each line has small Edit and Remove buttons; one Accept all at the bottom accepts every proposal', () => {
    patchSession({ notes: [note({ group: 'eat', text: 'have khichdi', quote: 'have khichdi' }), note({ group: 'avoid', text: 'avoid oily food', quote: 'avoid oily food' }), note({ group: 'advice', text: 'walk daily', quote: 'walk daily' })] });
    render(<NotesPanel />);
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove: walk daily' }));
    fireEvent.click(screen.getByRole('button', { name: 'Accept all 2' }));
    expect(store.get().session.notes!.map((n) => n.state)).toEqual(['accepted', 'accepted', 'ignored']);
    expect(screen.getByRole('button', { name: 'Accepted' })).toBeTruthy();
  });

  it('editing a line from the form saves the doctor\u2019s words', () => {
    patchSession({ notes: [note({ group: 'eat', text: 'have khichdi', quote: 'have khichdi' })] });
    render(<NotesPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit: have khichdi' }));
    fireEvent.change(screen.getByLabelText('Edit: have khichdi'), { target: { value: 'have khichdi and curd rice' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(store.get().session.notes![0]).toMatchObject({ text: 'have khichdi and curd rice', state: 'accepted' });
  });

  it('with no patient, the pad is shown and starts with the patient', () => {
    patchSession({ patientId: undefined });
    render(<NotesPanel />);
    expect(screen.getByLabelText('Patient name')).toBeTruthy();
    // Every field works before the patient is named; a medicine typed now is held and becomes a card when the patient is set.
    expect((screen.getByLabelText('Add to Foods to eat') as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByLabelText('Add to Medicines') as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Start prescription' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: 'Sita Devi' } });
    fireEvent.change(screen.getByLabelText('Patient phone'), { target: { value: '98765 43211' } });
    fireEvent.change(screen.getByLabelText('Reminder language'), { target: { value: 'hi' } });
    expect((screen.getByRole('button', { name: 'Start prescription' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('the patient boxes fill from the conversation, and never over what the doctor typed', async () => {
    store.replace({ ...initialState(), onboarded: true });
    render(<NotesPanel />);
    fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: 'Dr typed' } });
    await act(async () => patchSession({ transcript: 'naa peru Lakshmi. number 98480 22338. reminders Telugu lo pampandi', heardLanguages: { te: 20 } }));
    expect((screen.getByLabelText('Patient name') as HTMLInputElement).value).toBe('Dr typed'); // the doctor's own words stay
    expect((screen.getByLabelText('Patient phone') as HTMLInputElement).value).toBe('9848022338');
    expect((screen.getByLabelText('Reminder language') as HTMLSelectElement).value).toBe('te');
    expect(screen.getByRole('status').textContent).toMatch(/Filled from the conversation: phone, language/);
    // An empty box fills, and a later, different number replaces only what was filled automatically.
    fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: '' } });
    await act(async () => patchSession({ transcript: 'naa peru Lakshmi. number 98480 22338. reminders Telugu lo pampandi. sorry, number 91234 56789 kaadu, 98480 22339' }));
    expect((screen.getByLabelText('Patient name') as HTMLInputElement).value).toBe('Lakshmi');
    expect((screen.getByLabelText('Patient phone') as HTMLInputElement).value).toBe('9848022338'); // now ambiguous: the earlier fill stays, nothing guessed
    expect((screen.getByRole('button', { name: 'Start prescription' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('fills from the conversation before the patient is named, and keeps it all when the patient is named', async () => {
    store.replace({ ...initialState(), onboarded: true });
    const said = 'coconut water curd rice teesukuntundandi. deep fried thinakandi. review after 5 days';
    patchSession({ transcript: said });
    io.organise = vi.fn(async () => ({ ok: true as const, medicineQuotes: [], notes: [
      { group: 'eat' as const, text: 'coconut water curd rice', quote: 'coconut water curd rice', source: 'voice' as const },
      { group: 'followUp' as const, text: 'review after 5 days', quote: 'review after 5 days', source: 'voice' as const },
    ] }));
    await organiseNotes();
    expect(store.get().session.notes).toHaveLength(2);
    decideNote(store.get().session.notes![1].id, 'accepted');
    await handleDoctorText('New patient Sita Devi, 9876543219, reminders in Telugu');
    await settle();
    const s = store.get().session;
    expect(s.patientId).toBeTruthy();
    expect(s.transcript).toBe(said);
    expect(s.notes!.map((n) => n.text)).toEqual(['coconut water curd rice', 'review after 5 days']);
    // The follow-up accepted before the patient was named is a card now, so a reminder is set.
    expect(s.items.map((i) => i.type)).toEqual(['followup']);
    io.organise = null;
  });

  it('a corrected transcript replaces what was heard and fills the form again', async () => {
    patchSession({ transcript: 'coconut water curd rice teesukuntundandi' });
    io.organise = vi.fn(async () => ({ ok: true as const, notes: [], medicineQuotes: [] }));
    editTranscript('  coconut water,  curd rice teesukondi ');
    expect(store.get().session.transcript).toBe('coconut water, curd rice teesukondi');
    expect(store.get().log.filter((l) => l.role === 'doctor').map((l) => l.text)).toEqual(['coconut water, curd rice teesukondi']);
    expect(io.organise).toHaveBeenCalledWith('coconut water, curd rice teesukondi', expect.anything(), expect.anything());
    io.organise = null;
  });

  it('typed or pasted consultation text is kept for the form even when it makes no card, also before the patient is named', async () => {
    await handleDoctorText('This is a viral fever. Avoid cold drinks and oily food. Drink lots of water.');
    expect(store.get().session.transcript).toContain('Avoid cold drinks and oily food');
    store.replace({ ...initialState(), onboarded: true });
    await handleDoctorText('Em ledu, coconut water, curd rice ilantivi teesukuntundandi. deep fried thinakandi.');
    expect(store.get().session.transcript).toContain('coconut water, curd rice');
    // A short command is not consultation text.
    store.replace({ ...initialState(), onboarded: true });
    await handleDoctorText('repeat');
    expect(store.get().session.transcript).toBe('');
  });

  it('a medicine typed before the patient is set is held, shown, and becomes a card when the patient is set', async () => {
    store.replace({ ...initialState(), onboarded: true });
    await handleDoctorText('Dolo 650 twice a day for 3 days');
    expect(store.get().session.pendingMeds).toEqual(['Dolo 650 twice a day for 3 days']);
    expect(store.get().session.items).toEqual([]);
    render(<NotesPanel />);
    expect(screen.getByRole('list', { name: 'Waiting for the patient' }).textContent).toContain('Dolo 650');
    await handleDoctorText('New patient Sita Devi, 9876543219, reminders in Hindi');
    const s = store.get().session;
    expect(s.items.map((i) => [i.name, i.dose])).toEqual([['Paracetamol', 650]]);
    expect(s.pendingMeds).toBeUndefined();
    expect(s.transcript.match(/Dolo 650/g)).toHaveLength(1); // not recorded twice
  });

  it('"Add" on a mentioned medicine before the patient is set holds it, and it becomes a card when the patient is set', async () => {
    store.replace({ ...initialState(), onboarded: true });
    patchSession({ skipped: [{ id: 'k1', name: 'Paracetamol', text: 'paracetamol 650 twice a day for 5 days' }] });
    await addSkipped('k1');
    expect(store.get().session.skipped).toEqual([]);
    expect(store.get().session.pendingMeds).toEqual(['paracetamol 650 twice a day for 5 days']);
    await handleDoctorText('New patient Sita Devi, 9876543219, reminders in Hindi');
    expect(store.get().session.items.map((i) => [i.name, i.dose])).toEqual([['Paracetamol', 650]]);
  });

  it.each([
    ['1-0-1 for 5 days', ['08:00', '20:30'], 5, []],
    ['after breakfast and dinner 5 days', ['08:00', '20:30'], 5, []],
    ['morning and night', ['08:00', '20:30'], undefined, ['missing:duration']],
    ['5 days', [], 5, ['missing:times']],
  ])('typing the missing value "%s" on a card fills everything it gives', async (typed, times, days, flags) => {
    await handleDoctorText('Paracetamol 500 mg');
    const id = store.get().session.items[0].id;
    expect(store.get().session.items[0].flags).toEqual(['missing:times', 'missing:duration']);
    await fillMissing(id, typed);
    const it0 = store.get().session.items[0];
    expect([it0.name, it0.dose, it0.schedule.map((e) => e.time), it0.durationValue, it0.flags]).toEqual(['Paracetamol', 500, times, days, flags]);
  });

  it('foods to avoid never become a card', async () => {
    addOwnNote('avoid', 'avoid oily food every night');
    await settle();
    expect(store.get().session.items).toEqual([]);
  });
});
