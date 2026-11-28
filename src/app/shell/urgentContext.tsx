import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Inbox } from '../client';
import { interstitialFor } from '../logic/urgent';
import { useQuery, type Query } from '../query';
import { useRoute } from '../router';
import { useSession } from '../session';

/**
 * The inbox, polled for the owner wherever they are in the app: it drives the inbox badge, the always-visible urgent banner and the
 * full-screen interstitial. The front desk never loads it (no flags, no clinical data).
 */
interface UrgentValue {
  inbox: Query<Inbox>;
  /** The urgent flag to cover the screen with now, or null. */
  interstitial: string | null;
  /** Mark it as shown for this foreground (the doctor opened the message instead of acknowledging). */
  markShown: (id: string) => void;
}
const Ctx = createContext<UrgentValue | null>(null);
export const useUrgent = (): UrgentValue | null => useContext(Ctx);

export function UrgentProvider({ children }: { children: ReactNode }) {
  const { me } = useSession();
  const route = useRoute();
  const inbox = useQuery<Inbox>(me?.role === 'OWNER' ? '/api/inbox' : null, { every: 20_000 });
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());

  // Coming back to the app shows every still-unacknowledged urgent flag again (01-features 8.5).
  useEffect(() => {
    const back = () => document.visibilityState === 'visible' && setShown(new Set());
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);

  const interstitial = interstitialFor({ unacknowledged: inbox.data?.unacknowledgedUrgent ?? [], shown, dictating: route.name === 'new' });
  const value = useMemo<UrgentValue>(() => ({ inbox, interstitial, markShown: (id) => setShown((s) => new Set(s).add(id)) }), [inbox, interstitial]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
