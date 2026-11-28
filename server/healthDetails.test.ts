import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { normalize, parseDictation } from '@rem/core';
import { createApp } from './app';
import { db } from './db';
import { eraseProfile } from './retention';
import { buildWorld, resetDb, WORLD, type World } from './test/helpers';

const app = createApp({ devRoutes: false });
const ORIGIN = 'http://127.0.0.1:5173';
const get = (cookie: string, p: string) => request(app).get(p).set('Origin', ORIGIN).set('Cookie', cookie);
const send = (cookie: string, over: object = {}) => {
  const text = 'Cetirizine 10 at night for 5 days';
  return request(app).post('/api/visits').set('Origin', ORIGIN).set('Cookie', cookie)
    .send({ patient: { name: WORLD.patientName, phone: WORLD.patientPhone, language: 'te' }, items: parseDictation(normalize(text)).items, transcript: text, ...over });
};

describe('patient health details', () => {
  let w: World;
  beforeEach(async () => {
    await resetDb();
    w = await buildWorld({ shared: false });
  });
  const stored = async () => (await db.clinicPatient.findUniqueOrThrow({ where: { id: w.cp.id } })).detailsEnc;
  const opened = async () => (await get(w.cookies.ownerA, `/api/patients/${w.cp.id}/rx-header`).expect(200)).body.details;

  it('are saved encrypted with the visit and shown to the doctor next time', async () => {
    await send(w.cookies.ownerA, { details: { age: 45, conditions: ['Diabetes'], allergies: ['Penicillin'] } }).expect(201);
    expect(await stored()).not.toContain('Penicillin');
    expect(await opened()).toEqual({ age: 45, conditions: ['Diabetes'], allergies: ['Penicillin'] });
  });

  it('add to what is saved when the screen did not load it, and replace it when it did', async () => {
    await send(w.cookies.ownerA, { details: { conditions: [], allergies: ['Penicillin'] } }).expect(201);
    await send(w.cookies.ownerA, { details: { weightKg: 70, conditions: ['Asthma'], allergies: [] } }).expect(201);
    expect(await opened()).toEqual({ weightKg: 70, conditions: ['Asthma'], allergies: ['Penicillin'] });
    await send(w.cookies.ownerA, { details: { conditions: [], allergies: [] }, detailsLoaded: true, replacesSeen: await seen() }).expect(201);
    expect(await opened()).toEqual({ conditions: [], allergies: [] });
  });

  it('are not shown to the front desk or another clinic', async () => {
    await send(w.cookies.ownerA, { details: { conditions: [], allergies: ['Penicillin'] } }).expect(201);
    await get(w.cookies.deskA, `/api/patients/${w.cp.id}/rx-header`).expect(403);
    await get(w.cookies.ownerB, `/api/patients/${w.cp.id}/rx-header`).expect(404);
    for (const path of [`/api/patients/${w.cp.id}`, '/api/patients']) {
      expect(JSON.stringify((await get(w.cookies.deskA, path)).body)).not.toMatch(/Penicillin|detailsEnc/);
    }
  });

  it('are removed when the patient is erased', async () => {
    await send(w.cookies.ownerA, { details: { conditions: [], allergies: ['Penicillin'] } }).expect(201);
    await eraseProfile(w.profile.id, { tombstone: true });
    expect((await db.clinicPatient.findUnique({ where: { id: w.cp.id } }))?.detailsEnc ?? null).toBeNull();
  });

  /** The same medicine again replaces the earlier plan: the doctor must have seen that line. */
  async function seen() {
    const items = parseDictation(normalize('Cetirizine 10 at night for 5 days')).items;
    const r = await request(app).post('/api/visits/preview').set('Origin', ORIGIN).set('Cookie', w.cookies.ownerA).send({ patient: { name: WORLD.patientName, phone: WORLD.patientPhone }, items }).expect(200);
    return (r.body.replaces as { key: string }[]).map((x) => x.key);
  }
});
