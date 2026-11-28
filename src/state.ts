import { useSyncExternalStore } from 'react';
import type { Doctor, DoctorFlag, DoseEvent, LogLine, Message, Patient, Session, Visit } from './types';

export interface UiState {
  listening: boolean;
  /** An utterance is with the speech service (Wispr Flow) and its text has not come back yet. */
  transcribing: boolean;
  interim: string;
  banner: string | null;
  micBlocked: boolean;
  speechSupported: boolean;
  toast: string | null;
}

export interface AppState {
  onboarded: boolean;
  doctor: Doctor;
  patients: Patient[];
  visits: Visit[];
  doseEvents: DoseEvent[];
  messages: Message[];
  flags: DoctorFlag[];
  session: Session;
  log: LogLine[];
  demoMode: boolean;
  clockMs: number;
  ui: UiState;
}

const STORAGE_KEY = 'rem:v1';
const CLOCK_KEY = 'rem:clock';

export function startOfToday(hour: number): number {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
}

export const emptySession = (): Session => ({
  patientId: null, phase: 'idle', items: [], transcript: '', pending: null, doneRequested: false,
});

export function initialState(): AppState {
  return {
    onboarded: false,
    doctor: { id: 'doc-1', name: 'Dr. Sharma', clinic: 'Sharma Clinic', languageProfile: 'en-IN', personalDictionary: [] },
    patients: [],
    visits: [],
    doseEvents: [],
    messages: [],
    flags: [],
    session: emptySession(),
    log: [],
    demoMode: true,
    clockMs: startOfToday(7),
    ui: { listening: false, transcribing: false, interim: '', banner: null, micBlocked: false, speechSupported: true, toast: null },
  };
}

type Persisted = Omit<AppState, 'ui' | 'clockMs'>;
const PERSISTED_KEYS: (keyof Persisted)[] = ['onboarded', 'doctor', 'patients', 'visits', 'doseEvents', 'messages', 'flags', 'session', 'log', 'demoMode'];

/**
 * Live prescribing keeps the draft in memory only (PRODUCT_PLAN section 10: no patient data at rest in the browser).
 * The Live Rx screen turns saving off while it is open; the Practice demo saves as before.
 */
let persistenceOn = true;
export function setPersistence(on: boolean) {
  persistenceOn = on;
}

function hasStorage(): boolean {
  try {
    return persistenceOn && typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function load(): AppState {
  const base = initialState();
  if (!hasStorage()) return base;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const clock = Number(localStorage.getItem(CLOCK_KEY));
    const saved = raw ? (JSON.parse(raw) as Partial<Persisted>) : {};
    return { ...base, ...saved, clockMs: clock > 0 ? clock : base.clockMs, ui: base.ui };
  } catch {
    return base;
  }
}

type Listener = () => void;

function createStore() {
  let state: AppState = load();
  const listeners = new Set<Listener>();
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSaved: AppState = state;

  const persist = () => {
    if (!hasStorage()) return;
    try {
      localStorage.setItem(CLOCK_KEY, String(state.clockMs));
      if (PERSISTED_KEYS.some((k) => state[k] !== lastSaved[k])) {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
          const out: Partial<Persisted> = {};
          for (const k of PERSISTED_KEYS) (out as Record<string, unknown>)[k] = state[k];
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(out));
          } catch {
            // Storage full or blocked: keep running in memory, but tell the doctor.
            state = { ...state, ui: { ...state.ui, toast: 'Could not save on this device (storage full or blocked). Changes may be lost on refresh.' } };
            listeners.forEach((l) => l());
          }
          lastSaved = state;
        }, 200);
      }
    } catch {
      /* ignore */
    }
  };

  const flush = () => {
    if (!hasStorage()) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    try {
      const out: Partial<Persisted> = {};
      for (const k of PERSISTED_KEYS) (out as Record<string, unknown>)[k] = state[k];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(out));
      localStorage.setItem(CLOCK_KEY, String(state.clockMs));
      lastSaved = state;
    } catch {
      /* storage blocked */
    }
  };
  if (typeof window !== 'undefined') window.addEventListener('pagehide', flush);

  return {
    flush,
    get: () => state,
    set(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
      const p = typeof patch === 'function' ? patch(state) : patch;
      state = { ...state, ...p };
      persist();
      listeners.forEach((l) => l());
    },
    replace(next: AppState) {
      state = next;
      lastSaved = initialState();
      persist();
      listeners.forEach((l) => l());
    },
    subscribe(l: Listener) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export const store = createStore();

/** Save immediately (after a send, so a refresh can't lose it). */
export const flushNow = () => store.flush();

export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()));
}

export function setUi(patch: Partial<UiState>) {
  store.set((s) => ({ ui: { ...s.ui, ...patch } }));
}
