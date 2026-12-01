import { coreLang, isExtraLang, languageName, type PatientLang } from '@rem/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { groupPhone } from '../app/logic/phone';
import { Banner, Button, Sheet } from '../app/ui/kit';
import { riskyPartner } from '../data/medicines';
import { io } from '../core';
import { confirmBlockers, confirmButton } from '../engine';
import { speak } from '../lib/speech';
import { handSend } from '../lib/handSend';
import { fill, LANG_NAME, planLine, T } from '../lib/i18n';
import { adviceLines, PATIENT_GROUPS } from '../lib/consult';
import { itemSentence } from '../lib/item';
import type { Item, Lang } from '../types';
import { useStore } from '../state';
import { previewReplaces, rxContext, type ReplaceLine } from './server';
import { Reminders } from './NotesPanel';

export interface Recipient { name: string; phone: string; language: PatientLang; partner?: { name: string; phone?: string; language: Lang } | null }

/** The "Replaces: ... from ..." and look-alike lines a read-back line carries (rule 2: the doctor sees what changes before it is sent). */
const chosenNote = (it: Item) => {
  const other = it.type === 'medicine' ? riskyPartner(it.name) : undefined;
  return other && it.heardAs ? `You chose ${it.name}, not ${other}` : null;
};

/**
 * The send gate (PRODUCT_PLAN 4.2, critique M11). Opens only when every card is green. Confirm unlocks only after every item has been on
 * screen (scrolled to the end) or the read-back was spoken, and, when the patient did not scan the QR, only after the opt-in tick.
 */
export default function ConfirmSheet({ items, recipient, doctorName, optedIn, consentGiven, readbackDone, onChange, onShowPatient, onClose }: {
  items: Item[]; recipient: Recipient; doctorName: string; optedIn: boolean; consentGiven: boolean; readbackDone: boolean;
  onChange: () => void; onShowPatient: () => void; onClose: () => void;
}) {
  const [replaces, setReplaces] = useState<ReplaceLine[] | null | undefined>(undefined);
  const [atEnd, setAtEnd] = useState(false);
  const [tick, setTick] = useState(false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const needsTick = !optedIn && !consentGiven;
  const unaccepted = useStore((s) => s.session.notes?.filter((n) => n.state === 'new').length ?? 0);
  const notes = useStore((s) => s.session.notes);
  // The doctor's accepted "avoid" and "what to do" lines: sent after the medicines, exactly as listed here.
  const advice = useMemo(() => (notes ?? []).filter((n) => n.state === 'accepted' && PATIENT_GROUPS.includes(n.group)), [notes]);
  const issue = useMemo(() => (notes ?? []).filter((n) => n.state === 'accepted' && (n.group === 'problem' || n.group === 'complaints')), [notes]);

  useEffect(() => {
    let live = true;
    void previewReplaces({ name: recipient.name, phone: recipient.phone }, items).then((r) => {
      if (!live) return;
      setReplaces(r);
      rxContext.replacesSeen = (r ?? []).map((x) => x.key);
    });
    return () => { live = false; };
  }, [items, recipient.name, recipient.phone]);
  useEffect(() => {
    rxContext.optIn = tick;
    return () => { rxContext.optIn = false; };
  }, [tick]);

  useEffect(() => {
    const el = end.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') return void setAtEnd(true);
    const o = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setAtEnd(true));
    o.observe(el);
    return () => o.disconnect();
  }, []);

  // Listening mode never speaks the read-back, so only scrolling to the end counts as having seen it.
  const seen = atEnd || (readbackDone && !io.ambient);
  const blockers = confirmBlockers();
  // Every line filled in from the conversation or the photo is decided by the doctor before anything is set: none slips through unchecked.
  const ready = blockers.length === 0 && unaccepted === 0 && seen && (!needsTick || tick) && replaces !== undefined && !busy;
  const why = blockers[0] ?? (unaccepted ? `Check the ${unaccepted} filled-in line${unaccepted === 1 ? '' : 's'} on the prescription and tap Accept all first. Tap Change.` : !seen ? 'Scroll to the end of the list to unlock Confirm.' : needsTick && !tick ? 'Tick that the patient agreed to get messages from Rem.' : replaces === undefined ? 'Checking what this plan replaces…' : null);

  // A machine-translated language is written by the server at send time: the read-back here is in English and says so.
  const byHand = isExtraLang(recipient.language);
  const lang = coreLang(recipient.language);
  const s = T[lang];
  const previewLines = useMemo(() => [
    ...[...items].sort((a, b) => ({ medicine: 0, routine: 1, followup: 2 })[a.type] - ({ medicine: 0, routine: 1, followup: 2 })[b.type]).map((it, i) => `${i + 1}. ${planLine(it, lang)}`),
    ...adviceLines(advice, lang),
  ], [items, lang, advice]);

  return (
    <Sheet
      title="Read-back: check before sending"
      onClose={onClose}
      footer={(
        <div className="flex w-full flex-col gap-2">
          {why && <p role="status" className="text-sm text-muted">{why}</p>}
          <Button variant="primary" className="w-full" disabled={!ready} icon="check" onClick={() => { setBusy(true); handSend.request(); void confirmButton().finally(() => setBusy(false)); }}>
            {busy ? 'Opening WhatsApp…' : 'Confirm & send on WhatsApp'}
          </Button>
        </div>
      )}
    >
      <p className="mb-3 text-base font-medium text-ink">Rem only records what you said. Check every card.</p>
      {unaccepted > 0 && <div className="mb-3"><Banner tone="warn" icon="alert" role="status">{unaccepted} line{unaccepted === 1 ? '' : 's'} filled in from the conversation or photo {unaccepted === 1 ? 'is' : 'are'} not checked yet. Tap Accept all on the prescription (after removing any that are wrong) before sending. <button type="button" className="font-medium underline" onClick={onChange}>Change</button></Banner></div>}
      <section aria-label="Recipient" className="rounded-lg border border-line bg-surface-muted p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-subtle">To</p>
        <p className="text-lg font-semibold text-ink">{recipient.name}</p>
        <p className="num text-base text-ink">{groupPhone(recipient.phone)}</p>
        <p className="text-base text-muted">{byHand ? 'Prescription' : 'Reminders'} in {languageName(recipient.language)}</p>
        {recipient.partner && <p className="text-base text-muted">Partner {recipient.partner.name}{recipient.partner.phone ? <> · ending <span className="num">{recipient.partner.phone.slice(-4)}</span></> : null} · {LANG_NAME[recipient.partner.language]}</p>}
        {byHand
          ? <p className="mt-1 text-sm text-amber-900">Rem sends nothing by itself in {languageName(recipient.language)}: no reminders, no replies, no PDF. You send the prescription from WhatsApp; it is computer-translated, so check it there before you press send.</p>
          : <p className="mt-1 text-sm text-ink">Also sent: this prescription as a message (SMS or WhatsApp, as set up), with a link to the PDF. On WhatsApp: the plan, then the reminders at each time.</p>}
        {!consentGiven && !byHand && <p className="mt-1 text-sm text-amber-900">{recipient.name} will first be asked to agree on WhatsApp before the plan and reminders follow there.</p>}
        <Button className="mt-2 w-full" onClick={onShowPatient}>Show to patient · Scan to connect</Button>
      </section>

      {replaces === null && <div className="mt-3"><Banner tone="warn" icon="alert" role="alert">Could not check what this plan replaces. If it replaces a medicine, the server will ask you to read it back again.</Banner></div>}
      {!!replaces?.length && (
        <ul aria-label="Replaces" className="mt-3 space-y-1 rounded-lg border border-amber-300 bg-warn-soft p-3 text-base text-amber-900">
          {replaces.map((r) => <li key={r.key}>{r.line}</li>)}
        </ul>
      )}

      <section aria-label="Prescribed by" className="mt-3 rounded-lg border border-line p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-subtle">Prescribed by</p>
        <p className="text-base font-medium text-ink">{doctorName}</p>
        {!!issue.length && <><p className="mt-2 text-xs font-semibold uppercase tracking-wide text-subtle">Issue</p><p className="text-base text-ink">{issue.map((n) => n.text).join('; ')}</p></>}
      </section>

      <ol className="mt-3 space-y-3" aria-label="Prescription">
        {items.map((it, i) => (
          <li key={it.id} className="rounded-lg border border-line p-3">
            <p className="text-base text-ink"><span className="num mr-2 font-semibold">{i + 1}</span>{itemSentence(it)}</p>
            {chosenNote(it) && <p className="mt-1 text-sm font-medium text-amber-900">↔ {chosenNote(it)}</p>}
            {it.heardAs && it.nameState === 'ok' && it.heardAs.toLowerCase() !== it.name.toLowerCase() && <p className="mt-1 text-sm text-muted">You said “{it.heardAs}”</p>}
          </li>
        ))}
      </ol>
      {!!advice.length && (
        <section aria-label="Advice sent to the patient" className="mt-3 rounded-lg border border-emerald-200 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">Also sent to the patient</p>
          <ul className="mt-1 space-y-1 text-base text-ink">
            {advice.map((n) => (
              <li key={n.id}>
                <span className="font-medium">{n.group === 'avoid' ? 'Avoid' : n.group === 'eat' ? 'Eat' : 'Do'}:</span> {n.text}
                {recipient.language !== 'en' && <span className="block text-sm text-muted">{languageName(recipient.language)}: {n.patientText ?? (byHand ? 'translated when you send' : 'no translation, sent as written')}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!byHand && (
        <section aria-label="Reminders that will be set" className="mt-3 rounded-lg border border-line p-3">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-subtle">Reminders that will be set when you confirm</p>
          <Reminders items={items} lang={lang} />
        </section>
      )}
      <div ref={end} className="h-px" aria-hidden />

      {needsTick && (
        <label className="mt-4 flex min-h-12 items-start gap-3 rounded-lg border border-line p-3 text-base text-ink">
          <input type="checkbox" className="mt-1 h-6 w-6 shrink-0" checked={tick} onChange={(e) => setTick(e.target.checked)} />
          <span>Patient agreed to get SMS and WhatsApp messages from Rem<span className="block text-sm text-muted">Needed once, unless the patient scans the QR code instead.</span></span>
        </label>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={() => setPreview(!preview)} aria-expanded={preview}>Preview {recipient.name.split(' ')[0]}'s WhatsApp ({byHand ? 'English' : languageName(recipient.language)})</Button>
        <Button variant="ghost" onClick={() => { io.interrupt(); void speak(items.map(itemSentence).join(' '), 'en'); }}>Read aloud</Button>
        <Button variant="ghost" onClick={() => io.interrupt()}>Pause</Button>
        <Button variant="ghost" onClick={onChange}>Change</Button>
      </div>
      {preview && (
        <div aria-label="Preview of the patient's WhatsApp" className="keep-light mt-3 rounded-lg bg-[#efeae2] p-3">
          <p className="mb-1 text-xs font-semibold text-slate-700">Preview only. Nothing has been sent.{byHand ? ` The ${languageName(recipient.language)} message is shown after you confirm.` : ''}</p>
          <div className="whitespace-pre-wrap rounded-lg bg-[#d9fdd3] p-3 text-base text-slate-900">
            {[fill(s.greeting, { patient: recipient.name, doctor: doctorName }), ...previewLines, '', fill(s.planFooter, { taken: s.taken })].join('\n')}
          </div>
        </div>
      )}
    </Sheet>
  );
}
