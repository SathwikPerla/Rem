import { useState } from 'react';
import { inbox, messageFor, voiceParts, type FlagDetail as Detail, type Outcome } from '../client';
import { ago, clock, firstName, kindLabel, languageLabel, OUTCOME_LABEL } from '../logic/labels';
import { mobileDigits, telHref } from '../logic/phone';
import { useOnline, useQuery } from '../query';
import { Link, navigate, paths } from '../router';
import { Icon } from '../ui/Icon';
import { Banner, Button, Card, Chip, ErrorState, Field, inputClass, ListSkeleton, Sheet } from '../ui/kit';

/** Mark handled: the outcome is required, and "Other" must say what happened (01-features D2). */
export function ResolveSheet({ flag, initial, onClose, onDone }: { flag: Detail; initial?: Outcome; onClose: () => void; onDone: () => void }) {
  const [outcome, setOutcome] = useState<Outcome | null>(initial ?? null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = outcome !== null && (outcome !== 'other' || note.trim().length > 0);

  async function save() {
    if (!outcome) return;
    setBusy(true);
    const r = await inbox.resolve(flag.id, outcome, note.trim() || undefined);
    setBusy(false);
    if (r.ok) return onDone();
    setError(messageFor(r.error));
  }

  return (
    <Sheet title="Mark handled" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!ok || busy} onClick={() => void save()}>{busy ? 'Please wait…' : 'Mark handled'}</Button></>}>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-base font-medium">What happened?</legend>
        {(Object.keys(OUTCOME_LABEL) as Outcome[]).map((o) => (
          <label key={o} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-3 ${outcome === o ? 'border-primary bg-primary-soft' : 'border-slate-300'}`}>
            <input type="radio" name="outcome" className="h-5 w-5 accent-emerald-700" checked={outcome === o} onChange={() => setOutcome(o)} />
            <span className="text-base">{OUTCOME_LABEL[o]}</span>
          </label>
        ))}
      </fieldset>
      {outcome === 'other' && (
        <div className="mt-4">
          <Field label="What happened?" hint="Kept encrypted, for your clinic only.">
            {(id, d) => <textarea id={id} aria-describedby={d} className={`${inputClass()} min-h-24 py-2`} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-base text-rose-700">{error}</p>}
    </Sheet>
  );
}

function QuickReplies({ flag, onSent }: { flag: Detail; onSent: () => void }) {
  const online = useOnline();
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentText, setSentText] = useState<string | null>(null);
  const first = firstName(flag.patient?.name ?? 'the patient');
  const phone = flag.patient ? mobileDigits(flag.patient.phone) : null;

  if (!flag.quickReplies.length) {
    return (
      <Card>
        <h3 className="text-lg font-semibold">Reply</h3>
        <p className="mt-1 text-base text-muted">It has been more than 24 hours since {first} wrote, so Rem cannot send a message now. <b>Call instead.</b></p>
        {phone && <a href={telHref(phone)} className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-lg bg-primary px-4 text-base font-medium text-white"><Icon name="phone" /> Call {first}</a>}
      </Card>
    );
  }

  async function send() {
    if (!pick) return;
    setBusy(true);
    setError(null);
    const r = await inbox.quickReply(flag.id, pick);
    setBusy(false);
    if (!r.ok) return setError(messageFor(r.error));
    setSentText(r.data.text);
    setPick(null);
    onSent();
  }

  const chosen = flag.quickReplies.find((q) => q.key === pick);
  return (
    <Card>
      <h3 className="text-lg font-semibold">Reply to {first}</h3>
      <p className="mt-1 text-sm text-muted">Fixed messages, already translated. {first} gets it in {flag.patient?.language ? languageLabel(flag.patient.language) : 'their language'}. Open until {flag.windowClosesAt ? clock(flag.windowClosesAt) : '—'} today.</p>
      <fieldset className="mt-3 space-y-2">
        <legend className="sr-only">Quick replies</legend>
        {flag.quickReplies.map((q) => (
          <label key={q.key} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 ${pick === q.key ? 'border-primary bg-primary-soft' : 'border-slate-300'}`}>
            <input type="radio" name="quick" className="h-5 w-5 accent-emerald-700" checked={pick === q.key} onChange={() => setPick(q.key)} />
            <span className="text-base">{q.label}</span>
          </label>
        ))}
      </fieldset>
      {chosen && <div className="mt-3"><p className="text-sm text-muted">{first} will receive:</p><p lang={flag.patient?.language ?? undefined} className="mt-1 rounded-lg bg-surface-muted p-3 text-lg">{chosen.preview}</p></div>}
      {sentText && <p role="status" className="mt-3 rounded-lg bg-primary-soft p-3 text-base text-emerald-900">Sent: “{sentText}”</p>}
      {error && <p role="alert" className="mt-3 text-base text-rose-700">{error}</p>}
      <Button className="mt-3 w-full sm:w-auto" variant="primary" icon="check" disabled={!pick || busy || !online} onClick={() => void send()}>{busy ? 'Sending…' : `Send to ${first}`}</Button>
    </Card>
  );
}

export default function FlagDetail({ id }: { id: string }) {
  const online = useOnline();
  const q = useQuery<{ flag: Detail }>(`/api/inbox/${id}`);
  const [resolving, setResolving] = useState<Outcome | 'open' | null>(null);
  const [called, setCalled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (q.loading) return <ListSkeleton rows={2} />;
  if (!q.data) return <ErrorState kind={q.error ?? 'server'} onRetry={() => void q.refresh()} />;
  const f = q.data.flag;
  const urgent = f.priority === 'P0';
  const first = firstName(f.patient?.name ?? 'the patient');
  const phone = f.patient ? mobileDigits(f.patient.phone) : null;
  const partner = f.patient?.partner;
  const partnerPhone = partner?.phone ? mobileDigits(partner.phone) : null;
  const closed = f.resolvedAt !== null;

  async function acknowledge() {
    setBusy(true);
    setError(null);
    const r = await inbox.acknowledge(f.id);
    setBusy(false);
    if (!r.ok) return setError(messageFor(r.error));
    void q.refresh();
  }

  return (
    <div className="space-y-4">
      <Link to={paths.inbox()} className="inline-flex min-h-12 items-center gap-1 text-base font-medium text-primary lg:hidden"><Icon name="back" /> Inbox</Link>

      <Card className={urgent && !closed ? 'on-urgent border-urgent bg-urgent text-white' : ''}>
        <div className="flex flex-wrap items-center gap-2">
          {urgent ? <Icon name="siren" className="h-6 w-6" /> : null}
          <h1 className="text-xl font-semibold">{urgent ? 'URGENT · ' : ''}{kindLabel(f.kind)}</h1>
          <span className={`ml-auto text-sm ${urgent && !closed ? 'text-rose-100' : 'text-muted'}`}>{ago(f.at)}</span>
        </div>
        {f.patient && <p className="mt-2 text-lg">{f.patient.name !== '' ? <Link to={paths.patient(f.patient.id)} className="font-medium underline">{f.patient.name}</Link> : 'A patient'}{f.patient.language && <span className={`ml-2 text-base ${urgent && !closed ? 'text-rose-100' : 'text-muted'}`}>{languageLabel(f.patient.language)}</span>}</p>}
        {f.text && (
          <div className={`mt-3 rounded-lg p-3 ${urgent && !closed ? 'bg-urgent-strong' : 'bg-surface-muted'}`}>
            {voiceParts(f.text).label && <p className={`mb-1 text-sm font-medium ${urgent && !closed ? 'text-rose-100' : 'text-muted'}`}>{voiceParts(f.text).label}</p>}
            <p lang={f.patient?.language ?? undefined} className="whitespace-pre-line break-words text-lg">“{voiceParts(f.text).body}”</p>
          </div>
        )}
        {urgent && !closed && <p className="mt-3 text-base">If this may be an emergency, call 108 (ambulance). Rem has already told {first} to call 108{f.kind === 'self_harm' ? ' and Tele-MANAS 14416' : ''}.</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {f.acknowledgedAt && <Chip tone="info" icon="check">{f.acknowledgedBy ?? 'Someone'} is on it · {ago(f.acknowledgedAt)}</Chip>}
          {closed && f.outcome && <Chip tone="good" icon="checkCircle">Handled: {OUTCOME_LABEL[f.outcome]}</Chip>}
        </div>
      </Card>

      {!closed && (
        <div className="flex flex-wrap gap-2">
          {!f.acknowledgedAt && <Button variant={urgent ? 'urgent' : 'primary'} className="min-h-14 flex-1 text-lg sm:flex-none" icon="check" onClick={() => void acknowledge()} disabled={busy || !online}>I’m on it</Button>}
          {phone && <a href={telHref(phone)} onClick={() => setCalled(true)} className="inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-lg font-medium text-white hover:bg-primary-hover sm:flex-none"><Icon name="phone" /> Call {first}</a>}
          {partner && partnerPhone && <a href={telHref(partnerPhone)} onClick={() => setCalled(true)} className="inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-surface px-5 text-lg font-medium text-ink hover:bg-surface-muted sm:flex-none"><Icon name="phone" /> Call {partner.name ?? 'helper'}</a>}
        </div>
      )}
      {error && <p role="alert" className="text-base text-rose-700">{error}</p>}
      {called && !closed && <Banner tone="info" icon="phone" role="status" action={<Button onClick={() => setResolving('called_patient')}>Mark handled: called</Button>}>Did you reach {first}? Close this with the outcome when you are done.</Banner>}

      {!closed && f.kind === 'pause_due' && f.patient && <Banner tone="warn" icon="pause" action={<Link to={paths.patient(f.patient.id)} className="inline-flex min-h-12 items-center rounded-lg border border-slate-300 bg-surface px-4 font-medium">Resume or stop</Link>}>The pause for {first} has ended. Resume or stop the reminders.</Banner>}
      {!closed && f.patient && f.kind !== 'pause_due' && ['emergency', 'self_harm', 'question', 'directed', 'voice'].includes(f.kind) && <QuickReplies flag={f} onSent={() => void q.refresh()} />}

      {!closed && <Button className="w-full sm:w-auto" icon="checkCircle" onClick={() => setResolving('open')} disabled={!online}>Mark handled…</Button>}
      {resolving && <ResolveSheet flag={f} initial={resolving === 'open' ? undefined : resolving} onClose={() => setResolving(null)} onDone={() => { setResolving(null); navigate(paths.inbox()); }} />}
    </div>
  );
}
