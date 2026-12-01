import { useState } from 'react';
import { clinic as clinicApi, messageFor } from '../client';
import { clinicErrors } from '../logic/clinicDraft';
import { useOnline } from '../query';
import { useSession } from '../session';
import { Banner, Button, Card, PageTitle } from '../ui/kit';
import { DetailsFields, draftOf, LanguageFields, OpdEditor, type ClinicDraft, type Errors } from './clinicFields';
import TeamCard from './TeamCard';

/** Clinic settings (owner only, PRODUCT_PLAN 4.2): name, phone, address, OPD hours, languages, time zone, and the front-desk logins. */
export default function ClinicPage() {
  const { clinic, setClinic } = useSession();
  const online = useOnline();
  const [draft, setDraft] = useState<ClinicDraft>(() => draftOf(clinic));
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const set = (p: Partial<ClinicDraft>) => {
    setSaved(false);
    setDraft((d) => ({ ...d, ...p }));
  };

  async function save() {
    const e = clinicErrors(draft);
    setErrors(e);
    if (Object.keys(e).length) return setFormError('Please fix the highlighted fields.');
    setBusy(true);
    setFormError(null);
    const r = await clinicApi.save({ ...draft, name: draft.name.trim(), city: draft.city.trim() });
    setBusy(false);
    if (!r.ok) return setFormError(messageFor(r.error));
    setClinic(r.data.clinic);
    setSaved(true);
  }

  return (
    <div>
      <PageTitle>Clinic</PageTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Card><h2 className="mb-3 text-lg font-semibold">Clinic details</h2><DetailsFields draft={draft} set={set} errors={errors} /></Card>
          <Card><h2 className="mb-3 text-lg font-semibold">Languages and time zone</h2><LanguageFields draft={draft} set={set} offered={clinic?.offeredLanguages ?? ['en']} errors={errors} /></Card>
          <TeamCard />
        </div>
        <div className="space-y-4">
          <Card><h2 className="mb-3 text-lg font-semibold">Opening hours (OPD)</h2><OpdEditor hours={draft.opdHours} set={(h) => set({ opdHours: h })} error={errors.opdHours} /></Card>
        </div>
      </div>
      <div className="sticky bottom-20 z-10 mt-4 lg:static flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3 shadow-lg lg:bottom-4">
        <Button variant="primary" onClick={() => void save()} disabled={busy || !online}>{busy ? 'Saving…' : 'Save clinic'}</Button>
        {saved && <span role="status" className="text-base font-medium text-primary">Saved.</span>}
        {formError && <span role="alert" className="text-base text-rose-700">{formError}</span>}
        {!online && <Banner tone="neutral" icon="wifiOff">Offline: saving is paused.</Banner>}
      </div>
    </div>
  );
}
