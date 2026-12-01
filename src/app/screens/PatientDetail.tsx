import { useState } from 'react';
import { NOTE_GROUPS, NOTE_LABEL } from '../../lib/consult';
import { hasDetails } from '../../lib/details';
import { lifecycle, messageFor, type DoseDay, type Plan, type PatientDetail as Detail, type Thread } from '../client';
import { clock, dayMonth, firstName, itemSummary } from '../logic/labels';
import { useOnline, useQuery } from '../query';
import { Link, paths } from '../router';
import { useSession } from '../session';
import { ConsentChip, LanguageChip, SharingChip } from '../ui/chips';
import { Icon } from '../ui/Icon';
import { Banner, Button, Card, Chip, EmptyState, ErrorState, LinkButton, ListSkeleton, SectionTitle } from '../ui/kit';
import StopSheet from './StopSheet';

type Tab = 'plan' | 'health' | 'doses' | 'visits' | 'messages';
const TABS: { key: Tab; label: string }[] = [{ key: 'plan', label: 'Plan' }, { key: 'health', label: 'Health' }, { key: 'doses', label: 'Doses' }, { key: 'visits', label: 'Visits' }, { key: 'messages', label: 'Messages' }];

/** Why hidden data is hidden: always said, never an empty list that looks like an error (01-features C2). */
export function NotSharedNote({ name, what }: { name: string; what: string }) {
  return (
    <Banner tone="neutral" icon="ban" role="status">
      <b>{firstName(name)} hasn’t shared this with your clinic.</b> {what} You still see the prescriptions you wrote. Only the patient can change this.
    </Banner>
  );
}

const STATUS: Record<Plan['status'], { word: string; tone: 'good' | 'neutral' | 'warn' | 'bad' }> = {
  active: { word: 'Active', tone: 'good' },
  pending_send: { word: 'Waiting to send', tone: 'warn' },
  superseded: { word: 'Replaced', tone: 'neutral' },
  stopped: { word: 'Stopped', tone: 'bad' },
  completed: { word: 'Completed', tone: 'neutral' },
  cancelled: { word: 'Cancelled', tone: 'neutral' },
};

function PlanCard({ plan, byId }: { plan: Plan; byId: Map<string, Plan> }) {
  const s = STATUS[plan.status];
  const replaced = plan.supersedesId ? byId.get(plan.supersedesId) : undefined;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-lg font-semibold">Version {plan.version}</h3>
        <Chip tone={s.tone}>{s.word}</Chip>
        {plan.remindersStoppedAt && <Chip tone="warn">Reminders stopped</Chip>}
        <span className="ml-auto text-sm text-muted">{plan.doctor} · {dayMonth(plan.confirmedAt)}</span>
      </div>
      {plan.supersedesId && <p className="mt-1 text-sm text-muted">Replaces version {replaced?.version ?? 'earlier'}{replaced ? ` from ${dayMonth(replaced.confirmedAt)}` : ''}.</p>}
      <ul className="mt-3 space-y-3">
        {plan.items.map((i) => (
          <li key={i.id} className="flex gap-3">
            <Icon name={i.type === 'medicine' ? 'pill' : i.type === 'followup' ? 'calendar' : 'check'} className="mt-1 h-5 w-5 text-subtle" />
            <div className="min-w-0">
              <p className="text-base font-medium">{i.name}{i.brand ? <span className="font-normal text-muted"> ({i.brand})</span> : null}</p>
              <p className="num text-sm text-muted">{itemSummary(i) || (i.type === 'followup' ? 'Follow-up' : '')}</p>
              {i.notes && <p className="text-sm text-muted">{i.notes}</p>}
            </div>
          </li>
        ))}
      </ul>
      {!plan.planSentAt && plan.status !== 'cancelled' && <p className="mt-3 text-sm text-amber-800">Not sent to the patient yet.</p>}
    </Card>
  );
}

const MARK: { key: keyof Pick<DoseDay, 'taken' | 'late' | 'missed' | 'pending'>; sym: string; word: string; cls: string }[] = [
  { key: 'taken', sym: '✓', word: 'taken', cls: 'text-primary' },
  { key: 'late', sym: 'L', word: 'late', cls: 'text-amber-800' },
  { key: 'missed', sym: '✗', word: 'missed', cls: 'text-urgent' },
  { key: 'pending', sym: '·', word: 'due', cls: 'text-subtle' },
];

export function DosesTab({ detail }: { detail: Detail }) {
  const { patient, doses } = detail;
  if (!doses) return <NotSharedNote name={patient.name} what="Doses and adherence are hidden." />;
  if (!doses.days.some((d) => d.taken + d.late + d.missed + d.pending + d.skipped > 0)) return <EmptyState icon="pill" title="No doses in the last 7 days">Doses appear here once a plan with reminders has been sent.</EmptyState>;
  const { taken, scheduled } = doses.totals;
  return (
    <Card>
      <p className="text-base">Last 7 days: <b className="num">{taken} of {scheduled}</b> taken{scheduled ? <span className="num"> · {Math.round((taken / scheduled) * 100)}%</span> : null}</p>
      <ul className="mt-3 grid grid-cols-7 gap-1 text-center" aria-label="Doses by day">
        {doses.days.map((d) => (
          <li key={d.date} className="rounded-lg bg-surface-muted px-1 py-2">
            <p className="text-xs text-muted">{new Date(`${d.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' })}</p>
            <p className="text-xs text-subtle">{new Date(`${d.date}T00:00:00`).getDate()}</p>
            <div className="mt-1 space-y-0.5">
              {MARK.filter((m) => d[m.key] > 0).map((m) => <p key={m.key} className={`num text-sm font-semibold ${m.cls}`}>{m.sym}{d[m.key]}<span className="sr-only"> {m.word}</span></p>)}
              {d.skipped > 0 && <p className="num text-sm font-semibold text-muted">–{d.skipped}<span className="sr-only"> skipped</span></p>}
              {!MARK.some((m) => d[m.key] > 0) && d.skipped === 0 && <p className="text-sm text-subtle" aria-label="none">─</p>}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">✓ taken · L late · ✗ missed · · due · ─ none</p>
    </Card>
  );
}

/** The patient's record as this clinic wrote it down: details, then each visit's accepted notes. */
export function HealthTab({ detail }: { detail: Detail }) {
  const { details, visits } = detail.health;
  const facts = [
    details.age !== undefined ? `Age ${details.age}` : 'Age not set',
    details.weightKg !== undefined ? `Weight ${details.weightKg} kg` : 'Weight not set',
    details.heightCm !== undefined ? `Height ${details.heightCm} cm` : 'Height not set',
  ];
  if (!hasDetails(details) && !visits.length) return <EmptyState icon="calendar" title="Nothing recorded yet">Details and consultation notes appear here after a prescription.</EmptyState>;
  return (
    <>
      <Card aria-label="Patient details">
        {details.allergies.length > 0 && <p className="rounded-lg bg-urgent-soft px-2 py-1 text-base font-medium text-rose-800">Allergies: {details.allergies.join(', ')}</p>}
        <p className="num mt-1 text-base">{facts.join(' · ')}</p>
        <p className="mt-1 text-base">Health conditions: {details.conditions.join(', ') || 'not set'}</p>
        {!details.allergies.length && <p className="mt-1 text-base">Allergies: not set</p>}
      </Card>
      {visits.map((v) => (
        <Card key={v.id}>
          <p className="text-sm text-muted">{dayMonth(v.date)} · {v.doctor}</p>
          {NOTE_GROUPS.filter((g) => v.notes.some((n) => n.group === g)).map((g) => (
            <div key={g} className="mt-2">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-subtle">{NOTE_LABEL[g]}</h3>
              <ul>{v.notes.filter((n) => n.group === g).map((n, i) => <li key={i} className="text-base">{n.text}</li>)}</ul>
            </div>
          ))}
        </Card>
      ))}
    </>
  );
}

function MessagesTab({ id, name }: { id: string; name: string }) {
  const q = useQuery<Thread>(`/api/patients/${id}/messages`);
  if (q.loading) return <ListSkeleton rows={3} />;
  if (q.error && !q.data) return <ErrorState kind={q.error} onRetry={() => void q.refresh()} />;
  const msgs = q.data?.messages ?? [];
  return (
    <div className="space-y-3">
      {q.data && !q.data.shared && <NotSharedNote name={name} what="Replies and reminders are hidden. Here are the plans and consent requests your clinic sent." />}
      {msgs.length === 0 ? <EmptyState icon="inbox" title="No messages yet">Messages to and from this patient appear here.</EmptyState> : (
        <ul className="space-y-2">
          {msgs.map((m) => (
            <li key={m.id} className={`max-w-[88%] rounded-xl px-3 py-2 ${m.direction === 'out' ? 'ml-auto bg-primary-soft' : 'bg-surface border border-line'}`}>
              <p className="whitespace-pre-line break-words text-base" lang={m.language}>{m.audio ? '🔊 Voice note' : m.text}</p>
              <p className="mt-1 text-xs text-muted">{m.direction === 'out' ? `${m.sms ? 'SMS to' : 'To'} ${m.to}` : `From ${m.to}`} · {dayMonth(m.sentAt)} {clock(m.sentAt)}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function PatientDetail({ id }: { id: string }) {
  const { me } = useSession();
  const online = useOnline();
  const q = useQuery<Detail>(`/api/patients/${id}/detail`);
  const [tab, setTab] = useState<Tab>('plan');
  const [stopping, setStopping] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [resumeError, setResumeError] = useState<string | null>(null);

  if (q.loading) return <ListSkeleton rows={3} />;
  if (!q.data) return <ErrorState kind={q.error ?? 'server'} onRetry={() => void q.refresh()} />;
  const d = q.data;
  const p = d.patient;
  const byId = new Map(d.plans.map((x) => [x.id, x]));
  const current = d.plans.filter((x) => x.status === 'active' || x.status === 'pending_send');
  const done = !!p.deceasedAt;

  async function resume(decision: 'resume' | 'stop' = 'resume') {
    setResumeError(null);
    if (!p.pause) return;
    const r = await lifecycle.resolvePause(p.pause.actionId, decision);
    if (r.ok) return void q.refresh();
    setResumeError(messageFor(r.error));
  }

  return (
    <div className="space-y-4">
      <div>
        <Link to={paths.patients()} className="mb-2 inline-flex min-h-12 items-center gap-1 text-base font-medium text-primary"><Icon name="back" /> Patients</Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-semibold">{p.name}</h1>
            <p className="num mt-1 text-base text-muted">{p.phone} · ends ••••{p.last4}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <LanguageChip language={p.language} />
              <ConsentChip consent={p.consent} />
              <SharingChip sharing={p.sharing} name={p.name} />
              {p.partner && p.partner.status !== 'none' && <Chip tone={p.partner.status === 'active' ? 'good' : 'neutral'} icon="users">Helper{p.partner.name ? ` ${p.partner.name}` : ''}: {({ awaiting_patient: 'waiting for the patient', awaiting_partner: 'waiting for the helper', active: 'active', stopped: 'stopped', none: '' })[p.partner.status]}</Chip>}
              {!p.canRead && <Chip tone="info">Reads: No</Chip>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {!done && <LinkButton to={paths.new()} variant="primary" icon="mic">New prescription</LinkButton>}
            {!done && me?.role === 'OWNER' && <Button icon="pause" onClick={() => setStopping(true)} disabled={!online}>Stop or pause…</Button>}
          </div>
        </div>
      </div>

      {done && <Banner tone="neutral" icon="ban" role="status">Marked as deceased. Nothing is sent to this patient or their helper.</Banner>}
      {!done && p.pause && (
        <Banner tone="warn" icon="pause" role="status" action={<span className="flex gap-2"><Button onClick={() => void resume()} disabled={!online}>Resume reminders</Button><Button variant="danger" onClick={() => void resume('stop')} disabled={!online}>Stop reminders</Button></span>}>
          Reminders are paused{p.pause.until ? ` until ${new Date(p.pause.until).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}` : ''}.
          {resumeError && <span className="block text-rose-700">{resumeError}</span>}
        </Banner>
      )}
      {toast && <Banner tone="good" icon="check" role="status">{toast}</Banner>}

      <div role="tablist" aria-label="Patient" className="flex flex-wrap gap-1 border-b border-line">
        {TABS.map((t) => (
          <button key={t.key} role="tab" id={`tab-${t.key}`} aria-selected={tab === t.key} aria-controls={`panel-${t.key}`} onClick={() => setTab(t.key)} className={`min-h-12 whitespace-nowrap px-4 text-base font-medium ${tab === t.key ? 'border-b-2 border-primary text-primary' : 'text-muted hover:text-ink'}`}>{t.label}</button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="space-y-3">
        {tab === 'plan' && (current.length ? current.map((x) => <PlanCard key={x.id} plan={x} byId={byId} />) : <EmptyState icon="pill" title="No active plan">{d.plans.length ? 'The earlier plans are under Visits.' : 'Prescribe to create the first plan.'}</EmptyState>)}
        {tab === 'health' && <HealthTab detail={d} />}
        {tab === 'doses' && <DosesTab detail={d} />}
        {tab === 'visits' && (d.plans.length ? <><SectionTitle count={d.plans.length}>Plans written by your clinic</SectionTitle>{d.plans.map((x) => <PlanCard key={x.id} plan={x} byId={byId} />)}</> : <EmptyState icon="calendar" title="No visits yet" />)}
        {tab === 'messages' && <MessagesTab id={p.id} name={p.name} />}
      </div>

      {stopping && me && <StopSheet detail={d} doctor={me.doctor.name} onClose={() => setStopping(false)} onDone={(m) => { setStopping(false); setToast(m); void q.refresh(); }} />}
    </div>
  );
}
