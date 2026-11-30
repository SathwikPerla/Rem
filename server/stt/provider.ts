/** A speech-to-text provider turns one utterance (16 kHz mono 16-bit WAV) into text. Add another provider by implementing this. */
export interface SttProvider {
  readonly name: string;
  /** `languages` left out = the provider detects the language itself (Rem never asks the doctor to choose one). */
  /** `onLanguage`: told the language the provider detected (BCP-47, e.g. te-IN), when it reports one. */
  transcribe(input: { wav: Buffer; languages?: string[]; dictionary?: string[]; onLanguage?: (code: string) => void }): Promise<string>;
}

export type SttErrorCode = 'unauthorized' | 'timeout' | 'too_large' | 'bad_audio' | 'unavailable';

/** What went wrong with the provider, without the provider's own message (it could quote the audio or the key). */
export class SttError extends Error {
  constructor(readonly code: SttErrorCode) {
    super(`stt_${code}`);
    this.name = 'SttError';
  }
}

/** Largest utterance accepted: 60 s of 16 kHz mono 16-bit audio. Wispr's own limit is 25 MB or 6 minutes. */
export const MAX_UTTERANCE_SECONDS = 60;
export const WAV_RATE = 16_000;
