import { useState, type FormEvent } from 'react';
import { messageFor, patients, type Identity, type Lang } from '../client';
import { LANGUAGE } from '../logic/labels';
import { mobileDigits } from '../logic/phone';
import { Button, Field, inputClass, Sheet } from '../ui/kit';

/**
 * Add a patient to the clinic and to today's list: name, phone, language. Used by the front desk and the owner.
 * A phone this clinic already has under another name asks first whether this is a different person.
 */
export default function AddPatientSheet({ languages, onClose, onAdded }: { languages: Lang[]; onClose: () => void; onAdded: (p: Identity) => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [language, setLanguage] = useState<Lang | ''>('');
  const [errors, setErrors] = useState<{ name?: string; phone?: string; language?: string; form?: string }>({});
  const [existing, setExisting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(confirmName: boolean) {
    const digits = mobileDigits(phone);
    const next: typeof errors = {};
    if (!name.trim()) next.name = 'Enter the patient’s name.';
    if (!digits) next.phone = 'Enter a valid 10-digit mobile number.';
    if (!language) next.language = 'Choose the language for their messages.';
    setErrors(next);
    if (Object.keys(next).length || !digits || !language) return;
    setBusy(true);
    const r = await patients.add({ name: name.trim(), phone: digits, language, confirmName });
    setBusy(false);
    if (r.ok) return onAdded(r.data.patient);
    if (r.status === 409 && r.error === 'name_mismatch') return setExisting(r.existingName ?? 'another name');
    setErrors({ form: messageFor(r.error) });
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(false);
  };

  return (
    <Sheet title="Add patient" onClose={onClose} footer={
      existing ? null : (<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={() => void save(false)} disabled={busy}>{busy ? 'Adding…' : 'Add to today’s list'}</Button>
      </>)
    }>
      {existing ? (
        <div role="alert" className="space-y-4">
          <p className="text-base">This phone number is already saved as <b>{existing}</b>. Is {name.trim() || 'this patient'} a different person who uses the same phone?</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => { setExisting(null); void save(true); }} disabled={busy}>Yes, a different person</Button>
            <Button onClick={() => setExisting(null)}>No, go back and check</Button>
          </div>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={submit} noValidate>
          <Field label="Patient name" error={errors.name}>
            {(id, d) => <input id={id} aria-describedby={d} aria-invalid={!!errors.name} className={inputClass(!!errors.name)} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />}
          </Field>
          <Field label="Mobile number" hint="The number WhatsApp messages go to." error={errors.phone}>
            {(id, d) => <input id={id} aria-describedby={d} aria-invalid={!!errors.phone} className={`${inputClass(!!errors.phone)} num`} type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" />}
          </Field>
          <Field label="Language for messages" hint="Ask the patient. Messages are only ever sent in this language." error={errors.language}>
            {(id, d) => (
              <select id={id} aria-describedby={d} aria-invalid={!!errors.language} className={inputClass(!!errors.language)} value={language} onChange={(e) => setLanguage(e.target.value as Lang)}>
                <option value="">Choose…</option>
                {languages.map((l) => <option key={l} value={l}>{l === 'en' ? 'English' : `${LANGUAGE[l].en} · ${LANGUAGE[l].native}`}</option>)}
              </select>
            )}
          </Field>
          {errors.form && <p role="alert" className="text-base text-rose-700">{errors.form}</p>}
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </form>
      )}
    </Sheet>
  );
}
