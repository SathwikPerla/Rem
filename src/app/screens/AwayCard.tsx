import { useState } from 'react';
import { clinic as clinicApi, messageFor } from '../client';
import { mobileDigits } from '../logic/phone';
import { useOnline } from '../query';
import { useSession } from '../session';
import { Banner, Button, Card, Field, inputClass } from '../ui/kit';

const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** Away mode (PRODUCT_PLAN 4.2): dates plus a delegate number that gets the urgent alerts (no patient data) while you are away. */
export default function AwayCard() {
  const { clinic, refreshClinic } = useSession();
  const online = useOnline();
  const away = clinic?.away;
  const [from, setFrom] = useState(local(new Date()));
  const [until, setUntil] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const digits = mobileDigits(phone);
    if (!until || new Date(until) <= new Date(from)) return setError('Choose an end date after the start.');
    if (!digits) return setError('Enter the number that should get urgent alerts while you are away.');
    setBusy(true);
    setError(null);
    const r = await clinicApi.setAway({ from: new Date(from).toISOString(), until: new Date(until).toISOString(), delegatePhone: digits });
    setBusy(false);
    if (!r.ok) return setError(messageFor(r.error));
    await refreshClinic();
    setPhone('');
  }
  async function clear() {
    setBusy(true);
    const r = await clinicApi.clearAway();
    setBusy(false);
    if (r.ok) await refreshClinic();
  }

  const on = away && away.state !== 'off';
  return (
    <Card aria-labelledby="away-title">
      <h2 id="away-title" className="text-lg font-semibold">Away mode</h2>
      <p className="mt-1 text-sm text-muted">While you are away, urgent alerts go to the number below (no patient details are sent). Patients are told the clinic phone and 108.</p>
      {on ? (
        <div className="mt-3 space-y-3">
          <Banner tone="info" icon="calendar" role="status">
            {away.state === 'active' ? 'Away now' : 'Scheduled'}: {new Date(away.from!).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} to {new Date(away.until!).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}. Urgent alerts go to <span className="num">{away.delegate}</span>.
          </Banner>
          <Button onClick={() => void clear()} disabled={busy || !online}>Turn off away mode</Button>
        </div>
      ) : (
        <form className="mt-3 space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Away from">{(id) => <input id={id} type="datetime-local" className={inputClass()} value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
            <Field label="Back on">{(id) => <input id={id} type="datetime-local" className={inputClass()} value={until} onChange={(e) => setUntil(e.target.value)} />}</Field>
          </div>
          <Field label="Delegate number" hint="The clinic phone or the covering doctor’s mobile.">
            {(id, d) => <input id={id} aria-describedby={d} className={`${inputClass()} num`} type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" />}
          </Field>
          {error && <p role="alert" className="text-base text-rose-700">{error}</p>}
          <Button type="submit" variant="primary" disabled={busy || !online}>Turn on away mode</Button>
        </form>
      )}
    </Card>
  );
}
