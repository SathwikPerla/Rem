import { useMemo, useState } from 'react';
import { voiceParts, type FlagRow, type Inbox as InboxData, type Priority } from '../client';
import { ago, kindLabel, OUTCOME_LABEL, PRIORITY_LABEL } from '../logic/labels';
import { useQuery } from '../query';
import { Link, paths, useRoute } from '../router';
import { Icon } from '../ui/Icon';
import { Chip, EmptyState, ErrorState, ListSkeleton, PageTitle } from '../ui/kit';
import FlagDetail from './FlagDetail';

type Seg = Priority | 'done';
const SEGMENTS: Seg[] = ['P0', 'P1', 'P2', 'P3', 'done'];

function FlagListRow({ f, active }: { f: FlagRow; active: boolean }) {
  const urgent = f.priority === 'P0' && !f.resolvedAt;
  return (
    <li>
      <Link to={paths.inbox(f.id)} aria-current={active ? 'true' : undefined} className={`on-urgent flex min-h-16 items-center gap-3 rounded-xl border px-3 py-3 ${urgent ? 'border-urgent bg-urgent text-white hover:bg-urgent-strong' : `bg-surface hover:bg-surface-muted ${active ? 'border-primary ring-1 ring-primary' : 'border-line'}`}`}>
        <Icon name={urgent ? 'siren' : f.priority === 'P1' ? 'helpCircle' : f.priority === 'P2' ? 'x' : 'alert'} className="h-6 w-6" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold">{urgent ? 'URGENT · ' : ''}{kindLabel(f.kind)}{f.patient ? ` · ${f.patient.name}` : ''}</p>
          {f.text && <p className={`truncate text-sm ${urgent ? 'text-rose-100' : 'text-muted'}`}>{voiceParts(f.text).label ? '🎙 ' : ''}“{voiceParts(f.text).body}”</p>}
          <p className={`mt-0.5 text-sm ${urgent ? 'text-rose-100' : 'text-subtle'}`}>{ago(f.at)}{f.resolvedAt && f.outcome ? ` · ${OUTCOME_LABEL[f.outcome]}` : ''}</p>
        </div>
        {f.acknowledgedAt && !f.resolvedAt && <Chip tone="info">On it</Chip>}
        <Icon name="chevron" className="h-5 w-5 opacity-70" />
      </Link>
    </li>
  );
}

export default function Inbox() {
  const route = useRoute();
  const id = route.name === 'inbox' ? route.id : undefined;
  const open = useQuery<InboxData>('/api/inbox', { every: 20_000 });
  const done = useQuery<InboxData>('/api/inbox?state=done');
  const [picked, setPicked] = useState<Seg | null>(null);
  const counts = open.data?.counts;
  const first: Seg = counts ? (SEGMENTS.find((s) => s !== 'done' && counts[s] > 0) ?? 'P0') : 'P0';
  const ofId = open.data?.flags.find((f) => f.id === id)?.priority;
  const seg = picked ?? ofId ?? first;
  const rows = useMemo(() => (seg === 'done' ? done.data?.flags : open.data?.flags.filter((f) => f.priority === seg)) ?? [], [seg, open.data, done.data]);
  const q = seg === 'done' ? done : open;

  return (
    <div>
      <div className={id ? 'hidden lg:block' : ''}><PageTitle>Inbox</PageTitle></div>
      <div className="lg:grid lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:gap-6">
        <div className={id ? 'hidden lg:block' : ''}>
          <div role="tablist" aria-label="Inbox sections" className="mb-3 flex gap-1 overflow-x-auto">
            {SEGMENTS.map((s) => {
              const n = s === 'done' ? undefined : counts?.[s];
              return (
                <button key={s} role="tab" aria-selected={seg === s} onClick={() => setPicked(s)} className={`inline-flex min-h-12 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-base font-medium ${seg === s ? 'border-primary bg-primary text-white' : 'border-slate-300 bg-surface text-muted hover:bg-surface-muted'}`}>
                  {s === 'P0' && <Icon name="siren" className="h-4 w-4" />}
                  {s === 'done' ? 'Done' : PRIORITY_LABEL[s]}
                  {n !== undefined && n > 0 && <span className={`num rounded-full px-1.5 text-sm ${seg === s ? 'bg-white/25' : s === 'P0' ? 'bg-urgent text-white' : 'bg-slate-200 text-muted'}`}>{s === 'P0' ? '!' : ''}{n}</span>}
                </button>
              );
            })}
          </div>
          {q.loading && <ListSkeleton />}
          {q.error && !q.data && <ErrorState kind={q.error} onRetry={() => void q.refresh()} />}
          {q.data && rows.length === 0 && <EmptyState title={seg === 'done' ? 'Nothing closed in the last 14 days' : 'Nothing needs you'}>{seg === 'P0' ? 'No urgent messages. You will be told at once if one arrives.' : 'This list is clear.'}</EmptyState>}
          {rows.length > 0 && <ul className="space-y-2">{rows.map((f) => <FlagListRow key={f.id} f={f} active={f.id === id} />)}</ul>}
        </div>
        <div className={id ? '' : 'hidden lg:block'}>
          {id ? <FlagDetail key={id} id={id} /> : <EmptyState icon="inbox" title="Select a message">Choose a message on the left to read and answer it.</EmptyState>}
        </div>
      </div>
    </div>
  );
}
