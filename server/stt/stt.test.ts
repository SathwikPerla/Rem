import { spawnSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { silentWav } from '../test/helpers';
import { toWav16k } from './audio';
import { inspectWav, languageHint } from './index';
import { SttError } from './provider';
import { WISPR_DEFAULT_URL, wisprProvider } from './wispr';

const KEY = 'fl-test-secret-key';
const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const input = { wav: silentWav(0.2) };

describe('the Wispr Flow adapter (mocked fetch: nothing here reaches the network)', () => {
  it('posts the base64 WAV with the bearer key to the official URL and returns the trimmed text', async () => {
    const f = vi.fn(async () => reply(200, { id: 'x', text: ' Metformin 500 mg after breakfast. ', detected_language: 'en' }));
    const text = await wisprProvider({ apiKey: KEY, fetchImpl: f as unknown as typeof fetch }).transcribe({ ...input, dictionary: ['Metformin'] });
    expect(text).toBe('Metformin 500 mg after breakfast.');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${WISPR_DEFAULT_URL}/api`);
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(init.body as string);
    expect(body.audio).toBe(input.wav.toString('base64'));
    expect('language' in body).toBe(false); // no language sent: Wispr detects it
    expect(body.context.dictionary_context).toEqual(['Metformin']);
  });

  it('sends a language list only when one is given', async () => {
    const f = vi.fn(async () => reply(200, { text: 'x' }));
    await wisprProvider({ apiKey: KEY, fetchImpl: f as unknown as typeof fetch }).transcribe({ ...input, languages: ['hi', 'en'] });
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).language).toEqual(['hi', 'en']);
  });

  it('uses WISPR_API_URL when given, without a double slash', async () => {
    const f = vi.fn(async () => reply(200, { text: 'ok' }));
    await wisprProvider({ apiKey: KEY, baseUrl: 'https://wispr.example/v1/', fetchImpl: f as unknown as typeof fetch }).transcribe(input);
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe('https://wispr.example/v1/api');
  });

  it.each([
    [401, 'unauthorized'], [403, 'unauthorized'], [413, 'too_large'], [400, 'bad_audio'], [500, 'unavailable'], [503, 'unavailable'],
  ])('HTTP %i becomes %s, and the error carries neither the key nor the provider message', async (status, code) => {
    const f = async () => reply(status, { detail: `bad key ${KEY} for audio` });
    const err = await wisprProvider({ apiKey: KEY, fetchImpl: f as unknown as typeof fetch }).transcribe(input).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SttError);
    expect((err as SttError).code).toBe(code);
    expect(JSON.stringify(err) + String(err)).not.toContain(KEY);
  });

  it('a request that does not finish in time is a timeout', async () => {
    const hang = (_u: unknown, init?: RequestInit) => new Promise<Response>((_res, rej) => init!.signal!.addEventListener('abort', () => rej(init!.signal!.reason)));
    const err = await wisprProvider({ apiKey: KEY, timeoutMs: 30, fetchImpl: hang as unknown as typeof fetch }).transcribe(input).catch((e: unknown) => e);
    expect((err as SttError).code).toBe('timeout');
  });

  it('a network failure or a body without text is "unavailable"', async () => {
    const down = await wisprProvider({ apiKey: KEY, fetchImpl: (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch }).transcribe(input).catch((e: unknown) => e);
    expect((down as SttError).code).toBe('unavailable');
    const odd = await wisprProvider({ apiKey: KEY, fetchImpl: (async () => reply(200, { nope: 1 })) as unknown as typeof fetch }).transcribe(input).catch((e: unknown) => e);
    expect((odd as SttError).code).toBe('unavailable');
  });
});

describe('audio helpers', () => {
  it('inspectWav accepts 16 kHz mono 16-bit and measures it; refuses anything else', () => {
    expect(inspectWav(silentWav(2))?.seconds).toBeCloseTo(2, 3);
    expect(inspectWav(Buffer.from('not audio at all, definitely not audio at all, no'))).toBeNull();
    const stereo = silentWav(1);
    stereo.writeUInt16LE(2, 22);
    expect(inspectWav(stereo)).toBeNull();
    const rate = silentWav(1);
    rate.writeUInt32LE(44_100, 24);
    expect(inspectWav(rate)).toBeNull();
  });

  it('the language hint comes from the speech profile: English alone is forced, others also allow English drug names', () => {
    expect(languageHint('en-IN')).toEqual(['en']);
    expect(languageHint('hi-IN')).toEqual(['hi', 'en']);
    expect(languageHint(null)).toEqual(['en']);
  });

  it('a WAV that already fits passes through; too long is refused', async () => {
    const w = silentWav(2);
    expect(await toWav16k(w, 10)).toBe(w);
    expect(await toWav16k(w, 1)).toBeNull();
  });

  const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
  it.runIf(hasFfmpeg)('converts another WAV rate to 16 kHz mono through ffmpeg; garbage is null', async () => {
    const w = silentWav(1);
    w.writeUInt32LE(8000, 24); // same bytes read as 8 kHz: 2 seconds
    w.writeUInt32LE(16_000, 28);
    const out = await toWav16k(w, 30);
    expect(out && inspectWav(out)?.seconds).toBeCloseTo(2, 1);
    expect(await toWav16k(Buffer.from('garbage'.repeat(50)), 30)).toBeNull();
  });
});
