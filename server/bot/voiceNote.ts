import type { Lang } from '@rem/core';
import { SttError, activeProvider, languageHint } from '../stt';
import { toWav16k } from '../stt/audio';
import { log } from '../log';
import { downloadMedia, type Inbound } from '../whatsapp';

/** Shown on every flag that quotes a transcript, so the doctor knows it is a machine transcript and may be wrong. */
export const VOICE_LABEL = 'Voice note · transcribed by Wispr Flow · may contain errors';

/** Patient voice notes can be long; Wispr's own limit is 6 minutes. */
const MAX_SECONDS = 300;

/**
 * The words of a patient's voice note, or null when it cannot be transcribed (speech-to-text not on, no audio, a provider error). The
 * caller treats null exactly like before: the "I can't listen to voice messages" reply and a P1 "please call" flag. The audio is held in memory
 * only; neither it nor the transcript is logged. `audio` is for the dev route and tests (mock WhatsApp has nothing to download).
 */
export async function transcribeVoiceNote(m: Pick<Inbound, 'mediaId'>, lang: Lang, audio?: Buffer): Promise<string | null> {
  const provider = activeProvider();
  if (!provider) return null;
  try {
    const raw = audio ?? (m.mediaId ? await downloadMedia(m.mediaId) : null);
    const wav = raw && (await toWav16k(raw, MAX_SECONDS));
    if (!wav) return null;
    const text = (await provider.transcribe({ wav, languages: languageHint(`${lang}-IN`) })).trim();
    return text || null;
  } catch (e) {
    log.warn('voice_note_stt_failed', { provider: provider.name, code: e instanceof SttError ? e.code : 'error' });
    return null;
  }
}
