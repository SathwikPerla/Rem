import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from '../api';

/**
 * Read-only data hook with stale-while-revalidate. The last good answer for a path is kept in memory only (never in localStorage or
 * the service worker: no patient data is cached at rest, PRODUCT_PLAN 10), so going back to a screen shows data at once and offline
 * a screen keeps showing what it had, marked "last updated".
 */
type Cached = { data: unknown; at: number };
const memory = new Map<string, Cached>();
export const clearQueryCache = () => memory.clear();

export interface Query<T> {
  data: T | undefined;
  /** First load, nothing to show yet. */
  loading: boolean;
  /** Refreshing while showing older data. */
  refreshing: boolean;
  error: 'offline' | 'forbidden' | 'not_found' | 'server' | null;
  updatedAt: number | null;
  refresh: () => Promise<void>;
}

export function useQuery<T>(path: string | null, opts: { every?: number } = {}): Query<T> {
  const cached = path ? memory.get(path) : undefined;
  const [data, setData] = useState<T | undefined>(cached?.data as T | undefined);
  const [updatedAt, setUpdatedAt] = useState<number | null>(cached?.at ?? null);
  const [loading, setLoading] = useState(!!path && !cached);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<Query<T>['error']>(null);
  const live = useRef(path);
  live.current = path;

  const load = useCallback(async () => {
    if (!path) return;
    setRefreshing(true);
    const r = await api<T>('GET', path);
    if (live.current !== path) return; // the screen moved on
    setRefreshing(false);
    setLoading(false);
    if (r.ok) {
      const at = Date.now();
      memory.set(path, { data: r.data, at });
      setData(r.data);
      setUpdatedAt(at);
      setError(null);
    } else {
      setError(r.status === 0 ? 'offline' : r.status === 403 ? 'forbidden' : r.status === 404 ? 'not_found' : 'server');
    }
  }, [path]);

  useEffect(() => {
    const hit = path ? memory.get(path) : undefined;
    setData(hit?.data as T | undefined);
    setUpdatedAt(hit?.at ?? null);
    setLoading(!!path && !hit);
    setError(null);
    if (!path) return;
    void load();
    if (!opts.every) return;
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), opts.every);
    const onVisible = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [path, load, opts.every]);

  return { data, loading, refreshing, error, updatedAt, refresh: load };
}

const onlineSubscribe = (f: () => void) => {
  window.addEventListener('online', f);
  window.addEventListener('offline', f);
  return () => {
    window.removeEventListener('online', f);
    window.removeEventListener('offline', f);
  };
};
/** The browser's own online flag. Actions are disabled while it is false (nothing is ever sent offline). */
export const useOnline = (): boolean => useSyncExternalStore(onlineSubscribe, () => navigator.onLine, () => true);
