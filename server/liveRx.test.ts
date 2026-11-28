import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { db } from './db';
import { llmHook } from './http/parse';
import { llmParse, stripForLlm } from './llm';
import { buildWorld, resetDb, type World } from './test/helpers';

const app = createApp({ devRoutes: false });
const ORIGIN = 'http://127.0.0.1:5173';
const as = (cookie: string) => ({
  get: (p: string) => request(app).get(p).set('Origin', ORIGIN).set('Cookie', cookie),
  post: (p: string, b: object = {}) => request(app).post(p).set('Origin', ORIGIN).set('Cookie', cookie).send(b),
  put: (p: string, b: object = {}) => request(app).put(p).set('Origin', ORIGIN).set('Cookie', cookie).send(b),
});

const item = (o: object) => ({ type: 'medicine', heard: 'amlodipine', name: 'Amlodipine', dose: 5, unit: 'mg', times: [{ slot: 'night', time: '20:30', food: 'any', quantity: null }], durationValue: 30, durationUnit: 'day', freq: null, notes: null, ...o });
const out = (items: object[]) => ({ items, uncertain: [], commands: [] });

describe('POST /api/parse (F10: the LLM runs on the server only)', () => {
  let w: World;
  beforeEach(async () => {
    await resetDb();
    w = await buildWorld({ shared: true });
    llmHook.call = undefined;
    llmHook.timeoutMs = undefined;
  });

  it('with no key configured it answers "rules" and never calls a model', async () => {
    const r = await as(w.cookies.ownerA).post('/api/parse', { segment: 'amlodipine 5 at night for 30 days' }).expect(200);
    expect(r.body).toEqual({ source: 'rules' });
  });

  it('returns the validated parse and sends the model only the segment: no phone number, no patient header', async () => {
    const seen: string[] = [];
    llmHook.call = async (segment) => (seen.push(segment), out([item({})]));
    const r = await as(w.cookies.ownerA).post('/api/parse', { segment: 'new patient Ramesh Kumar 98765 43210. amlodipine 5 at night for 30 days', normalized: 'amlodipine 5 at night for 30 days' }).expect(200);
    expect(r.body.source).toBe('llm');
    expect(r.body.parsed.items[0].name).toBe('Amlodipine');
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toMatch(/98765|43210|Ramesh|new patient/i);
    expect(seen[0]).toContain('amlodipine 5 at night');
  });

  it('never invents a value: a dose and a duration the doctor did not say become unclear, not green', async () => {
    llmHook.call = async () => out([item({ dose: 500, durationValue: 90 })]);
    const r = await as(w.cookies.ownerA).post('/api/parse', { segment: 'amlodipine at night' }).expect(200);
    const fields = (r.body.parsed.uncertain as { field: string }[]).map((u) => u.field);
    expect(fields).toEqual(expect.arrayContaining(['dose', 'duration']));
  });

  it('drops an item the doctor never named', async () => {
    llmHook.call = async () => out([item({ heard: 'warfarin', name: 'Warfarin' })]);
    const r = await as(w.cookies.ownerA).post('/api/parse', { segment: 'amlodipine 5 at night 30 days' }).expect(200);
    expect(r.body.parsed?.items ?? []).toHaveLength(0);
  });

  it('a slow model falls back to the rules after the timeout', async () => {
    llmHook.timeoutMs = 50;
    llmHook.call = () => new Promise(() => undefined);
    const r = await as(w.cookies.ownerA).post('/api/parse', { segment: 'amlodipine 5 at night 30 days' }).expect(200);
    expect(r.body).toEqual({ source: 'rules' });
  });

  it('a provider error or malformed output falls back to the rules', async () => {
    llmHook.call = async () => { throw new Error('boom'); };
    expect((await as(w.cookies.ownerA).post('/api/parse', { segment: 'amlodipine 5' }).expect(200)).body).toEqual({ source: 'rules' });
    llmHook.call = async () => ({ nonsense: true });
    expect((await as(w.cookies.ownerA).post('/api/parse', { segment: 'amlodipine 5' }).expect(200)).body).toEqual({ source: 'rules' });
  });

  it('refuses a missing or oversized segment', async () => {
    await as(w.cookies.ownerA).post('/api/parse', {}).expect(400);
    await as(w.cookies.ownerA).post('/api/parse', { segment: 'x'.repeat(2001) }).expect(400);
  });
});

describe('stripForLlm', () => {
  it.each([
    ['call 9876543210 now', /9876543210/],
    ['+91 98765 43210 amlodipine', /98765/],
    ['new patient Sita Devi, metformin 500', /Sita|new patient/i],
  ])('removes patient details from %s', (text, banned) => {
    expect(stripForLlm(text)).not.toMatch(banned);
  });
  it('keeps doses and durations (short numbers are not phone numbers)', () => {
    expect(stripForLlm('amlodipine 5 mg for 30 days')).toBe('amlodipine 5 mg for 30 days');
  });
  it('a segment that is only a phone number is never sent', async () => {
    let called = false;
    expect(await llmParse('9876543210', '9876543210', [], async () => (called = true, out([])))).toBeNull();
    expect(called).toBe(false);
  });
});

describe('personal dictionary on the server', () => {
  let w: World;
  beforeEach(async () => {
    await resetDb();
    w = await buildWorld({ shared: true });
  });

  it('sharing for the medicine list is OFF by default and only the owner turns it on', async () => {
    expect((await as(w.cookies.ownerA).get('/api/dictionary').expect(200)).body).toEqual({ entries: [], share: false });
    await as(w.cookies.deskA).get('/api/dictionary').expect(403);
    const on = await as(w.cookies.ownerA).put('/api/dictionary', { share: true }).expect(200);
    expect(on.body.share).toBe(true);
    expect((await db.auditLog.findFirst({ where: { action: 'dictionary.share' } }))?.metadata).toEqual({ share: true });
  });

  it('keeps taught words per doctor, and refuses numbers and short common words', async () => {
    await as(w.cookies.ownerA).put('/api/dictionary', { entries: [{ heard: 'thyro norm', correct: 'Thyronorm' }] }).expect(200);
    expect((await as(w.cookies.ownerA).get('/api/dictionary')).body.entries).toEqual([{ heard: 'thyro norm', correct: 'Thyronorm' }]);
    expect((await as(w.cookies.ownerB).get('/api/dictionary')).body.entries).toEqual([]);
    await as(w.cookies.ownerA).put('/api/dictionary', { entries: [{ heard: '5', correct: '50' }] }).expect(400);
  });
});
