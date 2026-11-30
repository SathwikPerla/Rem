import { useEffect, useId, useRef, type ComponentProps, type ReactNode } from 'react';
import { Link } from '../router';
import { Icon, type IconName } from './Icon';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'urgent' | 'light';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-primary text-white hover:bg-primary-hover disabled:bg-slate-300 disabled:text-slate-600',
  secondary: 'border border-slate-300 bg-surface text-ink hover:bg-surface-muted disabled:text-subtle disabled:bg-slate-100',
  ghost: 'text-muted hover:bg-slate-100 disabled:text-subtle',
  danger: 'border border-rose-300 bg-surface text-urgent hover:bg-urgent-soft disabled:text-subtle',
  urgent: 'bg-urgent text-white hover:bg-urgent-strong disabled:bg-slate-300 disabled:text-slate-600',
  light: 'bg-white text-urgent-strong hover:bg-rose-50 disabled:bg-slate-300 disabled:text-slate-600',
};

/** 48 px minimum touch target. */
export function Button({ variant = 'secondary', icon, className = '', children, ...rest }: ComponentProps<'button'> & { variant?: Variant; icon?: IconName }) {
  return (
    <button type="button" {...rest} className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-lg px-4 text-base font-medium transition disabled:cursor-not-allowed ${VARIANT[variant]} ${className}`}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function LinkButton({ to, variant = 'secondary', icon, className = '', children }: { to: string; variant?: Variant; icon?: IconName; className?: string; children: ReactNode }) {
  return (
    <Link to={to} className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-lg px-4 text-base font-medium transition ${VARIANT[variant]} ${className}`}>
      {icon && <Icon name={icon} />}
      {children}
    </Link>
  );
}

export function Card({ className = '', children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return <section {...rest} className={`rounded-xl border border-line bg-surface p-4 shadow-sm ${className}`}>{children}</section>;
}

export function SectionTitle({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <h2 className="mb-2 mt-1 text-xs font-semibold uppercase tracking-wide text-subtle">
      {children}
      {count !== undefined && <span className="num ml-1">({count})</span>}
    </h2>
  );
}

export function PageTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-2xl font-semibold text-ink">{children}</h1>
      {aside}
    </div>
  );
}

type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info';
const TONE: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-muted',
  good: 'bg-primary-soft text-emerald-800',
  warn: 'bg-warn-soft text-amber-800',
  bad: 'bg-urgent-soft text-rose-700',
  info: 'bg-info-soft text-info',
};

/** Status is icon + word + colour, never colour alone (PRODUCT_PLAN 10). */
export function Chip({ tone = 'neutral', icon, children, title }: { tone?: Tone; icon?: IconName; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-sm font-medium ${TONE[tone]}`}>
      {icon && <Icon name={icon} className="h-4 w-4" />}
      {children}
    </span>
  );
}

export function Banner({ tone = 'info', icon, children, action, role }: { tone?: Tone; icon?: IconName; children: ReactNode; action?: ReactNode; role?: 'alert' | 'status' }) {
  const border = { neutral: 'border-slate-200', good: 'border-emerald-200', warn: 'border-amber-300', bad: 'border-rose-300', info: 'border-indigo-200' }[tone];
  return (
    <div role={role} className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-4 py-3 text-base ${TONE[tone]} ${border}`}>
      {icon && <Icon name={icon} />}
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

export function Skeleton({ className = 'h-5 w-full' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden />;
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="rounded-xl border border-line bg-surface p-4">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="mt-3 h-4 w-3/4" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon = 'checkCircle', title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-300 bg-surface px-6 py-10 text-center">
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-subtle"><Icon name={icon} className="h-6 w-6" /></span>
      <p className="text-lg font-medium text-ink">{title}</p>
      {children && <p className="mt-1 max-w-sm text-base text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const ERROR_COPY = {
  offline: ['You are offline', 'Check your internet connection. Nothing is lost.'],
  forbidden: ['No access', 'Your login cannot open this.'],
  not_found: ['Not found', 'This may belong to another clinic or no longer exists.'],
  server: ['Could not load this', 'Something went wrong on our side.'],
} as const;

export function ErrorState({ kind = 'server', onRetry }: { kind?: keyof typeof ERROR_COPY; onRetry?: () => void }) {
  const [title, body] = ERROR_COPY[kind];
  return (
    <div role="alert" className="flex flex-col items-center rounded-xl border border-rose-200 bg-urgent-soft px-6 py-8 text-center">
      <span className="mb-3 text-urgent"><Icon name={kind === 'offline' ? 'wifiOff' : 'alert'} className="h-8 w-8" /></span>
      <p className="text-lg font-medium text-rose-800">{title}</p>
      <p className="mt-1 text-base text-rose-800">{body}</p>
      {onRetry && kind !== 'forbidden' && kind !== 'not_found' && <Button className="mt-4" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  const id = useId();
  const note = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-base font-medium text-ink">{label}</label>
      {children(id, note)}
      {error ? <p id={`${id}-err`} role="alert" className="mt-1 text-sm text-rose-700">{error}</p> : hint ? <p id={`${id}-hint`} className="mt-1 text-sm text-muted">{hint}</p> : null}
    </div>
  );
}

export const inputClass = (invalid = false) =>
  `block min-h-12 w-full rounded-lg border bg-surface px-3 text-base text-ink placeholder:text-subtle ${invalid ? 'border-rose-500' : 'border-slate-300'}`;

/** A bottom sheet on a phone, a centred dialog on a desktop. Escape and the backdrop close it; focus goes to the first control. */
export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input, select, textarea, button:not([data-close])')?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('keydown', esc);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 lg:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-surface shadow-lg lg:max-w-lg lg:rounded-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
          <button data-close type="button" onClick={onClose} aria-label="Close" className="flex h-12 w-12 items-center justify-center rounded-lg text-muted hover:bg-slate-100"><Icon name="x" /></button>
        </div>
        <div className="overflow-y-auto px-4 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>
  );
}
