import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTE_GROUPS, extractDetails, groundConsult, normalize, parseDictation } from '@rem/core';
import { createApp } from './app';
import { geminiCall, organiseConsult, stripIdentity } from './consult';
import { env } from './config';
import { CASES } from './consultCases/cases';
import { EXAMPLES, SYSTEM_PROMPT } from './consultPrompt';
import { db } from './db';
import { consultHook } from './http/summary';
import { eraseProfile, scrubTranscriptsBefore } from './retention';
import { buildWorld, resetDb, WORLD, type World } from './test/helpers';

const SAID = 'good morning i have had fever since three days and body pain. i already take metformin 500 twice daily. no history of asthma. my mother has diabetes. allergic to penicillin. do you have thyroid. bp is 140 over 90. take paracetamol 650 sos. come back after one week';
const empty = { complaints: [], currentMedicines: [], history: [], allergies: [], vitals: [], followUp: [], medicines: [] };
const n = (text: string, quote: string) => ({ text, quote });

describe('groundConsult (rule 1: only what was said)', () => {
  const run = (o: object) => groundConsult({ ...empty, ...o }, SAID).notes.map((x) => `${x.group}: ${x.text}`);

  it('keeps notes worded from the quote, numbers spoken as words included', () => {
    expect(run({ complaints: [n('fever since 3 days', 'fever since three days'), n('body pain', 'body pain')], allergies: [n('penicillin', 'allergic to penicillin')] }))
      .toEqual(['complaints: fever since 3 days', 'complaints: body pain', 'allergies: penicillin']);
  });
  it.each([
    ['an invented allergy', { allergies: [n('sulfa', 'allergic to penicillin')] }],
    ['a quote that was never said', { allergies: [n('sulfa', 'allergic to sulfa')] }],
    ['a diagnosis in new words', { history: [n('viral infection', 'fever since three days')] }],
    ['a changed number', { vitals: [n('bp 120 over 90', 'bp is 140 over 90')] }],
    ['a dropped "no"', { history: [n('asthma', 'no history of asthma')] }],
    ["a relative's illness given to the patient", { history: [n('diabetes', 'my mother has diabetes')] }],
    ['only joining words', { complaints: [n('the patient has', 'i have had fever')] }],
    ['a quote cut short to lose the "no"', { history: [n('asthma', 'history of asthma')] }],
    ['a quote cut short to lose the relative', { history: [n('diabetes', 'has diabetes')] }],
    ['a quote cut short to lose the question', { history: [n('thyroid', 'have thyroid')] }],
  ])('drops %s', (_name, o) => expect(run(o)).toEqual([]));
  it('keeps a "no" or a relative when the note keeps it, and shows the words around the quote', () => {
    expect(run({ history: [n('no history of asthma', 'history of asthma'), n('mother has diabetes', 'has diabetes')] })).toEqual([]);
    expect(run({ history: [n('no history of asthma', 'no history of asthma'), n('mother has diabetes', 'my mother has diabetes')] }))
      .toEqual(['history: no history of asthma', 'history: mother has diabetes']);
  });
  it('is not put off by a "no" in an earlier sentence', () => {
    const r = groundConsult({ ...empty, complaints: [n('cough', 'now i have cough')] }, 'no vomiting. now i have cough');
    expect(r.notes.map((x) => x.text)).toEqual(['cough']);
  });
  it('has no place for a diagnosis', () => {
    expect(run({ diagnosis: [n('fever', 'fever')] })).toEqual([]);
  });
  it("keeps the doctor's spoken advice in its own group", () => {
    const r = groundConsult({ ...empty, advice: [n('drink plenty of water', 'drink plenty of water'), n('rest', 'take rest for two days')] }, 'drink plenty of water and take rest for two days');
    expect(r.notes.map((x) => `${x.group}: ${x.text}`)).toEqual(['advice: drink plenty of water', 'advice: rest']);
  });
  it('passes on only medicine quotes that were said', () => {
    expect(groundConsult({ ...empty, medicines: [{ quote: 'take paracetamol 650 sos' }, { quote: 'take azithromycin 500' }] }, SAID).medicineQuotes).toEqual(['take paracetamol 650 sos']);
    expect(groundConsult({ ...empty, medicines: [{ quote: 'amoxicillin 500' }] }, 'allergic to amoxicillin 500').medicineQuotes).toEqual(['allergic to amoxicillin 500']);
  });
  it.each([null, 'text', 7, { complaints: 'x' }, { complaints: [null, 5] }])('survives a malformed answer: %j', (raw) => {
    expect(groundConsult(raw, SAID)).toEqual({ notes: [], medicineQuotes: [], photoMedicines: [] });
  });
});

describe('negation in other languages', () => {
  it.each([
    ['शुगर नहीं है', 'शुगर'],
    ['sugar ledu', 'sugar'],
    ['sugar illa', 'sugar'],
    ['నాకు షుగర్ లేదు', 'షుగర్'],
    ['சுகர் இல்லை', 'சுகர்'],
    ['ಶುಗರ್ ಇಲ್ಲ', 'ಶುಗರ್'],
    ['sugar ki bimari nahi hai', 'sugar ki bimari'],
  ])('a quote cut short from "%s" does not become a fact', (said, word) => {
    expect(groundConsult({ ...empty, history: [n(word, word)] }, said).notes).toEqual([]);
  });
});

describe('advice that says "do not" cannot lose it', () => {
  it.each([
    ['tel wala khana mat khao', 'tel wala khana'],
    ['तला हुआ खाना मत खाओ', 'तला हुआ खाना'],
    ['oily food vaddu', 'oily food'],
    ['నూనె వస్తువులు వద్దు', 'నూనె వస్తువులు'],
    ['oily food venda', 'oily food'],
    ['எண்ணெய் உணவு வேண்டாம்', 'எண்ணெய் உணவு'],
    ['oily food beda', 'oily food'],
    ['ಎಣ್ಣೆ ಆಹಾರ ಬೇಡ', 'ಎಣ್ಣೆ ಆಹಾರ'],
    ['avoid oily food', 'oily food'],
    ['stop smoking from today', 'smoking'],
    ['quit alcohol', 'alcohol'],
  ])('"%s" never becomes "%s": a kept line is the full words, "do not" included, and the cut wording is not even offered as its meaning', (said, text) => {
    const notes = groundConsult({ ...empty, advice: [n(text, text)] }, said).notes;
    for (const x of notes) {
      expect(x.text).not.toBe(text);
      expect(said).toContain(x.text);
      expect(x.meaning).toBeUndefined();
    }
  });
  it('keeps the advice when the note keeps the "do not"', () => {
    expect(groundConsult({ ...empty, advice: [n('tel wala khana mat khao', 'tel wala khana mat khao')] }, 'tel wala khana mat khao').notes.map((x) => x.text)).toEqual(['tel wala khana mat khao']);
    expect(groundConsult({ ...empty, advice: [n('avoid oily food', 'avoid oily food')] }, 'avoid oily food').notes.map((x) => x.text)).toEqual(['avoid oily food']);
  });
});

describe("a relative's illness in Hinglish", () => {
  it.each(['maa', 'bhai', 'behen', 'bahen', 'didi', 'nana', 'nani', 'dada', 'dadi', 'pati', 'patni'])('"meri %s ko sugar hai" is not the patient\'s', (kin) => {
    const said = `meri ${kin} ko sugar hai`;
    expect(groundConsult({ ...empty, history: [n('sugar', `${kin} ko sugar hai`)] }, said).notes).toEqual([]);
    expect(groundConsult({ ...empty, history: [n('sugar', 'sugar hai')] }, said).notes).toEqual([]);
    expect(extractDetails(`meri ${kin} ko diabetes hai`).conditions).toEqual([]);
  });
});

describe('the prompt and the validator agree', () => {
  const answerOf = (notes: { group: string; text: string; quote: string }[]) => ({ ...empty, ...Object.fromEntries(NOTE_GROUPS.map((g) => [g, notes.filter((x) => x.group === g)])) });
  it.each(EXAMPLES.map((x, i) => [i + 1, x] as const))('every note in prompt example %i survives', (_i, x) => {
    const answer = x.answer as Record<string, { text: string; quote: string }[]>;
    const wanted = NOTE_GROUPS.flatMap((g) => (answer[g] ?? []).map((a) => `${g}: ${a.text}`));
    expect(groundConsult(x.answer, x.transcript, { photo: !!x.photo, language: 'hi' }).notes.map((a) => `${a.group}: ${a.text}`)).toEqual(wanted);
    expect(SYSTEM_PROMPT).toContain(x.transcript);
  });
  it.each(CASES.map((c) => [c.name, c] as const))('keeps a good answer for: %s', (_name, c) => {
    const kept = groundConsult(answerOf(c.expect), c.transcript).notes.map((a) => `${a.group}: ${a.text}`);
    expect(kept.sort()).toEqual(c.expect.map((a) => `${a.group}: ${a.text}`).sort());
  });
});

describe('what leaves the server', () => {
  it('removes the name and phone numbers', () => {
    expect(stripIdentity('new patient Ravi Kumar 98765 01234 in hindi. ravi has fever', ['Ravi Kumar'])).not.toMatch(/ravi|kumar|98765|01234/i);
  });
  it('keeps words that only contain the name', () => expect(stripIdentity('ram has cramps', ['Ram'])).toBe('has cramps'));
});

describe('the Gemini request', () => {
  const before = { key: env.LLM_API_KEY, model: env.LLM_MODEL };
  afterEach(() => { vi.unstubAllGlobals(); Object.assign(env, { LLM_API_KEY: before.key, LLM_MODEL: before.model }); });

  it('asks not to be stored, sends the key in a header, and reads the model_output step', async () => {
    Object.assign(env, { LLM_API_KEY: 'k-test', LLM_MODEL: 'claude-sonnet-5-5' });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(empty) }] }] })));
    vi.stubGlobal('fetch', fetchMock);
    expect(await geminiCall('fever', new AbortController().signal)).toEqual(empty);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit & { headers: Record<string, string> }];
    expect(url).toMatch(/\/interactions$/);
    expect(url).not.toContain('k-test');
    expect(init.headers['x-goog-api-key']).toBe('k-test');
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ store: false, model: 'gemini-4-hydrogen' });
    expect(body.input).toEqual([{ type: 'text', text: expect.stringContaining('Transcript:\nfever') }]);
  });
  it('sends photos as images and a PDF as a document, with the patient language', async () => {
    Object.assign(env, { LLM_API_KEY: 'k-test', LLM_MODEL: 'gemini-2.5-flash' });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(empty) }] }] })));
    vi.stubGlobal('fetch', fetchMock);
    await geminiCall('', new AbortController().signal, { photos: [{ mime: 'image/jpeg', data: 'AAAA' }, { mime: 'application/pdf', data: 'BBBB' }], language: 'te' });
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.model).toBe('gemini-2.5-flash');
    expect(body.input[0].text).toContain('Patient language: Telugu');
    expect(body.input.slice(1)).toEqual([{ type: 'image', data: 'AAAA', mime_type: 'image/jpeg' }, { type: 'document', data: 'BBBB', mime_type: 'application/pdf' }]);
  });
  it('a provider error or a timeout is "failed", never a throw, and logs no content', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await organiseConsult('fever', [], async () => { throw new Error('gemini_http_500'); })).toEqual({ ok: false, reason: 'failed' });
    expect(await organiseConsult('secret words', [], () => new Promise(() => {}), 30)).toEqual({ ok: false, reason: 'failed' });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/secret|fever/);
    warn.mockRestore();
  });
});

describe('notes in the patient record', () => {
  const app = createApp({ devRoutes: false });
  const ORIGIN = 'http://127.0.0.1:5173';
  let w: World;
  beforeEach(async () => { await resetDb(); w = await buildWorld({ shared: false }); consultHook.call = undefined; });
  afterEach(() => { consultHook.call = undefined; });
  const post = (cookie: string, p: string, b: object) => request(app).post(p).set('Origin', ORIGIN).set('Cookie', cookie).send(b);
  const note = { group: 'allergies', text: 'penicillin', quote: 'allergic to penicillin' };
  const visit = () => {
    const text = 'Cetirizine 10 at night for 5 days';
    return post(w.cookies.ownerA, '/api/visits', { patient: { name: WORLD.patientName, phone: WORLD.patientPhone, language: 'te' }, items: parseDictation(normalize(text)).items, transcript: text, notes: [note] });
  };
  const health = async () => (await request(app).get(`/api/patients/${w.cp.id}/detail`).set('Origin', ORIGIN).set('Cookie', w.cookies.ownerA).expect(200)).body.health;

  it('saves a note from every group the panel can show', async () => {
    const text = 'Cetirizine 10 at night for 5 days';
    const notes = NOTE_GROUPS.map((group) => ({ group, text: 'x', quote: 'x' }));
    await post(w.cookies.ownerA, '/api/visits', { patient: { name: WORLD.patientName, phone: WORLD.patientPhone, language: 'te' }, items: parseDictation(normalize(text)).items, transcript: text, notes }).expect(201);
  });
  it('says plainly when Google rejects the key', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    consultHook.call = async () => { throw new Error('gemini_key_rejected'); };
    expect((await post(w.cookies.ownerA, '/api/summarize', { transcript: 'fever' }).expect(200)).body).toEqual({ ok: false, reason: 'key_rejected' });
    vi.restoreAllMocks();
  });
  it.each([['gemini_http_429', 'rate_limited'], ['gemini_http_503', 'busy'], ['gemini_http_500', 'failed']])('tells a used-up free limit and a busy model apart (%s -> %s)', async (err, reason) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    consultHook.call = async () => { throw new Error(err); };
    expect((await post(w.cookies.ownerA, '/api/summarize', { transcript: 'fever' }).expect(200)).body).toEqual({ ok: false, reason });
    vi.restoreAllMocks();
  });
  it('says when no key is set', async () => {
    expect((await post(w.cookies.ownerA, '/api/summarize', { transcript: 'fever' }).expect(200)).body).toEqual({ ok: false, reason: 'not_configured' });
  });
  it('sends the stripped text and returns only grounded notes; the front desk may not ask', async () => {
    const seen: string[] = [];
    consultHook.call = async (t) => (seen.push(t), { ...empty, allergies: [n('penicillin', 'allergic to penicillin'), n('sulfa', 'allergic to sulfa')] });
    const r = await post(w.cookies.ownerA, '/api/summarize', { transcript: 'Ramesh is allergic to penicillin. call 9876543210', names: [WORLD.patientName] }).expect(200);
    expect(r.body.notes).toEqual([{ ...note, quote: 'is allergic to penicillin', source: 'voice' }]);
    expect(seen[0]).not.toMatch(/ramesh|9876543210/i);
    await post(w.cookies.deskA, '/api/summarize', { transcript: 'fever' }).expect(403);
  });
  it('accepts a long transcript in an Indian script', async () => {
    consultHook.call = async () => empty;
    await post(w.cookies.ownerA, '/api/summarize', { transcript: 'బాగున్నారా '.repeat(5000).slice(0, 59000) }).expect(200);
  });
  it('saves accepted notes encrypted, shows them on the patient page, and drops them on undo, retention and erasure', async () => {
    const { visitId } = (await visit().expect(201)).body;
    const stored = async () => (await db.visit.findUniqueOrThrow({ where: { id: visitId } })).notesEnc;
    expect(await stored()).not.toContain('penicillin');
    expect((await health()).visits.map((v: { notes: unknown }) => v.notes)).toEqual([[note]]);
    await db.visit.update({ where: { id: visitId }, data: { status: 'cancelled' } });
    expect((await health()).visits).toEqual([]);
    await scrubTranscriptsBefore(new Date(Date.now() + 60_000));
    expect(await stored()).toBeNull();
    const second = (await db.visit.findUniqueOrThrow({ where: { id: visitId } })).id;
    await db.visit.update({ where: { id: second }, data: { notesEnc: 'x' } });
    await eraseProfile(w.profile.id, { tombstone: true });
    expect((await db.visit.findUnique({ where: { id: second } }))?.notesEnc ?? null).toBeNull();
  });
});
