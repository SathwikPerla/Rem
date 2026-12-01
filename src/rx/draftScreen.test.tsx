// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptySession, initialState, store } from '../state';
import { readDraft } from './draft';
import { LiveRx } from './LiveRx';

describe('leaving the prescription screen and coming back', () => {
  beforeEach(() => {
    sessionStorage.clear();
    store.replace(initialState());
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('keeps the unsent draft', async () => {
    const first = render(<LiveRx doctorId="doc-a" />);
    await screen.findByText('New prescription');
    await act(async () => store.set({ session: { ...emptySession(), transcript: 'fever for two days' } }));
    first.unmount();
    expect(readDraft('doc-a')?.session.transcript).toBe('fever for two days');
    render(<LiveRx doctorId="doc-a" />);
    await screen.findByText('New prescription');
    expect(store.get().session.transcript).toBe('fever for two days');
  });
});
