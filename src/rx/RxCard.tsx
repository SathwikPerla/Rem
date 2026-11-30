import { fillMissing } from '../engine';
import { useState, type ReactNode } from 'react';
import { Icon } from '../app/ui/Icon';
import { acceptField, askField, chooseOption, handleDoctorText, markUnknown, removeItem, setTypedName, typeDose } from '../engine';
import { chipText, durationText, fieldIsUnclear, fmt12, itemStatus, repeatPhraseEn, unitWord } from '../lib/item';
import type { Item } from '../types';
import LookAlikeChooser from './LookAlikeChooser';

type Look = { word: string; wordClass: string; stripe: string; ring: string; icon: ReactNode };
const SWAP = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden><path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" /></svg>;

/** Status is icon + word + colour, never colour alone (PRODUCT_PLAN 10). */
export function lookOf(item: Item): Look {
  const s = itemStatus(item);
  // The name is asked first: a look-alike choice shows as CHOOSE even while other fields are still missing.
  if (item.nameState === 'ambiguous') return { word: 'CHOOSE', wordClass: 'bg-warn-soft text-amber-800', stripe: 'bg-amber-400', ring: 'border-amber-300', icon: SWAP };
  if (s === 'green') return { word: 'CLEAR', wordClass: 'bg-primary-soft text-emerald-800', stripe: 'bg-emerald-500', ring: 'border-emerald-300', icon: <Icon name="checkCircle" className="h-4 w-4" /> };
  if (s === 'red') return { word: 'NEEDS INPUT', wordClass: 'bg-urgent-soft text-rose-700', stripe: 'bg-rose-500', ring: 'border-rose-300', icon: <Icon name="alert" className="h-4 w-4" /> };
  return { word: 'CHECK', wordClass: 'bg-warn-soft text-amber-800', stripe: 'bg-amber-400', ring: 'border-amber-300', icon: <Icon name="helpCircle" className="h-4 w-4" /> };
}

const btn = 'inline-flex min-h-12 items-center justify-center rounded-lg border px-4 text-base font-medium';

function Row({ label, unclear, children }: { label: string; unclear?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="w-20 shrink-0 text-sm uppercase tracking-wide text-muted">{label}</span>
      <span className={`min-w-0 flex-1 text-base text-ink ${unclear ? 'underline decoration-amber-500 decoration-wavy decoration-2 underline-offset-4' : ''}`}>{children}</span>
    </div>
  );
}

/** A value to be typed on the card: numeric keypad for a dose, plain text for the rest. */
/** An example in the box for what this card is missing. */
const missingHint = (item: Item) => {
  const miss = item.flags.filter((f) => f.startsWith('missing:')).map((f) => f.slice(8));
  if (miss.includes('times') && miss.includes('duration')) return 'e.g. 1-0-1 after food for 5 days';
  if (miss.includes('times')) return 'e.g. morning and night, or 1-0-1 after food';
  if (miss.includes('duration')) return 'e.g. for 5 days';
  if (miss.includes('dose')) return 'e.g. 650 mg';
  return 'e.g. every morning';
};

function TypeField({ label, numeric, placeholder, onSubmit, onCancel }: { label: string; numeric?: boolean; placeholder?: string; onSubmit: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState('');
  return (
    <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onSubmit(v.trim()); }}>
      <input aria-label={label} autoFocus inputMode={numeric ? 'decimal' : 'text'} className="min-h-12 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-base" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder ?? (numeric ? 'e.g. 5' : '')} />
      <button type="submit" className={`${btn} border-primary bg-primary text-white`}>Save</button>
      <button type="button" className={`${btn} border-slate-300 bg-white`} onClick={onCancel}>Cancel</button>
    </form>
  );
}

/** The three ways out of a yellow value. A dose that failed the plausibility check has no "Yes, keep": it must be said or typed again. */
function Resolver({ item, field, label, hasValue, onSay }: { item: Item; field: 'dose' | 'times' | 'duration'; label: string; hasValue: boolean; onSay?: () => void }) {
  const [typing, setTyping] = useState(false);
  const plausibility = field === 'dose' && item.uncertain.includes('dose_high');
  const submit = (v: string) => {
    setTyping(false);
    if (field === 'dose') void typeDose(item.id, v);
    else void askField(item.id, field).then(() => handleDoctorText(v));
  };
  return (
    <div className="mt-2 rounded-lg bg-warn-soft p-3">
      <p className="text-base font-medium text-amber-900">
        {plausibility ? `Please say or type the ${item.name} dose again.` : hasValue ? `Heard unclearly. Is this ${label} right?` : `Please give the ${label}.`}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {hasValue && !plausibility && <button type="button" className={`${btn} border-emerald-400 bg-white text-emerald-800`} onClick={() => void acceptField(item.id, field)}>Yes, keep</button>}
        {onSay && <button type="button" className={`${btn} border-amber-400 bg-white text-amber-900`} onClick={onSay}>Say again</button>}
        <button type="button" className={`${btn} border-amber-400 bg-white text-amber-900`} onClick={() => setTyping(true)}>Type</button>
      </div>
      {typing && <TypeField label={`Type the ${label}`} numeric={field === 'dose'} onSubmit={submit} onCancel={() => setTyping(false)} />}
    </div>
  );
}

export default function RxCard({ item, readOnly, flashN, onSay }: { item: Item; readOnly: boolean; flashN?: number; onSay?: (itemId: string, field: 'dose' | 'times' | 'duration') => void }) {
  const [typedName, setTypedNameText] = useState('');
  const [other, setOther] = useState(false);
  const look = lookOf(item);
  const dose = item.dose !== undefined ? `${item.dose} ${item.type === 'medicine' ? (item.unit ?? 'mg') : unitWord(item.unit, item.dose)}` : null;
  const missing = <span className="font-medium text-rose-700">missing</span>;
  const exact = item.heardAs && item.heardAs.toLowerCase() !== item.name.toLowerCase();

  return (
    <article id={`card-${item.id}`} aria-label={`${item.name}. ${look.word}`} className={`relative overflow-hidden rounded-xl border bg-white pl-3 shadow-sm ${look.ring} ${flashN ? 'flash' : ''}`}>
      <div className={`absolute inset-y-0 left-0 w-1.5 ${look.stripe}`} aria-hidden />
      <div className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-semibold ${look.wordClass}`}>{look.icon}{look.word}</span>
            <h3 className="mt-1 break-words text-lg font-semibold text-ink">{item.nameState === 'ok' ? item.name : item.heardAs ?? item.name}</h3>
            {item.brand && <p className="text-sm text-muted">brand: {item.brand}</p>}
            {exact && item.nameState === 'ok' && !item.typed && <p className="text-sm text-muted">heard “{item.heardAs}”</p>}
            {item.heardChange && item.uncertain.length > 0 && <p className="text-sm font-medium text-amber-900">Changed while listening: {item.heardChange}</p>}
            {item.typed && <p className="text-sm text-muted">typed by you · not in the built-in list</p>}
          </div>
          {!readOnly && (
            <button type="button" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-slate-100" aria-label={`Remove ${item.name}`} onClick={() => removeItem(item.id)}>
              <Icon name="x" />
            </button>
          )}
        </div>

        {item.nameState === 'ambiguous' && !readOnly && (
          <div className="rounded-lg bg-warn-soft p-3">
            <LookAlikeChooser options={item.candidates} heardAs={item.heardAs} onChoose={(n) => void chooseOption(item.id, n)} onOther={() => void markUnknown(item.id)} />
          </div>
        )}

        {item.nameState === 'unknown' && !readOnly && (
          <form className="rounded-lg bg-urgent-soft p-3" onSubmit={(e) => { e.preventDefault(); void setTypedName(item.id, typedName); setTypedNameText(''); }}>
            <p className="text-base font-medium text-rose-800">Not in list. Spell or type it.</p>
            <div className="mt-2 flex gap-2">
              <input aria-label="Correct medicine name" className="min-h-12 min-w-0 flex-1 rounded-lg border border-rose-200 bg-white px-3 text-base" placeholder={`Name for “${item.heardAs ?? item.name}”`} value={typedName} onChange={(e) => setTypedNameText(e.target.value)} />
              <button type="submit" className={`${btn} border-rose-600 bg-rose-700 text-white`}>Save</button>
            </div>
            <p className="mt-1 text-sm text-rose-800">Saved to your dictionary for next time.</p>
          </form>
        )}

        {item.nameState === 'ok' && (
          <>
            {item.type !== 'followup' && (
              <>
                <Row label={item.type === 'routine' ? 'Amount' : 'Dose'} unclear={fieldIsUnclear(item, 'dose')}>
                  {dose ?? (item.type === 'medicine' ? missing : <span className="text-muted">none</span>)}
                  {item.type === 'medicine' && item.quantity !== undefined && <span className="text-muted"> · {item.quantity} {item.quantity === 1 ? 'tablet' : 'tablets'}</span>}
                </Row>
                {!readOnly && item.uncertain.some((u) => u === 'dose' || u === 'dose_high') && <Resolver item={item} field="dose" label="dose" hasValue={item.dose !== undefined} onSay={onSay && (() => onSay(item.id, 'dose'))} />}
              </>
            )}
            {item.listedOnly ? (
              <Row label="Reminders"><span className="font-medium text-ink">Listed, not reminded</span><span className="text-muted"> · {item.listedOnly === 'as_needed' ? 'only when needed' : 'taper'}</span></Row>
            ) : (
              <>
                <Row label={item.type === 'followup' ? 'Reminder' : 'Times'} unclear={fieldIsUnclear(item, 'times')}>
                  {item.type === 'followup' ? <span>1 day before, {fmt12(item.schedule[0]?.time ?? '09:00')}</span> : item.schedule.length ? (
                    <span className="flex flex-wrap items-center gap-1">
                      {item.repeat && <span className="mr-1 font-medium">{repeatPhraseEn(item.repeat)}</span>}
                      {item.schedule.map((e, i) => <span key={i} className="rounded-full bg-slate-100 px-2.5 py-1 text-sm font-medium text-slate-800">{chipText(e)}{e.qty !== undefined && item.quantity === undefined ? ` · ${e.qty}` : ''}</span>)}
                      {item.freq && item.freq !== item.schedule.length && <span className="text-sm text-amber-800">said {item.freq}× a day</span>}
                    </span>
                  ) : item.type === 'medicine' ? missing : <span className="text-muted">no time given</span>}
                </Row>
                {!readOnly && (item.uncertain.includes('times') || item.flags.includes('freq_mismatch')) && <Resolver item={item} field="times" label="time" hasValue={item.schedule.length > 0} onSay={onSay && (() => onSay(item.id, 'times'))} />}
              </>
            )}
            {!item.listedOnly && (
              <>
                <Row label={item.type === 'followup' ? 'Return in' : 'Duration'} unclear={fieldIsUnclear(item, 'duration')}>
                  {item.durationValue !== undefined ? durationText(item.durationValue, item.durationUnit) : item.type === 'routine' ? <span className="text-muted">ongoing</span> : missing}
                </Row>
                {!readOnly && item.uncertain.includes('duration') && <Resolver item={item} field="duration" label="duration" hasValue={item.durationValue !== undefined} onSay={onSay && (() => onSay(item.id, 'duration'))} />}
              </>
            )}
            {item.flags.some((f) => f.startsWith('missing:') || f === 'unsupported_schedule') && !readOnly && (
              <div>
                <button type="button" className={`${btn} border-rose-300 bg-white text-rose-800`} onClick={() => setOther(!other)}>
                  Type the missing value
                </button>
                {other && <TypeField label="Missing value" placeholder={missingHint(item)} onSubmit={(v) => {
                  setOther(false);
                  // A bare dose ("650", "5 mg") for a card missing its dose; anything else (times, days, "twice a day") fills all it gives.
                  const onlyDose = /^\d+(?:[.,]\d+)?\s*(?:mg|mcg|g|iu|units?|ml)?$/i.test(v.trim());
                  void (onlyDose && item.flags.includes('missing:dose') ? typeDose(item.id, v) : fillMissing(item.id, v));
                }} onCancel={() => setOther(false)} />}
              </div>
            )}
            {item.unsupported && <p className="text-base text-rose-800">“{item.unsupported}” cannot be reminded yet. Tell the patient directly and remove it, or give a daily time.</p>}
            {item.notes && <Row label="Notes">{item.notes}</Row>}
          </>
        )}
      </div>
    </article>
  );
}
