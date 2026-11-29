import { useEffect, useState, type ReactElement } from 'react';
import { useApi } from './api';
import { Chip } from './ui';
import { NEXT_THEME, THEME_LABEL, useTheme } from '../../src/theme';
import { AdminsPage, AuditPage, ClinicsPage, DpdpPage, FlagsPage, OverviewPage, SafetyPage, SystemPage, UsagePage, WhatsAppPage } from './pages';

interface Me { admin: { name: string; email: string; role: string }; environment: 'production' | 'development' }

const NAV = [
  ['overview', 'Overview'], ['clinics', 'Clinics'], ['whatsapp', 'WhatsApp'], ['system', 'System'], ['safety', 'Safety board'], ['usage', 'Usage'],
  ['flags', 'Feature flags'], ['audit', 'Audit log'], ['dpdp', 'Data requests'], ['admins', 'Admin users'],
] as const;
type Route = (typeof NAV)[number][0];

const routeOf = () => (NAV.find(([r]) => location.hash.slice(2).split('/')[0] === r)?.[0] ?? 'overview') as Route;

/** Steps System -> Light -> Dark; the same saved choice as the doctor app (src/theme.ts). */
function ThemeButton() {
  const [theme, setTheme] = useTheme();
  return (
    <button type="button" onClick={() => setTheme(NEXT_THEME[theme])} aria-label={`${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[NEXT_THEME[theme]].toLowerCase()}`} className="mr-auto min-h-9 rounded-lg border border-line px-3 text-sm text-muted hover:bg-surface-muted">
      {theme === 'dark' ? '☾ Dark' : theme === 'light' ? '☀ Light' : '◐ System'}
    </button>
  );
}

export function App() {
  const me = useApi<Me>('/me');
  const [route, setRoute] = useState<Route>(routeOf);
  useEffect(() => {
    const on = () => setRoute(routeOf());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);

  if (me.loading) return <p className="p-6 text-sm text-muted" role="status">Loading…</p>;
  if (!me.data) return (
    <main className="mx-auto mt-16 max-w-md rounded-xl border border-line bg-surface p-6">
      <h1 className="text-lg font-semibold">Rem Admin</h1>
      <p role="alert" className="mt-2 text-sm text-muted">{me.error === 'not_authorized' ? 'You are not signed in as a Rem admin. Sign in with your Rem Google account; if you already did, ask a super admin to add you.' : `The console could not start (${me.error}).`}</p>
    </main>
  );
  const prod = me.data.environment === 'production';
  const pages: Record<Route, ReactElement> = {
    overview: <OverviewPage />, clinics: <ClinicsPage />, whatsapp: <WhatsAppPage role={me.data.admin.role} />, system: <SystemPage />, safety: <SafetyPage />, usage: <UsagePage />,
    flags: <FlagsPage role={me.data.admin.role} />, audit: <AuditPage role={me.data.admin.role} />, dpdp: <DpdpPage role={me.data.admin.role} />, admins: <AdminsPage role={me.data.admin.role} />,
  };
  return (
    <div className={`min-h-screen border-t-4 ${prod ? 'border-urgent' : 'border-warn'} md:flex`}>
      <nav aria-label="Console" className="border-b border-line bg-surface md:w-56 md:shrink-0 md:border-b-0 md:border-r">
        <div className="flex items-center justify-between gap-2 px-4 py-3 md:block">
          <div className="font-semibold">Rem Admin</div>
          <span className={`rounded px-2 py-0.5 text-xs font-bold text-white md:mt-1 md:inline-block ${prod ? 'bg-urgent' : 'bg-warn'}`}>{prod ? 'PRODUCTION' : 'DEVELOPMENT'}</span>
        </div>
        <ul className="flex gap-1 overflow-x-auto px-2 pb-2 md:block md:space-y-0.5 md:pb-4">
          {NAV.map(([r, label]) => (
            <li key={r} className="shrink-0">
              <a href={`#/${r}`} aria-current={route === r ? 'page' : undefined} className={`block min-h-10 rounded-lg px-3 py-2 text-sm ${route === r ? 'bg-primary-soft font-semibold text-primary' : 'text-muted hover:bg-surface-muted'}`}>{label}</a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0 flex-1">
        <header className="flex flex-wrap items-center justify-end gap-2 border-b border-line bg-surface px-4 py-2 text-sm">
          <ThemeButton />
          <span className="text-muted">{me.data.admin.name}</span><Chip tone="idle">{me.data.admin.role.replace('_', ' ')}</Chip>
        </header>
        <main className="mx-auto max-w-6xl p-4">{pages[route]}</main>
      </div>
    </div>
  );
}
