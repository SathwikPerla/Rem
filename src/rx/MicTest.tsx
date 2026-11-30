import { useCallback, useEffect, useRef, useState } from 'react';
import { Banner, Button, Card } from '../app/ui/kit';
import { Icon } from '../app/ui/Icon';
import { itemStatus } from '../lib/item';
import { normalize } from '../lib/normalize';
import { parseDictation } from '../lib/parser';
import { Listener, recognitionSupported } from '../lib/speech';
import { WisprListener, speechCfg, speechPath } from '../lib/wispr';
import { micVerdict, noiseLevel, rmsDb, SAMPLE_SENTENCE, snrDb, type MicVerdict } from './audio';

export interface MicResult { verdict: MicVerdict; floorDb: number | null; snr: number | null; transcript: string }

const TIPS: Record<Exclude<MicVerdict, 'pass'>, { title: string; body: string }> = {
  too_noisy: { title: 'Too noisy', body: 'Hold the phone about 20 cm from your mouth, or use earphones with a mic. You can also type instead: it works the same way.' },
  no_speech: { title: 'Nothing was heard', body: 'Check that the mic is allowed for this site and not muted, then try again. If it still fails, type instead.' },
  misheard: { title: 'Heard, but not clearly', body: 'Speak a little slower and closer to the mic. If it keeps missing words, type instead.' },
};

/** The result card. "Continue and type instead" is always offered: typing is a first-class way to prescribe. */
export function MicResultCard({ result, onRetry, onType, onDone }: { result: MicResult; onRetry: () => void; onType: () => void; onDone: () => void }) {
  const ok = result.verdict === 'pass';
  const tip = result.verdict === 'pass' ? null : TIPS[result.verdict];
  return (
    <Card aria-label="Mic test result" className="space-y-3">
      <p className={`flex items-center gap-2 text-xl font-semibold ${ok ? 'text-emerald-800' : 'text-amber-900'}`}>
        <Icon name={ok ? 'checkCircle' : 'helpCircle'} className="h-6 w-6" />
        {ok ? 'Your mic works' : tip!.title}
      </p>
      {tip && <p className="text-base text-ink">{tip.body}</p>}
      {result.transcript && <p className="text-base text-muted">Heard: “{result.transcript}”</p>}
      {result.floorDb !== null && <p className="num text-sm text-muted">Room noise {Math.round(result.floorDb)} dB{result.snr !== null ? ` · voice ${Math.round(result.snr)} dB above it` : ''}</p>}
      <div className="flex flex-wrap gap-2">
        {ok ? <Button variant="primary" onClick={onDone}>Continue</Button> : <Button variant="primary" onClick={onRetry}>Try again</Button>}
        {!ok && <Button onClick={onType}>Continue and type instead</Button>}
      </div>
    </Card>
  );
}

/** Live level bar. Decorative for screen readers: the words around it say what it means. */
export function NoiseMeter({ db, label }: { db: number; label: string }) {
  const pct = Math.max(0, Math.min(100, ((db + 80) / 60) * 100));
  const level = noiseLevel(db);
  return (
    <div>
      <div className="h-4 overflow-hidden rounded-full bg-slate-200" aria-hidden><div className={`h-full ${level === 'noisy' ? 'bg-amber-500' : 'bg-emerald-600'} transition-[width] duration-100`} style={{ width: `${pct}%` }} /></div>
      <p className="mt-1 text-sm text-muted">{label}</p>
    </div>
  );
}

type Phase = 'intro' | 'quiet' | 'speak' | 'result';
const QUIET_MS = 3000;
const SPEAK_MS = 8000;

/** M7: primer, 3 seconds of room noise, then the sample sentence with a live transcript. Pass = the sentence becomes one clear card. */
export default function MicTest({ onFinish }: { onFinish?: (choice: 'voice' | 'type', result: MicResult | null) => void }) {
  const [phase, setPhase] = useState<Phase>('intro');
  const [level, setLevel] = useState(-100);
  const [transcript, setTranscript] = useState('');
  const [result, setResult] = useState<MicResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timers = useRef<ReturnType<typeof setInterval>[]>([]);
  const listener = useRef<Listener | null>(null);
  const wispr = useRef<WisprListener | null>(null);

  const cleanup = useCallback(() => {
    timers.current.forEach(clearInterval);
    timers.current = [];
    listener.current?.stop();
    wispr.current?.stop();
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);
  useEffect(() => cleanup, [cleanup]);

  /** Samples the mic level every 100 ms into `bucket` until stopped. No audio is recorded or stored: only a number per sample. */
  const meter = (bucket: number[]) => {
    const ctx = new AudioContext();
    void ctx.resume(); // browsers start it suspended
    const an = ctx.createAnalyser();
    an.fftSize = 2048;
    ctx.createMediaStreamSource(stream.current!).connect(an);
    const buf = new Float32Array(an.fftSize);
    const t = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      const db = rmsDb(buf);
      bucket.push(db);
      setLevel(db);
    }, 100);
    timers.current.push(t);
    return () => { clearInterval(t); void ctx.close(); };
  };

  const finish = (floor: number[], speech: number[], heard: string) => {
    // A meter that never moved (-100 dB) means the browser gave no signal, not a perfectly quiet room: leave the numbers out.
    const pick = (xs: number[], q: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length * q)] : null);
    const real = (v: number | null) => (v !== null && v > -99 ? v : null);
    const floorDb = real(pick(floor, 0.5));
    const peak = real(pick(speech, 0.9));
    const snr = floorDb !== null && peak !== null ? snrDb(peak, floorDb) : null;
    const parsed = heard ? parseDictation(normalize(heard), []).items[0] : undefined;
    const clear = !!parsed && parsed.name === 'Metformin' && parsed.dose === 500 && itemStatus(parsed) === 'green';
    setResult({ verdict: micVerdict({ floorDb, snr, heard: !!heard, clear }), floorDb, snr, transcript: heard });
    setPhase('result');
    cleanup();
  };

  const start = async () => {
    setError(null);
    setTranscript('');
    try {
      // Raw signal, so the reading is the real room: no browser noise suppression or automatic gain.
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch {
      return void setError('The microphone is blocked. Allow it in the browser’s site settings (the lock icon next to the address), then try again. Or continue and type instead.');
    }
    const floor: number[] = [];
    const stopFloor = meter(floor);
    setPhase('quiet');
    setTimeout(() => {
      stopFloor();
      setPhase('speak');
      const speech: number[] = [];
      const viaWispr = speechPath() === 'wispr';
      // Chrome on Android cannot share the mic between a level meter and speech recognition, so the level is only read where it can.
      const android = !viaWispr && /Android/i.test(navigator.userAgent);
      const stopSpeech = android ? () => {} : meter(speech);
      if (android) cleanup();
      let heard = '';
      let done = false;
      const end = () => {
        if (done) return;
        done = true;
        stopSpeech();
        finish(floor, speech, heard);
      };
      const browserListen = () => {
        if (!recognitionSupported()) return void end();
        listener.current = new Listener({
          lang: 'en-IN', continuous: false,
          onInterim: (t) => t && setTranscript(t),
          onFinal: (t) => { heard = t; setTranscript(t); setTimeout(end, 400); },
          onBlocked: end,
          onError: (m) => { setTranscript(m); end(); },
        });
        listener.current.start();
      };
      if (viaWispr) {
        // Wispr Flow: the sentence is recorded, cut at the pause, and sent to the server. If that fails, Chrome speech takes over for this test.
        wispr.current = new WisprListener({
          onFinal: (t) => { heard = t; setTranscript(t); setTimeout(end, 400); },
          onTranscribing: (busy) => busy && setTranscript('Transcribing…'),
          onBlocked: end,
          onFailure: () => { speechCfg.wisprFailed = true; setTranscript(''); browserListen(); },
        });
        void wispr.current.start();
        return void setTimeout(end, SPEAK_MS + 7000);
      }
      browserListen();
      setTimeout(end, SPEAK_MS);
    }, QUIET_MS);
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-semibold text-ink">Mic test</h1>
      {phase === 'intro' && (
        <Card className="space-y-3">
          <p className="text-base text-ink">Rem needs the microphone to hear prescriptions. It listens only after you tap the mic, and nothing is recorded.</p>
          {speechPath() === 'wispr' && <p className="text-sm text-muted">Speech by {speechCfg.label}: each sentence you say is sent to {speechCfg.label} to be turned into text, and is not kept by Rem.</p>}
          <p className="text-base text-muted">First, stay quiet for 3 seconds so Rem can measure the room. Then read one sentence aloud.</p>
          {error && <Banner tone="bad" icon="alert" role="alert">{error}</Banner>}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon="mic" onClick={() => void start()}>Run the test</Button>
            <Button onClick={() => onFinish?.('type', null)}>Continue and type instead</Button>
          </div>
        </Card>
      )}
      {phase === 'quiet' && (
        <Card className="space-y-3" role="status">
          <p className="text-lg font-medium text-ink">Stay quiet for 3 seconds…</p>
          <NoiseMeter db={level} label={noiseLevel(level) === 'noisy' ? 'Too noisy' : 'Measuring the room'} />
        </Card>
      )}
      {phase === 'speak' && (
        <Card className="space-y-3" role="status">
          <p className="text-base text-muted">Read this aloud:</p>
          <p className="text-xl font-semibold text-ink">{SAMPLE_SENTENCE}</p>
          <NoiseMeter db={level} label="Your voice" />
          <p aria-live="polite" className="min-h-12 rounded-lg bg-surface-muted p-3 text-base text-ink">{transcript || <span className="text-muted">Listening…</span>}</p>
        </Card>
      )}
      {phase === 'result' && result && (
        <MicResultCard result={result} onRetry={() => { setPhase('intro'); setResult(null); }} onType={() => onFinish?.('type', result)} onDone={() => onFinish?.('voice', result)} />
      )}
    </div>
  );
}
