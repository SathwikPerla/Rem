import { describe, expect, it, vi } from 'vitest';
import { SarvamAIError, SarvamAITimeoutError } from 'sarvamai';
import { silentWav } from '../test/helpers';
import { inspectWav } from './index';
import { sarvamProvider, splitWav, type SarvamSttClient } from './sarvam';

/** The Sarvam adapter with a fake SDK client: nothing here reaches the network. */
const fake = (impl: (req: Parameters<SarvamSttClient['speechToText']['transcribe']>[0]) => Promise<{ transcript: string; language_code?: string | null }>) => {
  const fn = vi.fn(impl);
  return { fn, client: { speechToText: { transcribe: fn } } as unknown as SarvamSttClient };
};

describe('the Sarvam AI adapter', () => {
  it('sends the clip as a WAV file to saaras:v4 in translit mode, with no language (Sarvam detects it), and the dictionary as keyterms', async () => {
    const { fn, client } = fake(async () => ({ transcript: ' Metformin din mein do baar khane ke baad ' }));
    const text = await sarvamProvider({ apiKey: 'k', client }).transcribe({ wav: silentWav(1), dictionary: ['Metformin', 'Metformin', ' ', 'x'.repeat(65)] });
    expect(text).toBe('Metformin din mein do baar khane ke baad');
    const req = fn.mock.calls[0][0];
    expect(req).toMatchObject({ model: 'saaras:v4', mode: 'translit', keyterms: ['Metformin'] });
    expect('language_code' in req).toBe(false);
    expect(req.file.type).toBe('audio/wav');
    expect(req.file.size).toBe(silentWav(1).length);
  });
  it('reports the language Sarvam detected (for the reminder-language suggestion), and nothing when it is unknown', async () => {
    const heard: string[] = [];
    await sarvamProvider({ apiKey: 'k', client: fake(async () => ({ transcript: 'x', language_code: 'te-IN' })).client }).transcribe({ wav: silentWav(0.5), onLanguage: (c) => heard.push(c) });
    await sarvamProvider({ apiKey: 'k', client: fake(async () => ({ transcript: 'x', language_code: 'unknown' })).client }).transcribe({ wav: silentWav(0.5), onLanguage: (c) => heard.push(c) });
    expect(heard).toEqual(['te-IN']);
  });
  it('uses the configured mode and leaves keyterms out when there are none', async () => {
    const { fn, client } = fake(async () => ({ transcript: 'x' }));
    await sarvamProvider({ apiKey: 'k', client, mode: 'codemix' }).transcribe({ wav: silentWav(0.5) });
    expect(fn.mock.calls[0][0].mode).toBe('codemix');
    expect('keyterms' in fn.mock.calls[0][0]).toBe(false);
  });
  it('cuts a clip over 30 s into valid pieces and joins the transcripts in order', async () => {
    let n = 0;
    const { fn, client } = fake(async (req) => {
      expect(inspectWav(Buffer.from(await req.file.arrayBuffer()))!.seconds).toBeLessThanOrEqual(28);
      return { transcript: `part${++n}` };
    });
    expect(await sarvamProvider({ apiKey: 'k', client }).transcribe({ wav: silentWav(59) })).toBe('part1 part2 part3');
    expect(fn).toHaveBeenCalledTimes(3);
  });
  it('splitWav keeps every sample and leaves a short clip alone', () => {
    const long = silentWav(45);
    const pieces = splitWav(long);
    expect(pieces).toHaveLength(2);
    expect(pieces.reduce((a, p) => a + p.length - 44, 0)).toBe(long.length - 44);
    const short = silentWav(3);
    expect(splitWav(short)).toEqual([short]);
  });
  it.each([
    [new SarvamAIError({ message: 'bad key', statusCode: 403 }), 'stt_unauthorized'],
    [new SarvamAIError({ message: 'bad audio', statusCode: 400 }), 'stt_bad_audio'],
    [new SarvamAIError({ message: 'slow down', statusCode: 429 }), 'stt_unavailable'],
    [new SarvamAITimeoutError('timeout'), 'stt_timeout'],
    [new TypeError('fetch failed'), 'stt_unavailable'],
  ] as [Error, string][])('maps %s to %s, without the provider\'s message', async (err, code) => {
    const { client } = fake(async () => { throw err; });
    const e = (await sarvamProvider({ apiKey: 'secret-key', client }).transcribe({ wav: silentWav(0.5) }).catch((x: unknown) => x)) as Error;
    expect(e.message).toBe(code);
    expect(e.message).not.toContain('secret-key');
  });
  it('an answer without a transcript is "unavailable"', async () => {
    const { client } = fake(async () => ({}) as { transcript: string });
    await expect(sarvamProvider({ apiKey: 'k', client }).transcribe({ wav: silentWav(0.5) })).rejects.toThrow('stt_unavailable');
  });
});
