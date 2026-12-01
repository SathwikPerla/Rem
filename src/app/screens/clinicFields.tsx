import type { ClinicSettings, Lang, OpdHours, Weekday } from '../client';
import { LANGUAGE } from '../logic/labels';
import { LanguageOptions } from '../ui/LanguageOptions';
import { isExtraLang } from '@rem/core';
import { copyToWeekdays, DEFAULT_WINDOW, TIMEZONES, WEEKDAYS } from '../logic/opd';
import { Button, Field, inputClass } from '../ui/kit';

export type ClinicDraft = Pick<ClinicSettings, 'name' | 'phone' | 'address' | 'city' | 'timezone' | 'languages' | 'opdHours'>;
export type Errors = Partial<Record<keyof ClinicDraft | 'doctorName', string>>;

export const draftOf = (c: ClinicSettings | null): ClinicDraft => ({
  name: c?.name ?? '', phone: c?.phone ?? '', address: c?.address ?? '', city: c?.city ?? '', timezone: c?.timezone ?? 'Asia/Kolkata', languages: c?.languages ?? [], opdHours: c?.opdHours ?? {},
});

export function DetailsFields({ draft, set, errors }: { draft: ClinicDraft; set: (p: Partial<ClinicDraft>) => void; errors: Errors }) {
  return (
    <div className="space-y-4">
      <Field label="Clinic name" hint="Patients see this in their messages." error={errors.name}>
        {(id, d) => <input id={id} aria-describedby={d} aria-invalid={!!errors.name} className={inputClass(!!errors.name)} value={draft.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} autoComplete="organization" />}
      </Field>
      <Field label="Clinic phone" hint="Rem gives this number to patients who ask for the clinic." error={errors.phone}>
        {(id, d) => <input id={id} aria-describedby={d} aria-invalid={!!errors.phone} className={`${inputClass(!!errors.phone)} num`} type="tel" value={draft.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="040 2345 6789" />}
      </Field>
      <Field label="Address" error={errors.address}>
        {(id, d) => <textarea id={id} aria-describedby={d} aria-invalid={!!errors.address} className={`${inputClass(!!errors.address)} min-h-20 py-2`} maxLength={300} value={draft.address} onChange={(e) => set({ address: e.target.value })} />}
      </Field>
      <Field label="City (optional)">
        {(id) => <input id={id} className={inputClass()} value={draft.city} maxLength={80} onChange={(e) => set({ city: e.target.value })} />}
      </Field>
    </div>
  );
}

export function OpdEditor({ hours, set, error }: { hours: OpdHours; set: (h: OpdHours) => void; error?: string }) {
  const update = (day: Weekday, i: number, part: 'open' | 'close', v: string) => set({ ...hours, [day]: (hours[day] ?? []).map((w, j) => (j === i ? { ...w, [part]: v } : w)) });
  return (
    <div>
      <p className="mb-3 text-base text-muted">Rem tells patients honestly when the clinic is closed, and raises urgent alerts by these hours. Add every day you see patients.</p>
      <div className="space-y-3">
        {WEEKDAYS.map(({ key, label }) => {
          const windows = hours[key] ?? [];
          const open = windows.length > 0;
          return (
            <fieldset key={key} className="rounded-lg border border-line p-3">
              <legend className="px-1 text-base font-medium">{label}</legend>
              <label className="flex min-h-12 items-center gap-3">
                <input type="checkbox" className="h-5 w-5 accent-emerald-700" checked={open} onChange={(e) => set({ ...hours, [key]: e.target.checked ? [{ ...DEFAULT_WINDOW }] : [] })} />
                <span className="text-base">{open ? 'Open' : 'Closed'}</span>
              </label>
              {windows.map((w, i) => (
                <div key={i} className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor={`${key}-o-${i}`}>{label} opens</label>
                  <input id={`${key}-o-${i}`} type="time" className={`${inputClass()} num w-36!`} value={w.open} onChange={(e) => update(key, i, 'open', e.target.value)} />
                  <span aria-hidden>to</span>
                  <label className="sr-only" htmlFor={`${key}-c-${i}`}>{label} closes</label>
                  <input id={`${key}-c-${i}`} type="time" className={`${inputClass()} num w-36!`} value={w.close} onChange={(e) => update(key, i, 'close', e.target.value)} />
                  {windows.length > 1 && <Button variant="ghost" aria-label={`Remove ${label} time range ${i + 1}`} onClick={() => set({ ...hours, [key]: windows.filter((_, j) => j !== i) })}>Remove</Button>}
                </div>
              ))}
              {open && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {windows.length < 3 && <Button variant="ghost" onClick={() => set({ ...hours, [key]: [...windows, { open: '17:00', close: '20:00' }] })}>Add another time range</Button>}
                  {key === 'mon' && <Button variant="ghost" onClick={() => set(copyToWeekdays(hours, 'mon'))}>Copy Monday to Tuesday–Friday</Button>}
                </div>
              )}
            </fieldset>
          );
        })}
      </div>
      {error && <p role="alert" className="mt-2 text-base text-rose-700">{error}</p>}
    </div>
  );
}

export function LanguageFields({ draft, set, offered, errors }: { draft: ClinicDraft; set: (p: Partial<ClinicDraft>) => void; offered: Lang[]; errors: Errors }) {
  const left = offered.filter((l) => !draft.languages.includes(l));
  return (
    <div className="space-y-4">
      <div>
        <Field label="Languages your patients read" hint="A patient’s messages are never sent in a different language." error={errors.languages}>
          {(id, d) => (
            <select id={id} aria-describedby={d} aria-invalid={!!errors.languages} className={inputClass(!!errors.languages)} value="" disabled={!left.length} onChange={(e) => { if (e.target.value) set({ languages: [...draft.languages, e.target.value as Lang] }); }}>
              <option value="">{left.length ? 'Add a language…' : 'All languages added'}</option>
              <LanguageOptions languages={left} />
            </select>
          )}
        </Field>
        {draft.languages.length > 0 && (
          <ul aria-label="Chosen languages" className="mt-2 space-y-2">
            {draft.languages.map((l) => (
              <li key={l} className="flex min-h-12 items-center justify-between gap-3 rounded-lg border border-slate-300 px-3">
                <span className="text-base">{LANGUAGE[l].en}{l !== 'en' && <span className="ml-2 text-muted">{LANGUAGE[l].native}</span>}{isExtraLang(l) && <span className="ml-2 text-sm text-muted">computer-translated</span>}</span>
                <button type="button" className="min-h-11 text-sm text-muted underline" aria-label={`Remove ${LANGUAGE[l].en}`} onClick={() => set({ languages: draft.languages.filter((x) => x !== l) })}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        {offered.some(isExtraLang) && <p className="mt-2 text-sm text-muted">Computer-translated languages: only the prescription you send with “Send to patient” is written in them, translated by Sarvam and not checked by a native speaker. Rem sends no reminders or replies in them.</p>}
      </div>
      <Field label="Time zone">
        {(id) => (
          <select id={id} className={inputClass()} value={draft.timezone} onChange={(e) => set({ timezone: e.target.value })}>
            {[...new Set([...TIMEZONES, draft.timezone])].map((t) => <option key={t} value={t}>{t === 'Asia/Kolkata' ? 'India (Asia/Kolkata)' : t}</option>)}
          </select>
        )}
      </Field>
    </div>
  );
}
