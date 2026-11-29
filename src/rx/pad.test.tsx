// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { patchSession } from '../core';
import { addOwnNote, decideNote, editNote, editTranscript, handleDoctorText, organiseNotes } from '../engine';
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
    for (const f of ['Issue', 'Medicines prescribed and when to take them', 'Reminders for the patient', 'Foods to eat', 'Foods to avoid', 'What to do', 'Follow-up']) expect(screen.getByRole('region', { name: f })).toBeTruthy();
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

  it('every line has Edit; a proposal also has Accept and Ignore', () => {
    patchSession({ notes: [note({ group: 'eat', text: 'have khichdi', quote: 'have khichdi' })] });
    render(<NotesPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Edit: have khichdi'), { target: { value: 'have khichdi and curd rice' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(store.get().session.notes![0]).toMatchObject({ text: 'have khichdi and curd rice', state: 'accepted' });
  });

  it('with no patient, the pad is shown and starts with the patient', () => {
    patchSession({ patientId: undefined });
    render(<NotesPanel />);
    expect(screen.getByLabelText('Patient name')).toBeTruthy();
    // The fields work before the patient is named; medicines wait for the patient (their cards carry the reminders).
    expect((screen.getByLabelText('Add to Foods to eat') as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByLabelText('Add to Medicines') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Start prescription' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: 'Sita Devi' } });
    fireEvent.change(screen.getByLabelText('Patient phone'), { target: { value: '98765 43211' } });
    fireEvent.change(screen.getByLabelText('Reminder language'), { target: { value: 'hi' } });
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

  it('foods to avoid never become a card', async () => {
    addOwnNote('avoid', 'avoid oily food every night');
    await settle();
    expect(store.get().session.items).toEqual([]);
  });
});
