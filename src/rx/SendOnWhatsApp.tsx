import { useEffect, useState } from 'react';
import { api } from '../api';
import { Button } from '../app/ui/kit';
import { handSend } from '../lib/handSend';
import { shareVisit, type Share } from './server';

const WHY: Record<string, string> = {
  no_consent: 'The patient’s agreement to get WhatsApp messages is not recorded yet. Ask them first.',
  patient_said_no: 'This patient has said no to messages. Nothing can be sent.',
  no_phone: 'There is no usable phone number for this patient.',
  not_current: 'This prescription is no longer current.',
  translation_unavailable: 'The translation service did not answer, so nothing was prepared. Try again.',
  translation_unsafe: 'This line could not be translated safely, so nothing was prepared. Cancel and reword it, or choose another language.',
};

/** WhatsApp's own links: both open the patient's chat with the text typed, and the doctor presses send there. */
export const openInApp = (phone: string, text: string) => `whatsapp://send?phone=${phone}&text=${encodeURIComponent(text)}`;
/** The browser route (click to chat), for a computer without the WhatsApp app. */
export const clickToChat = (phone: string, text: string) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;

/** The preview shows *bold* the way WhatsApp will. */
const preview = (text: string) => text.split(/(\*[^*\n]+\*)/).map((part, i) => (/^\*[^*\n]+\*$/.test(part) ? <strong key={i}>{part.slice(1, -1)}</strong> : part));

export default function SendOnWhatsApp({ visitId, name }: { visitId: string; name: string }) {
  const [share, setShare] = useState<Share | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const agreed = async () => {
    setFailed(false);
    handSend.request();
    const r = await api('POST', `/api/visits/${visitId}/opt-in`, {});
    if (!r.ok) return setFailed(true);
    setShare(null);
    setAttempt((n) => n + 1);
  };
  useEffect(() => {
    let live = true;
    void shareVisit(visitId).then((s) => {
      if (!live) return;
      setShare(s);
      // "Confirm & send on WhatsApp" was just tapped: open the patient's chat now. The button below stays in case it did not open.
      if (s.ok && handSend.take()) handSend.open(openInApp(s.phone, s.text));
    });
    return () => {
      live = false;
    };
  }, [visitId, attempt]);

  if (!share) return <p role="status" className="text-sm text-muted">Preparing the WhatsApp message…</p>;
  if (!share.ok) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="text-sm text-muted">{WHY[share.error] ?? 'The WhatsApp message could not be prepared.'}{share.line ? <> Line: “{share.line}”</> : null}</p>
        {share.error === 'no_consent' && <Button variant="primary" className="w-full" onClick={() => void agreed()}>Patient agreed to get WhatsApp messages · Send to patient</Button>}
        {failed && <p role="alert" className="text-sm text-rose-700">Could not record that. Check the connection and try again.</p>}
        {(!WHY[share.error] || share.error.startsWith('translation_')) && <Button onClick={() => { setShare(null); setAttempt((n) => n + 1); }}>Try again</Button>}
      </div>
    );
  }
  return (
    <section aria-label="Send to patient" className="space-y-3 rounded-xl border border-line bg-surface p-4">
      <a href={openInApp(share.phone, share.text)} onClick={handSend.markOpened} className="flex min-h-14 w-full items-center justify-center rounded-lg bg-primary px-4 text-lg font-semibold text-white hover:bg-primary-hover">Send to patient</a>
      <p className="text-sm text-muted">Opens WhatsApp with this message to {name}, number ending <span className="num">{share.phone.slice(-4)}</span>. Press send there. Replies stay in WhatsApp, not in Rem.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void navigator.clipboard?.writeText(share.text).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy message'}</Button>
        <a href={clickToChat(share.phone, share.text)} target="_blank" rel="noopener noreferrer" onClick={handSend.markOpened} className="text-sm text-muted underline">WhatsApp app did not open? Use the browser</a>
      </div>
      {share.translated && <p className="text-sm text-amber-900">Computer-translated by Sarvam and not checked by a native speaker. Medicine names, numbers and times are as you confirmed them.</p>}
      <div className="whitespace-pre-wrap rounded-lg border border-line p-3 text-sm text-ink">{preview(share.text)}</div>
    </section>
  );
}
