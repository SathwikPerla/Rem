import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app';
import { env } from './config';
import { db } from './db';
import { notesToStore } from './healthDetails';
import { enqueue, runOutbox } from './outbox';
import { loadPatient } from './people';
import { releaseDuePlans } from './planning';
import { buildPrescriptionPdf } from './prescriptionPdf';
import { translateHook } from './share/extraShare';
import { WORDS, offeredLanguages } from './share/offered';
import { buildWorld, resetDb, WORLD, type World } from './test/helpers';

const app = createApp({ devRoutes: false });
const ORIGIN = 'http://127.0.0.1:5173';
const bn = WORDS.bn!;
const key = env.SARVAM_API_KEY;

describe('a language translated by Sarvam (hand-sent prescription only)', () => {
  let w: World;
  const asked: string[] = [];
  beforeEach(async () => {
    env.SARVAM_API_KEY = 'test-key'; // no test reaches the network: translateHook answers
    asked.length = 0;
    translateHook.call = async (text) => {
      asked.push(text);
      return `অনুবাদ ${(text.match(/\d+/g) ?? []).join(' ')}`.trim();
    };
    await resetDb();
    w = await buildWorld({ shared: true });
    await db.profile.update({ where: { id: w.profile.id }, data: { language: 'bn' } });
  });
  afterEach(() => {
    env.SARVAM_API_KEY = key;
    translateHook.call = undefined;
    vi.restoreAllMocks();
  });
  const share = () => request(app).get(`/api/visits/${w.visit.id}/share`).set('Origin', ORIGIN).set('Cookie', w.cookies.ownerA);
  const note = (group: string, text: string, patientText?: string) => ({ group, text, patientText, quote: text, source: 'voice' });
  const withNotes = (notes: ReturnType<typeof note>[]) => db.visit.update({ where: { id: w.visit.id }, data: { notesEnc: notesToStore(notes as Parameters<typeof notesToStore>[0]) } });

  it('is offered only when Sarvam is set up', () => {
    expect(offeredLanguages()).toContain('bn');
    env.SARVAM_API_KEY = undefined;
    expect(offeredLanguages()).not.toContain('bn');
  });

  it('can be chosen for the clinic and for a patient', async () => {
    const post = (language: string) => request(app).post('/api/patients').set('Origin', ORIGIN).set('Cookie', w.cookies.ownerA).send({ name: 'Anita Das', phone: '9876500011', language });
    expect((await post('bn').expect(201)).body.patient.language).toBe('bn');
    await post('xx').expect(400);
  });

  it('writes the prescription in that language, with names, counts and times untouched', async () => {
    const r = await share().expect(200);
    const text: string = r.body.text;
    expect(r.body.translated).toBe(true);
    expect(text).toContain(`*${bn.medicines}*`);
    expect(text).toContain(bn.greeting);
    expect(text).toContain(`${WORLD.patientName},`);
    expect(text).toContain('*1. Metformin 500 mg*');
    expect(text).toContain(bn.afterBreakfast);
    expect(text).toContain(bn.afterDinner);
    expect(text).toContain(`${bn.tablets}: 1`);
    expect(text).toContain(`${bn.months}: 3`);
    expect(text).toContain(`${bn.days}: 30`);
    expect(text).toMatch(/\d{1,2}:\d{2} (AM|PM)/);
    expect(text).not.toMatch(/Medicines|breakfast|dinner|Hello|reminder/i);
    expect(asked).toEqual([]); // fixed words only: nothing of this visit was sent to be translated
  });

  it("translates the doctor's advice, and uses a checked translation the doctor already saw", async () => {
    await withNotes([note('avoid', 'Avoid cold drinks.', 'ঠান্ডা পানীয় খাবেন না'), note('advice', 'Walk 20 minutes daily.')]);
    const text: string = (await share().expect(200)).body.text;
    expect(text).toContain('• ঠান্ডা পানীয় খাবেন না');
    expect(text).toContain('• অনুবাদ 20');
    expect(asked).toEqual(['Walk 20 minutes daily.']);
  });

  it.each([
    ['a number is lost', async () => 'অনুবাদ'],
    ['a number changes', async () => 'অনুবাদ 30'],
    ['it comes back in English', async (text: string) => text],
  ])('sends nothing when %s', async (_why, answer) => {
    await withNotes([note('advice', 'Drink 2 litres of water.')]);
    translateHook.call = answer;
    const r = await share().expect(502);
    expect(r.body).toEqual({ error: 'translation_unsafe', line: 'Drink 2 litres of water.' });
    expect(await db.auditLog.count({ where: { action: 'visit.share_link' } })).toBe(0);
  });

  it('sends nothing when the translator does not answer', async () => {
    await withNotes([note('advice', 'Rest well tonight.')]);
    translateHook.call = async () => {
      throw new Error('down');
    };
    expect((await share().expect(502)).body).toEqual({ error: 'translation_unavailable', line: 'Rest well tonight.' });
  });

  it('releases the plan without any automatic message, reminder or PDF', async () => {
    await db.visit.update({ where: { id: w.visit.id }, data: { status: 'pending_send', planSentAt: null, undoUntil: new Date(Date.now() - 1000) } });
    const before = await db.message.count();
    await releaseDuePlans(new Date(Date.now() + 120_000));
    expect(await db.message.count()).toBe(before);
    expect(await db.doseEvent.count()).toBe(0);
    expect((await db.visit.findUniqueOrThrow({ where: { id: w.visit.id } })).planSentAt).toBeNull();
    expect(await buildPrescriptionPdf(w.cp.id)).toBeNull();
  });

  it('holds anything else queued for the patient instead of sending it in English, but lets the emergency reply go', async () => {
    const p = (await loadPatient(w.cp.id))!;
    const queue = (cls: 'reply' | 'safety') => enqueue({ to: { contactId: p.profile.contactId }, clinicId: p.clinicId, clinicPatientId: p.id, language: 'en', class: cls, text: 'hello' });
    const held = (await queue('reply'))!;
    const urgent = (await queue('safety'))!;
    await runOutbox({ spacingMs: 0 });
    expect((await db.message.findUniqueOrThrow({ where: { id: held.id } })).error).toBe('language_sent_by_hand');
    expect((await db.message.findUniqueOrThrow({ where: { id: urgent.id } })).error).not.toBe('language_sent_by_hand');
  });
});
