/* Keeps a phone's screen on while Rem listens: a locked screen stops the browser's microphone in the middle of a consultation. */
import { useEffect } from 'react';

type Sentinel = { release: () => Promise<void> };
type WakeLockApi = { request: (type: 'screen') => Promise<Sentinel> };

const api = (): WakeLockApi | undefined => (typeof navigator !== 'undefined' ? (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock : undefined);

/**
 * While `on`, holds a screen wake lock and takes it again when the page comes back into view (the browser drops it when hidden).
 * `onHidden` runs if the page is hidden while `on` (screen off, another app): the caller stops listening and says so.
 * Does nothing where the browser has no wake lock.
 */
export function useKeepAwake(on: boolean, onHidden?: () => void) {
  useEffect(() => {
    if (!on) return;
    let lock: Sentinel | null = null;
    let live = true;
    const take = () => {
      const w = api();
      if (!w) return;
      void w.request('screen').then((l) => {
        if (live) lock = l;
        else void l.release().catch(() => {});
      }, () => {});
    };
    const vis = () => {
      if (document.visibilityState === 'visible') take();
      else onHidden?.();
    };
    take();
    document.addEventListener('visibilitychange', vis);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', vis);
      void lock?.release().catch(() => {});
    };
  }, [on, onHidden]);
}
