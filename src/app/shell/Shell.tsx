import { useEffect, useRef, type ReactNode } from 'react';
import type { FlagDetail, FlagRow } from '../client';
import { ago, kindLabel } from '../logic/labels';
import { useOnline, useQuery } from '../query';
import { Link, navigate, paths, useRoute, type Route } from '../router';
import UrgentInterstitial from '../screens/UrgentInterstitial';
import { useSession } from '../session';
import { toggleDoctorMic } from '../../mic';
import { useStore } from '../../state';
import { Icon, type IconName } from '../ui/Icon';
import { Banner } from '../ui/kit';
import { ThemeSwitch, ThemeToggle } from '../ui/ThemeToggle';
import { UrgentProvider, useUrgent } from './urgentContext';

/**
 * The app shell (PRODUCT_PLAN 4.1, 4.3): bottom navigation on a phone with the raised mic in the centre, a left sidebar on a desktop.
 * The owner sees Today, Patients, New prescription, Inbox and Clinic/Settings. The front desk sees only its own two screens.
 */
interface NavItem { to: string; label: string; icon: IconName; match: Route['name'][]; owner?: boolean }

const OWNER_NAV: NavItem[] = [
  { to: paths.today(), label: 'Today', icon: 'today', match: ['today'] },
  { to: paths.new(), label: 'New prescription', icon: 'mic', match: ['new'] },
  { to: paths.patients(), label: 'Patients', icon: 'patients', match: ['patients', 'patient'] },
  { to: paths.inbox(), label: 'Inbox', icon: 'inbox', match: ['inbox'] },
  { to: paths.clinic(), label: 'Clinic', icon: 'clinic', match: ['clinic'] },
  { to: paths.settings(), label: 'Settings', icon: 'settings', match: ['settings', 'practice'] },
  { to: paths.help(), label: 'Help', icon: 'help', match: ['help'] },
];
const DESK_NAV: NavItem[] = [
  { to: paths.today(), label: 'Today', icon: 'today', match: ['today'] },
  { to: paths.patients(), label: 'Patients', icon: 'patients', match: ['patients', 'patient'] },
  { to: paths.more(), label: 'More', icon: 'more', match: ['more', 'help'] },
];

function InboxBadge() {
  const u = useUrgent();
  const c = u?.inbox.data?.counts;
  if (!c) return null;
  const others = c.P1 + c.P2 + c.P3;
  if (!c.P0 && !others) return null;
  return (
    <span className="ml-1 inline-flex items-center gap-1">
      {c.P0 > 0 && <span className="num inline-flex items-center gap-0.5 rounded-full bg-urgent px-1.5 py-0.5 text-xs font-bold text-white"><Icon name="siren" className="h-3 w-3" />!{c.P0}<span className="sr-only"> urgent</span></span>}
      {others > 0 && <span className="num rounded-full bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-muted">{others}<span className="sr-only"> other</span></span>}
    </span>
  );
}

function Sidebar({ items, name }: { items: NavItem[]; name: string }) {
  const route = useRoute();
  return (
    <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-surface lg:flex">
      <div className="flex h-16 items-center gap-2 px-5">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-lg font-bold text-white" aria-hidden>R</span>
        <span className="text-xl font-bold text-primary">Rem</span>
      </div>
      <nav aria-label="Main" className="flex-1 space-y-1 px-3 py-2">
        {items.map((n) => {
          const active = n.match.includes(route.name);
          return (
            <Link key={n.to} to={n.to} aria-current={active ? 'page' : undefined} className={`flex min-h-12 items-center gap-3 rounded-lg px-3 text-base font-medium ${active ? 'bg-primary-soft text-emerald-900' : 'text-muted hover:bg-slate-100'} ${n.icon === 'mic' ? 'text-primary' : ''}`}>
              <Icon name={n.icon} />
              {n.label}
              {n.icon === 'inbox' && <InboxBadge />}
            </Link>
          );
        })}
      </nav>
      <div className="px-3 pb-1"><ThemeSwitch /></div>
      <p className="px-5 py-4 text-sm text-subtle">{name}</p>
    </aside>
  );
}

function BottomNav({ owner }: { owner: boolean }) {
  const route = useRoute();
  const listening = useStore((s) => s.ui.listening);
  const Item = ({ to, label, icon, names, badge }: { to: string; label: string; icon: IconName; names: Route['name'][]; badge?: ReactNode }) => {
    const active = names.includes(route.name);
    return (
      <Link to={to} aria-current={active ? 'page' : undefined} className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium ${active ? 'text-primary' : 'text-muted'}`}>
        <span className="relative"><Icon name={icon} className="h-6 w-6" />{badge}</span>
        {label}
      </Link>
    );
  };
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex items-end border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
      <Item to={paths.today()} label="Today" icon="today" names={['today']} />
      <Item to={paths.patients()} label="Patients" icon="patients" names={['patients', 'patient']} />
      {owner ? (route.name === 'new' ? (
        // On the prescription screen the big mic starts and stops listening, like the mic on the page.
        <button type="button" onClick={() => toggleDoctorMic()} aria-pressed={listening} aria-label={listening ? 'Stop listening' : 'Start listening'} className={`relative -top-4 mx-1 flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-white shadow-lg ring-4 ring-bg ${listening ? 'animate-pulse bg-rose-600' : 'bg-primary hover:bg-primary-hover'}`}>
          <Icon name="mic" className="h-8 w-8" />
        </button>
      ) : (
        <Link to={paths.new()} aria-label="New prescription" className="relative -top-4 mx-1 flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-primary text-white shadow-lg ring-4 ring-bg hover:bg-primary-hover">
          <Icon name="mic" className="h-8 w-8" />
        </Link>
      )) : null}
      {owner && <Item to={paths.inbox()} label="Inbox" icon="inbox" names={['inbox']} badge={<InboxCount />} />}
      <Item to={paths.more()} label="More" icon="more" names={['more', 'settings', 'clinic', 'practice', 'help']} />
    </nav>
  );
}

/** A count on the inbox tab: urgent is a red siren with "!", other counts are plain grey, so the two never differ by colour alone. */
function InboxCount() {
  const c = useUrgent()?.inbox.data?.counts;
  if (!c) return null;
  const others = c.P1 + c.P2 + c.P3;
  if (!c.P0 && !others) return null;
  return (
    <span className="absolute -right-3 -top-1 flex gap-0.5">
      {c.P0 > 0 ? <span className="num rounded-full bg-urgent px-1.5 text-[11px] font-bold leading-4 text-white">!{c.P0}<span className="sr-only"> urgent</span></span> : <span className="num rounded-full bg-slate-300 px-1.5 text-[11px] font-semibold leading-4 text-ink">{others}<span className="sr-only"> need you</span></span>}
    </span>
  );
}

function TopBar({ clinicName, owner }: { clinicName: string; owner: boolean }) {
  const search = useRef<HTMLInputElement>(null);
  const route = useRoute();
  const urgent = useUrgent()?.inbox.data?.counts.P0 ?? 0;

  // N = new prescription, / = search. There is no shortcut for Confirm (PRODUCT_PLAN 4.1).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
      if (e.key === '/') {
        e.preventDefault();
        search.current?.focus();
      } else if ((e.key === 'n' || e.key === 'N') && owner) {
        e.preventDefault();
        navigate(paths.new());
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [owner]);

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 lg:h-16">
        <span className="flex items-center gap-2 lg:hidden">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-base font-bold text-white" aria-hidden>R</span>
          <span className="text-lg font-bold text-primary">Rem</span>
        </span>
        <span className="min-w-0 flex-1 truncate text-base font-medium text-muted lg:flex-none lg:text-lg lg:text-ink">{clinicName}</span>
        <form role="search" className="ml-auto hidden max-w-sm flex-1 lg:block" onSubmit={(e) => { e.preventDefault(); navigate(paths.patients(search.current?.value.trim())); }}>
          <label className="sr-only" htmlFor="top-search">Find a patient by name or last 4 digits</label>
          <div className="relative">
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-subtle" />
            <input id="top-search" ref={search} defaultValue="" key={route.name} className="min-h-11 w-full rounded-lg border border-slate-300 bg-surface-muted pl-10 pr-3 text-base placeholder:text-subtle" placeholder="Find patient: name or last 4 digits   ( / )" />
          </div>
        </form>
        <ThemeToggle className="ml-auto lg:hidden" />
        {owner && (
          <Link to={paths.inbox()} aria-label={urgent ? `Inbox, ${urgent} urgent` : 'Inbox'} className="relative hidden h-12 w-12 items-center justify-center rounded-lg text-muted hover:bg-slate-100 lg:flex">
            <Icon name="bell" className="h-6 w-6" />
            {urgent > 0 && <span className="num absolute right-1 top-1 rounded-full bg-urgent px-1.5 text-[11px] font-bold leading-4 text-white">!{urgent}</span>}
          </Link>
        )}
      </div>
    </header>
  );
}

/** The always-visible urgent banner: shown on every screen while an urgent flag is open, until it is closed with an outcome. Not dismissible. */
function UrgentBanner() {
  const u = useUrgent();
  const route = useRoute();
  const urgent = u?.inbox.data?.flags.filter((f) => f.priority === 'P0') ?? [];
  const first = urgent[urgent.length - 1]; // the oldest still open
  if (!first || (route.name === 'inbox' && route.id === first.id)) return null;
  const mine = first.acknowledgedAt !== null;
  return (
    <div role="alert" className="on-urgent bg-urgent text-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
        <Icon name="siren" className="h-6 w-6" />
        <p className="min-w-0 flex-1 text-base font-semibold">
          URGENT · {first.patient?.name ?? 'A patient'} · {kindLabel(first.kind).toLowerCase()} · {ago(first.at)}
          {urgent.length > 1 && <span className="ml-1 font-normal">(+{urgent.length - 1} more)</span>}
          {mine && <span className="ml-1 font-normal">· you are on it</span>}
        </p>
        <Link to={paths.inbox(first.id)} className="inline-flex min-h-11 items-center rounded-lg bg-white px-4 text-base font-semibold text-urgent-strong">{mine ? 'Resolve' : 'Open'}</Link>
      </div>
    </div>
  );
}

function Interstitial() {
  const u = useUrgent();
  const id = u?.interstitial ?? null;
  const detail = useQuery<{ flag: FlagDetail }>(id ? `/api/inbox/${id}` : null);
  if (!u || !id) return null;
  const row = u.inbox.data?.flags.find((f) => f.id === id);
  const flag = detail.data?.flag ?? (row ? fromRow(row) : null);
  if (!flag) return null;
  return (
    <UrgentInterstitial
      key={`${flag.id}:${detail.data ? 'full' : 'row'}`}
      flag={flag}
      onAcknowledged={() => void u.inbox.refresh()}
      onOpen={() => {
        u.markShown(id);
        navigate(paths.inbox(id));
      }}
    />
  );
}
const fromRow = (r: FlagRow): FlagDetail => ({ ...r, patient: r.patient ? { ...r.patient, phone: '', language: null, partner: null } : null, windowClosesAt: null, quickReplies: [], note: null });

const LIVE_URL = 'https://rem-iugo.onrender.com';

function Banners() {
  const { me, clinic } = useSession();
  const online = useOnline();
  const away = clinic?.away.state === 'active';
  return (
    <div className="mx-auto w-full max-w-6xl space-y-2 px-4 pt-3 empty:hidden">
      {!online && (
        <div role="status" className="flex items-center gap-2 rounded-lg bg-offline px-4 py-3 text-base text-white">
          <Icon name="wifiOff" /> Offline. You can read what is on screen. Nothing can be sent or changed until you are back online.
        </div>
      )}
      {/* A copy run from GitHub has no API keys: say why the AI features do nothing, instead of letting them look broken. */}
      {me?.role === 'OWNER' && me.doctor.aiFill === false && window.location.origin !== LIVE_URL && (
        <Banner tone="warn" icon="alert" role="status" action={<a href={LIVE_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-lg px-3 font-medium underline">Use the live link</a>}>
          AI features are off on this copy because no API key is included (keys are never committed to GitHub). “Fill from conversation” and prescription photo reading will not work
          {me.doctor.speech === 'browser' ? ', and speech uses only your browser' : ''}. Add your own key (see the README) or use the live link.
        </Banner>
      )}
      {away && (
        <Banner tone="info" icon="calendar" role="status" action={<Link to={paths.settings()} className="inline-flex min-h-11 items-center rounded-lg px-3 font-medium underline">Change</Link>}>
          Away mode is on until {new Date(clinic!.away.until!).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}. Urgent alerts go to {clinic!.away.delegate}.
        </Banner>
      )}
    </div>
  );
}

export default function Shell({ children }: { children: ReactNode }) {
  const { me, clinic } = useSession();
  const owner = me?.role === 'OWNER';
  const clinicName = clinic?.name || me?.doctor.clinic || 'Rem';
  const body = (
    <div className="min-h-dvh lg:flex">
      <Sidebar items={owner ? OWNER_NAV : DESK_NAV} name={me?.doctor.name ?? ''} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar clinicName={clinicName} owner={owner} />
        {owner && <UrgentBanner />}
        <Banners />
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-4 lg:pb-10">{children}</main>
      </div>
      <BottomNav owner={owner} />
      {owner && <Interstitial />}
    </div>
  );
  return owner ? <UrgentProvider>{body}</UrgentProvider> : body;
}
