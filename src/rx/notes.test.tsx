// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { io, patchSession } from '../core';
import { initialState, setUi, store } from '../state';
import NotesPanel from './NotesPanel';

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
    await wait();
    expect(send).not.toHaveBeenCalled();
    act(() => setUi({ listening: false }));
    await wait();
    act(() => patchSession({ transcript: `${long} typed afterwards` }));
    await wait();
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('while the mic stays on, after each transcription once the talk pauses', async () => {
    render(<NotesPanel />);
    act(() => setUi({ listening: true }));
    act(() => patchSession({ transcript: long }));
    await act(() => vi.advanceTimersByTimeAsync(7000));
    expect(send).toHaveBeenCalledTimes(1);
  });
});
