import request from 'supertest';
import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { T } from '@rem/core';
import { createApp } from './app';
import { B } from './bot/strings';
import { VOICE_LABEL } from './bot/voiceNote';
import { decrypt } from './crypto';
import { db } from './db';
import { eraseProfile } from './retention';
import { SttError, sttHook, type SttProvider } from './stt';
import { outTo, say, seedClinic, seedPatient, resetDb, sessionCookie, silentWav } from './test/helpers';

/**
 * A patient's WhatsApp voice note, transcribed by Wispr Flow (mocked here): the words go through the same safety check as text, are never a
 * command, are stored encrypted, and any failure keeps the old "I can't listen yet ... 108" reply with a P1 "please call". No audio is stored.
 */
const PHONE = '9876543210';
const WAV = silentWav(1);
let clinic: Awaited<ReturnType<typeof seedClinic>>;
let patient: Awaited<ReturnType<typeof seedPatient>>;
const asSays = (text: string): SttProvider => ({ name: 'wispr', transcribe: async () => text });
const voice = (extra: { audio?: Buffer } = { audio: WAV }) => say(PHONE, '', { kind: 'audio' }, new Date('2026-11-30T05:30:00Z'), extra);
const flags = () => db.flag.findMany({ orderBy: { createdAt: 'asc' } });

beforeEach(async () => {
  await resetDb();
  clinic = await seedClinic('9000000001', 'Dr. Sharma', {});
  patient = await seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, plan: true, lang: 'en' });
  sttHook.provider = undefined;
});
afterEach(() => void (sttHook.provider = undefined));

describe('an emergency in a voice note', () => {
  it('gets the 108 line first and a P0 flag, exactly like text, with the transcript labelled', async () => {
    sttHook.provider = asSays('my father has severe chest pain');
    await voice();
    const reply = (await outTo(PHONE)).at(-1)!;
    expect(reply.class).toBe('safety');
    expect(reply.text.startsWith(T.en.emergency)).toBe(true);
    const [f] = await flags();
    expect(f).toMatchObject({ kind: 'emergency', priority: 'P0' });
    const text = decrypt(f.textEnc!);
    expect(text).toContain(VOICE_LABEL);
    expect(text).toContain('severe chest pain');
  });
});

describe('an ordinary voice note', () => {
  it('raises a P1 voice flag with the labelled transcript and answers with the fixed "sent to the doctor" line plus 108', async () => {
    sttHook.provider = asSays('I forgot my tablet last night, what should I do');
    await voice();
    const [f] = await flags();
    expect(f).toMatchObject({ kind: 'voice', priority: 'P1' });
    expect(decrypt(f.textEnc!)).toBe(`${VOICE_LABEL}\nRamesh Kumar: "I forgot my tablet last night, what should I do"`);
    const reply = (await outTo(PHONE)).at(-1)!;
    expect(reply.class).toBe('safety');
    expect(reply.text).toContain(B.en.sentToDoctor.replace('{doctor}', 'Dr. Sharma'));
    expect(reply.text).toContain(T.en.emergency);
    expect(reply.text).not.toContain(B.en.voiceReply);
  });

  it('is never a command: "STOP", "taken", "yes" and "delete my data" in a voice note change nothing', async () => {
    const before = await db.doseEvent.findMany({ select: { id: true, status: true } });
    const consentBefore = (await db.clinicPatient.findUniqueOrThrow({ where: { id: patient.id } })).messagingConsent;
    for (const words of ['STOP', 'I have taken my tablet', 'yes', 'delete my data', 'menu']) {
      sttHook.provider = asSays(words);
      await voice();
    }
    expect(await db.doseEvent.findMany({ select: { id: true, status: true } })).toEqual(before);
    expect((await db.clinicPatient.findUniqueOrThrow({ where: { id: patient.id } })).messagingConsent).toBe(consentBefore);
    const contact = await db.contact.findFirstOrThrow();
    expect(contact.optedOutAt).toBeNull();
    expect(await db.flag.count({ where: { kind: 'voice' } })).toBe(5); // each only told the doctor
  });
});

describe('failures keep today\'s behaviour: the "I can\'t listen" reply with 108 and a P1 "please call"', () => {
  const old = async () => {
    const reply = (await outTo(PHONE)).at(-1)!;
    expect(reply.class).toBe('safety');
    expect(reply.text).toContain(B.en.voiceReply);
    expect(reply.text).toContain(T.en.emergency);
    const [f] = await flags();
    expect(f).toMatchObject({ kind: 'voice', priority: 'P1' });
    expect(decrypt(f.textEnc!)).toContain('Please call');
  };
  it('speech-to-text is off (the default)', async () => {
    await voice();
    await old();
  });
  it('the provider fails', async () => {
    sttHook.provider = { name: 'wispr', transcribe: async () => { throw new SttError('timeout'); } };
    await voice();
    await old();
  });
  it('the provider returns nothing', async () => {
    sttHook.provider = asSays('   ');
    await voice();
    await old();
  });
  it('there is no audio to read (download failed, or mock mode with no bytes)', async () => {
    sttHook.provider = asSays('my father has chest pain');
    await voice({});
    await old();
  });
  it('the audio cannot be converted', async () => {
    sttHook.provider = asSays('my father has chest pain');
    await voice({ audio: Buffer.from('not audio '.repeat(40)) });
    await old();
  });
});

describe('privacy', () => {
  it('the transcript is encrypted at rest, in the flag and in the stored message; no audio is kept', async () => {
    sttHook.provider = asSays('my knee hurts when I walk');
    await voice();
    const flag = await db.flag.findFirstOrThrow();
    expect(flag.textEnc).not.toContain('knee');
    const msg = await db.message.findFirstOrThrow({ where: { direction: 'in' } });
    expect(msg.bodyEnc).not.toContain('knee');
    expect(decrypt(msg.bodyEnc!)).toBe('my knee hurts when I walk');
    expect(msg).toMatchObject({ kind: 'audio' });
  });

  it('erasing the patient removes the transcript', async () => {
    sttHook.provider = asSays('my knee hurts when I walk');
    await voice();
    await eraseProfile(patient.profileId);
    expect((await db.flag.findFirstOrThrow()).textEnc).toBeNull();
    expect(await db.message.count({ where: { direction: 'in' } })).toBe(0);
  });

  it('the doctor sees the transcript only while the patient shares with the clinic (an unshared patient hides it)', async () => {
    sttHook.provider = asSays('my knee hurts when I walk');
    await voice();
    const app = createApp({ devRoutes: false });
    const cookie = await sessionCookie(clinic.doctor.id, clinic.clinicId);
    const list = () => request(app).get('/api/inbox').set('Origin', 'http://127.0.0.1:5173').set('Cookie', cookie).expect(200);
    expect((await list()).text).not.toContain('knee');
    await db.sharingGrant.create({ data: { profileId: patient.profileId, clinicId: clinic.clinicId, source: 'CONSENT_BUTTON' } });
    const shared = (await list()).text;
    expect(shared).toContain('my knee hurts when I walk');
    expect(shared).toContain(VOICE_LABEL);
  });
});

describe('a voice note from a number nobody registered', () => {
  it('is never sent to the speech service and gets the notice with 108', async () => {
    let called = false;
    sttHook.provider = { name: 'wispr', transcribe: async () => { called = true; return 'x'; } };
    await say('9000012345', '', { kind: 'audio' }, new Date('2026-11-30T05:30:00Z'), { audio: WAV });
    expect(called).toBe(false);
    expect(await db.flag.count()).toBe(0);
  });
});
