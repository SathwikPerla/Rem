/** Pure maths for the mic test, so the thresholds are testable without a microphone. */

/** Root-mean-square level of float samples (-1..1) in dBFS. Silence is -Infinity, so it is clamped. */
export function rmsDb(samples: ArrayLike<number>): number {
  if (!samples.length) return -100;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.max(-100, 20 * Math.log10(Math.sqrt(sum / samples.length) || 1e-5));
}

export type NoiseLevel = 'quiet' | 'ok' | 'noisy';

/** Room noise before the doctor speaks. Above -40 dBFS speech recognition starts to drop words. */
export function noiseLevel(floorDb: number): NoiseLevel {
  return floorDb < -50 ? 'quiet' : floorDb < -40 ? 'ok' : 'noisy';
}

/** Speech level minus noise floor, in dB. */
export const snrDb = (speechDb: number, floorDb: number) => speechDb - floorDb;

export type MicVerdict = 'pass' | 'too_noisy' | 'no_speech' | 'misheard';

/** The result card: noise first (the likeliest cause), then whether the sample sentence became a clear card. */
export function micVerdict(o: { floorDb: number | null; snr: number | null; heard: boolean; clear: boolean }): MicVerdict {
  if (o.floorDb !== null && noiseLevel(o.floorDb) === 'noisy') return 'too_noisy';
  if (o.snr !== null && o.snr < 10) return 'too_noisy';
  if (!o.heard) return 'no_speech';
  return o.clear ? 'pass' : 'misheard';
}

export const SAMPLE_SENTENCE = 'Metformin 500 milligram, after breakfast, for 30 days.';
