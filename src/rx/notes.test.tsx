// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { io, patchSession } from '../core';
import { initialState, setUi, store } from '../state';
import NotesPanel from './NotesPanel';
import type { ConsultNote } from '../types';
import { decideNote, organiseNotes } from '../engine';

describe('when notes are sent on their own', () => {
  const send = vi.fn(async () => ({ ok: true as const, notes: [], medicineQuotes: [] }));
  const long = 'i have had fever since three days and a cough since yesterday night';
  beforeEach(() => {
    vi.useFakeTimers();
    send.mockClear();
    store.replace({ ...initialState(), onboarded: true });
    patchSession({ patientId: 'p1', phase: 'dictating' });
    io.organise = send;
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); io.organise = null; });
  const wait = () => act(() => vi.advanceTimersByTimeAsync(3000));

  it('never for typed lines', async () => {
    render(<NotesPanel />);
    for (const t of [long, `${long} and more`, `${long} and even more`]) {
      act(() => patchSession({ transcript: t }));
      await wait();
    }
    expect(send).not.toHaveBeenCalled();
  });
  it('once, after the mic stops', async () => {
    render(<NotesPanel />);
    act(() => setUi({ listening: true }));
    act(() => patchSession({ transcript: long }));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(send).not.toHaveBeenCalled();
    act(() => setUi({ listening: false }));
    await wait();
    act(() => patchSession({ transcript: `${long} typed afterwards` }));
    await wait();
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('not while the conversation is still going: only when it ends', async () => {
    render(<NotesPanel />);
    act(() => setUi({ listening: true }));
    act(() => patchSession({ transcript: long }));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(send).not.toHaveBeenCalled();
    act(() => setUi({ listening: false }));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('waits for the last clip to be transcribed before filling', async () => {
    render(<NotesPanel />);
    act(() => setUi({ listening: true }));
    act(() => patchSession({ transcript: long }));
    act(() => setUi({ listening: false, transcribing: true }));
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(send).not.toHaveBeenCalled();
    act(() => { patchSession({ transcript: `${long} avoid oily food` }); setUi({ transcribing: false }); });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(send).toHaveBeenCalledTimes(1);
    expect((send.mock.calls[0] as unknown as [string])[0]).toContain('avoid oily food');
  });
  it('talking again after the form was filled updates it: the full conversation is read again, new lines are marked, accepted ones kept', async () => {
    const said: string[] = [];
    let reply: ConsultNote[] = [{ group: 'avoid', text: 'avoid oily food', quote: 'avoid oily food', source: 'voice' }];
    io.organise = vi.fn(async (t: string) => (said.push(t), { ok: true as const, notes: reply, medicineQuotes: [] }));
    render(<NotesPanel />);
    act(() => setUi({ listening: true }));
    act(() => patchSession({ transcript: `${long} avoid oily food` }));
    act(() => setUi({ listening: false }));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    const first = store.get().session.notes![0];
    expect(first.fresh).toBeUndefined();
    act(() => decideNote(first.id, 'accepted'));
    // The doctor turns the mic on again and adds advice.
    reply = [...reply, { group: 'advice' as const, text: 'walk daily', quote: 'walk daily', source: 'voice' as const }];
    act(() => setUi({ listening: true }));
    act(() => patchSession({ transcript: `${long} avoid oily food. walk daily` }));
    act(() => setUi({ listening: false }));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(said).toHaveLength(2);
    expect(said[1]).toContain('walk daily');
    const notes = store.get().session.notes!;
    expect(notes.map((n) => [n.text, n.state, !!n.fresh])).toEqual([['avoid oily food', 'accepted', false], ['walk daily', 'new', true]]);
    expect(document.body.textContent).toMatch(/Updated from what you just said: 1 new line/);
  });
  it('a proposal that comes back on a refill keeps its place (same id), so a line being read or edited is not replaced', async () => {
    const note = { group: 'avoid' as const, text: 'avoid oily food', quote: 'avoid oily food', source: 'voice' as const };
    io.organise = vi.fn(async () => ({ ok: true as const, notes: [note], medicineQuotes: [] }));
    patchSession({ transcript: `${long} avoid oily food` });
    await organiseNotes(true);
    const id = store.get().session.notes![0].id;
    patchSession({ transcript: `${long} avoid oily food and sweets` });
    await organiseNotes();
    expect(store.get().session.notes!.map((n) => n.id)).toEqual([id]);
  });
});
