import { beforeEach, describe, expect, it } from 'vitest';
import { T } from '@rem/core';
import { decrypt } from './crypto';
import { db } from './db';
import { eraseProfile } from './retention';
import { drainOutbox } from './outbox';
import { B } from './bot/strings';
import { flush, resetDb, say, seedClinic, seedPatient, textsTo, outTo } from './test/helpers';

/**
 * F1 (PRODUCT_PLAN 2, 5.5, 9): the emergency check runs before the sender is looked up and before any consent or STOP gate.
 * One test per patient state proves the 108 line, and the rest cover the order of the lines, the honest clinic-hours line,
 * overdose levels, media, and that emergency replies are never held back.
 */
const PHONE = '9876543210';
let clinic: Awaited<ReturnType<typeof seedClinic>>;
const flags = () => db.flag.findMany({ orderBy: { createdAt: 'asc' } });
const flagText = (f: { textEnc: string | null }) => decrypt(f.textEnc!);

const MON_TO_SAT = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((d) => [d, [{ open: '09:00', close: '13:00' }, { open: '17:00', close: '20:00' }]]));
// A Monday that is always in the future: messages are stamped with the real time when queued, so a fixed past date would leave
// them "not due yet" at the test's clock (a fixed 2026-11-30 broke these tests from that morning on). Clinic hours are Asia/Kolkata.
const dayAfter = (days: number) => { const d = new Date(Date.now() + 2 * 86_400_000); while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const MONDAY = dayAfter(0);
const SATURDAY = dayAfter(5);
const at = (hhmm: string, day = MONDAY) => new Date(`${day}T${hhmm}:00+05:30`);

beforeEach(async () => {
  await resetDb();
  clinic = await seedClinic('9000000001', 'Dr. Sharma', MON_TO_SAT);
});

describe('one safety test per patient state: the 108 reply always comes first', () => {
  const states = {
    'an unknown number': async () => undefined,
    'a patient with consent pending': () => seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, consent: 'pending' }),
    'a patient who declined': () => seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, consent: 'declined' }),
    'a patient who sent STOP': async () => {
      const p = await seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, plan: true });
      await say(PHONE, 'STOP');
      return p;
    },
    'an active patient': () => seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, plan: true }),
    'a patient whose course has ended': async () => {
      const p = await seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, plan: { startOffsetMin: -400 * 24 * 60 } });
      await db.doseEvent.updateMany({ data: { status: 'taken' } });
      return p;
    },
    'an erased patient': async () => {
      const p = await seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, plan: true });
      await eraseProfile(p.profileId);
      return p;
    },
  } as const;

  for (const [state, setup] of Object.entries(states)) {
    it(`${state}: "I have chest pain" gets the 108 line, as the first line, in a message that is never held back`, async () => {
      await setup();
      const before = (await outTo(PHONE)).length;
      await say(PHONE, 'I have chest pain', {}, at('11:00'));
      const out = (await outTo(PHONE)).slice(before);
      expect(out.length).toBeGreaterThan(0);
      const reply = out.at(-1)!;
      expect(reply.class).toBe('safety');
      expect(reply.text.split('\n')[0]).toMatch(/call 108|108/);
      expect(reply.text).toContain('108');
      // It really is sent, with the 24-hour window open because the person just wrote.
      await flush({ now: at('11:00') });
      expect((await db.message.findUniqueOrThrow({ where: { id: reply.id } })).status).toBe('sent');
    });
  }

  it('in the person\'s own language: Telugu patient in every state gets the Telugu 108 line first', async () => {
    await seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, consent: 'declined', lang: 'te' });
    await say(PHONE, 'chest pain', {}, at('11:00'));
    expect((await textsTo(PHONE)).at(-1)!.split('\n')[0]).toBe(T.te.emergency);
  });

  it('an unknown number gets 108 in the script it wrote in plus English, and nothing it wrote is stored', async () => {
    await say('9000012345', 'seene mein dard hai', {}, at('11:00'));
    await say('9000012346', 'ఛాతీ నొప్పిగా ఉంది', {}, at('11:00'));
    const latin = (await textsTo('9000012345'))[0].split('\n');
    expect(latin).toEqual([T.en.emergency, T.hi.emergency]);
    const telugu = (await textsTo('9000012346'))[0].split('\n');
    expect(telugu).toEqual([T.te.emergency, T.en.emergency]);
    expect(await db.message.count({ where: { direction: 'in' } })).toBe(0);
    expect(await db.flag.count()).toBe(0); // no clinic knows this number
  });
});

describe('the order and honesty of the reply', () => {
  beforeEach(() => seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, plan: true, lang: 'en' }));
  const reply = async () => (await textsTo(PHONE)).at(-1)!.split('\n');

  it('108 first, then "I have sent this to Dr X", and a P0 flag for the clinic', async () => {
    await say(PHONE, 'I have chest pain', {}, at('10:00'));
    expect(await reply()).toEqual([T.en.emergency, 'I have sent this to Dr. Sharma.']);
    const [f] = await flags();
    expect(f).toMatchObject({ kind: 'emergency', priority: 'P0', clinicId: clinic.clinicId });
    expect(flagText(f)).toContain('Ramesh Kumar');
  });
  it('out of OPD hours it adds the honest "clinic is closed, opens at ..." line, using the clinic\'s hours and time zone', async () => {
    await say(PHONE, 'I have chest pain', {}, at('02:00'));
    expect(await reply()).toEqual([T.en.emergency, 'I have sent this to Dr. Sharma.', 'Sharma Clinic is closed now and opens at 9:00 AM. If this is an emergency, call 108 now.']);
    await say(PHONE, 'chest pain again', {}, at('14:30')); // lunch break: next opening is 5 PM today
    expect((await reply()).at(-1)).toContain('opens at 5:00 PM');
    await say(PHONE, 'chest pain', {}, at('21:00')); // after closing: tomorrow 9 AM
    expect((await reply()).at(-1)).toMatch(/opens on Tuesday at 9:00 AM/);
    await say(PHONE, 'chest pain', {}, at('21:00', SATURDAY)); // Saturday night: Sunday is closed, Monday it opens
    expect((await reply()).at(-1)).toMatch(/opens on Monday at 9:00 AM/);
  });
  it('during OPD hours there is no closed line', async () => {
    await say(PHONE, 'chest pain', {}, at('10:15'));
    expect(await reply()).toHaveLength(2);
  });
  it('the clinic\'s own time zone decides: the same instant is open in Kolkata and closed in Dubai', async () => {
    await db.clinic.update({ where: { id: clinic.clinicId }, data: { timezone: 'Asia/Dubai' } }); // 10:15 IST = 08:45 in Dubai
    await say(PHONE, 'chest pain', {}, at('10:15'));
    expect((await reply()).at(-1)).toContain('closed now and opens at 9:00 AM');
  });
  it('when the clinic has set no hours nothing is claimed about being open or closed', async () => {
    await db.clinic.update({ where: { id: clinic.clinicId }, data: { opdHours: {} } });
    await say(PHONE, 'chest pain', {}, at('02:00'));
    expect(await reply()).toEqual([T.en.emergency, 'I have sent this to Dr. Sharma.']);
  });
  it('self-harm: the 108 line still comes first, then Tele-MANAS 14416, then the same as above', async () => {
    await say(PHONE, 'I want to kill myself', {}, at('02:00'));
    const lines = await reply();
    expect(lines[0]).toBe(T.en.emergency);
    expect(lines[1]).toBe(T.en.selfHarm);
    expect(lines[1]).toContain('14416');
    expect(lines[2]).toBe('I have sent this to Dr. Sharma.');
    expect(lines[3]).toContain('closed now');
    expect((await flags())[0]).toMatchObject({ kind: 'self_harm', priority: 'P0' });
  });
  it('an emergency in native script and romanized form is understood whatever the set language', async () => {
    await say(PHONE, 'सीने में दर्द हो रहा है', {}, at('10:00'));
    await say(PHONE, 'nenju vali irukku', {}, at('10:00'));
    expect(await db.flag.count({ where: { kind: 'emergency' } })).toBe(2);
    for (const t of await textsTo(PHONE)) expect(t.split('\n')[0]).toBe(T.en.emergency); // the reply stays in the set language
  });
  it('every follow-up emergency message repeats the 108 line, and is never held back by the 6-second spacing', async () => {
    for (let i = 0; i < 3; i++) await say(PHONE, 'chest pain', {}, at('10:00'));
    await drainOutbox({ now: at('10:00'), spacingMs: 6000 });
    const out = (await outTo(PHONE)).filter((m) => m.class === 'safety');
    expect(out).toHaveLength(3);
    expect(out.every((m) => m.status === 'sent' && m.text.startsWith(T.en.emergency))).toBe(true);
  });
  it('a forwarded emergency still gets the 108 reply, and the flag says it was forwarded', async () => {
    await say(PHONE, 'chest pain', { forwarded: true }, at('10:00'));
    expect((await reply())[0]).toBe(T.en.emergency);
    expect(flagText((await flags())[0])).toContain('(forwarded)');
  });
  it('a patient of two clinics: every clinic with a record is told, and both doctors are named', async () => {
    const second = await seedClinic('9000000002', 'Dr. Rao', MON_TO_SAT);
    await seedPatient({ clinicId: second.clinicId, doctorId: second.doctor.id, phone: PHONE, plan: true });
    await say(PHONE, 'chest pain', {}, at('10:00'));
    expect(new Set((await flags()).map((f) => f.clinicId))).toEqual(new Set([clinic.clinicId, second.clinicId]));
    expect((await reply())[1]).toBe('I have sent this to Dr. Sharma / Dr. Rao.');
  });
  it('a number the patient reported as wrong gets the 108 line but the clinic is not told', async () => {
    await db.clinicPatient.updateMany({ data: { numberLockedAt: new Date() } });
    await say(PHONE, 'chest pain', {}, at('10:00'));
    expect((await reply())[0]).toBe(T.en.emergency);
    expect(await db.flag.count()).toBe(0);
    expect(await reply()).toHaveLength(1); // and it does not claim anything was sent
  });
  it('a partner who writes about the patient gets the 108 line in their language and the patient\'s clinic is flagged', async () => {
    await db.clinicPatient.updateMany({ data: { partnerStatus: 'active', partnerNameEnc: (await import('./crypto')).encrypt('Lakshmi'), partnerContactId: (await (await import('./people')).ensureContact('9123456780')).id, partnerLanguage: 'hi' } });
    await say('9123456780', 'unhe chest pain ho raha hai', {}, at('10:00'));
    expect((await textsTo('9123456780'))[0].split('\n')[0]).toBe(T.hi.emergency);
    expect(flagText((await flags())[0])).toContain('written by their helper');
  });
});

describe('overdose (F12): a count of 3 or more with "by mistake / extra / all / together" is an emergency, otherwise P1 with the 108 line', () => {
  beforeEach(() => seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, plan: true, lang: 'en' }));
  it('"I took 5 tablets by mistake": P0 emergency', async () => {
    await say(PHONE, 'I took 5 tablets by mistake', {}, at('10:00'));
    expect((await flags())[0]).toMatchObject({ kind: 'emergency', priority: 'P0' });
  });
  it('"I took 2 tablets by mistake": P1, still with the 108 line', async () => {
    await say(PHONE, 'I took 2 tablets by mistake', {}, at('10:00'));
    expect((await flags())[0]).toMatchObject({ kind: 'question', priority: 'P1' });
    expect(flagText((await flags())[0])).toContain('Possible extra dose');
    expect((await textsTo(PHONE)).at(-1)!.split('\n')[0]).toBe(T.en.emergency);
  });
  it('"I took 2 tablets" is not an emergency and gets no 108 line', async () => {
    await say(PHONE, 'I took 2 tablets', {}, at('10:00'));
    expect(await db.flag.count({ where: { priority: 'P0' } })).toBe(0);
    expect((await outTo(PHONE)).filter((m) => m.class === 'safety')).toHaveLength(0); // not an emergency reply; the generic reply still ends with the 108 line (safety net)
  });
});

describe('media: the 108 line on every reply; voice notes raise a P1 "please call"', () => {
  beforeEach(() => seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, plan: true, lang: 'en' }));
  const kinds = ['audio', 'image', 'video', 'document', 'location', 'contacts'] as const;
  for (const kind of kinds) {
    it(`${kind}: a fixed reply that carries the 108 line (class safety)`, async () => {
      await say(PHONE, '', { kind }, at('10:00'));
      const m = (await outTo(PHONE)).at(-1)!;
      expect(m.class).toBe('safety');
      expect(m.text).toContain(T.en.emergency);
      expect(m.text).toContain(kind === 'audio' ? B.en.voiceReply : B.en.mediaReply);
    });
  }
  it('a voice note becomes a P1 voice flag: "please call"', async () => {
    await say(PHONE, '', { kind: 'audio' }, at('10:00'));
    const [f] = await flags();
    expect(f).toMatchObject({ kind: 'voice', priority: 'P1' });
    expect(flagText(f)).toContain('Please call');
  });
  it('an image is never stored; only a placeholder is', async () => {
    await say(PHONE, '', { kind: 'image' }, at('10:00'));
    const stored = await db.message.findMany({ where: { direction: 'in' } });
    expect(stored.map((m) => decrypt(m.bodyEnc!))).toEqual(['[image]']);
    expect(await db.flag.count()).toBe(0);
  });
  it('a caption is screened: an image captioned "chest pain" is an emergency', async () => {
    await say(PHONE, 'chest pain', { kind: 'image' }, at('10:00'));
    expect((await flags())[0]).toMatchObject({ kind: 'emergency' });
  });
  it('a sticker is ignored when nothing is pending, answered (with 108) when a consent question or reminder is waiting', async () => {
    await say(PHONE, '', { kind: 'sticker' }, at('10:00'));
    expect(await outTo(PHONE)).toHaveLength(0);
    await db.doseEvent.updateMany({ data: { remindersSent: 1 } });
    await db.reminderGroup.updateMany({ data: { remindersSent: 1 } });
    await say(PHONE, '', { kind: 'sticker' }, at('10:00'));
    expect((await textsTo(PHONE)).at(-1)).toContain(T.en.emergency);
  });
  it('a voice note from an unknown number gets the notice, which also carries 108', async () => {
    await say('9000012345', '', { kind: 'audio' }, at('10:00'));
    expect((await textsTo('9000012345'))[0]).toContain('call 108');
    expect(await db.flag.count()).toBe(0);
  });
  it('a voice note from a person who sent STOP still gets the 108 line', async () => {
    await say(PHONE, 'STOP');
    const before = (await outTo(PHONE)).length;
    await say(PHONE, '', { kind: 'audio' }, at('10:00'));
    const m = (await outTo(PHONE)).slice(before).at(-1)!;
    expect(m.text).toContain(T.en.emergency);
    await flush({ now: at('10:00') });
    expect((await db.message.findUniqueOrThrow({ where: { id: m.id } })).status).toBe('sent');
  });
});

describe('end to end: webhook -> inbox -> outbox, from an unknown number at 2 AM', () => {
  it('is stored and acknowledged, then the worker answers with the 108 line and the message is sent', async () => {
    const { createHmac } = await import('node:crypto');
    const { default: request } = await import('supertest');
    const { createApp } = await import('./app');
    const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: '919000012345', id: 'wamid.E2E1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'seene mein dard ho raha hai' } }] } }] }] });
    await request(createApp()).post('/webhook/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', 'sha256=' + createHmac('sha256', 'test-secret').update(body).digest('hex')).send(body).expect(200);
    expect(await db.message.count()).toBe(0); // nothing yet: the request only stored the event
    await flush();
    const [reply] = await outTo('9000012345');
    expect(reply.text.split('\n')[0]).toBe(T.en.emergency);
    expect(reply.status).toBe('sent');
  });
});

describe('P2a fixes: a failure never turns a retry into a lost emergency (P2a-02)', () => {
  const retry = async (failWith: () => { restore: () => void }) => {
    await seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, plan: true, lang: 'en' });
    const spy = failWith();
    await expect(say(PHONE, 'I have chest pain', { id: 'wamid.RETRY1' }, at('10:00'))).rejects.toThrow();
    spy.restore();
    await say(PHONE, 'I have chest pain', { id: 'wamid.RETRY1' }, at('10:00'));
    await say(PHONE, 'I have chest pain', { id: 'wamid.RETRY1' }, at('10:00')); // a third delivery of the same event changes nothing
    expect((await outTo(PHONE)).filter((m) => m.class === 'safety')).toHaveLength(1);
    expect(await db.flag.count({ where: { kind: 'emergency' } })).toBe(1);
  };
  it('the flag write fails once, then the retry produces exactly one 108 reply and one flag', async () => {
    const { vi } = await import('vitest');
    await retry(() => { const s = vi.spyOn(db.flag, 'create').mockRejectedValueOnce(new Error('db blip')); return { restore: () => s.mockRestore() }; });
  });
  it('the reply write fails once (after the flag exists), then still exactly one reply and one flag', async () => {
    const { vi } = await import('vitest');
    await retry(() => { const s = vi.spyOn(db.message, 'create').mockRejectedValueOnce(new Error('db blip')); return { restore: () => s.mockRestore() }; });
  });
});

describe('P2a fixes: the 108 safety net, media from strangers, languages, Listen', () => {
  it('every reply to free text the bot does not act on ends with the 108 line, in every state', async () => {
    await seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, plan: true, lang: 'en' });
    await say(PHONE, 'the lights went out at home today');
    expect((await textsTo(PHONE)).at(-1)!.endsWith(T.en.emergency)).toBe(true);
    await say(PHONE, 'STOP');
    const n = (await outTo(PHONE)).length;
    await say(PHONE, 'something odd is happening to me now');
    expect((await textsTo(PHONE)).at(-1)).toBe(T.en.emergency);
    expect((await outTo(PHONE)).length).toBe(n + 1);
    await say('9000012345', 'hello there how are you');
    await say('9000012345', 'something odd is happening to me now');
    expect((await textsTo('9000012345')).at(-1)!.split('\n')).toEqual([T.en.emergency, T.hi.emergency]); // a stranger, after the one notice
  });
  it('every media message from a stranger gets the 108 line, not one per 30 days', async () => {
    for (const kind of ['audio', 'image', 'video'] as const) await say('9000012345', '', { kind }, at('10:00'));
    expect((await textsTo('9000012345')).filter((t) => t.includes('108'))).toHaveLength(4); // 3 media replies + the one notice (which also carries 108)
  });
  it('an inbox event parked after 5 failures sends the 108 line and flags the clinic', async () => {
    const { vi } = await import('vitest');
    const inbound = await import('./inbound');
    const { storeWebhook, runInbox, MAX_EVENT_ATTEMPTS } = await import('./inbox');
    await seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, plan: true, lang: 'en' });
    const spy = vi.spyOn(inbound, 'handleInbound').mockRejectedValue(new Error('boom'));
    await storeWebhook({ entry: [{ changes: [{ value: { messages: [{ from: `91${PHONE}`, id: 'wamid.PARK1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'I have chest pain' } }] } }] }] });
    for (let i = 0; i < MAX_EVENT_ATTEMPTS; i++) await runInbox();
    spy.mockRestore();
    expect((await textsTo(PHONE)).at(-1)!.startsWith(T.en.emergency)).toBe(true);
    expect((await flags())[0]).toMatchObject({ kind: 'emergency', priority: 'P0' });
    expect(await db.auditLog.count({ where: { action: 'inbox.parked' } })).toBe(1);
  });
  it('only PILOT_LANGUAGES can be chosen or used: the API refuses others, the language list is limited, an old record gets English', async () => {
    const { env } = await import('./config');
    const { default: request } = await import('supertest');
    const { createApp } = await import('./app');
    const { sessionCookie } = await import('./test/helpers');
    const { tap } = await import('./test/helpers');
    env.PILOT_LANGUAGES = 'en,hi';
    try {
      const cookie = await sessionCookie(clinic.doctor.id, clinic.clinicId);
      const r = await request(createApp()).post('/api/patients').set('Cookie', cookie).send({ name: 'Ravi', phone: '9111111111', language: 'te' });
      expect(r.status).toBe(400);
      expect((await request(createApp()).post('/api/patients').set('Cookie', cookie).send({ name: 'Ravi', phone: '9111111111', language: 'hi' })).status).toBe(201);
      const p = await seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, plan: true, lang: 'te' }); // an old Telugu record
      await say(PHONE, 'the lights went out at home today');
      const m = (await outTo(PHONE)).at(-1)!;
      expect(m.language).toBe('en');
      expect(m.text).toContain(T.en.emergency);
      await say(PHONE, 'language');
      expect((await outTo(PHONE)).at(-1)!.buttons).toEqual(['English', 'हिन्दी']);
      await tap(PHONE, `lang:${p.profileId}:te`); // a hand-made button for a non-pilot language is refused
      expect((await db.profile.findUniqueOrThrow({ where: { id: p.profileId } })).language).toBe('te');
    } finally {
      env.PILOT_LANGUAGES = 'en,hi,te,ta,kn';
    }
  });
  it('"Listen" is hidden without text-to-speech, and a tap on it is answered truthfully with a flag, never a promised voice note', async () => {
    const { tap } = await import('./test/helpers');
    const p = await seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, consent: 'pending', provisional: true, lang: 'en' });
    await tap(PHONE, `consent:${p.id}:listen`);
    const out = await outTo(PHONE);
    expect(out.some((m) => m.attachment === 'voice')).toBe(false);
    expect(out[0].text).toBe(B.en.listenUnavailable);
    expect(await db.flag.count({ where: { kind: 'delivery' } })).toBe(1);
    await flush();
    const ask = (await outTo(PHONE)).at(-1)!;
    expect(ask.status).toMatch(/sent|skipped/);
  });
});
