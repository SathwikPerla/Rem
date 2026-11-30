import { useMemo, useState } from 'react';
import { Button } from '../app/ui/kit';
import { MEDICINES } from '../data/medicines';
import { handleDoctorText } from '../engine';
import { key } from '../lib/fuzzy';

/** "1-0-1" style patterns: morning-afternoon-night. Only a way to write the schedule; Rem never offers a medicine, dose or duration. */
export const PATTERNS = ['1-0-1', '1-1-1', '1-0-0', '0-1-0', '0-0-1'] as const;
const UNITS = ['mg', 'mcg', 'g', 'IU', 'units', 'ml'] as const;

const inputCls = 'min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-ink';

/**
 * Typed-first mode, equal to voice (PRODUCT_PLAN 4.2): type the letters of a medicine, enter the dose, pick the pattern and the days.
 * It builds the same sentence a doctor would say and sends it through the same engine, so the cards, the safety checks and the read-back
 * are identical. Autocomplete matches only the letters typed and offers nothing before that.
 */
export default function TypedComposer() {
  const [name, setName] = useState('');
  const [dose, setDose] = useState('');
  const [unit, setUnit] = useState<(typeof UNITS)[number]>('mg');
  const [pattern, setPattern] = useState<string>('');
  const [days, setDays] = useState('');
  const [dur, setDur] = useState<'days' | 'weeks' | 'months'>('days');
  const matches = useMemo(() => {
    const k = key(name);
    return k.length < 2 ? [] : MEDICINES.filter((m) => key(m).startsWith(k)).slice(0, 5);
  }, [name]);

  const ok = name.trim().length > 1 && /^\d+(\.\d+)?$/.test(dose) && !!pattern && /^\d+$/.test(days);
  const submit = () => {
    void handleDoctorText(`${name.trim()} ${dose} ${unit} ${pattern} for ${days} ${dur}`);
    setName(''); setDose(''); setPattern(''); setDays('');
  };

  return (
    <form className="space-y-3 rounded-xl border border-line bg-surface p-3" aria-label="Type a medicine" onSubmit={(e) => { e.preventDefault(); if (ok) submit(); }}>
      <div>
        <label htmlFor="rx-med" className="mb-1 block text-base font-medium text-ink">Medicine</label>
        <input id="rx-med" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" placeholder="Type the first letters" />
        {matches.length > 0 && !matches.some((m) => key(m) === key(name)) && (
          <ul className="mt-1 flex flex-wrap gap-2" aria-label="Matching medicines">
            {matches.map((m) => <li key={m}><button type="button" className="min-h-12 rounded-lg border border-slate-300 bg-white px-3 text-base" onClick={() => setName(m)}>{m}</button></li>)}
          </ul>
        )}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
        <div>
          <label htmlFor="rx-dose" className="mb-1 block text-base font-medium text-ink">Dose</label>
          <input id="rx-dose" className={inputCls} inputMode="decimal" value={dose} onChange={(e) => setDose(e.target.value.replace(',', '.'))} />
        </div>
        <div>
          <label htmlFor="rx-unit" className="mb-1 block text-base font-medium text-ink">Unit</label>
          <select id="rx-unit" className={inputCls} value={unit} onChange={(e) => setUnit(e.target.value as (typeof UNITS)[number])}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select>
        </div>
      </div>
      <fieldset>
        <legend className="mb-1 text-base font-medium text-ink">Pattern (morning-afternoon-night)</legend>
        <div className="flex flex-wrap gap-2">
          {PATTERNS.map((p) => (
            <button key={p} type="button" aria-pressed={pattern === p} onClick={() => setPattern(p)} className={`num min-h-12 min-w-16 rounded-lg border px-3 text-base font-medium ${pattern === p ? 'border-primary bg-primary text-white' : 'border-slate-300 bg-white text-ink'}`}>{p}</button>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2">
        <div>
          <label htmlFor="rx-days" className="mb-1 block text-base font-medium text-ink">For how long</label>
          <input id="rx-days" className={inputCls} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} />
        </div>
        <div>
          <label htmlFor="rx-dur" className="mb-1 block text-base font-medium text-ink">&nbsp;</label>
          <select id="rx-dur" aria-label="Duration unit" className={inputCls} value={dur} onChange={(e) => setDur(e.target.value as typeof dur)}><option>days</option><option>weeks</option><option>months</option></select>
        </div>
      </div>
      <Button type="submit" variant="primary" className="w-full" disabled={!ok}>Add to prescription</Button>
      <p className="text-sm text-muted">Anything else (a routine, a follow-up, a weekly medicine) can be typed in the box below, in plain words.</p>
    </form>
  );
}
