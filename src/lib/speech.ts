/* Browser speech: Web Speech API recognition + speechSynthesis. */
import type { Lang } from '../types';
import { LANG_BCP } from './i18n';

interface SRAlternative { transcript: string; confidence: number }
interface SRResult { isFinal: boolean; length: number; [i: number]: SRAlternative }
interface SREvent { resultIndex: number; results: { length: number; [i: number]: SRResult } }
interface SRErrorEvent { error: string }
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SREvent) => void) | null;
  onerror: ((e: SRErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  onspeechstart?: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SRCtor = new () => SpeechRecognitionLike;

function ctor(): SRCtor | undefined {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export const recognitionSupported = () => !!ctor();

export interface ListenerOpts {
  lang: string;
  continuous: boolean;
  onInterim?: (text: string) => void;
  onFinal: (text: string, confidence: number) => void;
  onState?: (listening: boolean) => void;
  onSilence?: () => void;
  onBlocked?: () => void;
  /** Speech input cannot work here (no speech service, nothing heard again and again): say so instead of "Listening…" forever. */
  onError?: (message: string) => void;
  silenceMs?: number;
}

export const SPEECH_NETWORK_ERROR = "This browser can't reach its speech service. Open Rem in Google Chrome, or type below.";
export const SPEECH_NO_WORDS = "Your voice reaches the mic, but no words come back. Use Google Chrome (not VS Code's browser), check the internet, or type below.";
/** Working Chrome returns interim words about a second after speech starts; this long with none means the speech service isn't answering. */
const NO_WORDS_MS = 7000;
export const SPEECH_NOT_HEARING = 'Not hearing any speech. Check the microphone chosen in your computer settings, or type below.';
/** Chrome ends a session with "no-speech" after about 8 s of quiet; this many in a row, with nothing heard, is worth telling the doctor. */
const NO_SPEECH_LIMIT = 3;

/** The one running recognizer (browser or Wispr): speech synthesis pauses it so the app does not hear itself. */
interface Hearing { stop(): void; pause(): void; resume(): void }
let active: Hearing | null = null;
export const claimActive = (l: Hearing) => {
  if (active && active !== l) active.stop();
  active = l;
};
export const releaseActive = (l: Hearing) => {
  if (active === l) active = null;
};

export class Listener {
  private rec: SpeechRecognitionLike | null = null;
  private want = false;
  private paused = false;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private lastFinal = '';
  private seen = new Set<string>();
  private noSpeech = 0;
  /** Sessions in a row that ended within a second having heard nothing: the browser has no working speech service. */
  private quickEnds = 0;
  private heardThisSession = false;
  private openedAt = 0;
  private wordsTimer: ReturnType<typeof setTimeout> | null = null;
  opts: ListenerOpts;

  constructor(opts: ListenerOpts) {
    this.opts = opts;
  }

  get listening() {
    return this.want;
  }

  setLang(lang: string) {
    this.opts.lang = lang;
    if (this.want) {
      this.stop();
      this.start();
    }
  }

  start() {
    const C = ctor();
    if (!C) return;
    if (active && active !== this) active.stop();
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the one running recognizer is tracked module-wide
    active = this;
    this.want = true;
    this.paused = false;
    this.noSpeech = 0;
    this.quickEnds = 0;
    this.open(C);
    this.opts.onState?.(true);
  }

  stop() {
    this.want = false;
    this.clearSilence();
    this.clearWords();
    try {
      this.rec?.abort();
    } catch {
      /* ignore */
    }
    this.rec = null;
    this.opts.onInterim?.('');
    this.opts.onState?.(false);
    if (active === this) active = null;
  }

  /** Stop hearing the app's own voice; resume() picks up again. */
  pause() {
    if (!this.want || this.paused) return;
    this.paused = true;
    this.clearSilence();
    this.clearWords();
    try {
      this.rec?.abort();
    } catch {
      /* ignore */
    }
    this.rec = null;
  }

  resume() {
    if (!this.want || !this.paused) return;
    this.paused = false;
    const C = ctor();
    if (C) this.open(C);
  }

  private open(C: SRCtor) {
    const rec = new C();
    rec.lang = this.opts.lang;
    rec.continuous = this.opts.continuous;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    this.seen.clear();
    this.lastFinal = '';
    this.heardThisSession = false;
    this.openedAt = Date.now();
    rec.onspeechstart = () => {
      if (this.wordsTimer || this.heardThisSession) return;
      this.wordsTimer = setTimeout(() => {
        this.wordsTimer = null;
        if (this.want && !this.paused && !this.heardThisSession) this.opts.onError?.(SPEECH_NO_WORDS);
      }, NO_WORDS_MS);
    };
    rec.onresult = (e) => {
      this.clearWords();
      this.noSpeech = 0;
      this.quickEnds = 0;
      this.heardThisSession = true;
      this.armSilence();
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const alt = r[0];
        if (!alt) continue;
        if (r.isFinal) {
          let text = alt.transcript.trim();
          const k = `${i}:${text}`;
          if (!text || this.seen.has(k)) continue;
          this.seen.add(k);
          // Android Chrome can repeat earlier finals cumulatively: keep only the new part.
          if (this.lastFinal && text.toLowerCase().startsWith(this.lastFinal.toLowerCase())) text = text.slice(this.lastFinal.length).trim();
          if (!text) continue;
          this.lastFinal = alt.transcript.trim();
          this.opts.onFinal(text, alt.confidence ?? 0);
        } else interim += alt.transcript;
      }
      this.opts.onInterim?.(interim);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') {
        this.want = false;
        this.opts.onBlocked?.();
        this.opts.onState?.(false);
      } else if (e.error === 'network' || e.error === 'language-not-supported') {
        // VS Code's browser, Brave, Electron apps: the API exists but has no service behind it. Restarting would loop silently.
        this.fail(SPEECH_NETWORK_ERROR);
      } else if (e.error === 'no-speech' && ++this.noSpeech >= NO_SPEECH_LIMIT) {
        this.noSpeech = 0;
        this.opts.onError?.(SPEECH_NOT_HEARING);
      }
    };
    rec.onend = () => {
      if (this.rec !== rec) return;
      this.rec = null;
      if (this.want && !this.paused && !this.heardThisSession && Date.now() - this.openedAt < 1000 && ++this.quickEnds >= 3) {
        return void this.fail(SPEECH_NETWORK_ERROR);
      }
      if (this.want && !this.paused && this.opts.continuous) {
        setTimeout(() => {
          if (this.want && !this.paused && !this.rec) this.open(C);
        }, 150);
      } else if (!this.opts.continuous && this.want) {
        this.want = false;
        this.opts.onInterim?.('');
        this.opts.onState?.(false);
        if (active === this) active = null;
      }
    };
    this.rec = rec;
    try {
      rec.start();
      this.armSilence();
    } catch {
      /* already started */
    }
  }

  private clearWords() {
    if (this.wordsTimer) clearTimeout(this.wordsTimer);
    this.wordsTimer = null;
  }

  private fail(message: string) {
    this.stop();
    this.opts.onError?.(message);
  }

  private armSilence() {
    this.clearSilence();
    if (!this.opts.onSilence) return;
    this.silenceTimer = setTimeout(() => this.want && !this.paused && this.opts.onSilence?.(), this.opts.silenceMs ?? 8000);
  }

  private clearSilence() {
    if (this.silenceTimer) clearTimeout(this.silenceTimer);
    this.silenceTimer = null;
  }
}

// ---------- speech synthesis ----------

let finishCurrent: (() => void) | null = null;

let voicesReady: Promise<SpeechSynthesisVoice[]> | null = null;
function voices(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !window.speechSynthesis) return Promise.resolve([]);
  const now = window.speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  voicesReady ??= new Promise((res) => {
    const done = () => res(window.speechSynthesis.getVoices());
    window.speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 1500);
  });
  return voicesReady;
}

export async function pickVoice(lang: Lang): Promise<SpeechSynthesisVoice | undefined> {
  const bcp = LANG_BCP[lang].toLowerCase();
  const list = await voices();
  const norm = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace('_', '-');
  return list.find((v) => norm(v) === bcp) ?? list.find((v) => norm(v).split('-')[0] === bcp.split('-')[0]);
}

export async function hasVoice(lang: Lang): Promise<boolean> {
  return !!(await pickVoice(lang));
}

/** Speak text; resolves false when this device has no voice for the language. */
export async function speak(text: string, lang: Lang): Promise<boolean> {
  if (typeof window === 'undefined' || !window.speechSynthesis) return false;
  const voice = await pickVoice(lang);
  if (!voice) return false;
  const listener = active;
  listener?.pause();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 1;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (finishCurrent === finish) finishCurrent = null;
      setTimeout(() => listener?.resume(), 250);
      resolve(true);
    };
    finishCurrent = finish;
    u.onend = finish;
    u.onerror = finish;
    setTimeout(finish, 4000 + text.length * 90);
    window.speechSynthesis.speak(u);
  });
}

export function stopSpeaking() {
  if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
  finishCurrent?.();
}
