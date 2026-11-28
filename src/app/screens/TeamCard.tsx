import { useState } from 'react';
import { clinic, messageFor, type Members } from '../client';
import { mobileDigits } from '../logic/phone';
import { useOnline, useQuery } from '../query';
import { Banner, Button, Card, ErrorState, Field, inputClass, Skeleton } from '../ui/kit';

/** Front-desk logins (PRODUCT_PLAN 4.2): the owner invites by phone; the front desk sees names, last 4 digits, language and consent only. */
export default function TeamCard() {
  const online = useOnline();
  const q = useQuery<Members>('/api/clinic/members');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  async function invite() {
    const digits = mobileDigits(phone);
    if (!digits) return setError(messageFor('invalid_phone'));
    setBusy(true);
    setError(null);
    const r = await clinic.invite(digits);
    setBusy(false);
    if (!r.ok) return setError(messageFor(r.error));
    setLink(`${location.origin}/invite/${r.data.token}`);
    setCopied(false);
    setPhone('');
    void q.refresh();
  }
  const act = async (p: Promise<{ ok: boolean }>) => {
    await p;
    void q.refresh();
  };

  return (
    <Card aria-labelledby="team-title">
      <h2 id="team-title" className="text-lg font-semibold">Front desk logins</h2>
      <p className="mt-1 text-sm text-muted">A front-desk login can add patients and manage today’s list. It sees only name, last 4 digits, language and consent. It never sees medicines, doses or messages.</p>
      {q.loading && <Skeleton className="mt-3 h-20" />}
      {q.error && !q.data && <div className="mt-3"><ErrorState kind={q.error} onRetry={() => void q.refresh()} /></div>}
      {q.data && (
        <div className="mt-3 space-y-4">
          <ul className="divide-y divide-line">
            {q.data.members.map((m) => (
              <li key={m.id} className="flex min-h-14 items-center gap-3 py-2">
                <div className="min-w-0 flex-1"><p className="truncate text-base font-medium">{m.name}</p><p className="num text-sm text-muted">{m.role === 'OWNER' ? 'Owner' : 'Front desk'} · {m.phone}</p></div>
                {m.role === 'FRONT_DESK' && <Button variant="danger" disabled={!online} aria-label={`Remove ${m.name}`} onClick={() => confirm(`Remove ${m.name}? They are logged out at once.`) && void act(clinic.removeMember(m.id))}>Remove</Button>}
              </li>
            ))}
            {q.data.invites.map((i) => (
              <li key={i.id} className="flex min-h-14 items-center gap-3 py-2">
                <div className="min-w-0 flex-1"><p className="num text-base font-medium">{i.phone}</p><p className="text-sm text-muted">Invited · not joined yet · expires {new Date(i.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</p></div>
                <Button disabled={!online} aria-label={`Revoke invite for ${i.phone}`} onClick={() => void act(clinic.revokeInvite(i.id))}>Revoke</Button>
              </li>
            ))}
          </ul>
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void invite(); }}>
            <Field label="Invite a front-desk person" hint="Their mobile number. They log in with a code sent to it." error={error ?? undefined}>
              {(id, d) => (
                <div className="flex gap-2">
                  <input id={id} aria-describedby={d} className={`${inputClass(!!error)} num`} type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" />
                  <Button type="submit" variant="primary" disabled={busy || !online || !phone.trim()}>Invite</Button>
                </div>
              )}
            </Field>
          </form>
          {link && (
            <Banner tone="good" icon="check" role="status">
              <p className="font-medium">Invite created. Send this link to them. It is shown only now.</p>
              <p className="mt-1 break-all rounded bg-white/70 p-2 text-sm">{link}</p>
              <p className="mt-1 text-sm">It works once, for 7 days, and only with their own phone number.</p>
              <Button className="mt-2" icon="copy" onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy link'}</Button>
            </Banner>
          )}
        </div>
      )}
    </Card>
  );
}
