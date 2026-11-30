/* Server dictation (Wispr Flow or Sarvam AI), client side: record an utterance with MediaRecorder, cut it on a pause, send it to POST /api/transcribe (the server holds the key). The 'wispr' path name means "the server's provider". */
import { api } from '../api';
import { patchSession } from '../core';
import { LANGS, type Lang } from '@rem/core';
import { rmsDb } from '../rx/audio';
import { claimActive, releaseActive, recognitionSupported, type ListenerOpts } from './speech';

export type SpeechProvider = 'browser' | 'wispr';
export type SpeechPath = 'wispr' | 'browser' | 'type';

/** Which provider the server says is on, and whether it already failed this session (then the browser engine is used, or typing). */
export const speechCfg = { provider: 'browser' as SpeechProvider, wisprFailed: false, label: 'Wispr Flow' };
export const setSpeechProvider = (p: unknown) => {
  // Wispr and Sarvam both run on the server through the same recorder path; only the name shown to the doctor differs.
  speechCfg.provider = p === 'wispr' || p === 'sarvam' ? 'wispr' : 'browser';
  speechCfg.label = p === 'sarvam' ? 'Sarvam AI' : 'Wispr Flow';
  speechCfg.wisprFailed = false;
};

export const recorderSupported = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined' && typeof AudioContext !== 'undefined';

/** How the mic works right now: Wispr when it is on and usable, else Chrome speech when available, else typing. */
export function speechPath(o: { provider: SpeechProvider; wisprFailed: boolean; recorder: boolean; browser: boolean } = { ...speechCfg, recorder: recorderSupported(), browser: recognitionSupported() }): SpeechPath {
  if (o.provider === 'wispr' && !o.wisprFailed && o.recorder) return 'wispr';
  return o.browser ? 'browser' : 'type';
}

/** Can the mic be used at all (for the Voice/Type switch)? */
export const voiceAvailable = () => speechPath() !== 'type';

// ───────────── pause detection (energy based) ─────────────

export type VadEvent = 'start' | 'end' | null;

export interface VadOpts { floorMs: number; minSpeechMs: number; pauseMs: number; maxMs: number; marginDb: number; minDb: number }
/** Quiet frames (50 ms each) the rolling noise floor is taken from. */
const FLOOR_FRAMES = 60;
export const VAD_DEFAULTS: VadOpts = { floorMs: 500, minSpeechMs: 150, pauseMs: 1300, maxMs: 15_000, marginDb: 10, minDb: -50 };

/**
 * Cuts speech into utterances from mic levels (dBFS) fed every ~50 ms. The first `floorMs` set the room's noise floor; speech is a level
 * `marginDb` above it (never below `minDb`). An utterance ends after `pauseMs` of quiet, or at `maxMs` (15 s: in a long stretch of talk
 * the words still reach the screen, and the prescription form, every few seconds).
 */
export class Vad {
  private floor: number[] = [];
  private t0: number | null = null;
  private loudSince: number | null = null;
  private quietSince: number | null = null;
  private startedAt: number | null = null;
  constructor(private o: VadOpts = VAD_DEFAULTS) {}

  get speaking() {
    return this.startedAt !== null;
  }

  threshold(): number {
    if (!this.floor.length) return this.o.minDb;
    const sorted = [...this.floor].sort((a, b) => a - b);
    return Math.max(this.o.minDb, sorted[Math.floor(sorted.length / 2)] + this.o.marginDb);
  }

  feed(db: number, now: number): VadEvent {
    this.t0 ??= now;
    if (now - this.t0 < this.o.floorMs && this.startedAt === null) {
      this.floor.push(db);
      return null;
    }
    const loud = db > this.threshold();
    if (this.startedAt === null) {
      if (!loud) {
        this.loudSince = null;
        // The floor keeps following the room between utterances (last ~3 s of quiet), so a floor first measured over speech recovers.
        this.floor.push(db);
        if (this.floor.length > FLOOR_FRAMES) this.floor.shift();
        return null;
      }
      this.loudSince ??= now;
      if (now - this.loudSince >= this.o.minSpeechMs) {
        this.startedAt = this.loudSince;
        this.quietSince = null;
        return 'start';
      }
      return null;
    }
    if (loud) this.quietSince = null;
    else this.quietSince ??= now;
    if ((this.quietSince !== null && now - this.quietSince >= this.o.pauseMs) || now - this.startedAt >= this.o.maxMs) {
      this.startedAt = null;
      this.loudSince = null;
      this.quietSince = null;
      return 'end';
    }
    return null;
  }

  reset() {
    this.startedAt = this.loudSince = this.quietSince = null;
  }
}

// ───────────── audio -> 16 kHz mono WAV ─────────────

export const WAV_RATE = 16_000;

/** 16-bit PCM mono WAV (what the server and Wispr Flow accept). */
export function encodeWav(samples: Float32Array, rate = WAV_RATE): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(out.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Whatever MediaRecorder produced (webm/opus, mp4) -> 16 kHz mono samples, decoded and resampled by the browser. */
async function toSamples(blob: Blob): Promise<Float32Array> {
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * WAV_RATE)), WAV_RATE);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    return (await off.startRendering()).getChannelData(0);
  } finally {
    void ctx.close();
  }
}

/** A recording as base64 of a 16 kHz mono WAV (what the server accepts). Null when the browser cannot decode it. */
export async function blobToWavBase64(blob: Blob): Promise<string | null> {
  try {
    return toBase64(encodeWav(await toSamples(blob)));
  } catch {
    return null;
  }
}

export type TranscribeResult = { ok: true; text: string } | { ok: false; reason: 'not_configured' | 'failed' };

/** One utterance to the server. The server answers `{ text }`; anything else is a failure the caller turns into a fallback. */
export async function transcribe(blob: Blob): Promise<TranscribeResult> {
  const audio = await blobToWavBase64(blob);
  if (!audio) return { ok: false, reason: 'failed' };
  const r = await api<{ text?: string; language?: string }>('POST', '/api/transcribe', { audio });
  if (r.ok && typeof r.data.text === 'string') {
    noteHeardLanguage(r.data.language, r.data.text);
    return { ok: true, text: r.data.text };
  }
  return { ok: false, reason: r.status === 503 ? 'not_configured' : 'failed' };
}

/** Counts the words of a clip under the language the speech service detected: only a hint for the patient's reminder language. */
export function noteHeardLanguage(language: string | undefined, text: string) {
  const lang = LANGS.find((l) => l === language) as Lang | undefined;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  if (!lang || !words) return;
  patchSession((s) => ({ heardLanguages: { ...s.heardLanguages, [lang]: (s.heardLanguages?.[lang] ?? 0) + words } }));
}

// ───────────── the listener ─────────────

/** Wispr gives no confidence score: a fixed value just under "sure", so the read-back stays the safety check. */
export const WISPR_CONFIDENCE = 0.9;
/** A recorder segment that has heard nothing is restarted this often, so the start of an utterance is never far behind. */
const PREROLL_MS = 1500;

export interface WisprOpts extends Pick<ListenerOpts, 'onInterim' | 'onFinal' | 'onState' | 'onBlocked' | 'onSilence' | 'silenceMs'> {
  onTranscribing?: (busy: boolean) => void;
  /** Wispr failed: the caller switches to browser speech or typing. */
  onFailure?: (reason: 'not_configured' | 'failed') => void;
}

/** Same surface as the browser Listener (start / stop / pause / resume), so the mic code treats them alike. */
export class WisprListener {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private segmentAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private vad = new Vad();
  private want = false;
  private paused = false;
  private heard = false;
  private pending = 0;
  private lastSound = 0;
  opts: WisprOpts;
  constructor(opts: WisprOpts) {
    this.opts = opts;
  }

  get listening() {
    return this.want;
  }

  async start() {
    if (this.want) return;
    this.want = true;
    this.paused = false;
    claimActive(this);
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      this.want = false;
      releaseActive(this);
      this.opts.onBlocked?.();
      this.opts.onState?.(false);
      return;
    }
    if (!this.want) return void this.release(); // stopped while the permission prompt was open
    this.ctx = new AudioContext();
    void this.ctx.resume();
    const an = this.ctx.createAnalyser();
    an.fftSize = 1024;
    this.ctx.createMediaStreamSource(this.stream).connect(an);
    const buf = new Float32Array(an.fftSize);
    this.vad = new Vad();
    this.lastSound = Date.now();
    this.openSegment();
    this.timer = setInterval(() => this.tick(an, buf), 50);
    this.opts.onState?.(true);
  }

  /** Tap to stop: what was said so far is still sent. */
  stop() {
    if (!this.want) return;
    this.want = false;
    if (this.heard) this.closeSegment(true);
    this.release();
    this.opts.onInterim?.('');
    this.opts.onState?.(false);
  }

  pause() {
    if (!this.want || this.paused) return;
    this.paused = true;
    this.discardSegment();
    this.vad.reset();
  }

  resume() {
    if (!this.want || !this.paused) return;
    this.paused = false;
    // Keep the room's noise floor: a fresh Vad would measure it while the doctor is already talking and then hear nothing.
    this.vad.reset();
    this.openSegment();
  }

  private tick(an: AnalyserNode, buf: Float32Array<ArrayBuffer>) {
    if (this.paused || !this.want) return;
    an.getFloatTimeDomainData(buf);
    const now = Date.now();
    const ev = this.vad.feed(rmsDb(buf), now);
    if (this.vad.speaking) this.lastSound = now;
    if (ev === 'start') {
      this.heard = true;
      this.opts.onInterim?.('Listening…');
    } else if (ev === 'end') {
      this.closeSegment(true);
      this.openSegment();
    } else if (!this.heard && now - this.segmentAt > PREROLL_MS) {
      this.discardSegment();
      this.openSegment();
    }
    if (this.opts.onSilence && !this.heard && this.pending === 0 && now - this.lastSound > (this.opts.silenceMs ?? 8000)) {
      this.lastSound = now;
      this.opts.onSilence();
    }
  }

  private openSegment() {
    if (!this.stream || !this.want) return;
    this.chunks = [];
    this.heard = false;
    this.segmentAt = Date.now();
    const rec = new MediaRecorder(this.stream);
    // Each recorder keeps its own chunks: the final data event fires after stop(), when this.chunks already belongs to the next segment.
    const chunks: Blob[] = [];
    this.chunks = chunks;
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.start();
    this.rec = rec;
  }

  /** Stop the recorder; when `send`, the clip goes to the server once the recorder has flushed it. */
  private closeSegment(send: boolean) {
    const rec = this.rec;
    this.rec = null;
    this.opts.onInterim?.('');
    if (!rec || rec.state === 'inactive') return;
    const chunks = this.chunks;
    this.chunks = [];
    rec.onstop = () => {
      // `chunks` is this recorder's own array (see openSegment); its last data event has landed by now.
      if (send && chunks.length) void this.upload(new Blob(chunks, { type: rec.mimeType }));
    };
    rec.stop();
  }

  private discardSegment() {
    this.closeSegment(false);
    this.heard = false;
  }

  private async upload(blob: Blob) {
    this.pending++;
    this.opts.onTranscribing?.(true);
    const r = await transcribe(blob);
    this.pending--;
    if (!this.pending) this.opts.onTranscribing?.(false);
    if (r.ok) {
      if (r.text) this.opts.onFinal(r.text, WISPR_CONFIDENCE);
      return;
    }
    this.stop();
    this.opts.onFailure?.(r.reason);
  }

  private release() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.discardSegmentQuiet();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.ctx?.close();
    this.ctx = null;
    releaseActive(this);
  }

  private discardSegmentQuiet() {
    if (this.rec && this.rec.state !== 'inactive') {
      this.rec.onstop = null;
      this.rec.stop();
    }
    this.rec = null;
  }
}
