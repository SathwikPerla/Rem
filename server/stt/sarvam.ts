import { SarvamAIClient, SarvamAIError, SarvamAITimeoutError } from 'sarvamai';
import { SttError, type SttProvider } from './provider';

/**
 * Sarvam AI speech-to-text (Saaras v4, REST `POST https://api.sarvam.ai/speech-to-text`, docs.sarvam.ai, read 2026-11-29), through the
 * official `sarvamai` SDK. The key is sent only in the SDK's `api-subscription-key` header; no error or log line carries it, the audio or
 * the transcript.
 * - No `language_code` is sent: Sarvam detects the language itself (the doctor never picks one).
 * - Mode `translit` by default: speech in any Indian language comes back in Latin letters ("din mein do baar khane ke baad"), the form
 *   Rem's parser reads. `codemix` misread "500 दिन में 2 बार" as 500 days in testing, so it is not the default.
 * - The doctor's dictionary words go as `keyterms` (max 50, 64 characters each) to bias recognition toward them.
 * - REST takes at most 30 s per request; a longer clip (Rem allows 60 s) is cut into pieces and the transcripts are joined.
 */
export type SarvamMode = 'transcribe' | 'translate' | 'verbatim' | 'translit' | 'codemix';

/** The one SDK call the adapter uses, so tests can pass a fake (nothing in the test suite reaches the network). */
export interface SarvamSttClient {
  speechToText: { transcribe: (req: { file: File; model: 'saaras:v4'; mode: SarvamMode; keyterms?: string[] }, opts?: { timeoutInSeconds?: number; maxRetries?: number }) => PromiseLike<{ transcript: string; language_code?: string | null }> };
}

export interface SarvamOptions {
  apiKey: string;
  mode?: SarvamMode;
  timeoutMs?: number;
  client?: SarvamSttClient;
}

const PIECE_SECONDS = 28;
const RATE = 16000;
const BYTES_PER_SECOND = RATE * 2;

/** A 16 kHz mono 16-bit WAV cut into pieces of at most `seconds`, each with its own header. The input was already checked (inspectWav). */
export function splitWav(wav: Buffer, seconds = PIECE_SECONDS): Buffer[] {
  let off = 12;
  let data: Buffer | null = null;
  while (off + 8 <= wav.length) {
    const id = wav.toString('ascii', off, off + 4);
    const size = wav.readUInt32LE(off + 4);
    if (id === 'data') { data = wav.subarray(off + 8, Math.min(wav.length, off + 8 + size)); break; }
    off += 8 + size + (size % 2);
  }
  if (!data) return [wav];
  const step = seconds * BYTES_PER_SECOND;
  if (data.length <= step) return [wav];
  const pieces: Buffer[] = [];
  for (let i = 0; i < data.length; i += step) {
    const pcm = data.subarray(i, Math.min(data.length, i + step));
    const h = Buffer.alloc(44);
    h.write('RIFF', 0, 'ascii'); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8, 'ascii');
    h.write('fmt ', 12, 'ascii'); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
    h.writeUInt32LE(RATE, 24); h.writeUInt32LE(BYTES_PER_SECOND, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
    h.write('data', 36, 'ascii'); h.writeUInt32LE(pcm.length, 40);
    pieces.push(Buffer.concat([h, pcm]));
  }
  return pieces;
}

function sttError(e: unknown): SttError {
  if (e instanceof SttError) return e;
  if (e instanceof SarvamAITimeoutError) return new SttError('timeout');
  if (e instanceof SarvamAIError) {
    const s = e.statusCode ?? 0;
    if (s === 401 || s === 403) return new SttError('unauthorized');
    if (s === 413) return new SttError('too_large');
    if (s === 400 || s === 415 || s === 422) return new SttError('bad_audio');
  }
  return new SttError('unavailable');
}

export function sarvamProvider(o: SarvamOptions): SttProvider {
  const client: SarvamSttClient = o.client ?? (new SarvamAIClient({ apiSubscriptionKey: o.apiKey }) as unknown as SarvamSttClient);
  const mode = o.mode ?? 'translit';
  return {
    name: 'sarvam',
    async transcribe({ wav, dictionary, onLanguage }) {
      const keyterms = [...new Set((dictionary ?? []).map((w) => w.trim()).filter((w) => w && w.length <= 64))].slice(0, 50);
      const texts: string[] = [];
      try {
        for (const piece of splitWav(wav)) {
          const r = await client.speechToText.transcribe(
            { file: new File([new Uint8Array(piece)], 'clip.wav', { type: 'audio/wav' }), model: 'saaras:v4', mode, ...(keyterms.length ? { keyterms } : {}) },
            { timeoutInSeconds: Math.ceil((o.timeoutMs ?? 15_000) / 1000), maxRetries: 1 },
          );
          if (!r || typeof r.transcript !== 'string') throw new SttError('unavailable');
          texts.push(r.transcript.trim());
          if (r.language_code && r.language_code !== 'unknown') onLanguage?.(r.language_code);
        }
      } catch (e) {
        throw sttError(e);
      }
      return texts.filter(Boolean).join(' ');
    },
  };
}
