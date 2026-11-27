import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

/**
 * A tiny history-API router: no dependency, deep links work (a push notification opens /inbox), and the page is plain URLs.
 * Route names are the only thing screens depend on, so a screen never builds a path by hand.
 */
export type Route =
  | { name: 'today' }
  | { name: 'patients' }
  | { name: 'patient'; id: string }
  | { name: 'inbox'; id?: string }
  | { name: 'new' }
  | { name: 'clinic' }
  | { name: 'settings' }
  | { name: 'more' }
  | { name: 'practice' }
  | { name: 'mictest' }
  | { name: 'help' }
  | { name: 'login' }
  | { name: 'invite'; token: string }
  | { name: 'notfound' };

export function matchRoute(pathname: string): Route {
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const [a, b] = parts;
  if (parts.length === 0) return { name: 'today' };
  if (parts.length === 1) {
    if (a === 'mic-test') return { name: 'mictest' };
    if (a === 'patients' || a === 'inbox' || a === 'new' || a === 'clinic' || a === 'settings' || a === 'more' || a === 'practice' || a === 'help' || a === 'login') return { name: a };
  }
  if (parts.length === 2) {
    if (a === 'patients') return { name: 'patient', id: b };
    if (a === 'inbox') return { name: 'inbox', id: b };
    if (a === 'invite') return { name: 'invite', token: b };
  }
  return { name: 'notfound' };
}

export const paths = {
  today: () => '/',
  patients: (query?: string) => (query ? `/patients?q=${encodeURIComponent(query)}` : '/patients'),
  patient: (id: string) => `/patients/${encodeURIComponent(id)}`,
  inbox: (id?: string) => (id ? `/inbox/${encodeURIComponent(id)}` : '/inbox'),
  new: () => '/new',
  clinic: () => '/clinic',
  settings: () => '/settings',
  more: () => '/more',
  practice: () => '/practice',
  micTest: () => '/mic-test',
  help: () => '/help',
  login: () => '/login',
} as const;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
if (typeof window !== 'undefined') window.addEventListener('popstate', notify);

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (to === currentUrl()) return;
  if (opts.replace) history.replaceState(null, '', to);
  else history.pushState(null, '', to);
  notify();
  window.scrollTo?.({ top: 0 });
}

const currentUrl = () => location.pathname + location.search;
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/** The URL as one string, so React compares it by value. */
export const useUrl = (): string => useSyncExternalStore(subscribe, currentUrl, () => '/');
export const useRoute = (): Route => matchRoute(useUrl().split('?')[0]);
export const useSearchParam = (key: string): string => new URLSearchParams(useUrl().split('?')[1] ?? '').get(key) ?? '';

export function Link({ to, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    // Let the browser handle new-tab clicks; everything else stays inside the app.
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return <a {...rest} href={to} onClick={go} />;
}
