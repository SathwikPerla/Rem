import { useState } from 'react';
import { api, useApi } from './api';
import { Btn, Card, Chip, ErrorLine, Field, Page, State, Table, Td, Tile, ago, inputCls, mins, rupees, secs, useAction, when } from './ui';

// What the API returns. None of it is patient data.
interface Alert { kind: string; detail: string }
interface System {
  scheduler: { lagSeconds: number }; outbox: { queued: number; oldestSeconds: number; stuckSending: number };
  webhook: { backlog: number; oldestSeconds: number; errors24h: number; parked24h: number }; worker: { lastBeatAt: string | null; ageSeconds: number | null }; alerts: Alert[];
}
interface Delivery { attempted: number; delivered: number; failed: number; failureRate: number; alert: boolean; byErrorCode: { code: string; count: number }[]; byClinic: { clinicId: string; name: string; failed: number }[] }
interface Sender { id: string; displayName: string; phoneNumberId: string; qualityRating: string | null; messagingTier: string | null; status: string }
interface Cell { template: string; category: string; language: string; status: string; rejectionReason: string | null; updatedAt: string | null }
interface Templates { cells: Cell[]; languages: { language: string; offered: boolean }[]; alerts: { kind: string; template: string; language: string; status: string }[] }
interface Wa { mode: string; senders: Sender[]; templates: Templates; delivery: Delivery }
interface P0 { flagId: string; clinicId: string; clinic: string; clinicPhone: string | null; ageMinutes: number; escalationLevel: number; onCallRaised: boolean; afterHours: boolean | null; lastAction: { kind: string; at: string } | null }
interface LogRow { id: string; flagId: string; at: string; kind: string; note: string; clinic: string; by: string }
interface ClinicRow { id: string; name: string; city: string | null; phone: string | null; status: string; createdAt: string; patients: number; owners: number; openInvites: number; verification: { outcome: string; checkedAt: string; council: string; registrationNumber: string } | null }

const pct = (r: number) => `${(r * 100).toFixed(1)}%`;

// ───────────── Overview ─────────────
export function OverviewPage() {
  const q = useApi<{ system: System; whatsapp: { mode: string; senders: Sender[]; delivery: Delivery; templateAlerts: Templates['alerts'] }; safety: { open: number; oldestMinutes: number }; clinics: { pending: number; active: number; suspended: number } }>('/overview', 30_000);
  return (
    <Page title="Overview" actions={<Btn tone="plain" onClick={q.reload}>Refresh</Btn>}>
      <State q={q}>{(d) => (
        <>
          {(d.system.alerts.length > 0 || d.whatsapp.templateAlerts.length > 0 || d.whatsapp.delivery.alert) && (
            <div role="alert" className="rounded-xl border border-urgent bg-urgent-soft p-3 text-sm text-urgent">
              <strong>Needs attention:</strong>{' '}
              {[...d.system.alerts.map((a) => `${a.kind.replace(/_/g, ' ')} (${a.detail})`), ...d.whatsapp.templateAlerts.map((a) => `${a.template} ${a.language} ${a.status.toLowerCase()}`), ...(d.whatsapp.delivery.alert ? [`delivery failures ${pct(d.whatsapp.delivery.failureRate)}`] : [])].join(' · ')}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
            <Tile label="Urgent unacknowledged" value={d.safety.open} sub={d.safety.open ? `oldest ${mins(d.safety.oldestMinutes)}` : 'none waiting'} tone={d.safety.open ? 'bad' : 'ok'} />
            <Tile label="Scheduler lag" value={secs(d.system.scheduler.lagSeconds)} sub="oldest due reminder" tone={d.system.alerts.some((a) => a.kind === 'scheduler_lag') ? 'bad' : 'ok'} />
            <Tile label="Outbox" value={d.system.outbox.queued} sub={`oldest ${secs(d.system.outbox.oldestSeconds)}`} tone={d.system.alerts.some((a) => a.kind.startsWith('outbox')) ? 'bad' : 'ok'} />
            <Tile label="Worker" value={d.system.worker.ageSeconds === null ? 'none' : secs(d.system.worker.ageSeconds)} sub="since last heartbeat" tone={d.system.alerts.some((a) => a.kind === 'worker_silent') ? 'bad' : 'ok'} />
            <Tile label="Delivery failures 24 h" value={pct(d.whatsapp.delivery.failureRate)} sub={`${d.whatsapp.delivery.failed} of ${d.whatsapp.delivery.attempted}`} tone={d.whatsapp.delivery.alert ? 'bad' : 'ok'} />
            <Tile label="Webhook errors 24 h" value={d.system.webhook.errors24h} sub={`${d.system.webhook.backlog} waiting`} tone={d.system.webhook.parked24h ? 'bad' : 'ok'} />
            <Tile label="Template alerts" value={d.whatsapp.templateAlerts.length} sub="paused or rejected" tone={d.whatsapp.templateAlerts.length ? 'bad' : 'ok'} />
            <Tile label="Clinics active" value={d.clinics.active} sub={`${d.clinics.pending} pending · ${d.clinics.suspended} suspended`} tone="idle" />
          </div>
          <Card title="WhatsApp numbers">
            <p className="mb-2 text-sm text-muted">Sending mode: <strong>{d.whatsapp.mode}</strong></p>
            {d.whatsapp.senders.length === 0 ? <p className="text-sm text-muted">No sender recorded yet. Add one under WhatsApp.</p> : d.whatsapp.senders.map((s) => <p key={s.id} className="text-sm">{s.displayName}: quality <strong>{s.qualityRating ?? 'unknown'}</strong>, tier {s.messagingTier ?? 'unknown'}</p>)}
          </Card>
        </>
      )}</State>
    </Page>
  );
}

// ───────────── Clinics ─────────────
const STATUS_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'idle'> = { ACTIVE: 'ok', PENDING: 'warn', SUSPENDED: 'bad', OFFBOARDING: 'warn', CLOSED: 'idle' };

export function ClinicsPage() {
  const [status, setStatus] = useState('');
  const [text, setText] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const q = useApi<{ clinics: ClinicRow[] }>(`/clinics?${new URLSearchParams({ ...(status ? { status } : {}), ...(text ? { q: text } : {}) })}`);
  if (open) return <ClinicDetail id={open} back={() => { setOpen(null); q.reload(); }} />;
  return (
    <Page title="Clinics" actions={<Btn onClick={() => setCreating((c) => !c)}>{creating ? 'Close' : 'New clinic'}</Btn>}>
      {creating && <NewClinic done={(id) => { setCreating(false); setOpen(id); }} />}
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="cq">Search clinics</label>
        <input id="cq" className={`${inputCls} max-w-xs`} placeholder="Search name or city" value={text} onChange={(e) => setText(e.target.value)} />
        <label className="sr-only" htmlFor="cs">Status</label>
        <select id="cs" className={`${inputCls} max-w-[11rem]`} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {['PENDING', 'ACTIVE', 'SUSPENDED', 'OFFBOARDING', 'CLOSED'].map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <State q={q} empty={(d) => d.clinics.length === 0 && 'No clinics match. Create the first one with "New clinic".'}>{(d) => (
        <Table head={['Clinic', 'Status', 'Verification', 'Owners', 'Patients', 'Created']}>
          {d.clinics.map((c) => (
            <tr key={c.id}>
              <Td><button className="text-left font-medium text-primary underline" onClick={() => setOpen(c.id)}>{c.name || '(unnamed)'}</button><div className="text-xs text-muted">{c.city ?? ''}</div></Td>
              <Td><Chip tone={STATUS_TONE[c.status] ?? 'idle'}>{c.status.toLowerCase()}</Chip></Td>
              <Td>{c.verification ? <Chip tone={c.verification.outcome === 'VERIFIED' ? 'ok' : 'bad'}>{c.verification.outcome.toLowerCase()}</Chip> : <span className="text-muted">not checked</span>}</Td>
              <Td className="num">{c.owners}{c.openInvites ? <span className="text-xs text-muted"> (+{c.openInvites} invited)</span> : null}</Td>
              <Td className="num">{c.patients}</Td>
              <Td className="text-muted">{ago(c.createdAt)}</Td>
            </tr>
          ))}
        </Table>
      )}</State>
    </Page>
  );
}

function NewClinic({ done }: { done: (id: string) => void }) {
  const [f, setF] = useState({ name: '', city: '', phone: '' });
  const a = useAction(() => undefined);
  return (
    <Card title="New clinic">
      <form className="grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); void a.run(async () => done((await api<{ id: string }>('/clinics', 'POST', { name: f.name, ...(f.city ? { city: f.city } : {}), ...(f.phone ? { phone: f.phone } : {}) })).id)); }}>
        <Field label="Clinic name"><input required minLength={2} className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="City"><input className={inputCls} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
        <Field label="Clinic phone (for urgent calls)"><input inputMode="tel" className={inputCls} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <div className="sm:col-span-3"><Btn type="submit" disabled={a.busy}>Create clinic</Btn> <ErrorLine text={a.error} /></div>
      </form>
    </Card>
  );
}

interface ClinicFull extends ClinicRow { patientsWithReminders: number; failedMessages24h: number; verifications: { id: string; outcome: string; doctorName: string; registrationNumber: string; council: string; notes: string; checkedAt: string; checkedBy: string }[] }

function ClinicDetail({ id, back }: { id: string; back: () => void }) {
  const q = useApi<ClinicFull>(`/clinics/${id}`);
  const [token, setToken] = useState<string | null>(null);
  const [v, setV] = useState({ doctorName: '', registrationNumber: '', council: '', notes: '' });
  const [phone, setPhone] = useState('');
  const [reason, setReason] = useState('');
  const a = useAction(q.reload);
  return (
    <Page title="Clinic" actions={<Btn tone="plain" onClick={back}>Back to clinics</Btn>}>
      <State q={q}>{(c) => (
        <>
          <Card>
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold">{c.name}</h2><Chip tone={STATUS_TONE[c.status] ?? 'idle'}>{c.status.toLowerCase()}</Chip></div>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-4">
              <div><dt className="text-muted">Clinic phone</dt><dd className="num">{c.phone ?? '-'}</dd></div>
              <div><dt className="text-muted">Patients</dt><dd className="num">{c.patients} ({c.patientsWithReminders} with reminders running)</dd></div>
              <div><dt className="text-muted">Failed messages, 24 h</dt><dd className="num">{c.failedMessages24h}</dd></div>
              <div><dt className="text-muted">Owners</dt><dd className="num">{c.owners} active, {c.openInvites} invited</dd></div>
            </dl>
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Verification (checked by a person)">
              {c.verifications.length === 0 ? <p className="mb-3 text-sm text-muted">Not checked yet. Look the registration number up on the council register, then record the result.</p> : (
                <ul className="mb-3 space-y-2 text-sm">{c.verifications.map((x) => (
                  <li key={x.id} className="rounded-lg border border-line p-2"><Chip tone={x.outcome === 'VERIFIED' ? 'ok' : 'bad'}>{x.outcome.toLowerCase()}</Chip> {x.doctorName}, {x.registrationNumber} ({x.council})<div className="text-xs text-muted">by {x.checkedBy}, {when(x.checkedAt)}{x.notes ? ` · ${x.notes}` : ''}</div></li>
                ))}</ul>
              )}
              <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); const outcome = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement).value; void a.run(() => api(`/clinics/${id}/verification`, 'POST', { ...v, outcome })); }}>
                <Field label="Doctor name (as on the register)"><input required minLength={2} className={inputCls} value={v.doctorName} onChange={(e) => setV({ ...v, doctorName: e.target.value })} /></Field>
                <Field label="Registration number"><input required minLength={2} className={inputCls} value={v.registrationNumber} onChange={(e) => setV({ ...v, registrationNumber: e.target.value })} /></Field>
                <Field label="State council or NMC"><input required minLength={2} className={inputCls} value={v.council} onChange={(e) => setV({ ...v, council: e.target.value })} /></Field>
                <Field label="Notes (what you checked)"><input className={inputCls} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
                <div className="flex gap-2"><Btn type="submit" value="VERIFIED" disabled={a.busy}>Verified</Btn><Btn type="submit" tone="danger" value="REJECTED" disabled={a.busy}>Reject</Btn></div>
              </form>
            </Card>
            <Card title="Invite the owner">
              <p className="mb-2 text-sm text-muted">The doctor logs in with this phone number and the one-time invite code. The code is shown once.</p>
              <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { setToken((await api<{ token: string }>(`/clinics/${id}/owner-invite`, 'POST', { phone })).token); setPhone(''); }); }}>
                <Field label="Doctor mobile number"><input required inputMode="tel" className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
                <Btn type="submit" disabled={a.busy}>Send invite</Btn>
              </form>
              {token && <p role="status" className="mt-3 break-all rounded-lg bg-primary-soft p-2 text-sm">Invite code (shown once): <code className="num font-mono">{token}</code></p>}
              <h3 className="mt-5 text-sm font-semibold uppercase tracking-wide text-muted">{c.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}</h3>
              <p className="mb-2 text-sm text-muted">{c.status === 'SUSPENDED' ? 'Doctors can log in again.' : `Doctors are signed out and cannot create plans. Reminders for ${c.patientsWithReminders} patient(s) keep running.`}</p>
              <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void a.run(() => api(`/clinics/${id}/${c.status === 'SUSPENDED' ? 'reactivate' : 'suspend'}`, 'POST', { reason })); }}>
                <Field label="Reason (no patient details)"><input required minLength={5} className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                <Btn type="submit" tone={c.status === 'SUSPENDED' ? 'primary' : 'danger'} disabled={a.busy}>{c.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend clinic'}</Btn>
              </form>
              <ErrorLine text={a.error} />
            </Card>
          </div>
        </>
      )}</State>
    </Page>
  );
}

// ───────────── WhatsApp ─────────────
const CELL_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'idle'> = { APPROVED: 'ok', PENDING: 'warn', DRAFT: 'idle', NOT_SUBMITTED: 'idle', REJECTED: 'bad', PAUSED: 'bad', DISABLED: 'bad' };

export function WhatsAppPage({ role }: { role: string }) {
  const q = useApi<Wa>('/whatsapp', 60_000);
  const manage = role === 'SUPER_ADMIN' || role === 'OPS';
  const [edit, setEdit] = useState<Cell | null>(null);
  const a = useAction(() => { setEdit(null); q.reload(); });
  const [status, setStatus] = useState('APPROVED');
  const [why, setWhy] = useState('');
  return (
    <Page title="WhatsApp health" actions={<Btn tone="plain" onClick={q.reload}>Refresh</Btn>}>
      <State q={q}>{(d) => {
        const langs = d.templates.languages.map((l) => l.language);
        const names = [...new Set(d.templates.cells.map((c) => c.template))];
        return (
          <>
            {d.templates.alerts.map((al) => <p role="alert" key={al.template + al.language} className="rounded-xl border border-urgent bg-urgent-soft p-3 text-sm text-urgent">Template {al.status === 'REJECTED' ? 'rejected' : 'paused'}: <strong>{al.template}</strong> in <strong>{al.language}</strong> ({al.status.toLowerCase()}). Patients in that language get no message outside the 24 h window.</p>)}
            <Card title="Sender numbers">
              <p className="mb-2 text-sm text-muted">Mode: <strong>{d.mode}</strong>. Quality and tier are copied from WhatsApp Manager by hand.</p>
              {d.senders.length === 0 ? <p className="text-sm text-muted">No sender recorded.</p> : <Table head={['Name', 'Number id', 'Quality', 'Tier', 'Status']}>{d.senders.map((s) => <tr key={s.id}><Td>{s.displayName}</Td><Td className="num">{s.phoneNumberId}</Td><Td><Chip tone={s.qualityRating === 'GREEN' ? 'ok' : s.qualityRating ? 'warn' : 'idle'}>{s.qualityRating ?? 'unknown'}</Chip></Td><Td>{s.messagingTier ?? '-'}</Td><Td>{s.status}</Td></tr>)}</Table>}
              {manage && <SenderForm done={q.reload} />}
            </Card>
            <Card title="Templates by language">
              <p className="mb-2 text-sm text-muted">A language is offered to doctors only when all its templates are approved: {d.templates.languages.map((l) => `${l.language} ${l.offered ? 'yes' : 'no'}`).join(' · ')}.</p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[30rem] text-left text-sm">
                  <thead className="text-xs uppercase text-muted"><tr><th className="py-1 pr-2">Template</th>{langs.map((l) => <th key={l} className="px-1">{l}</th>)}</tr></thead>
                  <tbody>{names.map((n) => (
                    <tr key={n} className="border-t border-line"><td className="py-1 pr-2 font-mono text-xs">{n}</td>{langs.map((l) => {
                      const c = d.templates.cells.find((x) => x.template === n && x.language === l);
                      const chip = c && <Chip tone={CELL_TONE[c.status] ?? 'idle'}>{c.status === 'NOT_SUBMITTED' ? 'none' : c.status.toLowerCase()}</Chip>;
                      return <td key={l} className="px-1 py-1">{c ? (manage ? <button title="Change status" onClick={() => { setEdit(c); setStatus(c.status === 'NOT_SUBMITTED' ? 'PENDING' : c.status); }}>{chip}</button> : chip) : <span className="text-subtle">n/a</span>}</td>;
                    })}</tr>
                  ))}</tbody>
                </table>
              </div>
              {edit && (
                <form className="mt-3 flex flex-wrap items-end gap-2 rounded-lg border border-line p-3" onSubmit={(e) => { e.preventDefault(); void a.run(() => api('/whatsapp/templates', 'PUT', { template: edit.template, language: edit.language, status, ...(status === 'REJECTED' && why ? { rejectionReason: why } : {}) })); }}>
                  <strong className="w-full text-sm">{edit.template} · {edit.language}: copy the status from WhatsApp Manager</strong>
                  <Field label="Status"><select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>{['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'PAUSED', 'DISABLED'].map((s) => <option key={s}>{s}</option>)}</select></Field>
                  {status === 'REJECTED' && <Field label="Reason from Meta"><input className={inputCls} value={why} onChange={(e) => setWhy(e.target.value)} /></Field>}
                  <Btn type="submit" disabled={a.busy}>Save</Btn><Btn type="button" tone="plain" onClick={() => setEdit(null)}>Cancel</Btn><ErrorLine text={a.error} />
                </form>
              )}
            </Card>
            <Card title="Delivery, last 24 hours">
              <p className="mb-3 text-sm"><Chip tone={d.delivery.alert ? 'bad' : 'ok'}>{pct(d.delivery.failureRate)} failed</Chip> {d.delivery.failed} of {d.delivery.attempted} outbound messages (alert above 2%).</p>
              {d.delivery.byErrorCode.length === 0 ? <p className="text-sm text-muted">No failures.</p> : (
                <div className="grid gap-4 md:grid-cols-2">
                  <Table head={['Error code', 'Count']}>{d.delivery.byErrorCode.map((c) => <tr key={c.code}><Td className="num">{c.code}</Td><Td className="num">{c.count}</Td></tr>)}</Table>
                  <Table head={['Clinic', 'Failed']}>{d.delivery.byClinic.map((c) => <tr key={c.clinicId}><Td>{c.name}</Td><Td className="num">{c.failed}</Td></tr>)}</Table>
                </div>
              )}
            </Card>
          </>
        );
      }}</State>
    </Page>
  );
}

function SenderForm({ done }: { done: () => void }) {
  const [f, setF] = useState({ phoneNumberId: '', wabaId: '', displayName: '', qualityRating: 'GREEN', messagingTier: '', status: 'active' });
  const a = useAction(done);
  return (
    <details className="mt-3"><summary className="cursor-pointer text-sm font-medium text-primary">Record a number's quality and tier</summary>
      <form className="mt-2 grid gap-2 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); void a.run(() => api('/whatsapp/senders', 'PUT', { ...f, messagingTier: f.messagingTier || null })); }}>
        <Field label="Display name"><input required className={inputCls} value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
        <Field label="Phone number id"><input required minLength={3} className={inputCls} value={f.phoneNumberId} onChange={(e) => setF({ ...f, phoneNumberId: e.target.value })} /></Field>
        <Field label="WABA id"><input required minLength={3} className={inputCls} value={f.wabaId} onChange={(e) => setF({ ...f, wabaId: e.target.value })} /></Field>
        <Field label="Quality rating"><select className={inputCls} value={f.qualityRating} onChange={(e) => setF({ ...f, qualityRating: e.target.value })}>{['GREEN', 'YELLOW', 'RED'].map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Messaging tier"><input className={inputCls} placeholder="TIER_1K" value={f.messagingTier} onChange={(e) => setF({ ...f, messagingTier: e.target.value })} /></Field>
        <Field label="Status"><select className={inputCls} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{['active', 'standby', 'disabled'].map((s) => <option key={s}>{s}</option>)}</select></Field>
        <div className="sm:col-span-3"><Btn type="submit" disabled={a.busy}>Save number</Btn> <ErrorLine text={a.error} /></div>
      </form>
    </details>
  );
}

// ───────────── System ─────────────
export function SystemPage() {
  const q = useApi<System>('/system', 30_000);
  return (
    <Page title="System health" actions={<Btn tone="plain" onClick={q.reload}>Refresh</Btn>}>
      <State q={q}>{(d) => (
        <>
          {d.alerts.length === 0 ? <p className="rounded-xl border border-line bg-primary-soft p-3 text-sm text-primary">✓ All checks pass.</p> : <ul role="alert" className="space-y-1 rounded-xl border border-urgent bg-urgent-soft p-3 text-sm text-urgent">{d.alerts.map((a) => <li key={a.kind}>✗ <strong>{a.kind.replace(/_/g, ' ')}</strong>: {a.detail}</li>)}</ul>}
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3">
            <Tile label="Scheduler lag" value={secs(d.scheduler.lagSeconds)} sub="oldest due reminder (alert over 2 min)" tone={d.alerts.some((a) => a.kind === 'scheduler_lag') ? 'bad' : 'ok'} />
            <Tile label="Outbox queued" value={d.outbox.queued} sub={`oldest ${secs(d.outbox.oldestSeconds)}, ${d.outbox.stuckSending} stuck sending`} tone={d.alerts.some((a) => a.kind.startsWith('outbox')) ? 'bad' : 'ok'} />
            <Tile label="Webhook backlog" value={d.webhook.backlog} sub={`oldest ${secs(d.webhook.oldestSeconds)}`} tone="idle" />
            <Tile label="Webhook errors 24 h" value={d.webhook.errors24h} sub={`${d.webhook.parked24h} gave up`} tone={d.webhook.parked24h ? 'bad' : 'ok'} />
            <Tile label="Worker heartbeat" value={d.worker.ageSeconds === null ? 'none' : `${secs(d.worker.ageSeconds)} ago`} sub={d.worker.lastBeatAt ? when(d.worker.lastBeatAt) : 'the worker has never reported'} tone={d.alerts.some((a) => a.kind === 'worker_silent') ? 'bad' : 'ok'} />
          </div>
        </>
      )}</State>
    </Page>
  );
}

// ───────────── Safety board ─────────────
const KIND: Record<string, string> = { called_reached: 'Called, reached', called_no_answer: 'Called, no answer', left_message: 'Left a message', other: 'Other' };

export function SafetyPage() {
  const q = useApi<{ open: P0[]; log: LogRow[] }>('/safety', 15_000);
  const [sel, setSel] = useState<P0 | null>(null);
  const [kind, setKind] = useState('called_reached');
  const [note, setNote] = useState('');
  const a = useAction(() => { setSel(null); setNote(''); q.reload(); });
  return (
    <Page title="Safety board" actions={<Btn tone="plain" onClick={q.reload}>Refresh</Btn>}>
      <p className="text-sm text-muted">Urgent patient messages nobody at the clinic has acknowledged. Only the clinic, how long it has waited and the escalation step are shown: never a name, phone or message. Call the clinic phone, then log it.</p>
      <State q={q} empty={(d) => d.open.length === 0 && 'No unacknowledged urgent flags. ✓'}>{(d) => (
        <Table head={['Clinic', 'Clinic phone', 'Waiting', 'Step', 'Hours', 'Last action', '']}>
          {d.open.map((f) => (
            <tr key={f.flagId} className={f.ageMinutes >= 30 ? 'bg-urgent-soft' : ''}>
              <Td className="font-medium">{f.clinic}</Td>
              <Td className="num">{f.clinicPhone ? <a className="text-primary underline" href={`tel:${f.clinicPhone}`}>{f.clinicPhone}</a> : <Chip tone="warn">no phone on file</Chip>}</Td>
              <Td className="num"><Chip tone={f.ageMinutes >= 30 ? 'bad' : 'warn'}>{mins(f.ageMinutes)}</Chip></Td>
              <Td className="num">{f.escalationLevel} of 5{f.onCallRaised ? ' · on-call raised' : ''}</Td>
              <Td>{f.afterHours === null ? '-' : f.afterHours ? 'after hours' : 'clinic hours'}</Td>
              <Td>{f.lastAction ? `${KIND[f.lastAction.kind]} ${ago(f.lastAction.at)}` : 'none yet'}</Td>
              <Td><Btn tone="plain" onClick={() => setSel(f)}>Log a call</Btn></Td>
            </tr>
          ))}
        </Table>
      )}</State>
      {sel && (
        <Card title={`Log for ${sel.clinic}`}>
          <form className="grid gap-2 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); void a.run(() => api(`/safety/${sel.flagId}/actions`, 'POST', { kind, note })); }}>
            <Field label="Outcome"><select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <div className="sm:col-span-2"><Field label="Note (never any patient detail)"><input maxLength={200} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
            <div className="flex gap-2"><Btn type="submit" disabled={a.busy}>Save</Btn><Btn type="button" tone="plain" onClick={() => setSel(null)}>Cancel</Btn></div>
            <ErrorLine text={a.error} />
          </form>
        </Card>
      )}
      <h2 className="pt-2 text-sm font-semibold uppercase tracking-wide text-muted">On-call log</h2>
      <State q={q} empty={(d) => d.log.length === 0 && 'No calls logged yet.'}>{(d) => (
        <Table head={['When', 'Clinic', 'Outcome', 'By', 'Note']}>{d.log.map((l) => <tr key={l.id}><Td className="whitespace-nowrap">{when(l.at)}</Td><Td>{l.clinic}</Td><Td>{KIND[l.kind]}</Td><Td>{l.by}</Td><Td className="text-muted">{l.note}</Td></tr>)}</Table>
      )}</State>
    </Page>
  );
}

// ───────────── Usage ─────────────
interface Usage { days: number; rates: { utility: number; service: number; auth: number }; rows: { clinicId: string; clinic: string; utility: number; service: number; auth: number; visits: number; activePatients: number; costPaise: number; costPerActivePatientPaise: number | null; overBudget: boolean }[]; totalCostPaise: number; note: string }
export function UsagePage() {
  const [days, setDays] = useState(30);
  const q = useApi<Usage>(`/usage?days=${days}`);
  return (
    <Page title="Usage and cost" actions={<select aria-label="Period" className={`${inputCls} w-auto`} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90].map((d) => <option key={d} value={d}>Last {d} days</option>)}</select>}>
      <State q={q} empty={(d) => d.rows.length === 0 && 'No usage recorded yet. The worker rolls messages up every hour.'}>{(d) => (
        <>
          <Table head={['Clinic', 'Utility', 'Service', 'Auth', 'Active patients', 'Est. cost', 'Per active patient']}>
            {d.rows.map((r) => <tr key={r.clinicId}><Td className="font-medium">{r.clinic}</Td><Td className="num">{r.utility}</Td><Td className="num">{r.service}</Td><Td className="num">{r.auth}</Td><Td className="num">{r.activePatients}</Td><Td className="num">{rupees(r.costPaise)}</Td><Td className="num">{r.overBudget ? <Chip tone="warn">{rupees(r.costPerActivePatientPaise)}</Chip> : rupees(r.costPerActivePatientPaise)}</Td></tr>)}
          </Table>
          <p className="text-sm text-muted">Total {rupees(d.totalCostPaise)}. Rates used per message: utility {rupees(d.rates.utility)}, service {rupees(d.rates.service)}, auth {rupees(d.rates.auth)}. Planning range is ₹14 to ₹20 per active patient per month; clinics above ₹20 are marked. {d.note}</p>
        </>
      )}</State>
    </Page>
  );
}

// ───────────── Feature flags ─────────────
interface Flag { key: string; description: string; default: boolean; global: boolean | null; clinics: { clinicId: string; clinic: string; enabled: boolean }[] }
export function FlagsPage({ role }: { role: string }) {
  const q = useApi<{ flags: Flag[] }>('/feature-flags');
  const manage = role === 'SUPER_ADMIN';
  const a = useAction(q.reload);
  const set = (key: string, clinicId: string | null, enabled: boolean | null) => a.run(() => api('/feature-flags', 'PUT', { key, clinicId, enabled }));
  return (
    <Page title="Feature flags">
      <ErrorLine text={a.error} />
      <State q={q}>{(d) => (
        <div className="space-y-3">{d.flags.map((f) => (
          <Card key={f.key}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><div className="font-mono text-sm font-semibold">{f.key}</div><div className="text-sm text-muted">{f.description}</div></div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Chip tone={(f.global ?? f.default) ? 'ok' : 'idle'}>{(f.global ?? f.default) ? 'on' : 'off'} for everyone{f.global === null ? ' (default)' : ''}</Chip>
                {manage && <><Btn tone="plain" disabled={a.busy} onClick={() => void set(f.key, null, !(f.global ?? f.default))}>Turn {(f.global ?? f.default) ? 'off' : 'on'}</Btn>{f.global !== null && <Btn tone="plain" disabled={a.busy} onClick={() => void set(f.key, null, null)}>Reset</Btn>}</>}
              </div>
            </div>
            {f.clinics.length > 0 && <ul className="mt-2 space-y-1 text-sm">{f.clinics.map((c) => <li key={c.clinicId} className="flex flex-wrap items-center gap-2">{c.clinic}: <Chip tone={c.enabled ? 'ok' : 'idle'}>{c.enabled ? 'on' : 'off'}</Chip>{manage && <Btn tone="plain" onClick={() => void set(f.key, c.clinicId, null)}>Remove override</Btn>}</li>)}</ul>}
            {manage && <ClinicOverride onSet={(clinicId, enabled) => set(f.key, clinicId, enabled)} />}
          </Card>
        ))}</div>
      )}</State>
    </Page>
  );
}
function ClinicOverride({ onSet }: { onSet: (clinicId: string, enabled: boolean) => Promise<void> }) {
  const clinics = useApi<{ clinics: ClinicRow[] }>('/clinics');
  const [id, setId] = useState('');
  return (
    <div className="mt-3 flex flex-wrap items-end gap-2">
      <Field label="Override for one clinic"><select className={inputCls} value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose a clinic</option>{clinics.data?.clinics.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Btn tone="plain" disabled={!id} onClick={() => void onSet(id, true)}>On</Btn><Btn tone="plain" disabled={!id} onClick={() => void onSet(id, false)}>Off</Btn>
    </div>
  );
}

// ───────────── Audit log ─────────────
interface AuditRow { id: string; at: string; actorType: string; actor: string | null; clinic: string | null; action: string; targetType: string | null; targetId: string | null; metadata: Record<string, unknown> }
export function AuditPage({ role }: { role: string }) {
  const [actorType, setActorType] = useState('');
  const [action, setAction] = useState('');
  const [before, setBefore] = useState<string[]>([]);
  const qs = new URLSearchParams({ limit: '50', ...(actorType ? { actorType } : {}), ...(action ? { action } : {}), ...(before.length ? { before: before[before.length - 1] } : {}) });
  const q = useApi<{ rows: AuditRow[]; next: string | null }>(role === 'SUPER_ADMIN' ? `/audit?${qs}` : '/me');
  if (role !== 'SUPER_ADMIN') return <Page title="Audit log"><p className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">The audit log is for super admins.</p></Page>;
  return (
    <Page title="Audit log">
      <p className="text-sm text-muted">Read-only and append-only. Ids and counters only: patients appear as opaque ids.</p>
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="at">Actor type</label>
        <select id="at" className={`${inputCls} max-w-[10rem]`} value={actorType} onChange={(e) => { setActorType(e.target.value); setBefore([]); }}><option value="">All actors</option>{['ADMIN', 'USER', 'SYSTEM', 'CONTACT'].map((s) => <option key={s}>{s}</option>)}</select>
        <label className="sr-only" htmlFor="aa">Action starts with</label>
        <input id="aa" className={`${inputCls} max-w-xs`} placeholder="Action starts with, e.g. admin.clinic" value={action} onChange={(e) => { setAction(e.target.value); setBefore([]); }} />
      </div>
      <State q={q} empty={(d) => d.rows.length === 0 && 'No audit rows match.'}>{(d) => (
        <>
          <Table head={['When', 'Actor', 'Action', 'Clinic', 'Target', 'Details']}>
            {d.rows.map((r) => <tr key={r.id}><Td className="whitespace-nowrap">{when(r.at)}</Td><Td className="break-all text-xs">{r.actorType.toLowerCase()}<br />{r.actor ?? '-'}</Td><Td className="font-mono text-xs">{r.action}</Td><Td>{r.clinic ?? '-'}</Td><Td className="break-all font-mono text-xs">{r.targetType ?? ''} {r.targetId ?? ''}</Td><Td className="break-all text-xs text-muted">{Object.entries(r.metadata).map(([k, v]) => `${k}: ${String(v)}`).join(', ')}</Td></tr>)}
          </Table>
          <div className="flex gap-2">
            <Btn tone="plain" disabled={before.length === 0} onClick={() => setBefore((b) => b.slice(0, -1))}>Newer</Btn>
            <Btn tone="plain" disabled={!d.next} onClick={() => d.next && setBefore((b) => [...b, d.next!])}>Older</Btn>
          </div>
        </>
      )}</State>
    </Page>
  );
}

// ───────────── Data requests (DPDP) ─────────────
interface Req { id: string; kind: string; channel: string; status: string; receivedAt: string; dueAt: string; ackDueAt: string; completedAt: string | null; note: string | null; clinic: string | null; handledBy: string | null; overdue: boolean; next: string[] }
export function DpdpPage({ role }: { role: string }) {
  const [open, setOpen] = useState(true);
  const allowed = role === 'SUPER_ADMIN' || role === 'OPS';
  const q = useApi<{ requests: Req[] }>(allowed ? `/data-requests?open=${open}` : '/me');
  const manage = role === 'SUPER_ADMIN';
  const [sel, setSel] = useState<Req | null>(null);
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const a = useAction(() => { setSel(null); setNote(''); q.reload(); });
  if (!allowed) return <Page title="Data requests"><p className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">Data requests are for ops and super admins.</p></Page>;
  return (
    <Page title="Data requests" actions={<Btn tone="plain" onClick={() => setOpen((o) => !o)}>{open ? 'Show all' : 'Show open only'}</Btn>}>
      <p className="text-sm text-muted">Status tracking only: acknowledge within 48 h, resolve within 30 days; an erasure runs by itself 48 h after the request unless held. The steps are in the runbooks. No patient is named here.</p>
      <State q={q} empty={(d) => d.requests.length === 0 && 'No requests. ✓'}>{(d) => (
        <Table head={['Request', 'Kind', 'Status', 'Received', 'Due', 'Clinic', 'Note', '']}>
          {d.requests.map((r) => (
            <tr key={r.id}>
              <Td className="font-mono text-xs">{r.id.slice(-8)}</Td><Td>{r.kind.toLowerCase()}</Td>
              <Td><Chip tone={r.status === 'COMPLETED' ? 'ok' : r.status === 'REJECTED' || r.status === 'CANCELLED' ? 'idle' : r.overdue ? 'bad' : 'warn'}>{r.status.toLowerCase().replace('_', ' ')}</Chip></Td>
              <Td className="text-muted">{ago(r.receivedAt)}</Td><Td className={r.overdue ? 'font-medium text-urgent' : 'text-muted'}>{when(r.dueAt)}{r.overdue ? ' (overdue)' : ''}</Td>
              <Td>{r.clinic ?? '-'}</Td><Td className="text-muted">{r.note ?? ''}</Td>
              <Td>{manage && r.next.length > 0 && <Btn tone="plain" onClick={() => { setSel(r); setTo(r.next[0]); }}>Update</Btn>}</Td>
            </tr>
          ))}
        </Table>
      )}</State>
      {sel && (
        <Card title={`Update request ${sel.id.slice(-8)}`}>
          <form className="grid gap-2 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); void a.run(() => api(`/data-requests/${sel.id}`, 'PATCH', { status: to, ...(note ? { note } : {}) })); }}>
            <Field label="Move to"><select className={inputCls} value={to} onChange={(e) => setTo(e.target.value)}>{sel.next.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <div className="sm:col-span-2"><Field label="Note (never patient details)"><input maxLength={300} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
            <div className="flex gap-2"><Btn type="submit" disabled={a.busy}>Save</Btn><Btn type="button" tone="plain" onClick={() => setSel(null)}>Cancel</Btn></div><ErrorLine text={a.error} />
          </form>
        </Card>
      )}
    </Page>
  );
}

// ───────────── Admin users ─────────────
interface Adm { id: string; email: string; name: string; role: string; active: boolean; lastLoginAt: string | null }
export function AdminsPage({ role }: { role: string }) {
  const q = useApi<{ admins: Adm[] }>(role === 'SUPER_ADMIN' ? '/admins' : '/me');
  const [f, setF] = useState({ email: '', name: '', role: 'OPS' });
  const a = useAction(() => { setF({ email: '', name: '', role: 'OPS' }); q.reload(); });
  if (role !== 'SUPER_ADMIN') return <Page title="Admin users"><p className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">Only a super admin manages admin users.</p></Page>;
  return (
    <Page title="Admin users">
      <State q={q}>{(d) => (
        <Table head={['Name', 'Email', 'Role', 'Last login', '']}>
          {d.admins.map((x) => (
            <tr key={x.id}>
              <Td className="font-medium">{x.name} {!x.active && <Chip tone="idle">deactivated</Chip>}</Td><Td className="break-all">{x.email}</Td>
              <Td><select aria-label={`Role of ${x.name}`} className={`${inputCls} w-auto`} value={x.role} onChange={(e) => void a.run(() => api(`/admins/${x.id}`, 'PATCH', { role: e.target.value }))}>{['SUPER_ADMIN', 'OPS', 'SUPPORT'].map((r) => <option key={r}>{r}</option>)}</select></Td>
              <Td className="text-muted">{ago(x.lastLoginAt)}</Td>
              <Td><Btn tone="plain" onClick={() => void a.run(() => api(`/admins/${x.id}`, 'PATCH', { active: !x.active }))}>{x.active ? 'Deactivate' : 'Reactivate'}</Btn></Td>
            </tr>
          ))}
        </Table>
      )}</State>
      <ErrorLine text={a.error} />
      <Card title="Add an admin">
        <p className="mb-2 text-sm text-muted">They sign in with this Google account through IAP. The Google Workspace must also let them in.</p>
        <form className="grid gap-2 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); void a.run(() => api('/admins', 'POST', f)); }}>
          <Field label="Name"><input required minLength={2} className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Google email"><input required type="email" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Role"><select className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{['SUPER_ADMIN', 'OPS', 'SUPPORT'].map((r) => <option key={r}>{r}</option>)}</select></Field>
          <div className="flex items-end"><Btn type="submit" disabled={a.busy}>Add admin</Btn></div>
        </form>
      </Card>
    </Page>
  );
}
