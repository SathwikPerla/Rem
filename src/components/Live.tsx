import { useEffect, useState } from 'react';
import { LANG_NAME } from '../lib/i18n';
import { liveState, loadDashboard, loadMessages, logout, requestCode, resolveFlag, useLive, verifyCode } from '../live';
import { api } from '../api';
import { Button, simDate, simTime } from './ui';

export function LoginCard() {
  const error = useLive((s) => s.error);
  const up = useLive((s) => s.serverUp);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);

  if (up === false) {
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        The Rem server is not running. Start it with <code className="rounded bg-white px-1">npm run server</code>, then reload this page. You can switch back to Demo mode in the top bar.
      </div>
    );
  }
  return (
    <form
      className="mx-auto max-w-sm space-y-3 rounded-xl border border-slate-200 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!sent) setSent(await requestCode(phone));
        else await verifyCode(phone, code);
      }}
    >
      <h2 className="font-semibold">Doctor login</h2>
      <label className="block text-sm">
        <span className="text-slate-600">Mobile number</span>
        <input className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3" inputMode="numeric" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={sent} placeholder="10-digit number" />
      </label>
      {sent && (
        <label className="block text-sm">
          <span className="text-slate-600">6-digit code (sent on WhatsApp; in development it is printed in the server log)</span>
          <input className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 tracking-widest" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
        </label>
      )}
      {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!phone.trim() || (sent && code.length !== 6)}>{sent ? 'Log in' : 'Send code'}</Button>
        {sent && <Button type="button" variant="ghost" onClick={() => { setSent(false); setCode(''); }}>Change number</Button>}
      </div>
    </form>
  );
}

const KIND = {
  emergency: 'border-rose-300 bg-rose-50 text-rose-900',
  question: 'border-amber-300 bg-amber-50 text-amber-900',
  missed: 'border-slate-300 bg-slate-50 text-slate-800',
};

interface HistoryVisit { id: string; date: string; doctor: string; items: { name: string; dose?: number; unit?: string; type: string }[]; adherence: { taken: number; scheduled: number } }

export function Dashboard() {
  const d = useLive((s) => s.dashboard);
  const doctor = useLive((s) => s.doctor);
  const [open, setOpen] = useState<string | null>(null);
  const [hist, setHist] = useState<{ visits?: HistoryVisit[]; locked?: boolean } | null>(null);

  useEffect(() => {
    void loadDashboard();
    const t = setInterval(() => void loadDashboard(), 8000);
    return () => clearInterval(t);
  }, []);

  const toggle = async (id: string) => {
    if (open === id) return setOpen(null);
    setOpen(id);
    setHist(null);
    const r = await api<{ visits: HistoryVisit[] }>('GET', `/api/patients/${id}/history`);
    setHist(r.ok ? { visits: r.data.visits } : { locked: true });
    void loadMessages(id);
  };

  if (!d) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <div className="space-y-5 text-sm">
      <div className="flex items-center justify-between">
        <span className="text-slate-600">Signed in as <b>{doctor?.name}</b></span>
        <Button variant="ghost" onClick={() => void logout()}>Log out</Button>
      </div>

      <section>
        <h3 className="mb-1 font-semibold">Missed doses today ({d.missedToday.length})</h3>
        {d.missedToday.length ? (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {d.missedToday.map((m) => (
              <li key={m.id} className="px-3 py-1.5"><b>{m.patient}</b> missed {m.medicine} at {simTime(new Date(m.time).getTime())}</li>
            ))}
          </ul>
        ) : <p className="text-slate-500">None.</p>}
      </section>

      <section>
        <h3 className="mb-1 font-semibold">Flagged messages ({d.flags.length})</h3>
        {d.flags.length ? (
          <ul className="space-y-2">
            {d.flags.map((f) => (
              <li key={f.id} className={`flex items-start justify-between gap-3 rounded-lg border px-3 py-2 ${KIND[f.kind]}`}>
                <div>
                  <div className="text-xs font-semibold uppercase">{f.kind === 'emergency' ? 'Emergency words' : f.kind === 'question' ? 'Patient message' : 'Missed dose'} · {f.patient} · {simDate(new Date(f.at).getTime())} {simTime(new Date(f.at).getTime())}</div>
                  <div>{f.text}</div>
                </div>
                <Button variant="ghost" onClick={() => void resolveFlag(f.id)}>Resolve</Button>
              </li>
            ))}
          </ul>
        ) : <p className="text-slate-500">No open flags.</p>}
      </section>

      <section>
        <h3 className="mb-1 font-semibold">Patients ({d.patients.length})</h3>
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {d.patients.map((p) => {
            const pct = p.adherence.scheduled ? Math.round((p.adherence.taken / p.adherence.scheduled) * 100) : null;
            return (
              <li key={p.id}>
                <button className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-slate-50" onClick={() => void toggle(p.id)} aria-expanded={open === p.id}>
                  <span><b>{p.name}</b> <span className="text-xs text-slate-500">{p.consent === 'given' ? '' : p.consent === 'pending' ? '· waiting for patient to agree' : '· declined'}{p.partner ? ` · partner ${p.partner.name} (${LANG_NAME[p.partner.language]})` : ''}</span></span>
                  <span>{p.adherence.scheduled ? <>{p.adherence.taken} / {p.adherence.scheduled} <span className="text-xs text-slate-500">({pct}%)</span></> : <span className="text-slate-400">no doses due</span>}</span>
                </button>
                {open === p.id && (
                  <div className="border-t border-slate-100 bg-slate-50 px-3 py-2">
                    {!hist ? 'Loading…' : hist.locked ? '🔒 This patient has not shared their history with you.' : (
                      <ul className="space-y-1">
                        {hist.visits!.map((v) => (
                          <li key={v.id}>{simDate(new Date(v.date).getTime())} · {v.doctor}: {v.items.map((i) => `${i.name}${i.type === 'medicine' && i.dose !== undefined ? ' ' + i.dose + ' ' + (i.unit ?? '') : ''}`).join(', ')} · {v.adherence.taken}/{v.adherence.scheduled}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {liveState().whatsapp === 'mock' && <p className="text-xs text-slate-500">WhatsApp is in mock mode (no token on the server). Messages are stored but not sent; use the phone on the right to act as the patient.</p>}
    </div>
  );
}
