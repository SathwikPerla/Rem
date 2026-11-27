import { useSession } from '../session';
import type { Overview } from '../client';
import { firstName, longDate, ago, kindLabel } from '../logic/labels';
import { useQuery } from '../query';
import { Link, paths } from '../router';
import { Icon } from '../ui/Icon';
import { Banner, Card, EmptyState, ErrorState, LinkButton, ListSkeleton, PageTitle, SectionTitle, Skeleton } from '../ui/kit';
import { ConsentChip, LanguageChip } from '../ui/chips';

function Tile({ value, label, icon, tone = 'neutral', to }: { value: number | string; label: string; icon: 'check' | 'x' | 'helpCircle' | 'siren'; tone?: 'neutral' | 'bad'; to?: string }) {
  const inner = (
    <>
      <span className="flex items-center gap-2"><span className={`num text-3xl font-semibold ${tone === 'bad' ? 'text-urgent' : 'text-ink'}`}>{value}</span><Icon name={icon} className={`h-5 w-5 ${tone === 'bad' ? 'text-urgent' : 'text-subtle'}`} /></span>
      <span className="text-sm text-muted">{label}</span>
    </>
  );
  const cls = `flex min-h-20 flex-col justify-center rounded-xl border bg-surface p-3 shadow-sm ${tone === 'bad' ? 'border-rose-300' : 'border-line'}`;
  return to ? <Link to={to} className={`${cls} hover:bg-surface-muted`}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

function Row({ to, title, sub, right }: { to: string; title: string; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <li>
      <Link to={to} className="flex min-h-14 items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface-muted">
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-medium text-ink">{title}</p>
          {sub && <div className="mt-1 text-sm text-muted">{sub}</div>}
        </div>
        {right}
        <Icon name="chevron" className="h-5 w-5 text-subtle" />
      </Link>
    </li>
  );
}

export default function Today() {
  const { me } = useSession();
  const q = useQuery<Overview>('/api/overview', { every: 30_000 });
  const o = q.data;

  return (
    <div className="space-y-5">
      <PageTitle aside={<LinkButton to={paths.new()} variant="primary" icon="mic" className="hidden lg:inline-flex">New prescription</LinkButton>}>
        <span className="block text-sm font-normal text-muted">{longDate()}</span>
        Hello, {me ? firstName(me.doctor.name.replace(/^Dr\.?\s*/i, '') || me.doctor.name) : ''}
      </PageTitle>

      {q.loading && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}</div>
          <ListSkeleton rows={3} />
        </div>
      )}
      {q.error && !o && <ErrorState kind={q.error} onRetry={() => void q.refresh()} />}
      {q.error && o && <Banner tone="warn" icon="alert" role="status" action={<button className="min-h-11 px-3 font-medium underline" onClick={() => void q.refresh()}>Try again</button>}>Could not refresh. Showing what was loaded {q.updatedAt ? ago(new Date(q.updatedAt).toISOString()) : 'earlier'}.</Banner>}

      {o && (
        <>
          {o.urgent.open > 0 && (
            <Card className="border-rose-300 bg-urgent-soft">
              <p className="flex items-center gap-2 text-lg font-semibold text-rose-800"><Icon name="siren" /> {o.urgent.open} urgent {o.urgent.open === 1 ? 'message' : 'messages'}{o.urgent.unacknowledged ? ` · ${o.urgent.unacknowledged} not yet acknowledged` : ''}</p>
              <ul className="mt-2">{o.urgent.items.map((f) => <Row key={f.id} to={paths.inbox(f.id)} title={f.patient || 'A patient'} sub={`${ago(f.at)} · ${f.acknowledged ? 'you are on it' : 'needs you now'}`} />)}</ul>
            </Card>
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile value={o.numbers.sent} label="Plans sent today" icon="check" />
            <Tile value={o.numbers.missed} label="Missed doses today" icon="x" to={paths.inbox()} />
            <Tile value={o.numbers.questions} label="Questions" icon="helpCircle" to={paths.inbox()} />
            <Tile value={o.inbox.P0} label="Urgent" icon="siren" tone={o.inbox.P0 ? 'bad' : 'neutral'} to={paths.inbox()} />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-5">
              <section>
                <SectionTitle count={o.waitingForConsent.length + o.heldPlans.length + o.inbox.P3}>Needs you</SectionTitle>
                {o.waitingForConsent.length + o.heldPlans.length + o.inbox.P3 === 0 ? (
                  <Card><p className="flex items-center gap-2 text-base text-muted"><Icon name="checkCircle" className="text-primary" /> Nothing needs you right now.</p></Card>
                ) : (
                  <Card className="p-2">
                    <ul>
                      {o.heldPlans.map((h) => <Row key={h.visitId} to={paths.patient(h.patientId)} title={h.name} sub={`Plan held until the patient agrees · ${h.hours} h`} right={<span className="rounded-full bg-warn-soft px-2.5 py-1 text-sm font-medium text-amber-800">Not sent</span>} />)}
                      {o.waitingForConsent.map((w) => <Row key={w.patientId} to={paths.patient(w.patientId)} title={w.name} sub={`Waiting to agree · ${w.hours} h${w.overdue ? ' · over 24 h, check the number' : ''}`} right={w.overdue ? <span className="rounded-full bg-warn-soft px-2.5 py-1 text-sm font-medium text-amber-800">Over 24 h</span> : undefined} />)}
                      {o.inbox.P3 > 0 && <Row to={paths.inbox()} title={`${o.inbox.P3} admin ${o.inbox.P3 === 1 ? 'item' : 'items'}`} sub={`${kindLabel('delivery')}, wrong numbers and declined consent`} />}
                    </ul>
                  </Card>
                )}
              </section>

              <section>
                <SectionTitle count={o.sentToday.length}>Prescribed today</SectionTitle>
                {o.sentToday.length === 0 ? (
                  <EmptyState icon="mic" title="No prescriptions yet today" action={<LinkButton to={paths.new()} variant="primary" icon="mic">New prescription</LinkButton>}>Tap the mic to dictate the first one.</EmptyState>
                ) : (
                  <Card className="p-2">
                    <ul>{o.sentToday.map((s) => <Row key={s.visitId} to={paths.patient(s.patientId)} title={s.name} sub={<span className="flex flex-wrap gap-1.5"><LanguageChip language={s.language} /><ConsentChip consent={s.consent} /></span>} right={<span className="text-sm text-muted">{s.sent ? 'Sent' : 'Held'}</span>} />)}</ul>
                  </Card>
                )}
              </section>
            </div>

            <section>
              <SectionTitle count={o.today.length}>Waiting today (from the front desk)</SectionTitle>
              {o.today.length === 0 ? (
                <EmptyState icon="patients" title="Nobody on today's list">The front desk adds patients here as they arrive. You can also open a patient from Patients.</EmptyState>
              ) : (
                <Card className="p-2">
                  <ul>{o.today.map((p) => <Row key={p.id} to={paths.patient(p.id)} title={p.name} sub={<span className="flex flex-wrap items-center gap-1.5"><span className="num">••••{p.last4}</span><LanguageChip language={p.language} /><ConsentChip consent={p.consent} /></span>} right={p.planToday ? <span className="text-sm text-muted">Prescribed</span> : undefined} />)}</ul>
                </Card>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
