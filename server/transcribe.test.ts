import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app';
import { db } from './db';
import { resetTranscribeLimits } from './http/transcribe';
import { SttError, sttHook, type SttProvider } from './stt';
import { buildWorld, resetDb, silentWav, type World } from './test/helpers';

const app = createApp({ devRoutes: false });
const ORIGIN = 'http://127.0.0.1:5173';
const post = (cookie: string | null, body: object = {}) => {
  const r = request(app).post('/api/transcribe').set('Origin', ORIGIN);
  return (cookie ? r.set('Cookie', cookie) : r).send(body);
};
const clip = (seconds = 1) => ({ audio: silentWav(seconds).toString('base64') });
const fake = (impl: SttProvider['transcribe']): SttProvider => ({ name: 'wispr', transcribe: impl });

describe('POST /api/transcribe', () => {
  let w: World;
  beforeEach(async () => {
    await resetDb();
    w = await buildWorld({ shared: true });
    sttHook.provider = undefined;
    resetTranscribeLimits();
  });

  it('with no provider configured (the default) it answers 503 stt_not_configured', async () => {
    const r = await post(w.cookies.ownerA, clip()).expect(503);
    expect(r.body).toEqual({ error: 'stt_not_configured' });
  });

  it('passes on the detected language as one of Rem\'s languages (te-IN -> te); an unsupported one is left out', async () => {
    sttHook.provider = fake(async ({ onLanguage }) => { onLanguage?.('te-IN'); return 'meeru'; });
    expect((await post(w.cookies.ownerA, clip()).expect(200)).body).toEqual({ text: 'meeru', language: 'te' });
    sttHook.provider = fake(async ({ onLanguage }) => { onLanguage?.('bn-IN'); return 'x'; });
    expect((await post(w.cookies.ownerA, clip()).expect(200)).body).toEqual({ text: 'x' });
  });
  it('needs a login (401) and refuses the front desk (403)', async () => {
    sttHook.provider = fake(async () => 'x');
    await post(null, clip()).expect(401);
    await post(w.cookies.deskA, clip()).expect(403);
  });

  it('returns { text }; the provider gets the clip and dictionary, no language (it detects it), and nothing about a patient', async () => {
    await db.user.update({ where: { id: w.a.user.id }, data: { languageProfile: 'hi-IN', personalDictionary: [{ heard: 'metformin', correct: 'Metformin' }] } });
    const seen: Parameters<SttProvider['transcribe']>[0][] = [];
    sttHook.provider = fake(async (i) => (seen.push(i), 'Metformin 500 mg after breakfast for 30 days'));
    const r = await post(w.cookies.ownerA, clip()).expect(200);
    expect(r.body).toEqual({ text: 'Metformin 500 mg after breakfast for 30 days' });
    expect(seen[0].languages).toBeUndefined();
    expect(seen[0].dictionary).toEqual(['Metformin']);
    expect(seen[0].wav.length).toBeGreaterThan(32_000);
  });

  it.each([
    ['unauthorized', 502], ['timeout', 504], ['too_large', 413], ['bad_audio', 422], ['unavailable', 502],
  ] as const)('a provider failure (%s) is a clear error, status %i', async (code, status) => {
    sttHook.provider = fake(async () => { throw new SttError(code); });
    const r = await post(w.cookies.ownerA, clip()).expect(status);
    expect(r.body).toEqual({ error: `stt_${code}` });
  });

  it('refuses a clip that is not a 16 kHz mono WAV (415), too long (413) or malformed (400)', async () => {
    sttHook.provider = fake(async () => 'x');
    await post(w.cookies.ownerA, { audio: Buffer.alloc(500, 1).toString('base64') }).expect(415);
    await post(w.cookies.ownerA, clip(61)).expect(413);
    await post(w.cookies.ownerA, {}).expect(400);
  });

  it('never logs the transcript, the audio or a key', async () => {
    const lines: string[] = [];
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')].map((s) => s.mockImplementation((m: unknown) => void lines.push(String(m))));
    sttHook.provider = fake(async () => 'SECRET-TRANSCRIPT chest pain');
    await post(w.cookies.ownerA, clip()).expect(200);
    sttHook.provider = fake(async () => { throw new SttError('timeout'); });
    await post(w.cookies.ownerA, clip()).expect(504);
    spies.forEach((s) => s.mockRestore());
    expect(lines.join('\n')).not.toContain('SECRET-TRANSCRIPT');
    expect(lines.join('\n')).not.toContain(silentWav(1).toString('base64').slice(0, 40));
  });

  it('is rate limited per doctor', async () => {
    sttHook.provider = fake(async () => 'x');
    for (let i = 0; i < 40; i++) await post(w.cookies.ownerA, clip(0.1)).expect(200);
    await post(w.cookies.ownerA, clip(0.1)).expect(429);
    await post(w.cookies.ownerB, clip(0.1)).expect(200);
  });

  it('/api/me tells the app which provider is on, never a key', async () => {
    const me = async () => (await request(app).get('/api/me').set('Origin', ORIGIN).set('Cookie', w.cookies.ownerA).expect(200)).body;
    expect((await me()).doctor.speech).toBe('browser');
    sttHook.provider = fake(async () => 'x');
    const body = await me();
    expect(body.doctor.speech).toBe('wispr');
    expect(JSON.stringify(body)).not.toMatch(/api_?key|secret|token/i);
  });
});
