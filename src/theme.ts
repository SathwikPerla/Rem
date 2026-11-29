import { useSyncExternalStore } from 'react';

/** Light/dark theme. The choice is kept per device; public/theme-init.js applies it before first paint, this keeps it in sync. */
export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'rem-theme';
const media = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null);

export function readTheme(): ThemeChoice {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch { return 'system'; }
}

export function applyTheme(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && !!media()?.matches);
  document.documentElement.classList.toggle('dark', dark);
}

// One store for every toggle on the page, so they never disagree.
let current: ThemeChoice = typeof window === 'undefined' ? 'system' : readTheme();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function setTheme(choice: ThemeChoice) {
  current = choice;
  try { if (choice === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, choice); } catch { /* storage blocked: this visit only */ }
  applyTheme(choice);
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  if (listeners.size === 1) {
    media()?.addEventListener('change', onSystem);
    addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(l);
    if (listeners.size === 0) {
      media()?.removeEventListener('change', onSystem);
      removeEventListener('storage', onStorage);
    }
  };
}
function onSystem() { if (current === 'system') applyTheme('system'); }
function onStorage(e: StorageEvent) { if (e.key === KEY || e.key === null) { current = readTheme(); applyTheme(current); emit(); } }

export function useTheme(): [ThemeChoice, (t: ThemeChoice) => void] {
  return [useSyncExternalStore(subscribe, () => current, () => 'system'), setTheme];
}

export const NEXT_THEME: Record<ThemeChoice, ThemeChoice> = { system: 'light', light: 'dark', dark: 'system' };
export const THEME_LABEL: Record<ThemeChoice, string> = { system: 'System theme', light: 'Light theme', dark: 'Dark theme' };
