import { useState } from 'react';
import { api } from '../../api';
import { clinic as clinicApi, messageFor } from '../client';
import { clinicErrors } from '../logic/clinicDraft';
import { useSession } from '../session';
import { Button, Card, Field, inputClass } from '../ui/kit';
import { DetailsFields, draftOf, LanguageFields, OpdEditor, type ClinicDraft, type Errors } from './clinicFields';
import NotificationsCard from './NotificationsCard';

const STEPS = ['Clinic', 'Opening hours', 'Languages', 'Alerts'] as const;

/** First-run setup for the owner (PRODUCT_PLAN 4.2 Onboarding): clinic details, required OPD hours, languages and time zone, then alerts. */
export default function Setup({ onFinish }: { onFinish: () => void }) {
  const { me, clinic, setClinic, setDoctorName, logout } = useSession();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<ClinicDraft>(() => draftOf(clinic));
  const [doctor, setDoctor] = useState(me && me.doctor.name !== 'Dr.' ? me.doctor.name : '');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const set = (p: Partial<ClinicDraft>) => setDraft((d) => ({ ...d, ...p }));

  const errs = clinicErrors(draft);
  const stepErrors = (): Errors => {
    const e: Errors = {};
    if (step === 0) {
      if (!doctor.trim() || doctor.trim() === 'Dr.') e.doctorName = 'Enter your name, as patients see it.';
      for (const k of ['name', 'phone', 'address'] as const) if (errs[k]) e[k] = errs[k];
    }
    if (step === 1 && errs.opdHours) e.opdHours = errs.opdHours;
    if (step === 2 && errs.languages) e.languages = errs.languages;
    return e;
  };

  async function next() {
    const e = stepErrors();
    setErrors(e);
    if (Object.keys(e).length) return;
    if (step < 2) return setStep(step + 1);
    setBusy(true);
    setFormError(null);
    const named = await api('PATCH', '/api/me', { name: doctor.trim() });
    const r = named.ok ? await clinicApi.save({ ...draft, name: draft.name.trim(), city: draft.city.trim() }) : null;
    setBusy(false);
    if (!r) return setFormError(messageFor('server_error'));
    if (!r.ok) return setFormError(messageFor(r.error));
    setDoctorName(doctor.trim());
    setClinic(r.data.clinic);
    setStep(3);
  }

  return (
    <main className="mx-auto min-h-dvh w-full max-w-xl px-4 py-6">
      <div className="mb-4 flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-xl font-bold text-white" aria-hidden>R</span>
        <div><h1 className="text-xl font-semibold">Set up your clinic</h1><p className="text-sm text-muted">Step {step + 1} of {STEPS.length} · {STEPS[step]}</p></div>
      </div>
      <ol className="mb-4 flex gap-1.5" aria-label="Progress">{STEPS.map((s, i) => <li key={s} aria-current={i === step ? 'step' : undefined} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-primary' : 'bg-slate-300'}`}><span className="sr-only">{s}</span></li>)}</ol>

      {step === 0 && (
        <Card className="space-y-4">
          <Field label="Your name" hint="As patients see it, for example Dr. Sharma." error={errors.doctorName}>
            {(id, d) => <input id={id} aria-describedby={d} aria-invalid={!!errors.doctorName} className={inputClass(!!errors.doctorName)} value={doctor} onChange={(e) => setDoctor(e.target.value)} autoComplete="name" />}
          </Field>
          <DetailsFields draft={draft} set={set} errors={errors} />
        </Card>
      )}
      {step === 1 && <Card><OpdEditor hours={draft.opdHours} set={(h) => set({ opdHours: h })} error={errors.opdHours} /></Card>}
      {step === 2 && <Card><LanguageFields draft={draft} set={set} offered={clinic?.offeredLanguages ?? ['en']} errors={errors} /></Card>}
      {step === 3 && <div className="space-y-4"><p className="text-base text-muted">Your clinic is saved. One more thing: urgent messages from patients must reach you.</p><NotificationsCard /></div>}

      {formError && <p role="alert" className="mt-3 text-base text-rose-700">{formError}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {step > 0 && step < 3 && <Button onClick={() => setStep(step - 1)} disabled={busy}>Back</Button>}
        {step < 3 ? <Button variant="primary" className="flex-1" onClick={() => void next()} disabled={busy}>{busy ? 'Saving…' : step === 2 ? 'Save clinic' : 'Continue'}</Button>
          : <Button variant="primary" className="flex-1" onClick={onFinish}>Finish and open Rem</Button>}
      </div>
      {step === 0 && <button type="button" onClick={() => void logout()} className="mt-4 min-h-12 w-full text-base text-muted underline">Log out</button>}
    </main>
  );

}
