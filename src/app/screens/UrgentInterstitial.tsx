import { useEffect, useRef, useState } from 'react';
import { inbox, messageFor, type FlagDetail } from '../client';
import { ago, kindLabel } from '../logic/labels';
import { mobileDigits, telHref } from '../logic/phone';
import { Icon } from '../ui/Icon';
import { Button } from '../ui/kit';

/**
 * The full-screen urgent interstitial (05-design-critique M8). It covers the app until the doctor taps "I'm on it". It has no close
 * button on purpose. It tells the doctor what the patient was told, and gives one-tap calls. It never advises the doctor on medicine.
 */
export default function UrgentInterstitial({ flag, onAcknowledged, onOpen }: { flag: FlagDetail; onAcknowledged: () => void; onOpen: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const selfHarm = flag.kind === 'self_harm';

  useEffect(() => primary.current?.focus(), []);

  async function acknowledge() {
    setBusy(true);
    setError(null);
    const r = await inbox.acknowledge(flag.id);
    setBusy(false);
    if (!r.ok && r.error !== 'already_resolved') return setError(messageFor(r.error));
    onAcknowledged();
  }

  const patientPhone = flag.patient ? mobileDigits(flag.patient.phone) : null;
  const partner = flag.patient?.partner;
  const partnerPhone = partner?.phone ? mobileDigits(partner.phone) : null;
  const first = flag.patient?.name.split(/\s+/)[0] ?? 'the patient';

  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="urgent-title" aria-describedby="urgent-body" className="on-urgent fixed inset-0 z-50 flex flex-col overflow-y-auto bg-urgent text-white">
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col px-5 pb-6 pt-[max(1.5rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <Icon name="siren" className="h-9 w-9" />
          <p id="urgent-title" className="text-3xl font-bold tracking-wide">URGENT</p>
        </div>
        <p className="mt-1 text-lg">{kindLabel(flag.kind)} · {ago(flag.at)}</p>

        <div id="urgent-body" className="mt-5 rounded-xl bg-urgent-strong p-4">
          <p className="text-xl font-semibold">{flag.patient?.name ?? 'A patient'}</p>
          {flag.text && <p lang={flag.patient?.language ?? undefined} className="mt-2 break-words text-lg leading-relaxed">“{flag.text}”</p>}
        </div>

        <ul className="mt-5 space-y-2 text-lg">
          <li><b>If this may be an emergency, call 108 (ambulance).</b> Rem has already told {first} to call 108.</li>
          {selfHarm && <li>Rem also gave Tele-MANAS: <b>14416</b> (free, 24 hours).</li>}
        </ul>

        <div className="mt-6 space-y-3">
          {patientPhone && (
            <a href={telHref(patientPhone)} className="flex min-h-14 items-center justify-center gap-2 rounded-lg bg-white px-4 text-lg font-semibold text-urgent-strong hover:bg-rose-50">
              <Icon name="phone" /> Call {first}
            </a>
          )}
          {partner && partnerPhone && (
            <a href={telHref(partnerPhone)} className="flex min-h-14 items-center justify-center gap-2 rounded-lg border-2 border-white px-4 text-lg font-semibold text-white hover:bg-urgent-strong">
              <Icon name="phone" /> Call {partner.name ?? 'the helper'}
            </a>
          )}
          <Button ref={primary} className="min-h-14 w-full text-lg" variant="light" onClick={acknowledge} disabled={busy}>
            {busy ? 'Please wait…' : "I'm on it"}
          </Button>
          {error && <p role="alert" className="rounded-lg bg-white px-3 py-2 text-base text-rose-800">{error}</p>}
          <p className="text-center text-sm text-rose-100">“I’m on it” tells Rem you have seen this and stops the reminders. You close it afterwards with an outcome.</p>
          <button type="button" onClick={onOpen} className="mx-auto block min-h-12 rounded-lg px-4 text-base underline">Open the message</button>
        </div>
      </div>
    </div>
  );
}
