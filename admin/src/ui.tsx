import { useState, type ReactNode } from 'react';
import { errorText, type Loaded } from './api';

export const ago = (iso: string | null | undefined) => {
  if (!iso) return 'never';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  return s < 90 ? `${s}s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129_600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86_400)} d ago`;
};
export const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '-');
export const mins = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);
export const secs = (s: number) => (s < 120 ? `${s} s` : mins(Math.round(s / 60)));
export const rupees = (paise: number | null) => (paise === null ? '-' : `₹${(paise / 100).toFixed(2)}`);

export function Page({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section aria-labelledby="page-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 id="page-title" className="text-xl font-semibold">{title}</h1>
        {actions}
      </div>
      {children}
    </section>
  );
}

export const Card = ({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) => (
  <div className={`rounded-xl border border-line bg-surface p-4 ${className}`}>
    {title && <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">{title}</h2>}
    {children}
  </div>
);

type Tone = 'ok' | 'warn' | 'bad' | 'idle';
const TONE: Record<Tone, string> = { ok: 'bg-primary-soft text-primary', warn: 'bg-warn-soft text-warn', bad: 'bg-urgent-soft text-urgent', idle: 'bg-surface-muted text-muted border border-line' };
const ICON: Record<Tone, string> = { ok: '✓', warn: '!', bad: '✗', idle: '·' };
/** Status is icon + word + colour, never colour alone (PRODUCT_PLAN 10). */
export const Chip = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${TONE[tone]}`}><span aria-hidden>{ICON[tone]}</span>{children}</span>
);

export function State<T>({ q, children, empty }: { q: Loaded<T>; children: (d: T) => ReactNode; empty?: (d: T) => boolean | string }) {
  if (q.loading && !q.data) return <div className="space-y-2" role="status" aria-label="Loading"><div className="skeleton h-16" /><div className="skeleton h-16" /></div>;
  if (q.error && !q.data) return <div role="alert" className="rounded-xl border border-urgent bg-urgent-soft p-4 text-sm text-urgent">Could not load this ({q.error}). <button className="underline" onClick={q.reload}>Try again</button></div>;
  if (!q.data) return null;
  const e = empty?.(q.data);
  if (e) return <p className="rounded-xl border border-dashed border-line bg-surface p-6 text-center text-sm text-muted">{typeof e === 'string' ? e : 'Nothing here yet.'}</p>;
  return <>{q.error && <p role="alert" className="mb-2 text-sm text-warn">Showing the last data: refresh failed ({q.error}).</p>}{children(q.data)}</>;
}

export const Table = ({ head, children }: { head: string[]; children: ReactNode }) => (
  <div className="overflow-x-auto rounded-xl border border-line bg-surface">
    <table className="w-full min-w-[34rem] text-left text-sm">
      <thead className="bg-surface-muted text-xs uppercase tracking-wide text-muted"><tr>{head.map((h) => <th key={h} scope="col" className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-line">{children}</tbody>
    </table>
  </div>
);
export const Td = ({ children, className = '' }: { children?: ReactNode; className?: string }) => <td className={`px-3 py-2 align-top ${className}`}>{children}</td>;

export const Btn = ({ tone = 'primary', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'plain' | 'danger' }) => (
  <button {...p} className={`min-h-10 rounded-lg px-3 text-sm font-medium disabled:opacity-50 ${tone === 'primary' ? 'bg-primary text-white hover:bg-primary-hover' : tone === 'danger' ? 'bg-urgent text-white' : 'border border-line bg-surface hover:bg-surface-muted'} ${p.className ?? ''}`} />
);

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block text-sm"><span className="mb-1 block font-medium text-muted">{label}</span>{children}</label>
);
export const inputCls = 'min-h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm';

/** Runs a mutation, shows its error text, and calls `done` on success. */
export function useAction(done: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try { await fn(); done(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return { busy, error, run, clear: () => setError(null) };
}
export const ErrorLine = ({ text }: { text: string | null }) => (text ? <p role="alert" className="text-sm text-urgent">{text}</p> : null);

export const Tile = ({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone: Tone }) => (
  <div className={`rounded-xl border p-3 ${tone === 'bad' ? 'border-urgent bg-urgent-soft' : tone === 'warn' ? 'border-warn bg-warn-soft' : 'border-line bg-surface'}`}>
    <div className="flex items-center justify-between gap-2 text-xs font-medium uppercase tracking-wide text-muted">{label}<Chip tone={tone}>{tone === 'ok' ? 'OK' : tone === 'idle' ? 'No data' : tone === 'warn' ? 'Check' : 'Alert'}</Chip></div>
    <div className="num mt-1 text-2xl font-semibold">{value}</div>
    {sub && <div className="text-xs text-muted">{sub}</div>}
  </div>
);
