import { useState, type ReactNode } from 'react';
import { acceptField, askField, chooseOption, markUnknown, removeItem, setTypedName } from '../engine';
import { chipText, durationText, fieldIsUnclear, fmt12, itemStatus, unitWord } from '../lib/item';
import { toggleDoctorMic } from '../mic';
import { store, useStore } from '../state';
import type { Item } from '../types';
import { MicIcon } from './ui';

const STATUS = {
  green: { ring: 'border-emerald-300', stripe: 'bg-emerald-500', label: 'Clear', badge: 'bg-emerald-100 text-emerald-800' },
  yellow: { ring: 'border-amber-300', stripe: 'bg-amber-400', label: 'Check', badge: 'bg-amber-100 text-amber-800' },
  red: { ring: 'border-rose-300', stripe: 'bg-rose-500', label: 'Needs input', badge: 'bg-rose-100 text-rose-800' },
};

const TYPE_LABEL = { medicine: 'Medicine', routine: 'Routine', followup: 'Follow-up' };

function Field({ label, unclear, onRepeat, onKeep, hasValue, readOnly, children }: { label: string; unclear: boolean; onRepeat: () => void; onKeep?: () => void; hasValue?: boolean; readOnly: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-2 text-sm">
      <span className="w-16 shrink-0 pt-0.5 text-xs uppercase tracking-wide text-slate-500">{label}</span>
      <span className={`min-w-0 flex-1 ${unclear ? 'underline decoration-amber-500 decoration-wavy decoration-2 underline-offset-4' : ''}`}>{children}</span>
      {unclear && !readOnly && (
        <span className="flex w-full flex-wrap items-center gap-2 pl-[4.5rem]">
          {hasValue && <span className="text-xs text-amber-800">Heard unclearly. Is this right?</span>}
          {hasValue && onKeep && (
            <button className="min-h-9 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100" onClick={onKeep}>
              Yes, keep
            </button>
          )}
          <button
            className="inline-flex min-h-9 items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 text-xs text-amber-800 hover:bg-amber-100"
            onClick={onRepeat}
            aria-label={`Say the ${label.toLowerCase()} again`}
            title={`Say the ${label.toLowerCase()} again`}
          >
            <MicIcon className="h-3.5 w-3.5" /> Repeat
          </button>
        </span>
      )}
    </div>
  );
}

export default function ItemCard({ item, readOnly }: { item: Item; readOnly: boolean }) {
  const flash = useStore((s) => s.session.flash);
  const [typed, setTyped] = useState('');
  const status = itemStatus(item);
  const st = STATUS[status];
  const flashing = flash?.itemId === item.id;

  const repeat = (field: 'dose' | 'times' | 'duration' | 'name') => {
    void askField(item.id, field);
    if (!store.get().ui.listening) toggleDoctorMic();
  };

  const missing = <span className="text-rose-600">missing</span>;
  const dose = item.dose !== undefined ? `${item.dose} ${item.type === 'medicine' ? (item.unit ?? 'mg') : unitWord(item.unit, item.dose)}` : null;

  return (
    <div id={`card-${item.id}`} className={`relative overflow-hidden rounded-xl border bg-white pl-3 shadow-sm ${st.ring} ${flashing ? 'flash' : ''}`}>
      <div className={`absolute inset-y-0 left-0 w-1.5 ${st.stripe}`} />
      <div className="space-y-1.5 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className={`text-base font-semibold ${fieldIsUnclear(item, 'name') || item.nameState !== 'ok' ? 'underline decoration-amber-500 decoration-wavy decoration-2 underline-offset-2' : ''}`}>
                {item.name}
              </span>
              {item.brand && <span className="text-xs text-slate-500">brand: {item.brand}</span>}
              {item.heardAs && item.nameState === 'ok' && !item.typed && <span className="text-xs text-slate-400">heard “{item.heardAs}”</span>}
              {item.typed && <span className="text-xs text-slate-500">typed by doctor · not in built-in list</span>}
            </div>
            <div className="text-xs text-slate-500">{TYPE_LABEL[item.type]}</div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${st.badge}`}>{st.label}</span>
            {!readOnly && (
              <button className="flex h-11 w-11 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 sm:h-9 sm:w-9" onClick={() => removeItem(item.id)} title="Remove" aria-label={`Remove ${item.name}`}>✕</button>
            )}
          </div>
        </div>

        {item.nameState === 'unknown' && !readOnly && (
          <div className="rounded-lg bg-rose-50 p-2 text-sm">
            <div className="font-medium text-rose-800">Not in list, please spell or type it.</div>
            <form
              className="mt-1.5 flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                void setTypedName(item.id, typed);
                setTyped('');
              }}
            >
              <input
                className="min-h-10 min-w-0 flex-1 rounded-md border border-rose-200 bg-white px-2 py-1"
                aria-label="Correct medicine name"
                placeholder={`Correct name for “${item.heardAs ?? item.name}”`}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
              <button className="rounded-md bg-rose-600 px-2.5 py-1 text-white hover:bg-rose-700" type="submit">Save</button>
            </form>
            <div className="mt-1 text-xs text-rose-700">Saved to your personal dictionary for next time.</div>
          </div>
        )}

        {item.nameState === 'ambiguous' && !readOnly && (
          <div className="rounded-lg bg-amber-50 p-2 text-sm">
            <div className="font-medium text-amber-900">
              {item.candidates.length > 1 ? `Did you mean ${item.candidates.join(' or ')}?` : `Did you mean ${item.candidates[0]}?`}
              {item.heardAs && <span className="font-normal text-amber-700"> (heard “{item.heardAs}”)</span>}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {item.candidates.map((c) => (
                <button key={c} className="rounded-md border border-amber-300 bg-white px-2.5 py-1 font-medium hover:bg-amber-100" onClick={() => void chooseOption(item.id, c)}>{c}</button>
              ))}
              <button className="rounded-md px-2 py-1 text-amber-800 hover:bg-amber-100" onClick={() => void markUnknown(item.id)}>
                Something else
              </button>
            </div>
          </div>
        )}

        {item.type !== 'followup' && (
          <Field label={item.type === 'routine' ? 'Amount' : 'Dose'} unclear={fieldIsUnclear(item, 'dose')} hasValue={item.dose !== undefined} onKeep={() => void acceptField(item.id, 'dose')} onRepeat={() => repeat('dose')} readOnly={readOnly}>
            {dose ?? (item.type === 'medicine' ? missing : <span className="text-slate-400">—</span>)}
            {item.type === 'medicine' && item.quantity !== undefined && <span className="text-slate-500"> · {item.quantity} {item.quantity === 1 ? 'tablet' : 'tablets'}</span>}
          </Field>
        )}

        <Field label={item.type === 'followup' ? 'Reminder' : 'Times'} unclear={fieldIsUnclear(item, 'times')} hasValue={item.schedule.length > 0 && !item.flags.includes('freq_mismatch')} onKeep={() => void acceptField(item.id, 'times')} onRepeat={() => repeat('times')} readOnly={readOnly}>
          {item.type === 'followup' ? (
            <span className="text-slate-700">1 day before, {fmt12(item.schedule[0]?.time ?? '09:00')}</span>
          ) : item.schedule.length ? (
            <span className="flex flex-wrap gap-1">
              {item.schedule.map((e, i) => (
                <span key={i} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                  {chipText(e)}{e.qty !== undefined && item.quantity === undefined ? ` · ${e.qty}` : ''}
                </span>
              ))}
              {item.freq && item.freq !== item.schedule.length && <span className="text-xs text-amber-700">said {item.freq}× a day</span>}
            </span>
          ) : item.type === 'medicine' ? (
            <>{missing}{item.freq ? <span className="text-xs text-slate-500"> · said {item.freq}× a day</span> : null}</>
          ) : (
            <span className="text-slate-400">no time given</span>
          )}
        </Field>

        <Field label={item.type === 'followup' ? 'Return in' : 'Duration'} unclear={fieldIsUnclear(item, 'duration')} hasValue={item.durationValue !== undefined} onKeep={() => void acceptField(item.id, 'duration')} onRepeat={() => repeat('duration')} readOnly={readOnly}>
          {item.durationValue !== undefined ? durationText(item.durationValue, item.durationUnit) : item.type === 'routine' ? <span className="text-slate-400">ongoing</span> : missing}
        </Field>

        {item.notes && (
          <div className="flex gap-2 text-sm">
            <span className="w-16 shrink-0 text-xs uppercase tracking-wide text-slate-500">Notes</span>
            <span>{item.notes}</span>
          </div>
        )}
      </div>
    </div>
  );
}
