import { normalize, parseDictation } from '@rem/core';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { db } from './db';
import { notesToStore } from './healthDetails';
import { buildWorld, resetDb, WORLD, type World } from './test/helpers';

const app = createApp({ devRoutes: false });
const ORIGIN = 'http://127.0.0.1:5173';
const get = (cookie: string, p: string) => request(app).get(p).set('Origin', ORIGIN).set('Cookie', cookie);

describe('GET /api/visits/:id/share (Send on WhatsApp, click to chat)', () => {
  let w: World;
  beforeEach(async () => {
    await resetDb();
    w = await buildWorld({ shared: true });
  });
  const share = (cookie = w.cookies.ownerA, id = w.visit.id) => get(cookie, `/api/visits/${id}/share`);

  it('gives the number and the confirmed plan in the patient language, without the reminder footer', async () => {
    const r = await share().expect(200);
    expect(r.body.phone).toBe(`91${WORLD.patientPhone}`);
    expect(r.body.text).toContain('నమస్కారం');
    expect(r.body.text).toContain('*1. ');
    expect(r.body.text).toContain('*మందులు*');
    expect(r.body.text).not.toMatch(/Medicines|Follow-up/);
    expect(r.body.text).not.toContain(' — ');
    expect(r.body.text).toContain('Metformin');
    expect(r.body.text).toContain('Amlodipine');
    expect(r.body.text).not.toContain('నేను గుర్తు చేస్తాను');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(await db.auditLog.count({ where: { action: 'visit.share_link', targetId: w.visit.id } })).toBe(1);
  });

  it('says the patient is marked deceased (not "no phone"), and a new confirmed plan clears a mistaken mark so it can be sent', async () => {
    await db.clinicPatient.update({ where: { id: w.cp.id }, data: { deceasedAt: new Date() } });
    expect((await share().expect(409)).body.error).toBe('deceased');
    const text = 'Cetirizine 10 at night for 5 days';
    const r = await request(app).post('/api/visits').set('Origin', ORIGIN).set('Cookie', w.cookies.ownerA)
      .send({ patient: { name: WORLD.patientName, phone: WORLD.patientPhone, language: 'te' }, items: parseDictation(normalize(text)).items, transcript: text }).expect(201);
    expect((await db.clinicPatient.findUniqueOrThrow({ where: { id: w.cp.id } })).deceasedAt).toBeNull();
    expect(await db.auditLog.count({ where: { action: 'patient.deceased_cleared', targetId: w.cp.id } })).toBe(1);
    const again = await share(w.cookies.ownerA, r.body.visitId).expect(200);
    expect(again.body.phone).toBe(`91${WORLD.patientPhone}`);
  });

  it("carries the doctor's accepted eat, avoid and advice lines word for word", async () => {
    const items = parseDictation(normalize(WORLD.rx)).items;
    expect(items.length).toBeGreaterThan(0);
    const notes = [
      { group: 'complaints', text: 'Fever since two days.', quote: 'fever since two days', source: 'voice' },
      { group: 'eat', text: 'Eat soft rice.', patientText: 'మెత్తని అన్నం తినండి', quote: 'eat soft rice', source: 'voice' },
      { group: 'avoid', text: 'Avoid cold drinks.', patientText: 'చల్లని పానీయాలు తాగకండి', quote: 'avoid cold drinks', source: 'voice' },
      { group: 'advice', text: 'Drink warm water.', patientText: 'గోరువెచ్చని నీరు తాగండి', quote: 'drink warm water', source: 'voice' },
    ];
    await db.visit.update({ where: { id: w.visit.id }, data: { notesEnc: notesToStore(notes as Parameters<typeof notesToStore>[0]) } });
    const { text } = (await share().expect(200)).body;
    for (const line of ['• మెత్తని అన్నం తినండి', '• చల్లని పానీయాలు తాగకండి', '• గోరువెచ్చని నీరు తాగండి']) expect(text).toContain(line);
    expect(text).not.toMatch(/Avoid|Eat|Issue/);
    // The issue has no translation: a Telugu patient is not sent English (rule 5).
    expect(text).not.toContain('Fever since two days');
  });

  it('is ready as soon as the doctor has confirmed, and refused after an undo', async () => {
    await db.visit.update({ where: { id: w.visit.id }, data: { status: 'pending_send', undoUntil: new Date(Date.now() + 60_000) } });
    await share().expect(200);
    await db.visit.update({ where: { id: w.visit.id }, data: { status: 'cancelled' } });
    expect((await share().expect(409)).body).toEqual({ error: 'not_current' });
  });

  it('needs a recorded opt-in, and never goes to a number that said no or stopped', async () => {
    const set = (data: object) => db.clinicPatient.update({ where: { id: w.cp.id }, data });
    await set({ messagingConsent: 'pending' });
    expect((await share().expect(409)).body).toEqual({ error: 'no_consent' });
    await set({ optInMethod: 'DOCTOR_TICK', optInAt: new Date() });
    await share().expect(200);
    for (const messagingConsent of ['declined', 'withdrawn']) {
      await set({ messagingConsent });
      expect((await share().expect(409)).body).toEqual({ error: 'patient_said_no' });
    }
    await set({ messagingConsent: 'given', numberLockedAt: new Date() });
    await share().expect(409);
    await set({ numberLockedAt: null });
    await db.contact.updateMany({ data: { optedOutAt: new Date() } });
    expect((await share().expect(409)).body).toEqual({ error: 'patient_said_no' });
  });

  it("records the doctor's tick after confirm, but never over a patient who said no", async () => {
    const set = (data: object) => db.clinicPatient.update({ where: { id: w.cp.id }, data });
    const tick = () => request(app).post(`/api/visits/${w.visit.id}/opt-in`).set('Origin', ORIGIN).set('Cookie', w.cookies.ownerA).send({});
    await set({ messagingConsent: 'pending', optInAt: null, optInMethod: null });
    await share().expect(409);
    await tick().expect(200);
    await share().expect(200);
    expect(await db.auditLog.count({ where: { action: 'optin.record', targetId: w.cp.id } })).toBe(1);
    await set({ messagingConsent: 'declined', optInAt: null });
    expect((await tick().expect(409)).body).toEqual({ error: 'patient_said_no' });
    expect((await db.clinicPatient.findUniqueOrThrow({ where: { id: w.cp.id } })).optInAt).toBeNull();
  });

  it('is only for the owner of this clinic', async () => {
    await share(w.cookies.ownerB).expect(404);
    await share(w.cookies.deskA).expect(403);
    await request(app).get(`/api/visits/${w.visit.id}/share`).set('Origin', ORIGIN).expect(401);
  });
});
