/**
 * When the full-screen urgent interstitial shows (05-design-critique M8, 01-features 8.5). It shows for an unacknowledged P0 when the
 * app opens or comes to the foreground, and when a new one arrives. It never shows once acknowledged. It does not cover the dictation
 * screen mid-prescription (the always-visible urgent banner and the push carry it there); leaving that screen shows it.
 */
export interface UrgentState {
  /** Ids of open urgent flags nobody has acknowledged. */
  unacknowledged: string[];
  /** Ids already shown full-screen since the app was last opened or foregrounded, and not yet acknowledged. */
  shown: ReadonlySet<string>;
  /** The doctor is dictating or reading back a prescription. */
  dictating: boolean;
}

export function interstitialFor(s: UrgentState): string | null {
  if (s.dictating) return null;
  return s.unacknowledged.find((id) => !s.shown.has(id)) ?? null;
}

/** The interstitial stays up until the flag is acknowledged: it has no close button, only "I'm on it". */
export const interstitialStillNeeded = (id: string, unacknowledged: readonly string[]) => unacknowledged.includes(id);
