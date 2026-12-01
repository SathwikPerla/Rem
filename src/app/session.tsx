import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api';
import { clearDrafts } from '../rx/draft';
import { auth, type ClinicSettings, type Me } from './client';
import { setSpeechProvider } from '../lib/wispr';
import { clearQueryCache } from './query';

/**
 * Who is logged in and, for the owner, the clinic's settings (which say whether first-run setup is done).
 * A session that ends anywhere (the api layer announces a 401) drops back to the login screen with the cache cleared,
 * so one doctor's data is never left on screen for the next person at a shared computer.
 */
type Status = 'loading' | 'anon' | 'ready' | 'unreachable';

interface Session {
  status: Status;
  me: Me | null;
  clinic: ClinicSettings | null;
  retry: () => void;
  refreshClinic: () => Promise<void>;
  setClinic: (c: ClinicSettings) => void;
  /** After the doctor changes their own name (setup wizard), so every screen shows it without a reload. */
  setDoctorName: (name: string) => void;
  signedIn: (me: Me) => void;
  logout: () => Promise<void>;
}

const Ctx = createContext<Session | null>(null);
export const useSession = (): Session => {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
};

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [me, setMe] = useState<Me | null>(null);
  const [clinic, setClinicState] = useState<ClinicSettings | null>(null);

  const loadClinic = useCallback(async (who: Me) => {
    if (who.role !== 'OWNER') return setClinicState(null);
    const r = await api<{ clinic: ClinicSettings }>('GET', '/api/clinic');
    setClinicState(r.ok ? r.data.clinic : null);
  }, []);

  const load = useCallback(async () => {
    setStatus('loading');
    const r = await api<Me>('GET', '/api/me');
    if (r.status === 0) return setStatus('unreachable');
    if (!r.ok) {
      setMe(null);
      return setStatus('anon');
    }
    setMe(r.data);
    await loadClinic(r.data);
    setStatus('ready');
  }, [loadClinic]);

  useEffect(() => void load(), [load]);
  useEffect(() => setSpeechProvider(me?.doctor.speech), [me]); // which speech-to-text the server has switched on (never the key)

  useEffect(() => {
    const ended = () => {
      clearQueryCache();
      setMe(null);
      setClinicState(null);
      setStatus('anon');
    };
    window.addEventListener('rem:unauthorized', ended);
    return () => window.removeEventListener('rem:unauthorized', ended);
  }, []);

  const value = useMemo<Session>(() => ({
    status, me, clinic,
    retry: () => void load(),
    setDoctorName: (name) => setMe((m) => (m ? { ...m, doctor: { ...m.doctor, name } } : m)),
    refreshClinic: async () => void (me && (await loadClinic(me))),
    setClinic: setClinicState,
    signedIn: (who) => {
      clearQueryCache();
      setMe(who);
      setStatus('loading');
      void loadClinic(who).then(() => setStatus('ready'));
    },
    logout: async () => {
      await auth.logout();
      clearDrafts();
      clearQueryCache();
      setMe(null);
      setClinicState(null);
      setStatus('anon');
    },
  }), [status, me, clinic, load, loadClinic]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
