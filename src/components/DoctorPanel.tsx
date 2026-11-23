import { useEffect, useRef, useState } from 'react';
import { cancel, chooseOption, confirmBlockers, confirmButton, handleDoctorText, markUnknown, readBack } from '../engine';
import { LANG_NAME } from '../lib/i18n';
import { itemStatus } from '../lib/item';
import { llmLabel } from '../lib/llmConfig';
import { hasNonEnglish, toEnglish } from '../lib/normalize';
import { recognitionSupported } from '../lib/speech';
import { setDoctorMicLang, toggleDoctorMic } from '../mic';
import { partnerLang } from '../core';
import { store, useStore } from '../state';
import Alerts from './Alerts';
import { Dashboard, LoginCard } from './Live';
import { useLive } from '../live';
import Dictionary from './Dictionary';
import History from './History';
import ItemCard from './ItemCard';
import { SPEECH_PROFILES } from './Onboarding';
import { Button, MicIcon } from './ui';

type Tab = 'rx' | 'alerts' | 'history' | 'dictionary' | 'dashboard';

export default function DoctorPanel() {
  const doctor = useStore((s) => s.doctor);
  const openFlags = useStore((s) => s.flags.filter((f) => !f.resolved).length);
  const [tab, setTab] = useState<Tab>('rx');
  const mode = useLive((s) => s.mode);
  const liveDoctor = useLive((s) => s.doctor);
  const liveFlags = useLive((s) => s.dashboard?.flags.length ?? 0);
  const live = mode === 'live';

  const tabs: { id: Tab; label: string }[] = live
    ? [
        { id: 'rx', label: 'Prescription' },
        { id: 'dashboard', label: `Dashboard${liveFlags ? ` (${liveFlags})` : ''}` },
        { id: 'dictionary', label: 'Dictionary' },
      ]
    : [
        { id: 'rx', label: 'Prescription' },
        { id: 'alerts', label: `Alerts${openFlags ? ` (${openFlags})` : ''}` },
        { id: 'history', label: 'History' },
        { id: 'dictionary', label: 'Dictionary' },
      ];
  const active: Tab = tabs.some((t) => t.id === tab) ? tab : 'rx';

  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div>
          <div className="font-semibold">{doctor.name}</div>
          <div className="text-xs text-slate-500">{doctor.clinic} · parser: {llmLabel()}</div>
        </div>
        <label className="text-xs text-slate-600">
          Speech profile{' '}
          <select
            className="ml-1 rounded-md border border-slate-300 px-2 py-1 text-xs"
            value={doctor.languageProfile}
            onChange={(e) => {
              store.set((s) => ({ doctor: { ...s.doctor, languageProfile: e.target.value } }));
              setDoctorMicLang(e.target.value);
            }}
          >
            {SPEECH_PROFILES.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}
          </select>
        </label>
      </div>
      <nav className="flex gap-1 border-b border-slate-100 px-3 pt-2" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={active === t.id}
            className={`rounded-t-lg px-3 py-1.5 text-sm ${active === t.id ? 'border-b-2 border-emerald-600 font-semibold text-emerald-800' : 'text-slate-600 hover:text-slate-900'} ${t.id === 'alerts' && openFlags ? 'text-rose-700' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <div className="p-4">
        {active === 'rx' && (live && !liveDoctor ? <LoginCard /> : <Prescription />)}
        {active === 'dashboard' && (liveDoctor ? <Dashboard /> : <LoginCard />)}
        {active === 'alerts' && <Alerts />}
        {active === 'history' && <History />}
        {active === 'dictionary' && <Dictionary />}
      </div>
    </section>
  );
}

function Prescription() {
  const session = useStore((s) => s.session);
  const patients = useStore((s) => s.patients);
  const ui = useStore((s) => s.ui);
  useStore((s) => s.log);
  const stored = patients.find((p) => p.id === session.patientId);
  const patient = stored && session.phase !== 'sent' && session.draft ? { ...stored, ...session.draft } : stored;
  const readOnly = session.phase === 'sent';
  const supported = recognitionSupported() && ui.speechSupported;
  const blockers = confirmBlockers();
  const hasProblem = session.items.some((i) => itemStatus(i) !== 'green');

  return (
    <div className="space-y-4">
      {patient ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm">
          <div>
            <span className="font-semibold">{patient.name}</span>
            <span className="text-slate-500"> · {patient.phone ?? <span className="text-rose-600">phone missing</span>} · reminders in {patient.language ? LANG_NAME[patient.language] : <span className="text-rose-600">language missing</span>}</span>
          </div>
          <div className="text-xs text-slate-600">
            {patient.companionOn && patient.companion
              ? <>Companion: <b>{patient.companion.name}</b> ({patient.companion.phone ?? 'phone missing'}, {LANG_NAME[partnerLang(patient)]})</>
              : 'Companion mode off'}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600">
          Tap the mic and say: <i>“New patient Ramesh Kumar, 9876543210, reminders in Telugu.”</i>
        </div>
      )}

      <div className="flex items-center gap-4">
        <button
          className={`flex h-20 w-20 shrink-0 items-center justify-center rounded-full text-white shadow-md transition ${ui.listening ? 'mic-live bg-rose-500' : 'bg-emerald-600 hover:bg-emerald-700'} ${!supported ? 'cursor-not-allowed opacity-50' : ''}`}
          onClick={toggleDoctorMic}
          disabled={!supported}
          aria-pressed={ui.listening}
          aria-label={ui.listening ? 'Stop listening' : 'Start listening'}
        >
          <MicIcon className="h-9 w-9" />
        </button>
        <div className="min-w-0 text-sm">
          <div className="font-medium">{ui.listening ? 'Listening…' : supported ? 'Tap to speak' : 'Speech not available'}</div>
          <div className="text-xs text-slate-500">
            {!supported || ui.micBlocked
              ? 'Mic blocked or not supported in this browser. Type below; it runs the exact same flow.'
              : 'Say "done" (or "bas", "ho gaya") to hear the read-back, then "confirm".'}
          </div>
        </div>
      </div>

      {ui.banner && <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">{ui.banner}</div>}

      <Conversation />
      <TypeBox />
      <PendingActions />

      {session.items.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700">Prescription ({session.items.length})</h2>
            {readOnly && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">Sent ✓</span>}
          </div>
          {session.items.map((it) => (
            <ItemCard key={session.flash?.itemId === it.id ? `${it.id}:${session.flash.n}` : it.id} item={it} readOnly={readOnly} />
          ))}
        </div>
      )}

      {patient && !readOnly && (
        <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t border-slate-100 bg-white/95 px-4 py-3">
          <Button variant="danger" onClick={() => void cancel()}>Cancel</Button>
          {session.phase === 'readback' ? (
            <Button variant="primary" className="px-5" disabled={blockers.length > 0} onClick={() => void confirmButton()}>Confirm &amp; send</Button>
          ) : (
            <Button variant="primary" className="px-5" disabled={!session.items.length} onClick={() => void readBack()}>Done · read back</Button>
          )}
          {hasProblem ? (
            <button
              className="min-h-11 rounded-lg px-2 text-sm font-medium text-amber-800 underline sm:min-h-9"
              onClick={() => document.getElementById(`card-${session.items.find((i) => itemStatus(i) !== 'green')!.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
            >
              {session.items.filter((i) => itemStatus(i) !== 'green').length} card(s) need input. Show
            </button>
          ) : (
            <span className="text-xs text-slate-500">{session.phase === 'readback' ? blockers.join(' ') || 'Ready to send.' : 'Nothing is sent until you confirm the read-back.'}</span>
          )}
        </div>
      )}
    </div>
  );
}

function Conversation() {
  const log = useStore((s) => s.log);
  const interim = useStore((s) => s.ui.interim);
  const ref = useRef<HTMLDivElement>(null);
  const lines = log.slice(-14);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [log.length, interim]);

  return (
    <div ref={ref} className="max-h-72 min-h-28 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-sm" aria-live="polite">
      {!lines.length && !interim && <div className="text-slate-400">Live transcript appears here.</div>}
      {lines.map((l) =>
        l.role === 'doctor' ? (
          <div key={l.id}>
            <div className="text-slate-900">{l.text}</div>
            {hasNonEnglish(l.text) && <div className="text-xs text-slate-500">↳ {toEnglish(l.text)}</div>}
          </div>
        ) : (
          <div key={l.id} className="rounded-lg bg-emerald-50 px-2 py-1 text-emerald-900">
            <span className="mr-1 text-xs font-semibold text-emerald-700">Rem:</span>{l.text}
            {l.noVoice && <span className="ml-1 text-xs text-slate-500">(Voice not available on this device)</span>}
          </div>
        ),
      )}
      {interim && <div className="text-slate-400">{interim}</div>}
    </div>
  );
}

function TypeBox() {
  const [text, setText] = useState('');
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        void handleDoctorText(text);
        setText('');
      }}
    >
      <input
        className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
        placeholder='Or type here, e.g. "Amlodipine 5 once at night for 30 days"'
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="Type instead of speaking"
      />
      <Button type="submit">Send</Button>
    </form>
  );
}

function PendingActions() {
  const pending = useStore((s) => s.session.pending);
  if (!pending) return null;
  if (pending.kind === 'disambiguate') {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 p-2 text-sm">
        <span className="font-medium text-amber-900">Did you mean</span>
        {pending.options.map((o) => (
          <Button key={o} onClick={() => void chooseOption(pending.itemId, o)}>{o}</Button>
        ))}
        <Button variant="ghost" onClick={() => void markUnknown(pending.itemId)}>None of these</Button>
      </div>
    );
  }
  if (pending.kind === 'freq_fix') {
    return (
      <div className="flex gap-2">
        <Button onClick={() => void handleDoctorText('yes')}>Yes</Button>
        <Button onClick={() => void handleDoctorText('no')}>No</Button>
      </div>
    );
  }
  return null;
}
