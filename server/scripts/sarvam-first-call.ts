/**
 * First Sarvam speech-to-text call: transcribes one WAV file with Saaras v4 and prints the result.
 *   npx tsx --env-file=.env server/scripts/sarvam-first-call.ts <file.wav> [mode]
 * mode: transcribe | translate | verbatim | translit (default; English letters, what Rem's parser reads) | codemix
 * The key is read from SARVAM_API_KEY and never printed.
 */
import { readFileSync } from 'node:fs';
import { SarvamAIClient } from 'sarvamai';

const [file, mode = 'translit'] = process.argv.slice(2);
if (!file) throw new Error('usage: sarvam-first-call.ts <file.wav> [mode]');
if (!process.env.SARVAM_API_KEY) throw new Error('SARVAM_API_KEY is not set');

const client = new SarvamAIClient({ apiSubscriptionKey: process.env.SARVAM_API_KEY });
const started = Date.now();
const r = await client.speechToText.transcribe({
  file: new File([readFileSync(file)], 'clip.wav', { type: 'audio/wav' }),
  model: 'saaras:v4',
  mode: mode as 'translit',
});
console.log({ ms: Date.now() - started, mode, language: r.language_code, transcript: r.transcript });
