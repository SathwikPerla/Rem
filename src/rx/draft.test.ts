// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { emptySession, initialState, store } from '../state';
import { clearDrafts, readDraft, saveDraft } from './draft';

describe('the unsent prescription across a refresh', () => {
  beforeEach(() => {
    sessionStorage.clear();
    store.replace({ ...initialState(), demoMode: false, patients: [] });
  });
  const fill = (patch: object) => store.set({ session: { ...emptySession(), patientId: 'p1', phase: 'dictating', transcript: 'fever', ...patch } });

  it('is saved for that doctor only', () => {
    fill({});
    saveDraft('doc-a', 's1');
    expect(readDraft('doc-a')).toMatchObject({ serverId: 's1', session: { transcript: 'fever' } });
    expect(readDraft('doc-b')).toBeNull();
  });

  it('comes back before the read-back, and without photos', () => {
    fill({ phase: 'readback', readbackDone: true, photos: [{ id: 'x', name: 'a.jpg', mime: 'image/jpeg', data: 'abc' }] });
    saveDraft('doc-a', null);
    const { session } = readDraft('doc-a')!;
    expect(session.phase).toBe('dictating');
    expect(session.readbackDone).toBe(false);
    expect(session.photos).toBeUndefined();
  });

  it.each([['sent', { phase: 'sent' }], ['cleared', { patientId: null, phase: 'idle', transcript: '' }]])('is removed once %s', (_, patch) => {
    fill({});
    saveDraft('doc-a', null);
    fill(patch);
    saveDraft('doc-a', null);
    expect(readDraft('doc-a')).toBeNull();
  });

  it('is removed on log out', () => {
    fill({});
    saveDraft('doc-a', null);
    clearDrafts();
    expect(readDraft('doc-a')).toBeNull();
  });
});
