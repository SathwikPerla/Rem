import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app';
import { decrypt } from './crypto';
import { db } from './db';
import { MAX_ATTEMPTS, TokenBucket, backoffMs, enqueue, runOutbox, type OutMessage } from './outbox';
import { addMember, flush, resetDb, seedClinic, seedPatient, sessionCookie } from './test/helpers';

// WhatsApp is faked: nothing here ever reaches a real endpoint.
const wa = vi.hoisted(() => ({ calls: [] as { fn: string; args: unknown[] }[], next: (() => ({ ok: true, id: 'wamid.FAKE' })) as () => unknown }));
vi.mock('./whatsapp', async (orig) => {
  const real = await orig<typeof import('./whatsapp')>();
  const fake = (fn: string) => async (...args: unknown[]) => {
    wa.calls.push({ fn, args });
    return wa.next();
  };
  return { ...real, sendText: fake('sendText'), sendButtons: fake('sendButtons'), sendList: fake('sendList'), sendTemplate: fake('sendTemplate'), sendOtpTemplate: fake('sendOtpTemplate'), sendAudio: fake('sendAudio'), sendDocument: fake('sendDocument') };
});

const ok = () => ({ ok: true, id: `wamid.${Math.random().toString(36).slice(2)}` });
const fail = (status: number, extra: object = {}) => ({ ok: false, error: `HTTP ${status}`, status, retryable: status === 429 || status >= 500, timeout: false, ...extra });
const timeout = () => ({ ok: false, error: 'The operation was aborted due to timeout', retryable: true, timeout: true });

let contactId: string;
let phone: string;
let rec: Awaited<ReturnType<typeof seedPatient>>;
const msg = (over: Partial<OutMessage> = {}) => enqueue({ to: { contactId }, clinicId: rec.clinicId, clinicPatientId: rec.id, language: 'te', class: 'info', text: 'hello', ...over });
const open = () => db.contact.update({ where: { id: contactId }, data: { lastInboundAt: new Date() } });
const last = () => db.message.findFirstOrThrow({ orderBy: { seq: 'desc' } });

beforeEach(async () => {
  await resetDb();
  wa.calls.length = 0;
  wa.next = ok;
  const c = await seedClinic('9000000001');
  phone = '9876543210';
  rec = await seedPatient({ clinicId: c.clinicId, doctorId: c.doctor.id, phone });
  contactId = rec.profile.contactId;
});

describe('the outbox: every message is a row before anything is sent', () => {
  it('writes an encrypted queued row, and nothing leaves until the sender runs', async () => {
    const m = (await msg({ text: 'secret body', template: { name: 'dose_reminder', params: ['Ramesh', '8:30', 'Metformin'] } }))!;
    expect(m.status).toBe('queued');
    expect(m.bodyEnc).not.toContain('secret');
    expect(m.paramsEnc).not.toContain('Metformin');
    expect(JSON.parse(decrypt(m.paramsEnc!))).toEqual(['Ramesh', '8:30', 'Metformin']);
    expect(wa.calls).toHaveLength(0);
    await open();
    await runOutbox({ spacingMs: 0 });
    expect(wa.calls).toHaveLength(1);
    expect((await last()).status).toBe('sent');
  });
  it('an idempotency key makes a retried request or a replayed event enqueue once', async () => {
    expect(await msg({ idempotencyKey: 'k1' })).not.toBeNull();
    expect(await msg({ idempotencyKey: 'k1' })).toBeNull();
    expect(await db.message.count()).toBe(1);
  });
  it('the API never sends: confirming a visit only queues, the worker sends', async () => {
    const owner = await addMember('9000000042', 'OWNER', undefined, 'Dr. Api');
    const cookie = await sessionCookie(owner.user.id, owner.clinicId);
    const rx = { id: 'a', type: 'medicine', name: 'Metformin', dose: 500, unit: 'mg', schedule: [{ time: '08:00', slot: 'morning', food: 'after', qty: 1 }], durationValue: 30, durationUnit: 'day', uncertain: [], nameState: 'ok', candidates: [], confidence: 1 };
    const r = await request(createApp()).post('/api/visits').set('Cookie', cookie).send({ patient: { name: 'Sita Devi', phone: '9111111111', language: 'hi' }, items: [rx], transcript: 'x', optIn: true });
    expect(r.status).toBe(201);
    expect(await db.message.count()).toBe(0); // held on the server for the 10-second undo window
    expect(wa.calls).toHaveLength(0);
    await flush(); // the worker releases the plan, queues the consent request and sends it
    expect(await db.message.count({ where: { class: 'consent' } })).toBe(1);
    expect(wa.calls.map((c) => c.fn)).toEqual(['sendTemplate']); // window closed: the approved consent template, in Hindi
    expect(wa.calls[0].args.slice(1, 3)).toEqual(['consent_request', 'hi']);
  });
});

describe('what is sent, and in which form', () => {
  it('inside the 24-hour window: a normal message, with reply buttons or as a list', async () => {
    await open();
    await msg({ text: 'plain' });
    await msg({ text: 'pick', buttons: [{ id: 'a', title: 'Yes' }, { id: 'b', title: 'No' }] });
    await msg({ text: 'menu', buttons: [{ id: 'm1', title: 'One' }], attachment: 'list' });
    await runOutbox({ spacingMs: 0 });
    await runOutbox({ spacingMs: 0 });
    await runOutbox({ spacingMs: 0 });
    expect(wa.calls.map((c) => c.fn)).toEqual(['sendText', 'sendButtons', 'sendList']);
  });
  it('outside the window: the approved template in the patient\'s own language, with the parameters and button payloads', async () => {
    await msg({ class: 'consent', text: 'full text', template: { name: 'consent_request', params: ['Sharma', 'Clinic', 'Ramesh', 'Sharma'] }, buttons: [{ id: 'consent:x:yes', title: 'Yes' }, { id: 'consent:x:no', title: 'No' }] });
    await runOutbox({ spacingMs: 0 });
    const [to, name, lang, params, payloads] = wa.calls[0].args as [string, string, string, string[], string[]];
    expect(to).toBe(`91${phone}`);
    expect([name, lang, params, payloads]).toEqual(['consent_request', 'te', ['Sharma', 'Clinic', 'Ramesh', 'Sharma'], ['consent:x:yes', 'consent:x:no']]);
    expect((await last()).kind).toBe('template');
  });
  it('a language that was never submitted to Meta is not sent outside the window, and never in another language', async () => {
    await msg({ class: 'consent', text: 'x', template: { name: 'consent_request', params: ['a', 'b', 'c', 'd'] } });
    await runOutbox({ spacingMs: 0, pilot: ['en', 'hi'] });
    expect(wa.calls).toHaveLength(0);
    const m = await last();
    expect(m).toMatchObject({ status: 'skipped', error: 'template_not_available_in_language' });
    expect(await db.flag.count({ where: { kind: 'delivery', clinicId: rec.clinicId } })).toBe(1);
  });
  it('a session-only message with the window closed is held, not sent as something else', async () => {
    await msg({ text: 'menu reply' });
    await runOutbox({ spacingMs: 0 });
    expect(wa.calls).toHaveLength(0);
    expect((await last()).error).toBe('window_closed_no_template');
  });
  it('a login code goes out through the authentication template', async () => {
    await enqueue({ to: { phone: '9000000099' }, language: 'en', class: 'otp', side: 'doctor', text: 'Rem login code', template: { name: 'otp', params: ['123456'] } });
    await runOutbox({ spacingMs: 0 });
    expect(wa.calls[0]).toMatchObject({ fn: 'sendOtpTemplate', args: ['919000000099', '123456'] });
  });
  it('an expired message is never sent late', async () => {
    await open();
    await msg({ expiresAt: new Date(Date.now() - 1000) });
    const r = await runOutbox({ spacingMs: 0 });
    expect(r.expired).toBe(1);
    expect(wa.calls).toHaveLength(0);
    expect((await last()).status).toBe('expired');
  });
});

describe('retries and failures', () => {
  beforeEach(open);
  it.each([429, 500, 503])('HTTP %i is retried with backoff', async (status) => {
    wa.next = () => fail(status);
    await msg();
    const t0 = new Date();
    await runOutbox({ spacingMs: 0, now: t0 });
    let m = await last();
    expect(m).toMatchObject({ status: 'queued', attempts: 1 });
    expect(m.notBefore.getTime()).toBe(t0.getTime() + backoffMs(1));
    wa.calls.length = 0;
    await runOutbox({ spacingMs: 0, now: new Date(t0.getTime() + 1000) }); // too early: not due
    expect(wa.calls).toHaveLength(0);
    wa.next = ok;
    await runOutbox({ spacingMs: 0, now: new Date(t0.getTime() + backoffMs(1) + 1) });
    m = await last();
    expect(m.status).toBe('sent');
  });
  it('backoff grows and is capped', () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([15_000, 30_000, 60_000, 120_000]);
    expect(backoffMs(20)).toBe(600_000);
  });
  it('gives up after the last attempt and tells the clinic once', async () => {
    wa.next = () => fail(500);
    await msg();
    let now = Date.now();
    for (let i = 0; i < MAX_ATTEMPTS + 1; i++) {
      await runOutbox({ spacingMs: 0, now: new Date(now) });
      now += 11 * 60_000;
    }
    const m = await last();
    expect(m).toMatchObject({ status: 'failed', attempts: MAX_ATTEMPTS });
    expect(await db.flag.count({ where: { kind: 'delivery' } })).toBe(1);
  });
  it('a permanent refusal (HTTP 400) is not retried', async () => {
    wa.next = () => fail(400);
    await msg();
    await runOutbox({ spacingMs: 0 });
    expect((await last()).status).toBe('failed');
    expect(wa.calls).toHaveLength(1);
  });
  it('a timeout on a plan or a consent request is never retried automatically', async () => {
    wa.next = timeout;
    await msg({ class: 'plan', text: 'the plan' });
    await runOutbox({ spacingMs: 0 });
    expect((await last())).toMatchObject({ status: 'failed', error: 'timeout_unknown_outcome' });
    await runOutbox({ spacingMs: 0, now: new Date(Date.now() + 3_600_000) });
    expect(wa.calls).toHaveLength(1);
    expect(await db.flag.count({ where: { kind: 'delivery' } })).toBe(1);
  });
  it('a timeout on a dose reminder is retried (a duplicate is less harmful than a missed one)', async () => {
    wa.next = timeout;
    await msg({ class: 'dose_first' });
    await runOutbox({ spacingMs: 0 });
    expect((await last()).status).toBe('queued');
  });
  it('a worker that died mid-send: a reminder goes back in the queue, a plan is marked failed for a person to check', async () => {
    const a = (await msg({ class: 'dose_first' }))!;
    const b = (await msg({ class: 'plan' }))!;
    const old = new Date(Date.now() - 10 * 60_000);
    await db.message.updateMany({ where: { id: { in: [a.id, b.id] } }, data: { status: 'sending', notBefore: old } });
    await runOutbox({ spacingMs: 0, limit: 0 });
    expect((await db.message.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('queued');
    expect((await db.message.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('failed');
  });
});

describe('pacing: 6 seconds per person, a rate per sender, and never for emergencies', () => {
  beforeEach(open);
  it('two messages to the same person are at least 6 seconds apart; other people are not held up', async () => {
    const other = await seedPatient({ clinicId: rec.clinicId, doctorId: (await db.user.findFirstOrThrow()).id, phone: '9222222222', name: 'Sita' });
    await db.contact.update({ where: { id: other.profile.contactId }, data: { lastInboundAt: new Date() } });
    await msg({ text: 'one' });
    await msg({ text: 'two' });
    await enqueue({ to: { contactId: other.profile.contactId }, language: 'te', class: 'info', text: 'other' });
    const t0 = new Date();
    await runOutbox({ now: t0, spacingMs: 6000 });
    expect(wa.calls).toHaveLength(2); // one to each person
    await runOutbox({ now: new Date(t0.getTime() + 5000), spacingMs: 6000 });
    expect(wa.calls).toHaveLength(2);
    await runOutbox({ now: new Date(t0.getTime() + 6100), spacingMs: 6000 });
    expect(wa.calls).toHaveLength(3);
  });
  it('emergency replies ignore the spacing and the rate limit', async () => {
    await msg({ class: 'safety', text: '108 line one' });
    await msg({ class: 'safety', text: '108 line two' });
    await msg({ class: 'safety', text: '108 line three' });
    await runOutbox({ spacingMs: 6000, bucket: new TokenBucket(1) });
    await runOutbox({ spacingMs: 6000, bucket: new TokenBucket(1) });
    expect(wa.calls).toHaveLength(3);
  });
  it('a safety reply goes before older messages that are waiting', async () => {
    await msg({ text: 'old reminder' });
    await msg({ class: 'safety', text: 'call 108' });
    await runOutbox({ spacingMs: 0, limit: 1 });
    expect(wa.calls[0].args[1]).toBe('call 108');
  });
  it('the per-sender rate limit holds the rest back (they stay queued)', async () => {
    const d = (await db.user.findFirstOrThrow()).id;
    for (let i = 0; i < 5; i++) {
      const p = await seedPatient({ clinicId: rec.clinicId, doctorId: d, phone: `93333333${i}0`, name: `P${i}` });
      await db.contact.update({ where: { id: p.profile.contactId }, data: { lastInboundAt: new Date() } });
      await enqueue({ to: { contactId: p.profile.contactId }, language: 'te', class: 'info', text: 'hi' });
    }
    await runOutbox({ spacingMs: 0, bucket: new TokenBucket(2) });
    expect(wa.calls).toHaveLength(2);
    expect(await db.message.count({ where: { status: 'queued' } })).toBe(3);
  });
  it('the token bucket refills with time', () => {
    let t = 0;
    const b = new TokenBucket(2, () => t);
    expect([b.take(), b.take(), b.take()]).toEqual([true, true, false]);
    t = 500;
    expect(b.take()).toBe(true);
    expect(b.take()).toBe(false);
  });
  it('two workers at once never send the same message twice (FOR UPDATE SKIP LOCKED)', async () => {
    const d = (await db.user.findFirstOrThrow()).id;
    for (let i = 0; i < 12; i++) {
      const p = await seedPatient({ clinicId: rec.clinicId, doctorId: d, phone: `94444444${String(i).padStart(2, '0')}`, name: `P${i}` });
      await db.contact.update({ where: { id: p.profile.contactId }, data: { lastInboundAt: new Date() } });
      await enqueue({ to: { contactId: p.profile.contactId }, language: 'te', class: 'info', text: `m${i}` });
    }
    await Promise.all([runOutbox({ spacingMs: 0, limit: 12 }), runOutbox({ spacingMs: 0, limit: 12 }), runOutbox({ spacingMs: 0, limit: 12 })]);
    const texts = wa.calls.map((c) => c.args[1]);
    expect(texts).toHaveLength(12);
    expect(new Set(texts).size).toBe(12);
  });
});

describe('who may be sent to', () => {
  beforeEach(open);
  it('after STOP only emergency replies and direct answers go out; reminders, plans and consent requests are held', async () => {
    await db.contact.update({ where: { id: contactId }, data: { optedOutAt: new Date() } });
    for (const cls of ['dose_first', 'plan', 'consent', 'info', 'partner_check'] as const) await msg({ class: cls, text: cls });
    await msg({ class: 'reply', text: 'reply' });
    await msg({ class: 'safety', text: 'safety' });
    for (let i = 0; i < 8; i++) await runOutbox({ spacingMs: 0 });
    expect(wa.calls.map((c) => c.args[1]).sort()).toEqual(['reply', 'safety']);
    expect(await db.message.count({ where: { status: 'skipped', error: 'opted_out' } })).toBe(5);
  });
  it('a number reported as wrong for a patient never receives that clinic\'s messages, except an emergency reply', async () => {
    await db.clinicPatient.update({ where: { id: rec.id }, data: { numberLockedAt: new Date() } });
    await msg({ class: 'consent', text: 'consent' });
    await msg({ class: 'safety', text: 'safety' });
    for (let i = 0; i < 3; i++) await runOutbox({ spacingMs: 0 });
    expect(wa.calls.map((c) => c.args[1])).toEqual(['safety']);
  });
  it('an erased person is never messaged', async () => {
    await db.contact.update({ where: { id: contactId }, data: { erasedAt: new Date() } });
    await msg({ class: 'safety', text: 'x' });
    await runOutbox({ spacingMs: 0 });
    expect(wa.calls).toHaveLength(0);
  });
});
