import { useEffect, useRef } from 'react';
import { Button, Card } from '../app/ui/kit';
import { decideNote, organiseNotes } from '../engine';
import { NOTE_GROUPS, NOTE_LABEL } from '../lib/consult';
import { useStore } from '../state';

/** A pause this long after listening stops means the consultation (and its last transcription) is over. */
const SETTLE_MS = 1500;

/**
 * The consultation sorted into notes. Proposals only: each line shows the words it came from, and only accepted lines are saved with the
 * visit. Runs by itself when listening stops; the doctor can also ask for it.
 */
export default function NotesPanel() {
  const session = useStore((s) => s.session);
  const listening = useStore((s) => s.ui.listening);
  const busy = useStore((s) => !!s.ui.transcribing);
  const { notes = [], notesRun, transcript } = session;
  const words = transcript.trim().split(/\s+/).length;
  // Only a mic that was on and has gone off ends a consultation: typed lines never send on their own.
  const heard = useRef(false);
  useEffect(() => {
    if (listening) { heard.current = true; return; }
    // A short line (only the patient's introduction) is not a consultation yet.
    if (!heard.current || busy || words < 12) return;
    const t = setTimeout(() => { heard.current = false; void organiseNotes(); }, SETTLE_MS);
    return () => clearTimeout(t);
  }, [listening, busy, transcript, words]);

  const shown = notes.filter((n) => n.state !== 'ignored');
  const status = notesRun?.status;
  return (
    <Card aria-label="Consultation notes">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-ink">Consultation notes <span className="text-sm font-normal text-muted">by Gemini · check them</span></h2>
        <Button onClick={() => void organiseNotes()} disabled={!transcript.trim() || status === 'working'}>{status === 'working' ? 'Organising…' : 'Organise notes'}</Button>
      </div>
      {status === 'not_configured' && <p role="status" className="mt-2 text-sm text-amber-900">No Gemini key on the server. The prescription works without it.</p>}
      {status === 'key_rejected' && <p role="status" className="mt-2 text-sm text-amber-900">Gemini refused the API key. Check LLM_API_KEY on the server. The prescription works without it.</p>}
      {status === 'failed' && <p role="status" className="mt-2 text-sm text-amber-900">Notes could not be made. Try again. The prescription is not affected.</p>}
      {status === 'done' && !shown.length && <p role="status" className="mt-2 text-sm text-muted">Nothing to note from what was said.</p>}
      {!!shown.length && <p className="mt-1 text-sm text-muted">Only accepted lines are saved.</p>}
      {NOTE_GROUPS.map((g) => {
        const lines = shown.filter((n) => n.group === g);
        return !lines.length ? null : (
          <section key={g} aria-label={NOTE_LABEL[g]} className="mt-3">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-subtle">{NOTE_LABEL[g]}</h3>
            <ul className="mt-1 space-y-2">
              {lines.map((n) => (
                <li key={n.id} className="rounded-lg border border-line p-2">
                  <p className="text-base text-ink">{n.state === 'accepted' && <span aria-label="Accepted" className="mr-1 font-semibold text-primary">✓</span>}{n.text}</p>
                  <p className="text-sm text-muted">Said: “{n.quote}”</p>
                  {n.state === 'new' && (
                    <div className="mt-1 flex gap-2">
                      <Button onClick={() => decideNote(n.id, 'accepted')}>Accept</Button>
                      <Button variant="ghost" onClick={() => decideNote(n.id, 'ignored')}>Ignore</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </Card>
  );
}
