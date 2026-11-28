import { createHmac } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app';
import { db } from './db';
import { MAX_EVENT_ATTEMPTS, runInbox, storeWebhook } from './inbox';
import { jobs, guarded } from './worker';
import * as inbound from './inbound';
import { resetDb, seedClinic, seedPatient, textsTo } from './test/helpers';

const app = createApp();
const SECRET = 'test-secret';
const sign = (body: string) => `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;
const hook = (value: object) => JSON.stringify({ entry: [{ changes: [{ value }] }] });
const msg = (id: string, from = '919876543210', text = 'hello') => ({ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } });
const post = (body: string, sig = sign(body)) => request(app).post('/webhook/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(body);

beforeEach(async () => {
  await resetDb();
  const c = await seedClinic('9000000001');
  await seedPatient({ clinicId: c.clinicId, doctorId: c.doctor.id, phone: '9876543210', plan: true });
});

describe('webhook: verify, store, answer 200, process later', () => {
  it('stores every message and delivery receipt, answers 200, and processes nothing in the request', async () => {
    const body = hook({ messages: [msg('wamid.A'), msg('wamid.B', '919876543210', 'my head hurts')], statuses: [{ id: 'wamid.OUT1', status: 'delivered' }, { id: 'wamid.OUT1', status: 'deleted' }] });
    await post(body).expect(200);
    expect(await db.webhookEvent.count()).toBe(3); // 2 messages + the delivered receipt; "deleted" is not tracked
    expect(await db.message.count({ where: { direction: 'in' } })).toBe(0); // nothing handled yet
    expect(await db.webhookEvent.count({ where: { processedAt: null } })).toBe(3);
  });
  it('the payload is stored encrypted', async () => {
    await post(hook({ messages: [msg('wamid.C', '919876543210', 'secret symptom words')] })).expect(200);
    const e = await db.webhookEvent.findFirstOrThrow();
    expect(e.payloadEnc).not.toContain('secret');
    expect(e.payloadEnc).not.toContain('9876543210');
  });
  it('a redelivery of the same event is ignored', async () => {
    const body = hook({ messages: [msg('wamid.D')] });
    await post(body).expect(200);
    await post(body).expect(200);
    expect(await db.webhookEvent.count()).toBe(1);
  });
  it('a bad or missing signature stores nothing', async () => {
    const body = hook({ messages: [msg('wamid.E')] });
    await post(body, 'sha256=' + 'a'.repeat(64)).expect(401);
    await request(app).post('/webhook/whatsapp').set('Content-Type', 'application/json').send(body).expect(401);
    expect(await db.webhookEvent.count()).toBe(0);
  });
  it('if the event cannot be stored Meta gets a 500 and redelivers, so nothing is lost', async () => {
    const spy = vi.spyOn(db.webhookEvent, 'createMany').mockRejectedValueOnce(new Error('db down'));
    await post(hook({ messages: [msg('wamid.F')] })).expect(500);
    spy.mockRestore();
    await post(hook({ messages: [msg('wamid.F')] })).expect(200);
    expect(await db.webhookEvent.count()).toBe(1);
  });
  it('there is no per-IP limit: a burst of 650 calls is all accepted', async () => {
    const results = [] as number[];
    for (let batch = 0; batch < 13; batch++) {
      results.push(...(await Promise.all(Array.from({ length: 50 }, (_, i) => post(hook({ statuses: [{ id: `wamid.S${batch}-${i}`, status: 'sent' }] })).then((r) => r.status)))));
    }
    expect(results.every((s) => s === 200)).toBe(true);
    expect(await db.webhookEvent.count()).toBe(650);
  });
  it('an unreadable body is acknowledged (a retry could never help)', async () => {
    await post('not json').expect(200);
    expect(await db.webhookEvent.count()).toBe(0);
  });
});

describe('the inbox processor (worker)', () => {
  it('handles events oldest first and marks them processed; the reply is queued, not sent', async () => {
    await storeWebhook({ entry: [{ changes: [{ value: { messages: [msg('wamid.G', '919876543210', 'menu')] } }] }] });
    expect(await runInbox()).toBe(1);
    expect(await db.webhookEvent.count({ where: { processedAt: { not: null } } })).toBe(1);
    expect((await textsTo('9876543210')).length).toBeGreaterThan(0);
    expect(await runInbox()).toBe(0);
  });
  it('a delivery receipt moves the message status forward', async () => {
    const m = await db.message.create({ data: { clinicId: null, contactId: (await db.contact.findFirstOrThrow()).id, direction: 'out', side: 'patient', language: 'te', status: 'sent', waMessageId: 'wamid.OUT9', bodyEnc: 'x' } });
    await storeWebhook({ entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.OUT9', status: 'delivered' }] } }] }] });
    await runInbox();
    expect((await db.message.findUniqueOrThrow({ where: { id: m.id } })).status).toBe('delivered');
  });
  it('a failing event is retried, then parked after the last attempt with the error kept', async () => {
    const spy = vi.spyOn(inbound, 'handleInbound').mockRejectedValue(new Error('boom'));
    await storeWebhook({ entry: [{ changes: [{ value: { messages: [msg('wamid.H')] } }] }] });
    for (let i = 0; i < MAX_EVENT_ATTEMPTS; i++) await runInbox();
    const e = await db.webhookEvent.findFirstOrThrow();
    expect(e.attempts).toBe(MAX_EVENT_ATTEMPTS);
    expect(e.processedAt).not.toBeNull();
    expect(e.error).toBe('Error');
    expect(await runInbox()).toBe(0);
    spy.mockRestore();
  });
  it('two workers at once handle each event once (FOR UPDATE SKIP LOCKED)', async () => {
    const messages = Array.from({ length: 10 }, (_, i) => msg(`wamid.P${i}`, '919876543210', 'menu'));
    await storeWebhook({ entry: [{ changes: [{ value: { messages } }] }] });
    const [a, b] = await Promise.all([runInbox(5), runInbox(5)]);
    expect(a + b).toBe(10);
    expect(await db.message.count({ where: { direction: 'in' } })).toBe(10);
    expect(await db.webhookEvent.count({ where: { processedAt: null } })).toBe(0);
  });
});

describe('the worker process', () => {
  it('a job that is still running is not started again (overlap guard)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const fn = vi.fn(() => gate);
    const job = guarded('slow', fn);
    const first = job();
    await job();
    await job();
    expect(fn).toHaveBeenCalledTimes(1);
    release();
    await first;
    await job();
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it('a job that throws is logged and does not stop the next run', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fn = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(undefined);
    const job = guarded('flaky', fn);
    await job();
    await job();
    expect(fn).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });
  it('runs the outbox, the inbox, the reminders, the consent follow-ups, erasure and retention', () => {
    expect(Object.keys(jobs).sort()).toEqual(['consent', 'erasure', 'escalations', 'heartbeat', 'inbox', 'outbox', 'pauses', 'plans', 'reminders', 'retention', 'usage']);
  });
});
