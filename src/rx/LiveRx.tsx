import { useEffect, useRef, useState, useCallback } from 'react';
import { useSession } from '../app/session';
import { useSearchParam } from '../app/router';
import { Banner, Button, Card } from '../app/ui/kit';
import { Icon } from '../app/ui/Icon';
import { partnerLang, patchSession, sessionPatient } from '../core';
import { addSkipped, armAnswer, askField, cancel, dropSkipped, editTranscript, handleDoctorText, handleHeard, organiseNotes, readBack, TYPED_CONSULTATION_WORDS } from '../engine';
import { LANG_NAME } from '../lib/i18n';
import { emptyDetails, mergeDetails } from '../lib/details';
import { itemStatus } from '../lib/item';
import { hasNonEnglish, normalize, toEnglish } from '../lib/normalize';
import { parseDictation } from '../lib/parser';
import { voiceAvailable } from '../lib/wispr';
import { toggleDoctorMic } from '../mic';
import { emptySession, initialState, setPersistence, setUi, store, useStore } from '../state';
import type { Patient } from '../types';
import ConfirmSheet from './ConfirmSheet';
import DetailsCard from './DetailsCard';
import { readDraft, saveDraft } from './draft';
import NotesPanel from './NotesPanel';
import RxCard from './RxCard';
import ShowToPatient from './ShowToPatient';
import TypedComposer from './TypedComposer';
import SendOnWhatsApp from './SendOnWhatsApp';
import PhoneActionBar from './PhoneActionBar';
import { useKeepAwake } from '../lib/wakeLock';
import UndoBar from './UndoBar';
import { attachEngine, createPatient, ensurePatient, loadDictionary, openPatient, rxContext, saveDictionary } from './server';
import { io } from '../core';

const last4 = (p?: string) => (p ? p.slice(-4) : '');

/**
 * The prescription screen (PRODUCT_PLAN 4.2 "Prescribing", 02-design M11/M15/M16/M18). Voice and typed input are equals and feed the
 * same engine. The unsent draft is kept for this tab only (see draft.ts). Mount it at `/new`; `patientId` pre-fills a patient the clinic already knows.
 */
export function LiveRx({ patientId, doctorId, doctorName = 'your doctor', onDone }: { patientId?: string; doctorId?: string; doctorName?: string; onDone?: () => void }) {
  const [ready, setReady] = useState(false);
  const [serverId, setServerId] = useState<string | null>(patientId ?? null);
  const [optedIn, setOptedIn] = useState(false);
  const [consent, setConsent] = useState('pending');
  const [mode, setMode] = useState<'voice' | 'type'>(voiceAvailable() ? 'voice' : 'type');
  const [sheetClosed, setSheetClosed] = useState(false);
  const [showPatient, setShowPatient] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [patientNote, setPatientNote] = useState<string | null>(null);

  const session = useStore((s) => s.session);
  const ui = useStore((s) => s.ui);
  useStore((s) => s.log);
  const patient = sessionPatient();
  const restore = useRef<ReturnType<typeof store.get> | null>(null);

  // Set while the screen closes: the store goes back to what it held before, and that must never be saved as the draft.
  const leaving = useRef(false);

  // Live mode: server calls plugged into the engine, nothing saved in localStorage, the doctor's dictionary loaded from the server.
  useEffect(() => {
    restore.current = store.get();
    leaving.current = false;
    setPersistence(false);
    const detach = attachEngine();
    let live = true;
    void (async () => {
      const dict = await loadDictionary();
      const fresh = initialState();
      store.replace({ ...fresh, onboarded: true, demoMode: false, doctor: { ...restore.current!.doctor, personalDictionary: dict?.entries ?? [] }, patients: [], session: emptySession() });
      // After a refresh the unsent prescription comes back, unless a different patient was asked for.
      const draft = doctorId ? readDraft(doctorId) : null;
      if (draft && (!patientId || patientId === draft.serverId)) {
        const h = draft.serverId ? await openPatient(draft.serverId) : null;
        if (!live) return;
        store.set({ patients: draft.patients, session: draft.session, log: draft.log });
        setServerId(draft.serverId);
        if (h) {
          setOptedIn(h.optedIn);
          setConsent(h.patient.consent);
        }
      } else if (patientId) {
        const h = await openPatient(patientId);
        if (!live) return;
        if (!h) return void setProblem('That patient could not be opened.');
        const p: Patient = { id: h.patient.id, name: h.patient.name, phone: h.patient.phone, language: h.patient.language, sharing: { allowedDoctorIds: [] }, ...(h.patient.companion ? { companion: h.patient.companion, companionOn: true } : {}) };
        store.set({ patients: [p], session: { ...emptySession(), patientId: p.id, phase: 'dictating', details: h.details, detailsLoaded: true } });
        setOptedIn(h.optedIn);
        setConsent(h.patient.consent);
      }
      if (live) setReady(true);
    })();
    return () => {
      live = false;
      leaving.current = true;
      detach();
      io.interrupt();
      if (store.get().ui.listening) toggleDoctorMic();
      store.replace(restore.current!);
      setPersistence(true);
      rxContext.replacesSeen = [];
      rxContext.optIn = false;
    };
  }, [patientId]);

  // Every change to the unsent prescription is saved for this tab. Only once the screen is ready, so a saved draft is never overwritten
  // by the empty screen that comes before it is restored.
  useEffect(() => {
    if (!ready || !doctorId) return;
    const save = () => { if (!leaving.current) saveDraft(doctorId, serverId); };
    save();
    const stop = store.subscribe(save);
    return () => void stop();
  }, [ready, doctorId, serverId]);

  // Rem never talks over a consultation: questions and acknowledgements are shown, not spoken. The mic only listens and writes down.
  useEffect(() => {
    const before = { speak: io.speak, ambient: io.ambient };
    io.speak = async () => true;
    io.ambient = true;
    return () => {
      io.speak = before.speak;
      io.ambient = before.ambient;
      io.holdCards = false;
    };
  }, []);
  useEffect(() => {
    if (mode === 'type' && store.get().ui.listening) toggleDoctorMic();
  }, [mode]);

  // Words taught during this prescription are saved on the server, so they follow the doctor to any device.
  const dictionary = useStore((st) => st.doctor.personalDictionary);
  const synced = useRef<unknown>(null);
  useEffect(() => {
    if (!ready) return;
    if (synced.current === null) synced.current = dictionary;
    else if (synced.current !== dictionary) {
      synced.current = dictionary;
      void saveDictionary({ entries: dictionary });
    }
  }, [dictionary, ready]);

  const items = session.items;
  const hasProblem = items.some((i) => itemStatus(i) !== 'green');
  const sheetOpen = session.phase === 'readback' && !hasProblem && !sheetClosed && !session.pending;
  useEffect(() => { if (session.phase !== 'readback') setSheetClosed(false); }, [session.phase]);
  useEffect(() => { if (session.phase === 'sent') window.scrollTo?.({ top: 0 }); }, [session.phase]);

  useEffect(() => { io.holdCards = sheetOpen || showPatient; }, [sheetOpen, showPatient]);

  const needing = items.filter((i) => itemStatus(i) !== 'green');
  const showFirst = () => document.getElementById(`card-${needing[0].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  // "Say again": listen only for that field, with the mic on.
  const sayAgain = mode === 'voice'
    ? (itemId: string, field: 'dose' | 'times' | 'duration') => {
        void askField(itemId, field).then(armAnswer);
        if (!store.get().ui.listening) toggleDoctorMic();
      }
    : undefined;

  const ensureId = async () => {
    if (serverId) return serverId;
    if (!patient?.phone || !patient.language) return null;
    const r = await ensurePatient({ name: patient.name, phone: patient.phone, language: patient.language });
    if (r === 'name_mismatch' || !r) return null;
    setServerId(r.id);
    setConsent(r.consent);
    return r.id;
  };

  // "Start prescription" on the form: the patient is added to the clinic now (or found by number, with their health details), and the
  // prescription starts with everything already heard or filled in.
  const startPatient = async (p: { name: string; phone: string; language: Patient['language'] & string }) => {
    const r = await createPatient(p);
    if (!r.ok) return { error: r.error, existingName: r.existingName };
    await handleDoctorText(`New patient ${p.name}, ${p.phone}, reminders in ${LANG_NAME[p.language]}`);
    setServerId(r.id);
    setConsent(r.consent);
    const h = await openPatient(r.id);
    if (h) {
      setOptedIn(h.optedIn);
      // What was heard in this consultation wins over what was saved earlier; nothing heard is thrown away.
      patchSession((x) => ({ details: mergeDetails(h.details, x.details ?? emptyDetails()), detailsLoaded: true }));
    }
    setPatientNote(r.created ? `${p.name} added to your patients.` : `${p.name} is already your patient: their health details are loaded.`);
    return null;
  };

  // "End consultation": the mic stops, the last clip is transcribed, the form is filled one last time from everything said and written, and
  // the read-back opens. Confirming it sends the plan, the reminders on WhatsApp and the prescription by SMS (rule 2: never before that).
  const [ending, setEnding] = useState(false);
  const [endNote, setEndNote] = useState<string | null>(null);
  const endConsultation = async () => {
    setEnding(true);
    setEndNote(null);
    try {
      if (store.get().ui.listening) toggleDoctorMic();
      for (let i = 0; i < 60 && store.get().ui.transcribing; i++) await new Promise((r) => setTimeout(r, 250));
      await organiseNotes();
      setSheetClosed(false);
      await readBack();
      // The read-back only opens when every card is complete: say which card stops it and go there.
      const open = store.get().session.items.filter((i) => itemStatus(i) !== 'green');
      if (open.length) {
        setEndNote(`${open.length === 1 ? `${open[0].name} needs` : `${open.length} cards need`} you before the prescription can be sent. Fix the highlighted card${open.length === 1 ? '' : 's'}, then tap Send to patient again.`);
        document.getElementById(`card-${open[0].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } finally {
      setEnding(false);
    }
  };

  // A phone that locks its screen stops the microphone: keep it on while listening, and say so if Rem had to stop.
  const stoppedHidden = useCallback(() => {
    if (!store.get().ui.listening) return;
    toggleDoctorMic();
    setUi({ banner: 'Rem stopped listening because the screen turned off or you left the app. Tap the mic to continue.' });
  }, []);
  useKeepAwake(ui.listening, stoppedHidden);

  const recipient = patient?.phone && patient.language
    ? { name: patient.name, phone: patient.phone, language: patient.language, partner: patient.companionOn && patient.companion ? { name: patient.companion.name, phone: patient.companion.phone, language: partnerLang(patient) } : null }
    : null;

  if (problem) return <Banner tone="bad" icon="alert" role="alert">{problem}</Banner>;
  if (!ready) return <p role="status" className="p-4 text-muted">Opening…</p>;

  return (
    <div className="mx-auto max-w-6xl pb-44 lg:pb-28">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold text-ink">New prescription</h1>
        <div role="group" aria-label="How you enter the prescription" className="inline-flex rounded-lg border border-slate-300 bg-white p-1">
          {(['voice', 'type'] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} disabled={m === 'voice' && !voiceAvailable()} className={`min-h-12 rounded-md px-4 text-base font-medium disabled:text-subtle ${mode === m ? 'bg-primary text-white' : 'text-ink'}`}>{m === 'voice' ? 'Voice' : 'Type'}</button>
          ))}
        </div>
      </div>

      {session.phase === 'sent' ? (
        <div className="space-y-3">
          <UndoBar name={patient?.name ?? 'the patient'} phone={patient?.phone} hold={session.hold} consent={consent} patientId={serverId} />
          {session.sentVisitId && <SendOnWhatsApp visitId={session.sentVisitId} name={patient?.name ?? 'the patient'} />}
          {!session.hold && <Button onClick={() => { store.set({ session: emptySession() }); setServerId(null); setPatientNote(null); onDone?.(); }}>Next patient</Button>}
          <div className="space-y-3">{items.map((it) => <RxCard key={it.id} item={it} readOnly onSay={sayAgain} />)}</div>
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="space-y-3">
            <PatientStrip onShow={() => setShowPatient(true)} />
            {patient && <DetailsCard />}
            {mode === 'voice' && (
              <div className="flex items-center gap-4">
                <button
                  type="button" onClick={() => toggleDoctorMic()} aria-pressed={ui.listening}
                  aria-label={ui.listening ? 'Stop listening' : 'Start listening'}
                  className={`flex h-20 w-20 shrink-0 items-center justify-center rounded-full text-white shadow-md ${ui.listening ? 'mic-live bg-rose-600' : 'bg-primary hover:bg-primary-hover'}`}
                ><Icon name="mic" className="h-9 w-9" /></button>
                <div>
                  <p className="text-base text-ink">{ui.micBlocked ? 'Mic blocked. Switch to Type.' : ui.transcribing ? 'Transcribing…' : ui.listening ? 'Listening… tap to pause' : 'Tap to speak'}</p>
                  {ui.listening && <p className="text-sm text-muted">Listening to the whole consultation. Tell the patient.</p>}
                </div>
              </div>
            )}
            {ui.banner && <Banner tone="warn" icon="alert" role="status">{ui.banner} <button type="button" className="font-medium underline" onClick={() => setMode('type')}>Type instead</button></Banner>}
            {session.pending && <OpenQuestion canListen={mode === 'voice'} />}
            {!!session.skipped?.length && (
              <ul aria-label="Mentioned, not added" className="space-y-2">
                {session.skipped.map((k) => (
                  <li key={k.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-2">
                    <span className="min-w-0 flex-1 text-sm text-muted"><span className="font-medium text-ink">{k.name}</span> {k.from === 'photo' ? <>on your prescription photo, not added. Read as: “{k.text}”</> : <>mentioned, not added: “{k.text}”</>}</span>
                    <Button onClick={() => void addSkipped(k.id)}>Add</Button>
                    <Button variant="ghost" onClick={() => dropSkipped(k.id)}>Ignore</Button>
                  </li>
                ))}
              </ul>
            )}
            <Transcript />
            {mode === 'type' && patient && <TypedComposer />}
            <FreeText />
          </div>
          <div className="space-y-3">
            <NotesPanel doctorName={doctorName} onStartPatient={startPatient} patientNote={patientNote} onEnd={endConsultation} canEnd={!!items.length && !ending} endNote={hasProblem ? endNote : null} />
            {!!items.length && <h2 className="pt-1 text-sm font-semibold uppercase tracking-wide text-subtle">Medicine, routine and follow-up cards · change them here</h2>}
            {items.map((it) => <RxCard key={session.flash?.itemId === it.id ? `${it.id}:${session.flash.n}` : it.id} item={it} readOnly={false} flashN={session.flash?.itemId === it.id ? session.flash.n : undefined} onSay={sayAgain} />)}
          </div>
        </div>
      )}

      {session.phase !== 'sent' && patient && (
        <div className="fixed inset-x-0 bottom-[4.25rem] z-30 border-t border-line bg-surface/95 p-3 shadow-lg lg:bottom-0 lg:left-60">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3">
            <Button variant="danger" onClick={() => void cancel()}>Cancel</Button>
            {hasProblem && <button type="button" className="min-h-12 text-base font-medium text-amber-900 underline" onClick={showFirst}>{needing.length} card{needing.length === 1 ? '' : 's'} need{needing.length === 1 ? 's' : ''} you · Show</button>}
            <div className="ml-auto">
              {session.phase === 'readback' && !hasProblem ? <Button variant="primary" onClick={() => setSheetClosed(false)}>Open read-back</Button> : <Button variant="primary" icon="check" disabled={!items.length || ending} title={!items.length ? 'Add at least one medicine first' : undefined} onClick={() => void endConsultation()}>{ending ? 'Ending…' : 'End consultation'}</Button>}
            </div>
          </div>
        </div>
      )}

      {session.phase !== 'sent' && !sheetOpen && !showPatient && <PhoneActionBar hasPatient={!!patient} hasItems={!!items.length} busy={ending} onSend={() => void endConsultation()} />}
      {sheetOpen && recipient && (
        <ConfirmSheet
          items={items} recipient={recipient} doctorName={doctorName} optedIn={optedIn} consentGiven={consent === 'given'}
          readbackDone={!!session.readbackDone} onChange={() => setSheetClosed(true)} onClose={() => setSheetClosed(true)} onShowPatient={() => setShowPatient(true)}
        />
      )}
      {showPatient && recipient && (
        <ShowToPatient
          name={recipient.name} phone={recipient.phone} language={recipient.language} partner={recipient.partner} patientId={serverId} ensureId={ensureId}
          onCorrect={() => { setShowPatient(false); }} onWrong={() => { setShowPatient(false); setUi({ toast: null }); void handleDoctorText('repeat'); }} onClose={() => setShowPatient(false)}
        />
      )}
    </div>
  );
}

/** The `/new` screen: reads the signed-in doctor and the `?patient=<id>` the Patients screens link with. */
export default function LiveRxScreen() {
  const { me } = useSession();
  const patient = useSearchParam('patient');
  return <LiveRx key={patient} patientId={patient || undefined} doctorId={me?.doctor.id} doctorName={me?.doctor.name} />;
}

/** Name, number, language and partner. Tap the number to fix a misheard digit: the patient's own check is "Show to patient". */
function PatientStrip({ onShow }: { onShow: () => void }) {
  const p = sessionPatient();
  const [edit, setEdit] = useState(false);
  const [phone, setPhone] = useState('');
  if (!p) return <Card className="text-base text-muted">No patient yet.</Card>;
  return (
    <Card aria-label="Patient">
      <p className="text-lg font-semibold text-ink">{p.name}</p>
      <p className="text-base text-muted">
        {p.phone ? <>ending <span className="num font-medium text-ink">{last4(p.phone)}</span></> : <span className="text-rose-700">phone missing</span>} · {p.language ? LANG_NAME[p.language] : <span className="text-rose-700">language missing</span>}
      </p>
      {p.companionOn && p.companion && <p className="text-base text-muted">Partner {p.companion.name} · {LANG_NAME[partnerLang(p)]}{p.companion.phone ? '' : ' · phone missing'}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button onClick={onShow} disabled={!p.phone || !p.language}>Show to patient</Button>
        <Button variant="ghost" onClick={() => { setPhone(p.phone ?? ''); setEdit(!edit); }}>Fix number</Button>
      </div>
      {edit && (
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (/^[6-9]\d{9}$/.test(phone)) { void handleDoctorText(`${p.name} number ${phone}`); setEdit(false); } }}>
          <input aria-label="Correct phone number" inputMode="numeric" className="min-h-12 min-w-0 flex-1 rounded-lg border border-slate-300 px-3 text-base" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} />
          <Button type="submit" variant="primary" disabled={!/^[6-9]\d{9}$/.test(phone)}>Save</Button>
        </form>
      )}
    </Card>
  );
}

/** What was heard. The doctor can correct it (a misheard word or number); the prescription form is then filled from the corrected words. */
function Transcript() {
  const log = useStore((s) => s.log);
  const interim = useStore((s) => s.ui.interim);
  const transcript = useStore((s) => s.session.transcript);
  const listening = useStore((s) => s.ui.listening);
  const sent = useStore((s) => s.session.phase === 'sent');
  const ref = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const lines = log;
  useEffect(() => { ref.current?.scrollTo?.({ top: ref.current.scrollHeight }); }, [lines.length, interim]);
  if (editing) {
    return (
      <form aria-label="Edit transcript" className="space-y-2 rounded-xl border border-primary bg-surface p-3" onSubmit={(e) => { e.preventDefault(); editTranscript(text); setEditing(false); }}>
        <label htmlFor="transcript-edit" className="text-sm font-medium text-ink">Correct what was heard. The form fills in again from your words.</label>
        <textarea id="transcript-edit" autoFocus rows={8} className="w-full rounded-lg border border-slate-300 bg-white p-2 text-base" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex gap-2">
          <Button type="submit" variant="primary">Save and fill again</Button>
          <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
        </div>
      </form>
    );
  }
  return (
    <div className="relative">
    {!!transcript.trim() && !sent && (
      <button type="button" disabled={listening} title={listening ? 'Pause the mic to edit' : undefined} onClick={() => { setText(transcript); setEditing(true); }}
        className="absolute right-2 top-2 z-10 rounded-md border border-line bg-surface px-3 py-1 text-sm font-medium text-ink shadow-sm hover:bg-surface-muted disabled:opacity-50">Edit</button>
    )}
    <div ref={ref} aria-live="polite" aria-label="Transcript" className="max-h-60 min-h-24 space-y-2 overflow-y-auto rounded-xl border border-line bg-surface-muted p-3 pr-16 text-base">
      {!lines.length && !interim && <p className="text-muted">What you say or type appears here.</p>}
      {lines.map((l) => l.role === 'doctor' ? (
        <div key={l.id}><p className="text-ink">{l.text}</p>{hasNonEnglish(l.text) && <p className="text-sm text-muted">↳ {toEnglish(l.text)}</p>}</div>
      ) : (
        <p key={l.id} className="rounded-lg bg-primary-soft px-2 py-1 text-emerald-900"><span className="mr-1 text-sm font-semibold">Rem:</span>{l.text}</p>
      ))}
      {interim && <p className="italic text-muted">{interim}</p>}
    </div>
    </div>
  );
}

/** Rem's open question, on screen. Overheard talk never answers it: the doctor taps, types, or asks to be heard for this one answer. */
function OpenQuestion({ canListen }: { canListen: boolean }) {
  const pending = useStore((s) => s.session.pending);
  const asked = useStore((s) => [...s.log].reverse().find((l) => l.role === 'app')?.text);
  const yesNo = pending?.kind === 'freq_fix' || pending?.kind === 'confirm_discard' || pending?.kind === 'confirm_name';
  const reply = pending?.kind === 'confirm_discard' ? 'discard' : pending?.kind === 'confirm_name' ? 'same patient' : 'yes';
  return (
    <div role="status" aria-label="Question from Rem" className="rounded-xl border border-amber-300 bg-warn-soft p-3">
      <p className="text-base font-medium text-amber-900">{asked}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {yesNo && <Button variant="primary" onClick={() => void handleDoctorText(reply)}>{pending?.kind === 'freq_fix' ? 'Yes' : pending?.kind === 'confirm_discard' ? 'Discard' : 'Same patient'}</Button>}
        {canListen && <Button onClick={() => { armAnswer(); if (!store.get().ui.listening) toggleDoctorMic(); }}>Answer by voice</Button>}
      </div>
    </div>
  );
}

/** A sentence that names a medicine the app knows ("Dolo 650 twice a day"), read by the app's own parser. */
const looksLikeMedicine = (t: string) => parseDictation(normalize(t), []).items.some((it) => it.type === 'medicine' && it.nameState === 'ok');

/** The same input as the mic, in words: also how a patient is started, a routine or follow-up is added, or a card is corrected. */
function FreeText() {
  const [text, setText] = useState('');
  return (
    <form className="flex gap-2" onSubmit={(e) => {
      e.preventDefault();
      if (!text.trim()) return;
      // A pasted or typed consultation is read like speech heard in the room (only clearly prescribed medicines become cards, and it never
      // runs into the last card), then fills the form. A short line is a command or dictation, as before.
      // Several sentences (pasted notes, a typed conversation) are read like speech; one line is dictation or a command, as before.
      const long = text.trim().split(/\s+/).length >= TYPED_CONSULTATION_WORDS;
      const parts = text.trim().split(/(?<=[.!?।])\s+/).filter(Boolean);
      // Before the patient is set, each sentence on its own: a medicine is held for the patient, the rest is kept as the conversation.
      const run = parts.length > 1 && sessionPatient() ? handleHeard(text)
        : parts.length > 1 ? parts.reduce((p, part) => p.then(() => (looksLikeMedicine(part) ? handleDoctorText(part) : handleHeard(part))), Promise.resolve())
        : handleDoctorText(text);
      void run.then(() => { if (long) void organiseNotes(); });
      setText('');
    }}>
      <input aria-label="Type instead of speaking" className="min-h-12 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-base" placeholder="Type here, e.g. New patient Ramesh, 9876543210, in Telugu" value={text} onChange={(e) => setText(e.target.value)} />
      <Button type="submit">Send</Button>
    </form>
  );
}

