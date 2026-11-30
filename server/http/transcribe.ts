import { Router } from 'express';
import { LANGS } from '@rem/core';
import { z } from 'zod';
import { log } from '../log';
import { SttError, activeProvider, inspectWav, MAX_UTTERANCE_SECONDS } from '../stt';
import { guard } from './guard';

export const transcribeRouter = Router();

const In = z.object({ audio: z.string().min(100).max(2_800_000) });

/** Per-doctor ceiling on provider calls (each one costs money): 40 a minute is far above real dictation. */
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 40;
const recent = new Map<string, number[]>();
export const resetTranscribeLimits = () => recent.clear();
function limited(userId: string, now = Date.now()): boolean {
  const hits = (recent.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
  hits.push(now);
  recent.set(userId, hits);
  return hits.length > MAX_PER_WINDOW;
}

const STATUS = { unauthorized: 502, timeout: 504, too_large: 413, bad_audio: 422, unavailable: 502 } as const;

/**
 * Speech-to-text for one utterance (Wispr Flow). Owner only: the front desk does not dictate. The body is `{ audio }`, base64 of a
 * 16 kHz mono 16-bit WAV of at most 60 s; the answer is `{ text }`. The transcript and the audio are never logged or stored here:
 * the text goes back to the doctor's screen, where it enters the same pipeline as browser speech and the doctor still reads back and confirms.
 */
transcribeRouter.post('/transcribe', guard('speech.transcribe'), async (req, res) => {
  const ctx = req.ctx!;
  const provider = activeProvider();
  if (!provider) return void res.status(503).json({ error: 'stt_not_configured' });
  const body = In.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  const wav = Buffer.from(body.data.audio, 'base64');
  const info = inspectWav(wav);
  if (!info) return void res.status(415).json({ error: 'wav_16khz_mono_required' });
  if (info.seconds > MAX_UTTERANCE_SECONDS) return void res.status(413).json({ error: 'audio_too_long' });
  if (limited(ctx.user.id)) return void res.status(429).json({ error: 'rate_limited' });
  try {
    const dictionary = ((ctx.user.personalDictionary as { correct?: string }[] | null) ?? []).map((e) => e.correct).filter((w): w is string => !!w).slice(0, 50);
    // No language is sent: the doctor never picks one, and Wispr detects it per clip (owner's decision 2026-11-29).
    // The language the provider heard (Sarvam reports one per clip): the screen uses it to suggest the patient's reminder language.
    let heard: string | undefined;
    const text = await provider.transcribe({ wav, dictionary, onLanguage: (code) => void (heard = code) });
    const language = heard ? (LANGS as readonly string[]).find((l) => heard!.toLowerCase().startsWith(`${l}-`) || heard!.toLowerCase() === l) : undefined;
    res.json({ text, ...(language ? { language } : {}) });
  } catch (e) {
    const code = e instanceof SttError ? e.code : 'unavailable';
    log.warn('stt_failed', { requestId: req.requestId, provider: provider.name, code });
    res.status(STATUS[code]).json({ error: `stt_${code}` });
  }
});
