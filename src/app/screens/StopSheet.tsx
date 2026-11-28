import { useState } from 'react';
import { lifecycle, messageFor, type PatientDetail, type StopMode } from '../client';
import { DECEASED_COPY, PAUSE_COPY, STOP_KINDS, patientMessage, validPauseDate } from '../logic/stop';
import { Button, Field, inputClass, Sheet } from '../ui/kit';

/**
 * Stop, pause or mark deceased (PRODUCT_PLAN 4.2). Two different stops with their own wording, a pause until a date, and a silent
 * deceased stop. Every one ends with a confirm step that shows exactly what the patient will be told (or that nothing is sent).
 * The optional reason is for the clinic's record and is never shown to the patient.
 */
type Choice = StopMode | 'pause' | 'deceased';
const ALL = '__all__';

export default function StopSheet({ detail, doctor, onClose, onDone }: { detail: PatientDetail; doctor: string; onClose: () => void; onDone: (message: string) => void }) {
  const { patient, plans } = detail;
  const active = plans.find((p) => p.status === 'active' || p.status === 'pending_send');
  const medicines = (active?.items ?? []).filter((i) => i.type === 'medicine');
  const [choice, setChoice] = useState<Choice | null>(null);
  const [which, setWhich] = useState<string>(ALL);
  const [until, setUntil] = useState('');
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'choose' | 'confirm'>('choose');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const what = which === ALL ? 'your medicines' : medicines.find((m) => m.id === which)?.name ?? 'this medicine';
  const dateOk = choice !== 'pause' || validPauseDate(until);
  const canContinue = !!choice && (choice === 'pause' || choice === 'deceased' || medicines.length > 0) && dateOk;

  async function confirm() {
    if (!choice) return;
    setBusy(true);
    setError(null);
    const note = reason.trim() || undefined;
    const r =
      choice === 'pause' ? await lifecycle.pause(patient.id, { until, reason: note })
      : choice === 'deceased' ? await lifecycle.deceased(patient.id, { reason: note })
      : await lifecycle.stop(patient.id, { mode: choice, targets: which === ALL ? undefined : [{ visitId: active!.id, itemId: which }], reason: note });
    setBusy(false);
    if (r.ok) return onDone(choice === 'deceased' ? 'Marked as deceased. Nothing was sent.' : choice === 'pause' ? 'Reminders paused.' : 'Stopped. The patient is being told.');
    setError(`${messageFor(r.error)} Nothing was changed.`);
  }

  const confirmCopy = choice === 'pause' ? PAUSE_COPY.confirm : choice === 'deceased' ? DECEASED_COPY.confirm : choice ? STOP_KINDS[choice].confirm : '';

  return (
    <Sheet title={step === 'choose' ? `Stop or pause · ${patient.name}` : 'Check before you confirm'} onClose={onClose} footer={
      step === 'choose' ? (<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!canContinue} onClick={() => setStep('confirm')}>Continue</Button>
      </>) : (<>
        <Button variant="ghost" onClick={() => setStep('choose')} disabled={busy}>Back</Button>
        <Button variant={choice === 'deceased' ? 'danger' : 'primary'} onClick={() => void confirm()} disabled={busy}>{busy ? 'Please wait…' : confirmCopy}</Button>
      </>)
    }>
      {step === 'choose' ? (
        <div className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="mb-1 text-base font-medium">What do you want to do?</legend>
            {([['doctor_stopped', STOP_KINDS.doctor_stopped], ['reminders_only', STOP_KINDS.reminders_only], ['pause', PAUSE_COPY], ['deceased', DECEASED_COPY]] as const).map(([key, c]) => (
              <label key={key} className={`flex min-h-14 cursor-pointer items-start gap-3 rounded-lg border p-3 ${choice === key ? 'border-primary bg-primary-soft' : 'border-slate-300'}`}>
                <input type="radio" name="stop-choice" className="mt-1 h-5 w-5 accent-emerald-700" checked={choice === key} onChange={() => setChoice(key)} />
                <span><span className="block text-base font-medium">{c.label}</span><span className="block text-sm text-muted">{c.summary}</span></span>
              </label>
            ))}
          </fieldset>

          {(choice === 'doctor_stopped' || choice === 'reminders_only') && (
            medicines.length ? (
              <Field label="Which medicine?">
                {(id) => (
                  <select id={id} className={inputClass()} value={which} onChange={(e) => setWhich(e.target.value)}>
                    <option value={ALL}>All medicines in the current plan</option>
                    {medicines.map((m) => <option key={m.id} value={m.id}>{m.name}{m.dose !== undefined ? ` ${m.dose}${m.unit ? ` ${m.unit}` : ''}` : ''}</option>)}
                  </select>
                )}
              </Field>
            ) : <p className="text-base text-muted">There is no active plan with medicines to stop.</p>
          )}
          {choice === 'pause' && (
            <Field label="Pause until" hint="On this date you are asked whether to resume or stop." error={until && !validPauseDate(until) ? 'Choose a date after today.' : undefined}>
              {(id, d) => <input id={id} aria-describedby={d} type="date" className={inputClass(!!until && !validPauseDate(until))} value={until} onChange={(e) => setUntil(e.target.value)} />}
            </Field>
          )}
          {choice && (
            <Field label="Reason (optional)" hint="For your record only. It is never shown to the patient.">
              {(id, d) => <input id={id} aria-describedby={d} className={inputClass()} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {(choice === 'doctor_stopped' || choice === 'reminders_only') && (
            <>
              <p className="text-base text-muted">{patient.name} will receive this message in {patient.language === 'en' ? 'English' : 'their own language'}. In English it says:</p>
              <blockquote className="rounded-lg border-l-4 border-primary bg-primary-soft p-3 text-lg">{patientMessage(choice, doctor, what)}</blockquote>
            </>
          )}
          {choice === 'pause' && <p className="text-base">Reminders for {patient.name} pause until <b>{new Date(`${until}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</b>. The patient is not messaged. You are asked on that date whether to resume or stop.</p>}
          {choice === 'deceased' && (
            <div className="space-y-2 text-base">
              <p><b>Nothing will be sent</b> to {patient.name} or to their helper.</p>
              <p>The helper link ends silently. Follow-ups and open flags are closed. Their prescription record stays.</p>
            </div>
          )}
          {error && <p role="alert" className="rounded-lg bg-urgent-soft p-3 text-base text-rose-800">{error}</p>}
        </div>
      )}
    </Sheet>
  );
}
