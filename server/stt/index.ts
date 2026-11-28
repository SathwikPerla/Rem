import { env } from '../config';
import { MAX_UTTERANCE_SECONDS, WAV_RATE, type SttProvider } from './provider';
import { wisprProvider } from './wispr';

export { SttError } from './provider';
export type { SttProvider } from './provider';

/** Test hook: `undefined` = use the environment, `null` = not configured, or a fake provider. */
export const sttHook: { provider?: SttProvider | null } = {};

/** The provider the environment asks for, or null when it is `browser` (the default) or its key is missing. */
export function activeProvider(): SttProvider | null {
  if (sttHook.provider !== undefined) return sttHook.provider;
  if (env.STT_PROVIDER === 'wispr' && env.WISPR_API_KEY) return wisprProvider({ apiKey: env.WISPR_API_KEY, baseUrl: env.WISPR_API_URL });
  return null;
}

/** What /api/me tells the app. Never the key. */
export const sttName = (): 'browser' | 'wispr' => (activeProvider()?.name === 'wispr' ? 'wispr' : 'browser');

/** The language codes to expect, from the doctor's speech profile ("hi-IN" -> hi). English alone is forced; other languages also allow English drug names. */
export const languageHint = (profile: string | null | undefined): string[] => {
  const code = (profile ?? 'en-IN').split('-')[0].toLowerCase();
  return code === 'en' || !/^[a-z]{2}$/.test(code) ? ['en'] : [code, 'en'];
};

export interface WavInfo { seconds: number }

/** Checks the RIFF/WAVE header of a 16 kHz mono 16-bit PCM clip and returns its length, or null when it is not one. */
export function inspectWav(b: Buffer): WavInfo | null {
  if (b.length < 44 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') return null;
  let off = 12;
  let fmtOk = false;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === 'fmt ') fmtOk = b.readUInt16LE(off + 8) === 1 && b.readUInt16LE(off + 10) === 1 && b.readUInt32LE(off + 12) === WAV_RATE && b.readUInt16LE(off + 22) === 16;
    if (id === 'data') {
      const bytes = Math.min(size, b.length - off - 8);
      return fmtOk && bytes > 0 ? { seconds: bytes / (WAV_RATE * 2) } : null;
    }
    off += 8 + size + (size % 2);
  }
  return null;
}

export { MAX_UTTERANCE_SECONDS };
