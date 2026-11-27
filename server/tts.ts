import { env } from './config';
import { LANG_BCP } from '@rem/core';
import type { Lang } from '@rem/core';

/** Is text-to-speech set up? Without it there are no voice notes and no "Listen" button. */
export const ttsConfigured = () => !!env.GOOGLE_TTS_API_KEY;

/**
 * Voice note in the patient's language via Google Cloud Text-to-Speech. Returns null when not configured or on failure. */
export async function synthesize(text: string, lang: Lang): Promise<Buffer | null> {
  if (!env.GOOGLE_TTS_API_KEY) return null;
  try {
    const res = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(env.GOOGLE_TTS_API_KEY)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: { text: text.slice(0, 4500) }, voice: { languageCode: LANG_BCP[lang] }, audioConfig: { audioEncoding: 'OGG_OPUS' } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { audioContent?: string };
    return j.audioContent ? Buffer.from(j.audioContent, 'base64') : null;
  } catch {
    return null;
  }
}
