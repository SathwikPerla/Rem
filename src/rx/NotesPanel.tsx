import { useEffect, useRef, useState } from 'react';
import { Button, Card } from '../app/ui/kit';
import { Icon } from '../app/ui/Icon';
import { sessionPatient } from '../core';
import { addOwnNote, addPhoto, decideNote, editNote, handleDoctorText, organiseNotes, removePhoto } from '../engine';
import { NOTE_GROUPS, NOTE_LABEL, PATIENT_GROUPS } from '../lib/consult';
import { LANG_NAME, planLine, reminderLine } from '../lib/i18n';
import { itemStatus } from '../lib/item';
import { useStore } from '../state';
import type { Item, Lang, NoteGroup, SessionNote, SessionPhoto } from '../types';

/** A pause this long after listening stops means the consultation (and its last transcription) is over. */
const SETTLE_MS = 1500;
/** While the mic is still on, the fields are filled again once no new words have arrived for this long (one call per pause, not per word). */
const LIVE_MS = 6000;
const MAX_SIDE = 2000;
const MAX_PDF_BYTES = 8 * 1024 * 1024;
/** One shared empty list: a new [] on every read would make the store selector re-render forever. */
const NONE: SessionPhoto[] = [];

/** The fields of the prescription pad, in the order a doctor writes them. Medicines and reminders sit between "Issue" and "Foods to eat". */
const FIELDS: { label: string; groups: NoteGroup[]; add: NoteGroup; hint: string }[] = [
  { label: 'Issue', groups: ['problem', 'complaints'], add: 'problem', hint: 'e.g. viral fever' },
  { label: 'Foods to eat', groups: ['eat'], add: 'eat', hint: 'e.g. khichdi, coconut water' },
  { label: 'Foods to avoid', groups: ['avoid'], add: 'avoid', hint: 'e.g. no cold drinks or oily food' },
  { label: 'What to do', groups: ['advice'], add: 'advice', hint: 'e.g. walk 30 minutes every morning' },
  { label: 'Follow-up', groups: ['followUp'], add: 'followUp', hint: 'e.g. review after 5 days' },
];
const ON_PAD = new Set(FIELDS.flatMap((f) => f.groups));
const RECORD_ONLY = NOTE_GROUPS.filter((g) => !ON_PAD.has(g));

/** A phone photo is several MB: it is shrunk to at most 2000 px and sent as JPEG, which keeps handwriting readable. A PDF goes as it is. */
async function readPhoto(file: File): Promise<Omit<SessionPhoto, 'id'> | string> {
  if (file.type === 'application/pdf') {
    if (file.size > MAX_PDF_BYTES) return 'That PDF is larger than 8 MB.';
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { name: file.name, mime: 'application/pdf', data: btoa(bin) };
  }
  if (!file.type.startsWith('image/')) return 'Choose a photo or a PDF.';
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return 'That photo could not be opened. Try a JPEG or PNG.';
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return { name: file.name, mime: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1] };
}

/** The doctor's written prescription: photos or PDFs, read together with what was said. Shown so each "From photo" line can be compared. */
function Photos() {
  const photos = useStore((s) => s.session.photos ?? NONE);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const add = async (files: FileList | null) => {
    setError(null);
    for (const f of [...(files ?? [])].slice(0, 4 - photos.length)) {
      const r = await readPhoto(f);
      if (typeof r === 'string') setError(r);
      else addPhoto(r);
    }
    if (input.current) input.current.value = '';
  };
  const shown = photos.find((p) => p.id === open);
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2">
        <input ref={input} type="file" accept="image/*,application/pdf" capture="environment" multiple className="sr-only" id="rx-photo" onChange={(e) => void add(e.target.files)} />
        <label htmlFor="rx-photo" className={`inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-surface px-4 text-base font-medium text-ink hover:bg-surface-muted ${photos.length >= 4 ? 'pointer-events-none opacity-50' : ''}`}>
          <Icon name="plus" />Add prescription photo
        </label>
        <span className="text-sm text-muted">Photo or PDF of what you wrote. Read with the conversation, never saved.</span>
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-rose-700">{error}</p>}
      {!!photos.length && (
        <ul className="mt-2 flex flex-wrap gap-2" aria-label="Prescription photos">
          {photos.map((p, i) => (
            <li key={p.id} className="flex items-center gap-1 rounded-lg border border-line bg-surface-muted p-1">
              <button type="button" onClick={() => setOpen(open === p.id ? null : p.id)} className="flex items-center gap-2 rounded px-1 text-sm text-ink" aria-label={`Show photo ${i + 1}`}>
                {p.mime === 'application/pdf' ? <span className="flex h-12 w-12 items-center justify-center rounded bg-slate-200 text-xs font-bold text-muted">PDF</span> : <img src={`data:${p.mime};base64,${p.data}`} alt="" className="h-12 w-12 rounded object-cover" />}
                <span className="max-w-32 truncate">{p.name || `Photo ${i + 1}`}</span>
              </button>
              <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => { removePhoto(p.id); if (open === p.id) setOpen(null); }} className="flex h-10 w-10 items-center justify-center rounded text-muted hover:bg-slate-100"><Icon name="x" /></button>
            </li>
          ))}
        </ul>
      )}
      {shown && shown.mime !== 'application/pdf' && <img src={`data:${shown.mime};base64,${shown.data}`} alt="The prescription as written" className="mt-2 max-h-[28rem] w-full rounded-lg border border-line object-contain" />}
    </div>
  );
}

const SOURCE_BADGE = {
  voice: ['Heard', 'bg-slate-100 text-slate-700', 'Said'],
  photo: ['From photo', 'bg-indigo-100 text-indigo-800', 'Read as'],
  typed: ['Typed by you', 'bg-emerald-100 text-emerald-800', ''],
} as const;

/** One line of the pad: where it came from, what the patient will read, and Accept / Ignore while it is only a proposal. */
function NoteLine({ n, lang }: { n: SessionNote; lang?: string }) {
  const toPatient = PATIENT_GROUPS.includes(n.group);
  const [badge, cls, said] = SOURCE_BADGE[n.source ?? 'voice'];
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(n.text);
  if (editing) {
    return (
      <li className="rounded-lg border border-primary p-2">
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { editNote(n.id, text); setEditing(false); } }}>
          <input aria-label={`Edit: ${n.text}`} autoFocus className="min-h-11 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-base" value={text} onChange={(e) => setText(e.target.value)} />
          <Button type="submit" variant="primary" disabled={!text.trim()}>Save</Button>
          <Button variant="ghost" onClick={() => { setText(n.text); setEditing(false); }}>Cancel</Button>
        </form>
        {said && <p className="mt-1 text-sm text-muted">{said}: “{n.quote}”</p>}
      </li>
    );
  }
  return (
    <li className={`rounded-lg border p-2 ${n.state === 'new' ? 'border-dashed border-amber-300 bg-warn-soft/40' : toPatient ? 'border-emerald-200' : 'border-line'}`}>
      <p className="text-base text-ink">{n.state === 'accepted' && <span aria-label="Accepted" className="mr-1 font-semibold text-primary">✓</span>}{n.text}</p>
      <p className="text-sm text-muted">
        <span className={`mr-1 rounded px-1.5 py-0.5 text-xs font-semibold ${cls}`}>{badge}</span>
        {said && <>{said}: “{n.quote}”</>}
      </p>
      {n.meaning && (
        <p className="mt-1 text-sm text-ink">
          <span className="font-medium">Meaning</span> <span className="text-muted">(Gemini’s reading, check it)</span>: {n.meaning}
          <button type="button" className="ml-2 font-medium text-primary underline" onClick={() => editNote(n.id, n.meaning!)}>Use meaning</button>
        </p>
      )}
      {toPatient && lang && lang !== 'en' && (
        <p className="mt-1 text-sm text-ink"><span className="font-medium">Patient gets ({LANG_NAME[lang as keyof typeof LANG_NAME]}):</span> {n.patientText ?? <span className="text-amber-900">no translation, sent as written</span>}</p>
      )}
      <div className="mt-1 flex flex-wrap gap-2">
        {n.state === 'new' && <Button onClick={() => decideNote(n.id, 'accepted')}>Accept</Button>}
        <Button variant="ghost" onClick={() => { setText(n.text); setEditing(true); }}>Edit</Button>
        <Button variant="ghost" onClick={() => decideNote(n.id, 'ignored')}>{n.state === 'new' ? 'Ignore' : 'Remove'}</Button>
      </div>
    </li>
  );
}

/** The doctor's own line for a field, accepted as typed. */
function AddLine({ label, hint, onAdd, disabled }: { label: string; hint: string; onAdd: (text: string) => void; disabled?: boolean }) {
  const [text, setText] = useState('');
  return (
    <form className="mt-1 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onAdd(text); setText(''); } }}>
      <input aria-label={`Add to ${label}`} disabled={disabled} className="min-h-11 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-base disabled:bg-surface-muted" placeholder={`Add · ${hint}`} value={text} onChange={(e) => setText(e.target.value)} />
      <Button type="submit" variant="ghost" disabled={disabled || !text.trim()}>Add</Button>
    </form>
  );
}

function Field({ label, children, toPatient }: { label: string; children: React.ReactNode; toPatient?: boolean }) {
  return (
    <section aria-label={label} className="border-t border-line pt-3">
      <h3 className="flex flex-wrap items-baseline gap-2 text-sm font-semibold uppercase tracking-wide text-subtle">
        {label}{toPatient && <span className="text-xs font-medium normal-case tracking-normal text-primary">sent to the patient</span>}
      </h3>
      <div className="mt-1">{children}</div>
    </section>
  );
}

const scrollToCard = (id: string) => document.getElementById(`card-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });

/** Medicines prescribed, one line each in plain words, from the cards (the cards are where they are changed). */
function Medicines({ items, disabled }: { items: Item[]; disabled?: boolean }) {
  const meds = items.filter((i) => i.type === 'medicine');
  // Typed like speech: the app's own parser makes the card, and anything unclear is asked on the card (rule 3).
  const add = <AddLine label="Medicines" hint="Paracetamol 650 1-0-1 after food 5 days" disabled={disabled} onAdd={(t) => void handleDoctorText(t)} />;
  if (!meds.length) return <><p className="text-base text-muted">{disabled ? 'Set the patient first: medicines become cards with reminders for that patient.' : 'None yet. Say them, add them from the photo, or type them here.'}</p>{add}</>;
  return (
    <>
    <ol className="space-y-1">
      {meds.map((it, i) => {
        const ok = itemStatus(it) === 'green';
        return (
          <li key={it.id} className="flex items-start gap-2 text-base text-ink">
            <span className="num w-5 shrink-0 text-muted">{i + 1}.</span>
            <span className="min-w-0 flex-1">{ok ? planLine(it, 'en') : <span className="font-medium">{it.name}</span>}</span>
            <button type="button" onClick={() => scrollToCard(it.id)} className={`shrink-0 text-sm font-medium underline ${ok ? 'text-primary' : 'text-amber-900'}`}>{ok ? 'Edit' : 'needs you'}</button>
          </li>
        );
      })}
    </ol>
    {add}
    </>
  );
}

/** The WhatsApp reminders the plan will set: each time of day with what is due then, the routines, and the follow-up. Built from the cards. */
export function Reminders({ items, lang }: { items: Item[]; lang?: string }) {
  const due = new Map<string, { label: string; what: string[] }>();
  for (const it of items) {
    if (!((it.type === 'medicine' && !it.listedOnly) || it.type === 'routine') || itemStatus(it) !== 'green') continue;
    for (const e of it.schedule) {
      const line = reminderLine(it, e, 'en');
      const cut = line.indexOf(': ');
      const slot = due.get(e.time) ?? { label: line.slice(0, cut), what: [] };
      slot.what.push(line.slice(cut + 2));
      due.set(e.time, slot);
    }
  }
  const times = [...due.entries()].sort(([a], [b]) => a.localeCompare(b));
  const followups = items.filter((i) => i.type === 'followup' && itemStatus(i) === 'green');
  const noReminder = items.filter((i) => i.type === 'medicine' && i.listedOnly);
  const waiting = items.filter((i) => itemStatus(i) !== 'green').length;
  if (!times.length && !followups.length) {
    return <p className="text-base text-muted">{waiting ? 'Set once the cards that need you are complete.' : 'Set from the medicines and follow-up as they are added.'}</p>;
  }
  return (
    <div className="space-y-2">
      <ul className="space-y-1" aria-label="Reminder times">
        {times.map(([t, s]) => (
          <li key={t} className="flex gap-3 text-base">
            <span className="num w-20 shrink-0 font-semibold text-ink">{s.label}</span>
            <span className="min-w-0 text-ink">{s.what.join(' · ')}</span>
          </li>
        ))}
        {followups.map((f) => (
          <li key={f.id} className="flex gap-3 text-base">
            <span className="w-20 shrink-0 font-semibold text-ink">Visit</span>
            <span className="min-w-0 text-ink">{planLine(f, 'en')}</span>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">
        Daily on WhatsApp{lang ? ` in ${LANG_NAME[lang as keyof typeof LANG_NAME]}` : ''}, each medicine until its days run out, with a Taken button.
        {!!noReminder.length && ` No reminder for ${noReminder.map((i) => i.name).join(', ')} (only when needed or tapering).`}
        {waiting > 0 && ` ${waiting} card${waiting === 1 ? '' : 's'} still need${waiting === 1 ? 's' : ''} you before ${waiting === 1 ? 'its' : 'their'} reminders are set.`}
        {' '}Foods and advice go once with the plan.
      </p>
    </div>
  );
}

const LANGS = Object.keys(LANG_NAME) as Lang[];

/** No patient yet: the pad starts here. The same words as saying "New patient …", so the engine checks the number and language the same way. */
function PatientEntry() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [lang, setLang] = useState<Lang | ''>('');
  const ok = name.trim().length > 1 && /^[6-9]\d{9}$/.test(phone) && !!lang;
  return (
    <form aria-label="Patient" className="mt-2 grid gap-2 sm:grid-cols-[2fr_1.4fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); if (ok) void handleDoctorText(`New patient ${name.trim()}, ${phone}, reminders in ${LANG_NAME[lang as Lang]}`); }}>
      <input aria-label="Patient name" placeholder="Patient name" className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base" value={name} onChange={(e) => setName(e.target.value)} />
      <input aria-label="Patient phone" placeholder="Phone (10 digits)" inputMode="numeric" className="num min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} />
      <select aria-label="Reminder language" className="min-h-11 rounded-lg border border-slate-300 bg-white px-2 text-base" value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
        <option value="">Language</option>
        {LANGS.map((l) => <option key={l} value={l}>{LANG_NAME[l]}</option>)}
      </select>
      <Button type="submit" variant="primary" disabled={!ok} className="whitespace-nowrap">Start prescription</Button>
    </form>
  );
}

/**
 * The prescription pad: who prescribes, for whom, the issue, medicines and when to take them, foods to eat and avoid, what to do, the
 * follow-up, and the reminders that follow from them. It fills itself from the conversation and the prescription photo, but every line is
 * a proposal until the doctor accepts it (rule 1), and only accepted lines are saved or sent. Accepted "Foods to eat", "Foods to avoid" and
 * "What to do" go to the patient with the plan (shown in the read-back first, rule 2). An accepted follow-up or routine with a time becomes a
 * card, and so a reminder. Fills by itself when listening stops or a photo is added; the doctor can also ask for it.
 */
export default function NotesPanel({ doctorName }: { doctorName?: string }) {
  const session = useStore((s) => s.session);
  const listening = useStore((s) => s.ui.listening);
  const busy = useStore((s) => !!s.ui.transcribing);
  const { notes = [], notesRun, transcript, photos = [], items } = session;
  const patient = sessionPatient();
  const lang = patient?.language;
  const words = transcript.trim().split(/\s+/).length;
  // Only a mic that was on and has gone off ends a consultation: typed lines never send on their own.
  const heard = useRef(false);
  useEffect(() => {
    if (listening) heard.current = true;
    // A short line (only the patient's introduction) is not a consultation yet.
    if (!heard.current || busy || words < 12) return;
    // After each transcription: filled while the mic is still on once the talk pauses, and once more when the mic stops.
    const t = setTimeout(() => { if (!listening) heard.current = false; void organiseNotes(); }, listening ? LIVE_MS : SETTLE_MS);
    return () => clearTimeout(t);
  }, [listening, busy, transcript, words]);

  const shown = notes.filter((n) => n.state !== 'ignored');
  const proposed = shown.filter((n) => n.state === 'new').length;
  const status = notesRun?.status;
  const record = shown.filter((n) => RECORD_ONLY.includes(n.group));
  const today = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <Card aria-label="Prescription">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-ink">Prescription</h2>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-sm">
            <dt className="text-muted">Prescribed by</dt><dd className="font-medium text-ink">{doctorName ?? 'You'}</dd>
            <dt className="text-muted">For</dt><dd className="font-medium text-ink">{patient ? <>{patient.name}{patient.phone && <span className="num font-normal text-muted"> · ending {patient.phone.slice(-4)}</span>}{lang ? <span className="font-normal text-muted"> · {LANG_NAME[lang]}</span> : null}</> : <span className="font-normal text-muted">Enter the patient below, or say “New patient …”</span>}</dd>
            <dt className="text-muted">Date</dt><dd className="text-ink">{today}</dd>
          </dl>
        </div>
        <Button onClick={() => void organiseNotes(true)} disabled={(!transcript.trim() && !photos.length) || status === 'working'}>
          {status === 'working' ? (photos.length ? 'Reading…' : 'Filling in…') : 'Fill from conversation'}
        </Button>
      </div>
      {!patient && <PatientEntry />}
      <Photos />
      <p className="mt-2 text-sm text-muted">
        Fills in by itself from what is said and written, or tap Fill from conversation. Dashed lines are proposals: accept, edit or ignore each. Only accepted lines are saved or sent.{!patient && ' Set the patient before sending; everything here is kept.'}
        {proposed > 0 && <span className="font-medium text-amber-900"> {proposed} to check.</span>}
      </p>
      {status === 'not_configured' && <p role="status" className="mt-2 text-sm text-amber-900">No Gemini key on the server, so nothing fills in by itself. Type lines into the fields; the prescription works without it.</p>}
      {status === 'key_rejected' && <p role="status" className="mt-2 text-sm text-amber-900">Gemini refused the API key. Check LLM_API_KEY on the server. The prescription works without it.</p>}
      {status === 'offline' && <p role="status" className="mt-2 text-sm text-amber-900">This screen lost its connection to the server. Reload the page; what you dictated is kept only until then, so note anything important.</p>}
      {status === 'failed' && <p role="status" className="mt-2 text-sm text-amber-900">The fields could not be filled. Try again. The prescription is not affected.</p>}
      {status === 'done' && !shown.length && <p role="status" className="mt-2 text-sm text-muted">Nothing to fill in from what was said or written.</p>}

      <div className="mt-3 space-y-3">
        {FIELDS.map((f, i) => {
          const lines = shown.filter((n) => f.groups.includes(n.group));
          const field = (
            <Field key={f.label} label={f.label} toPatient={PATIENT_GROUPS.includes(f.add)}>
              {!!lines.length && <ul className="space-y-2">{lines.map((n) => <NoteLine key={n.id} n={n} lang={lang} />)}</ul>}
              <AddLine label={f.label} hint={f.hint} onAdd={(t) => addOwnNote(f.add, t)} />
            </Field>
          );
          // Medicines and their reminders come right after the issue, as on a paper prescription.
          return i !== 0 ? field : (
            <div key="issue-meds" className="space-y-3">
              {field}
              <Field label="Medicines prescribed and when to take them"><Medicines items={items} disabled={!patient} /></Field>
              <Field label="Reminders for the patient"><Reminders items={items} lang={lang} /></Field>
            </div>
          );
        })}
        {!!record.length && (
          <Field label="Also noted, for the record only">
            {RECORD_ONLY.map((g) => {
              const lines = record.filter((n) => n.group === g);
              return !lines.length ? null : (
                <div key={g} className="mt-2">
                  <h4 className="text-sm font-medium text-muted">{NOTE_LABEL[g]}</h4>
                  <ul className="mt-1 space-y-2">{lines.map((n) => <NoteLine key={n.id} n={n} lang={lang} />)}</ul>
                </div>
              );
            })}
          </Field>
        )}
      </div>
    </Card>
  );
}
