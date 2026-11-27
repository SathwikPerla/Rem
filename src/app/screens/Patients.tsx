import { useMemo, useState } from 'react';
import type { OwnerPatientRow, Lang } from '../client';
import { useSession } from '../session';
import { useQuery } from '../query';
import { Link, navigate, paths, useSearchParam } from '../router';
import { ConsentChip, LanguageChip } from '../ui/chips';
import { Icon } from '../ui/Icon';
import { Button, Card, EmptyState, ErrorState, inputClass, ListSkeleton, PageTitle } from '../ui/kit';
import { useUrgent } from '../shell/urgentContext';
import AddPatientSheet from './AddPatientSheet';

type Filter = 'all' | 'active' | 'waiting' | 'flags';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'waiting', label: 'Waiting for consent' },
  { key: 'flags', label: 'Open flags' },
];

/** "Active" = the patient has agreed to messages. Search is by name or the last 4 digits of the phone. */
export function filterPatients(rows: OwnerPatientRow[], query: string, filter: Filter, flagged: ReadonlySet<string>): OwnerPatientRow[] {
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  return rows.filter((p) => {
    if (q && !(p.name.toLowerCase().includes(q) || (digits.length > 0 && p.last4.includes(digits.slice(-4))))) return false;
    if (filter === 'active') return p.consent === 'given';
    if (filter === 'waiting') return p.consent === 'pending';
    if (filter === 'flags') return flagged.has(p.id);
    return true;
  });
}

function Adherence({ p }: { p: OwnerPatientRow }) {
  if (!p.adherence) return <span className="text-sm text-muted">Not shared</span>;
  if (!p.adherence.scheduled) return <span className="text-sm text-muted">No doses yet</span>;
  const pct = Math.round((p.adherence.taken / p.adherence.scheduled) * 100);
  return <span className="num text-sm font-medium text-ink">{pct}% <span className="text-muted">taken</span></span>;
}

export default function Patients() {
  const { clinic } = useSession();
  const q = useQuery<{ patients: OwnerPatientRow[] }>('/api/patients');
  const urgent = useUrgent();
  const initial = useSearchParam('q');
  const [query, setQuery] = useState(initial);
  const [filter, setFilter] = useState<Filter>('all');
  const [adding, setAdding] = useState(false);
  const flagged = useMemo(() => new Set((urgent?.inbox.data?.flags ?? []).flatMap((f) => (f.patient ? [f.patient.id] : []))), [urgent?.inbox.data]);
  const rows = useMemo(() => filterPatients(q.data?.patients ?? [], query, filter, flagged), [q.data, query, filter, flagged]);
  const languages: Lang[] = clinic?.languages.length ? clinic.languages : ['en', 'hi'];

  return (
    <div>
      <PageTitle aside={<Button variant="secondary" icon="plus" onClick={() => setAdding(true)}>Add patient</Button>}>Patients</PageTitle>
      <div className="mb-3">
        <label htmlFor="patient-search" className="sr-only">Search by name or last 4 digits</label>
        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
          <input id="patient-search" type="search" className={`${inputClass()} pl-10`} placeholder="Name or last 4 digits" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter patients">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)} className={`min-h-12 rounded-full border px-4 text-base font-medium ${filter === f.key ? 'border-primary bg-primary text-white' : 'border-slate-300 bg-surface text-muted hover:bg-surface-muted'}`}>{f.label}</button>
        ))}
      </div>

      {q.loading && <ListSkeleton />}
      {q.error && !q.data && <ErrorState kind={q.error} onRetry={() => void q.refresh()} />}
      {q.data && q.data.patients.length === 0 && <EmptyState icon="patients" title="Patients appear after your first prescription" action={<Button icon="plus" onClick={() => setAdding(true)}>Add patient</Button>}>You can also add a patient now and prescribe later.</EmptyState>}
      {q.data && q.data.patients.length > 0 && rows.length === 0 && <EmptyState icon="search" title="No patient matches">Try the first letters of the name, or the last 4 digits of the phone.</EmptyState>}
      {rows.length > 0 && (
        <Card className="p-2">
          <ul className="divide-y divide-line">
            {rows.map((p) => (
              <li key={p.id}>
                <Link to={paths.patient(p.id)} className="flex min-h-16 items-center gap-3 rounded-lg px-2 py-3 hover:bg-surface-muted">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 truncate text-lg font-medium text-ink">{p.name}{flagged.has(p.id) && <span className="inline-flex items-center gap-1 rounded-full bg-urgent-soft px-2 py-0.5 text-sm font-medium text-rose-700"><Icon name="alert" className="h-4 w-4" />Open flag</span>}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="num text-sm text-muted">••••{p.last4}</span>
                      <LanguageChip language={p.language} />
                      <ConsentChip consent={p.consent} />
                    </div>
                  </div>
                  <Adherence p={p} />
                  <Icon name="chevron" className="text-subtle" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {adding && <AddPatientSheet languages={languages} onClose={() => setAdding(false)} onAdded={(p) => { setAdding(false); void q.refresh(); navigate(paths.patient(p.id)); }} />}
    </div>
  );
}
