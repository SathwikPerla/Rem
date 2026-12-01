import { useEffect, useState } from 'react';
import { Button } from '../app/ui/kit';
import { endHold, undoButton } from '../engine';
import { patientConsent } from './server';

const last4 = (phone?: string) => (phone ? phone.slice(-4) : '');

/**
 * After Confirm the server holds the plan for 10 seconds (PRODUCT_PLAN decision 9). Undo by tap or by saying "undo" / "cancel".
 * Afterwards: "Sent", or "Prescription saved" with the hand send below while the patient has not agreed on WhatsApp yet.
 */
export default function UndoBar({ name, phone, hold, consent, patientId, byHand }: { name: string; byHand?: boolean; phone?: string; hold: { visitId: string; until: number } | undefined; consent: string; patientId?: string | null }) {
  const [now, setNow] = useState(Date.now());
  const [live, setLive] = useState(consent);
  useEffect(() => {
    if (!hold) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [hold]);
  useEffect(() => {
    if (hold && hold.until <= now) endHold();
  }, [hold, now]);
  const holding = !!hold && hold.until > now;
  useEffect(() => {
    if (holding || live === 'given' || !patientId) return;
    const t = setInterval(() => void patientConsent(patientId).then((c) => c && setLive(c)), 3000);
    return () => clearInterval(t);
  }, [holding, live, patientId]);

  // A machine-translated language: Rem sends nothing by itself, whatever the consent says.
  if (byHand && !holding) {
    return <div role="status" className="rounded-xl border border-emerald-200 bg-primary-soft p-4 text-base text-emerald-900"><b>Prescription saved ✓</b> Send it to {name} on WhatsApp below. Rem sends nothing by itself in this language.</div>;
  }
  if (holding) {
    const left = Math.max(0, Math.ceil((hold.until - now) / 1000));
    return (
      <div role="status" aria-live="polite" className="overflow-hidden rounded-xl border border-indigo-200 bg-info-soft">
        <div className="flex flex-wrap items-center gap-3 p-4">
          <p className="min-w-0 flex-1 text-base font-medium text-info">{byHand ? 'Saving for' : 'Sending to'} {name}, number ending <span className="num">{last4(phone)}</span>, in {left} second{left === 1 ? '' : 's'}.<span className="block text-sm font-normal">Say “undo” or “cancel” to stop it.</span></p>
          <Button variant="danger" onClick={() => void undoButton()}>Undo</Button>
        </div>
        <div className="h-1.5 bg-indigo-100" aria-hidden><div className="h-full bg-info transition-[width] duration-200" style={{ width: `${Math.min(100, ((hold.until - now) / 10_000) * 100)}%` }} /></div>
      </div>
    );
  }
  return (
    <div role="status" className="rounded-xl border border-emerald-200 bg-primary-soft p-4 text-base text-emerald-900">
      {live === 'given' ? <><b>Sent ✓</b> The plan goes to {name} on WhatsApp.</> : live === 'declined' ? <>{name} has declined messages from Rem. Nothing was sent.</> : <><b>Prescription saved ✓</b> Send it to {name} on WhatsApp below. Automatic reminders start once {name} agrees on WhatsApp.</>}
    </div>
  );
}
