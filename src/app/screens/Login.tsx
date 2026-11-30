import { useState, type FormEvent } from 'react';
import { auth, messageFor } from '../client';
import { mobileDigits } from '../logic/phone';
import { navigate } from '../router';
import { useSession } from '../session';
import { Button, Card, Field, inputClass } from '../ui/kit';

/**
 * Phone one-time-code login, and the same screen for accepting an invite (`invite` carries the token from the link). On local and demo
 * setups the server returns the code and it is shown here; otherwise it is sent to the phone.
 */
export default function Login({ invite }: { invite?: string }) {
  const { signedIn } = useSession();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const digits = mobileDigits(phone);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!digits) return setError(messageFor('invalid_phone'));
    if (invite && !name.trim()) return setError('Enter your name, as patients should see it.');
    setBusy(true);
    if (!sent) {
      const r = await auth.requestCode(digits);
      setBusy(false);
      if (!r.ok) return setError(messageFor(r.status === 429 ? 'too_many_requests' : r.error));
      setShown(r.data.code ?? null);
      return setSent(true);
    }
    const r = invite ? await auth.acceptInvite({ phone: digits, code, token: invite, name: name.trim() }) : await auth.verify(digits, code);
    setBusy(false);
    if (!r.ok) return setError(invite && r.status === 404 ? 'This invite link is not valid any more. Ask the clinic owner for a new one.' : messageFor(r.error === 'already_member' ? 'invalid_code' : r.error));
    if (invite) navigate('/', { replace: true });
    signedIn(r.data);
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-8">
      <div className="mb-6 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-2xl font-bold text-white" aria-hidden>R</div>
        <h1 className="text-2xl font-semibold">{invite ? 'Join your clinic on Rem' : 'Log in or sign up'}</h1>
        <p className="mt-1 text-base text-muted">{invite ? 'Enter your mobile number to get a 6-digit code.' : 'Enter your mobile number to get a 6-digit code. New doctor? Your clinic is set up the first time you log in.'}</p>
      </div>
      <Card>
        <form className="space-y-4" onSubmit={submit} noValidate>
          {invite && (
            <Field label="Your name" hint="As patients see it, for example Dr. Rao.">
              {(id, d) => <input id={id} aria-describedby={d} className={inputClass()} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" disabled={sent} />}
            </Field>
          )}
          <Field label="Mobile number" hint="10 digits, for example 98765 43210.">
            {(id, d) => <input id={id} aria-describedby={d} className={`${inputClass()} num`} type="tel" inputMode="numeric" autoComplete="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={sent} autoFocus={!invite} />}
          </Field>
          {sent && shown && (
            <div role="status" className="rounded-lg border border-line bg-primary-soft p-3 text-center">
              <p className="text-sm text-muted">Your login code</p>
              <p className="num text-3xl font-semibold tracking-[0.3em] text-ink">{shown}</p>
              <Button className="mt-2" onClick={() => setCode(shown)}>Use this code</Button>
            </div>
          )}
          {sent && (
            <Field label="6-digit code" hint={shown ? 'Type or use the code shown above.' : 'Enter the code sent to your mobile number.'}>
              {(id, d) => <input id={id} aria-describedby={d} className={`${inputClass()} num text-center text-2xl tracking-[0.4em]`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />}
            </Field>
          )}
          {error && <p role="alert" className="text-base text-rose-700">{error}</p>}
          <Button type="submit" variant="primary" className="w-full" disabled={busy || !phone.trim() || (sent && code.length !== 6)}>
            {busy ? 'Please wait…' : sent ? (invite ? 'Join clinic' : 'Log in') : 'Get code'}
          </Button>
          {sent && <Button className="w-full" variant="ghost" onClick={() => { setSent(false); setCode(''); setShown(null); setError(null); }}>Use a different number</Button>}
        </form>
      </Card>
    </main>
  );
}
