import { useState } from 'react';
import { Card } from '../app/ui/kit';
import { patchSession } from '../core';
import { emptyDetails } from '../lib/details';
import { useStore } from '../state';
import type { PatientDetails } from '../types';

const field = 'min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base';
const list = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);

/** One box that follows what was heard, until the doctor starts typing in it. */
function Box({ label, value, numeric, onSave }: { label: string; value: string; numeric?: boolean; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="block text-sm text-muted">{label}
      <input
        className={field} inputMode={numeric ? 'decimal' : 'text'} value={draft ?? value} placeholder="Not set"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== null) onSave(draft); setDraft(null); }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
    </label>
  );
}

/** What is known about this patient: saved from earlier visits, filled in from the conversation, correctable by the doctor. Never advice. */
export default function DetailsCard() {
  const d = useStore((s) => s.session.details) ?? emptyDetails();
  const name = useStore((s) => s.patients.find((p) => p.id === s.session.patientId)?.name);
  const save = (patch: Partial<PatientDetails>) => patchSession((s) => ({ details: { ...emptyDetails(), ...s.details, ...patch } }));
  const num = (v: string, lo: number, hi: number) => { const n = Number(v); return v.trim() && n >= lo && n <= hi ? n : undefined; };
  const missing = [d.age === undefined && 'age', d.weightKg === undefined && 'weight', d.heightCm === undefined && 'height', !d.conditions.length && 'health conditions', !d.allergies.length && 'allergies'].filter(Boolean);
  return (
    <Card aria-label="Patient details">
      <h2 className="text-base font-semibold text-ink">Patient details{name ? `: ${name}` : ''}</h2>
      {d.allergies.length > 0 && <p className="mt-1 rounded-lg bg-urgent-soft px-2 py-1 text-base font-medium text-rose-800">Allergies: {d.allergies.join(', ')}</p>}
      {!!missing.length && <p className="mt-1 text-sm text-amber-900">Not set: {missing.join(', ')}.</p>}
      <div className="mt-2 grid grid-cols-3 gap-2">
        <Box label="Age (years)" numeric value={d.age?.toString() ?? ''} onSave={(v) => save({ age: num(v, 0, 120) })} />
        <Box label="Weight (kg)" numeric value={d.weightKg?.toString() ?? ''} onSave={(v) => save({ weightKg: num(v, 1, 300) })} />
        <Box label="Height (cm)" numeric value={d.heightCm?.toString() ?? ''} onSave={(v) => save({ heightCm: num(v, 40, 250) })} />
      </div>
      <div className="mt-2 space-y-2">
        <Box label="Health conditions (comma between)" value={d.conditions.join(', ')} onSave={(v) => save({ conditions: list(v) })} />
        <Box label="Allergies (comma between)" value={d.allergies.join(', ')} onSave={(v) => save({ allergies: list(v) })} />
      </div>
    </Card>
  );
}
