import { useMemo, useState } from 'react';
import { patients as patientsApi, messageFor, type Identity, type Lang } from '../client';
import { useOnline, useQuery } from '../query';
import { useSearchParam } from '../router';
import { ConsentChip, LanguageChip } from '../ui/chips';
import { Button, Card, EmptyState, ErrorState, ListSkeleton, PageTitle, inputClass } from '../ui/kit';
import { Icon } from '../ui/Icon';
import AddPatientSheet from './AddPatientSheet';

/**
 * Front-desk lite (PRODUCT_PLAN 3.1): add or find patients and manage today's list. Only T0 is ever requested or rendered:
 * name, last 4 digits, language, consent. These screens use no clinical endpoint, so no clinical data can be in the page.
 */
const LANGS: Lang[] = ['en', 'hi', 'te', 'ta', 'kn'];

export function DeskRow({ p, action }: { p: Identity; action: React.ReactNode }) {
  return (
    <li className="flex min-h-16 flex-wrap items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-lg font-medium">{p.name}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5"><span className="num text-sm text-muted">••••{p.last4}</span><LanguageChip language={p.language} /><ConsentChip consent={p.consent} /></div>
      </div>
      {action}
    </li>
  );
}

export function DeskToday({ languages }: { languages?: Lang[] }) {
  const online = useOnline();
  const q = useQuery<{ patients: Identity[] }>('/api/today', { every: 30_000 });
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function remove(id: string) {
    const r = await patientsApi.removeFromToday(id);
    if (!r.ok) setError(messageFor(r.error));
    void q.refresh();
  }
  return (
    <div>
      <PageTitle aside={<Button variant="primary" icon="plus" onClick={() => setAdding(true)} disabled={!online}>Add patient</Button>}>Today’s list</PageTitle>
      {q.loading && <ListSkeleton />}
      {q.error && !q.data && <ErrorState kind={q.error} onRetry={() => void q.refresh()} />}
      {error && <p role="alert" className="mb-2 text-base text-rose-700">{error}</p>}
      {q.data && q.data.patients.length === 0 && <EmptyState icon="patients" title="Nobody on today’s list yet" action={<Button variant="primary" icon="plus" onClick={() => setAdding(true)}>Add patient</Button>}>Add each patient as they arrive. The doctor sees them here.</EmptyState>}
      {q.data && q.data.patients.length > 0 && (
        <Card className="px-4 py-1"><ul className="divide-y divide-line">{q.data.patients.map((p) => <DeskRow key={p.id} p={p} action={<Button variant="ghost" disabled={!online} aria-label={`Remove ${p.name} from today’s list`} onClick={() => void remove(p.id)}>Remove</Button>} />)}</ul></Card>
      )}
      {adding && <AddPatientSheet languages={languages ?? LANGS} onClose={() => setAdding(false)} onAdded={() => { setAdding(false); void q.refresh(); }} />}
    </div>
  );
}

export function DeskPatients({ languages }: { languages?: Lang[] }) {
  const online = useOnline();
  const q = useQuery<{ patients: Identity[] }>('/api/patients');
  const [query, setQuery] = useState(useSearchParam('q'));
  const [adding, setAdding] = useState(false);
  const rows = useMemo(() => {
    const s = query.trim().toLowerCase();
    const digits = s.replace(/\D/g, '');
    return (q.data?.patients ?? []).filter((p) => !s || p.name.toLowerCase().includes(s) || (digits.length > 0 && p.last4.includes(digits.slice(-4))));
  }, [q.data, query]);
  async function add(id: string) {
    await patientsApi.addToToday(id);
    void q.refresh();
  }
  return (
    <div>
      <PageTitle aside={<Button icon="plus" onClick={() => setAdding(true)} disabled={!online}>Add patient</Button>}>Find a patient</PageTitle>
      <label htmlFor="desk-search" className="sr-only">Search by name or last 4 digits</label>
      <div className="relative mb-4">
        <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
        <input id="desk-search" type="search" className={`${inputClass()} pl-10`} placeholder="Name or last 4 digits" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {q.loading && <ListSkeleton />}
      {q.error && !q.data && <ErrorState kind={q.error} onRetry={() => void q.refresh()} />}
      {q.data && rows.length === 0 && <EmptyState icon="search" title={q.data.patients.length ? 'No patient matches' : 'No patients yet'}>{q.data.patients.length ? 'Check the spelling or the last 4 digits, or add them as a new patient.' : 'Add the first patient to get started.'}</EmptyState>}
      {rows.length > 0 && <Card className="px-4 py-1"><ul className="divide-y divide-line">{rows.map((p) => <DeskRow key={p.id} p={p} action={p.onToday ? <span className="text-base font-medium text-primary">On today’s list</span> : <Button disabled={!online} onClick={() => void add(p.id)}>Add to today</Button>} />)}</ul></Card>}
      {adding && <AddPatientSheet languages={languages ?? LANGS} onClose={() => setAdding(false)} onAdded={() => { setAdding(false); void q.refresh(); }} />}
    </div>
  );
}
