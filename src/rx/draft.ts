/*
 * The unsent prescription survives a page refresh. It is kept in sessionStorage: this browser tab only, gone when the tab is closed, one
 * draft per doctor, removed once the plan is sent or cancelled and on log out. Photos are not kept (too large).
 */
import { store, type AppState } from '../state';

const PREFIX = 'rem:draft:';

export interface Draft {
  patients: AppState['patients'];
  session: AppState['session'];
  log: AppState['log'];
  serverId: string | null;
}

export function readDraft(doctorId: string): Draft | null {
  try {
    const raw = sessionStorage.getItem(PREFIX + doctorId);
    const d = raw ? (JSON.parse(raw) as Draft) : null;
    return d && d.session && Array.isArray(d.session.items) && Array.isArray(d.patients) && Array.isArray(d.log) ? d : null;
  } catch {
    return null;
  }
}

/** Writes what is on the screen now, or removes the draft when there is nothing left to send. */
export function saveDraft(doctorId: string, serverId: string | null) {
  try {
    const { session: s, patients, log } = store.get();
    const empty = !s.patientId && !s.items.length && !s.transcript && !s.notes?.length && !s.pendingMeds?.length;
    if (empty || s.phase === 'sent') return sessionStorage.removeItem(PREFIX + doctorId);
    // A read-back is opened and confirmed again after a refresh (rule 2), and a fill that was running is asked for again.
    const session = {
      ...s, phase: s.phase === 'readback' ? 'dictating' as const : s.phase, readbackDone: false, photos: undefined, flash: undefined,
      notesRun: s.notesRun?.status === 'working' ? undefined : s.notesRun,
    };
    sessionStorage.setItem(PREFIX + doctorId, JSON.stringify({ patients, session, log, serverId } satisfies Draft));
  } catch {
    // Storage blocked or full: the screen works as before, only a refresh loses the draft.
  }
}

export function clearDrafts() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  } catch {
    /* storage blocked */
  }
}
