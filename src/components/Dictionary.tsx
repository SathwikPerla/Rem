import { useState } from 'react';
import { forgetWord, teachWord } from '../engine';
import { Listener, recognitionSupported } from '../lib/speech';
import { useStore } from '../state';
import { Button, MicIcon } from './ui';
import { BROWSER_SPEECH_LANG } from '../mic';

export default function Dictionary() {
  const dict = useStore((s) => s.doctor.personalDictionary);
  const [heard, setHeard] = useState('');
  const [correct, setCorrect] = useState('');
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');

  const listen = () => {
    const l = new Listener({
      lang: BROWSER_SPEECH_LANG,
      continuous: false,
      onFinal: (t) => setHeard(t.toLowerCase()),
      onState: setListening,
    });
    l.start();
  };

  return (
    <div className="space-y-4 text-sm">
      <p className="text-slate-600">
        Teach Rem a word once: say it (or type how it was misheard), then type the correct spelling. Rem replaces it every time after. The read-back still always runs.
      </p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!teachWord(heard, correct)) {
            setError("Can't teach numbers, units or short/common words.");
            return;
          }
          setError('');
          setHeard('');
          setCorrect('');
        }}
      >
        <label className="flex-1">
          <span className="text-xs text-slate-500">Heard as</span>
          <div className="mt-0.5 flex gap-1">
            <input className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5" value={heard} onChange={(e) => setHeard(e.target.value)} placeholder="e.g. thyro norm" />
            {recognitionSupported() && (
              <button type="button" className={`rounded-lg px-2 ${listening ? 'bg-rose-500 text-white' : 'border border-slate-300'}`} onClick={listen} title="Say the word">
                <MicIcon className="h-4 w-4" />
              </button>
            )}
          </div>
        </label>
        <label className="flex-1">
          <span className="text-xs text-slate-500">Correct spelling</span>
          <input className="mt-0.5 w-full rounded-lg border border-slate-300 px-2 py-1.5" value={correct} onChange={(e) => setCorrect(e.target.value)} placeholder="e.g. Thyronorm" />
        </label>
        <Button type="submit" variant="primary" disabled={!heard.trim() || !correct.trim()}>Save</Button>
      </form>
      {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
      {dict.length ? (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {dict.map((d) => (
            <li key={d.heard} className="flex items-center justify-between px-3 py-1.5">
              <span><span className="text-slate-500">{d.heard}</span> → <b>{d.correct}</b></span>
              <Button variant="ghost" onClick={() => forgetWord(d.heard)}>Remove</Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-slate-400">No words yet.</p>
      )}
    </div>
  );
}
