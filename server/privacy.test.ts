import { ESLint } from 'eslint';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalize, parseDictation } from '@rem/core';
import { createApp } from './app';
import { recordConsent } from './consent';
import { decrypt, encrypt } from './crypto';
import { db } from './db';
import { patientName } from './helpers';
import { log, redact, redactText } from './log';
import { applyDeliveryStatus } from './messaging';
import { can, type Ctx } from './policy';
import { loadPatient } from './people';
import { eraseProfile, purgeAuditLogBefore, purgeConsentRecordsBefore, scrubOutboundTextBefore, scrubTranscriptsBefore, withRetention } from './retention';
import { TenantError, repo, scopeArgsForTest } from './tenant';
import { WORLD, addMember, buildWorld, resetDb } from './test/helpers';

const app = createApp({ devRoutes: true });
beforeEach(resetDb);

// ───────────── F9: the database holds ciphertext ─────────────

describe('F9: nothing identifying is stored in clear', () => {
  const READBACK = 'READBACK-SENTINEL Metformin 500 mg for Ramesh';
  const TRANSCRIPT = 'TRANSCRIPT-SENTINEL ramesh kumar metformin';
  const REPLY = 'my chest hurts after lunch';

  async function fullFlow() {
    const out: string[] = [];
    const spies = (['log', 'warn', 'error', 'info'] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void out.push(a.map(String).join(' '))));
    await addMember('9000000001', 'OWNER', undefined, 'Dr. Alpha');
    const agent = request.agent(app);
    await agent.post('/api/auth/otp/request').send({ phone: '9000000001' }).expect(200);
    const code = out.join('\n').match(/login code .*: (\d{6})/)![1];
    await agent.post('/api/auth/otp/verify').send({ phone: '9000000001', code }).expect(200);
    const body = { patient: { name: 'Ramesh Kumar', phone: '9876543210', language: 'te', companion: { name: 'Lakshmi Devi', phone: '9123456780', language: 'hi' } }, items: parseDictation(normalize(WORLD.rx)).items, transcript: TRANSCRIPT, readback: READBACK };
    const v = await agent.post('/api/visits').send(body).expect(201);
    await agent.post('/api/dev/inbound').send({ from: '9876543210', text: 'ok', payload: `consent:${v.body.patientId}:yes` }).expect(200);
    await agent.post('/api/dev/inbound').send({ from: '9876543210', text: REPLY }).expect(200);
    await agent.post('/api/dev/inbound').send({ from: '9876543210', text: 'send my records' }).expect(200);
    await agent.get('/api/dashboard').expect(200);
    await agent.post('/api/dev/tick').send({ at: new Date(Date.now() + 86_400_000).toISOString() }).expect(200);
    spies.forEach((s) => s.mockRestore());
    return out.join('\n');
  }

  const SECRETS = ['Ramesh', 'Lakshmi', '9876543210', '9123456780', 'Metformin', 'Amlodipine', 'chest hurts', 'SENTINEL', 'నమస్కారం'];

  it('patient name, partner, plan items, read-back, transcript, replies and outbound text are ciphertext in every table', async () => {
    await fullFlow();
    const tables = (await db.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`).map((r) => r.tablename);
    for (const t of tables) {
      const rows = await db.$queryRawUnsafe<{ j: string }[]>(`SELECT to_jsonb(t)::text AS j FROM "${t}" t`);
      for (const r of rows) for (const s of SECRETS) expect(r.j, `${t} holds "${s}" in clear`).not.toContain(s);
    }
    // ...and the encrypted columns decrypt to the real thing
    const profile = await db.profile.findFirstOrThrow();
    expect(profile.nameEnc).toMatch(/^v1\./);
    expect(decrypt(profile.nameEnc!)).toBe('Ramesh Kumar');
    const visit = await db.visit.findFirstOrThrow();
    expect(visit.itemsEnc).toMatch(/^v1\./);
    expect(decrypt(visit.itemsEnc)).toContain('Metformin');
    expect(decrypt(visit.readbackTextEnc!)).toBe(READBACK);
    expect(decrypt(visit.transcriptEnc!)).toBe(TRANSCRIPT);
    const inbound = await db.message.findFirstOrThrow({ where: { direction: 'in', clinicId: { not: null } }, orderBy: { seq: 'desc' }, skip: 1 });
    expect(inbound.bodyEnc).toMatch(/^v1\./);
    const out = (await db.message.findMany({ where: { direction: 'out' } })).map((m) => decrypt(m.bodyEnc!));
    expect(out.some((t) => t.includes('Ramesh Kumar'))).toBe(true);
    expect((await db.clinicPatient.findFirstOrThrow()).partnerNameEnc).toMatch(/^v1\./);
  });

  it('phone numbers are looked up by keyed hash and stored encrypted', async () => {
    await fullFlow();
    const c = await db.contact.findFirstOrThrow({ orderBy: { createdAt: 'asc' } });
    expect(c.phoneHash).toMatch(/^[0-9a-f]{64}$/);
    expect(c.phoneEnc).toMatch(/^v1\./);
    expect(c.phoneHash).not.toContain('9876543210');
  });

  it('ciphertext is authenticated: a tampered value does not decrypt', () => {
    const c = encrypt('Ramesh');
    expect(decrypt(c)).toBe('Ramesh');
    expect(encrypt('Ramesh')).not.toBe(c); // fresh IV every time
    const [v, iv, tag] = c.split('.');
    expect(() => decrypt([v, iv, tag, Buffer.from('Rumesh').toString('base64url')].join('.'))).toThrow();
  });

  it('the logs of a whole login, visit, consent, reply and reminder run contain no phone number, name or message text', async () => {
    const logged = await fullFlow();
    for (const s of ['Ramesh', 'Lakshmi', '9876543210', '9123456780', 'chest hurts', 'Metformin']) expect(logged, `log leaked ${s}`).not.toContain(s);
  });
});

// ───────────── logger ─────────────

describe('PHI redaction in logs', () => {
  const capture = () => {
    const out: string[] = [];
    const spies = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void out.push(a.map(String).join(' '))));
    return { out, done: () => spies.forEach((s) => s.mockRestore()) };
  };
  afterEach(() => vi.restoreAllMocks());

  it('redacts phone numbers (any common form) wherever they appear in text', () => {
    for (const p of ['9876543210', '+91 98765 43210', '919876543210', '98765-43210']) expect(redactText(`call ${p} now`), p).not.toMatch(/\d{5}/);
    expect(redactText('order 1234567 shipped')).toBe('order 1234567 shipped'); // short numbers are not phones
  });
  it('redacts names, phones and message text by field name, and ciphertext and emails by shape', () => {
    const r = redact({ patientName: 'Ramesh', phone: '9876543210', text: 'chest pain', body: 'x', transcript: 't', id: 'abc', count: 3, nested: { partnerName: 'Lakshmi', ok: true }, blob: encrypt('secret'), mail: 'a@b.com' }) as Record<string, unknown>;
    expect(r).toMatchObject({ patientName: '[redacted]', phone: '[redacted]', text: '[redacted]', body: '[redacted]', transcript: '[redacted]', id: 'abc', count: 3, nested: { partnerName: '[redacted]', ok: true } });
    expect(r.blob).toBe('[encrypted]');
    expect(r.mail).toBe('[email]');
  });
  it('log.info/warn/error never print what they are given in a sensitive field, and an error shows only its class, code and where it was thrown', () => {
    const c = capture();
    log.info('visit_saved', { visitId: 'v1', name: 'Ramesh Kumar', phone: '9876543210', message: 'my chest hurts' });
    log.warn('odd', { detail: 'user 9876543210 wrote' });
    log.error('boom', new Error('could not send to 9876543210'), { requestId: 'r1' });
    c.done();
    const all = c.out.join('\n');
    for (const s of ['Ramesh', '9876543210', 'chest hurts']) expect(all).not.toContain(s);
    expect(all).toContain('visit_saved');
    expect(all).toContain('r1');
  });
  it('an unexpected server error is logged without the request data', async () => {
    const c = capture();
    const w = await buildWorld({ shared: true });
    const spy = vi.spyOn(db.user, 'update').mockRejectedValue(new Error('boom for Ramesh Kumar at 9876543210'));
    await request(app).patch('/api/me').set('Cookie', w.cookies.ownerA).send({ name: 'Ramesh Kumar' }).expect(500);
    spy.mockRestore();
    c.done();
    const all = c.out.join('\n');
    expect(all).toContain('request_failed');
    expect(all).not.toContain('9876543210');
    expect(all).not.toContain('Ramesh');
  });
});

// ───────────── policy and tenant layer ─────────────

describe('policy: can(ctx, action, resource)', () => {
  const clinic = { id: 'c1' } as Ctx['clinic'];
  const owner = { role: 'OWNER' as const, clinic };
  const desk = { role: 'FRONT_DESK' as const, clinic };
  it('owner: everything in own clinic; front desk: identity actions only', () => {
    for (const a of ['patient.create', 'patient.list', 'patient.read', 'today.manage', 'me.update'] as const) {
      expect(can(owner, a).allow).toBe(true);
      expect(can(desk, a).allow).toBe(true);
    }
    for (const a of ['visit.create', 'dashboard.read', 'flag.resolve', 'patient.history.read', 'patient.messages.read', 'patient.adherence.read', 'clinic.members.manage', 'dev.use'] as const) {
      expect(can(owner, a).allow).toBe(true);
      expect(can(desk, a)).toEqual({ allow: false, reason: 'role' });
    }
  });
  it('another clinic\'s record is denied whatever the role; T2 needs the patient\'s sharing', () => {
    expect(can(owner, 'patient.read', { clinicId: 'c2' })).toEqual({ allow: false, reason: 'other_clinic' });
    expect(can(owner, 'patient.history.read', { clinicId: 'c1', shared: false })).toEqual({ allow: false, reason: 'not_shared' });
    expect(can(owner, 'patient.history.read', { clinicId: 'c1', shared: true }).allow).toBe(true);
    expect(can(owner, 'patient.replies.read', { clinicId: 'c1' })).toEqual({ allow: false, reason: 'not_shared' });
    expect(can(desk, 'patient.history.read', { clinicId: 'c1', shared: true })).toEqual({ allow: false, reason: 'role' });
  });
});

describe('tenant-scoped data layer', () => {
  it('injects the clinic into every operation, and refuses a different one', () => {
    for (const op of ['findMany', 'findFirst', 'findUnique', 'count', 'updateMany', 'deleteMany', 'update', 'delete', 'aggregate', 'groupBy']) {
      expect((scopeArgsForTest('c1', op, { where: { id: 'x' } }) as { where: object }).where).toEqual({ id: 'x', clinicId: 'c1' });
      expect(() => scopeArgsForTest('c1', op, { where: { clinicId: 'c2' } })).toThrow(TenantError);
    }
    expect((scopeArgsForTest('c1', 'findMany', undefined) as { where: object }).where).toEqual({ clinicId: 'c1' });
    expect((scopeArgsForTest('c1', 'create', { data: { a: 1 } }) as { data: object }).data).toEqual({ a: 1, clinicId: 'c1' });
    expect(() => scopeArgsForTest('c1', 'create', { data: { clinicId: 'c2' } })).toThrow(TenantError);
    expect((scopeArgsForTest('c1', 'createMany', { data: [{ a: 1 }, { a: 2 }] }) as { data: object[] }).data).toEqual([{ a: 1, clinicId: 'c1' }, { a: 2, clinicId: 'c1' }]);
    const up = scopeArgsForTest('c1', 'upsert', { where: { id: 'x' }, create: { a: 1 }, update: { a: 2 } }) as { where: object; create: object };
    expect(up).toMatchObject({ where: { id: 'x', clinicId: 'c1' }, create: { a: 1, clinicId: 'c1' } });
    expect(() => scopeArgsForTest('c1', 'update', { where: { id: 'x' }, data: { clinicId: 'c2' } })).toThrow('clinicId cannot be changed');
    expect(() => scopeArgsForTest('c1', 'executeRaw', {})).toThrow(TenantError);
  });

  it('a query written without any clinic filter still sees only its own clinic, and cannot touch another clinic\'s rows', async () => {
    const w = await buildWorld({ shared: true });
    const ctxA = { clinic: { id: w.a.clinicId } } as Ctx;
    const ctxB = { clinic: { id: w.b.clinicId } } as Ctx;
    expect(await repo(ctxA).clinicPatient.findMany()).toHaveLength(1);
    expect(await repo(ctxB).clinicPatient.findMany()).toHaveLength(0);
    expect(await repo(ctxB).clinicPatient.findUnique({ where: { id: w.cp.id } })).toBeNull();
    expect(await repo(ctxB).message.count()).toBe(0);
    expect(await repo(ctxA).message.count()).toBeGreaterThan(0);
    expect((await repo(ctxB).flag.updateMany({ where: { id: w.flag.id }, data: { resolvedAt: new Date() } })).count).toBe(0);
    expect((await repo(ctxB).visit.deleteMany({})).count).toBe(0);
    await expect(repo(ctxB).clinicPatient.create({ data: { clinicId: w.a.clinicId, profileId: w.profile.id } })).rejects.toThrow(TenantError);
    const made = await repo(ctxB).clinicPatient.create({ data: { clinicId: w.b.clinicId, profileId: w.profile.id } });
    expect(made.clinicId).toBe(w.b.clinicId);
    expect(await db.visit.count()).toBe(1);
  });

  it('exposes tenant models only: no profile, contact, user or raw query', () => {
    const r = repo({ clinic: { id: 'c1' } } as Ctx) as Record<string, unknown>;
    for (const k of ['profile', 'contact', 'user', 'auditLog', '$queryRaw', '$transaction', '$executeRaw']) expect(r[k], k).toBeUndefined();
  });
});

describe('ESLint: route files cannot import the raw db', () => {
  const lint = async (code: string, filePath: string) => (await new ESLint().lintText(code, { filePath }))[0].messages;
  it('flags `import { db }` in a route file, but allows it in a service and allows type-only imports of the client', async () => {
    const bad = await lint("import { db } from '../db';\nexport const x = db;\n", 'server/http/probe.ts');
    expect(bad.some((m) => m.ruleId === 'no-restricted-imports')).toBe(true);
    const client = await lint("import { PrismaClient } from '../generated/client';\nexport const x = PrismaClient;\n", 'server/http/probe.ts');
    expect(client.some((m) => m.ruleId === 'no-restricted-imports')).toBe(true);
    const typeOnly = await lint("import type { User } from '../generated/client';\nexport type X = User;\n", 'server/http/probe.ts');
    expect(typeOnly.some((m) => m.ruleId === 'no-restricted-imports')).toBe(false);
    const service = await lint("import { db } from './db';\nexport const x = db;\n", 'server/service.ts');
    expect(service.some((m) => m.ruleId === 'no-restricted-imports')).toBe(false);
  });
  it('flags console use in server code (use log)', async () => {
    expect((await lint("console.log('x');\n", 'server/service.ts')).some((m) => m.ruleId === 'no-console')).toBe(true);
    expect((await lint("console.log('x');\n", 'server/log.ts')).some((m) => m.ruleId === 'no-console')).toBe(false);
  });
});

// ───────────── P1a review fixes ─────────────

describe('P1a-02: a message can go to a doctor or a bare phone, not only to a Contact', () => {
  const base = { direction: 'out' as const, side: 'doctor' as const, language: 'en' as const, bodyEnc: encrypt('doctor_alert') };
  it('accepts exactly one recipient and rejects none or two', async () => {
    const a = await addMember('9000000001', 'OWNER');
    const contact = await db.contact.create({ data: { phoneHash: 'h1', phoneEnc: encrypt('9876543210') } });
    await expect(db.message.create({ data: { ...base, userId: a.user.id, clinicId: a.clinicId, class: 'alert' } })).resolves.toBeTruthy();
    await expect(db.message.create({ data: { ...base, recipientPhoneEnc: encrypt('9000000099'), clinicId: a.clinicId, class: 'alert' } })).resolves.toBeTruthy(); // away delegate
    await expect(db.message.create({ data: { ...base, contactId: contact.id, side: 'patient' } })).resolves.toBeTruthy();
    await expect(db.message.create({ data: { ...base } })).rejects.toThrow(/exactly_one_recipient/);
    await expect(db.message.create({ data: { ...base, userId: a.user.id, contactId: contact.id } })).rejects.toThrow(/exactly_one_recipient/);
  });
});

describe('P1a-03: retention and erasure work despite the append-only triggers', () => {
  it('UPDATE is always blocked; DELETE is blocked except inside withRetention, which audits itself', async () => {
    const w = await buildWorld({ shared: true });
    await recordConsent({ profileId: w.profile.id, clinicId: w.a.clinicId, purpose: 'MESSAGING', action: 'GIVEN', language: 'te', channel: 'WHATSAPP_BUTTON' });
    await expect(db.consentRecord.deleteMany()).rejects.toThrow(/append-only/);
    await expect(db.consentRecord.updateMany({ data: { action: 'WITHDRAWN' } })).rejects.toThrow(/append-only/);
    await expect(withRetention('test', (tx) => tx.consentRecord.updateMany({ data: { action: 'WITHDRAWN' } }))).rejects.toThrow(/append-only/); // still no UPDATE
    const n = await purgeConsentRecordsBefore(new Date(Date.now() + 1000));
    expect(n).toBe(1);
    expect(await db.consentRecord.count()).toBe(0);
    expect(await db.auditLog.count({ where: { action: 'retention.run' } })).toBe(1);
    // the flag is transaction-local: afterwards deletes are blocked again
    await expect(db.consentRecord.deleteMany()).resolves.toBeTruthy(); // nothing left to delete is fine
    await recordConsent({ profileId: w.profile.id, clinicId: w.a.clinicId, purpose: 'MESSAGING', action: 'GIVEN', language: 'te', channel: 'WHATSAPP_BUTTON' });
    await expect(db.consentRecord.deleteMany()).rejects.toThrow(/append-only/);
  });

  it('purges old audit rows and keeps the purge itself on record', async () => {
    await db.auditLog.create({ data: { actorType: 'SYSTEM', action: 'old.thing' } });
    expect(await purgeAuditLogBefore(new Date(Date.now() + 1000))).toBe(1);
    expect((await db.auditLog.findMany()).map((r) => r.action)).toEqual(['retention.run']);
  });

  it('a clinic can be deleted once its audit and consent rows have been purged by the job', async () => {
    const w = await buildWorld({ shared: true });
    await recordConsent({ profileId: w.profile.id, clinicId: w.a.clinicId, purpose: 'MESSAGING', action: 'GIVEN', language: 'te', channel: 'WHATSAPP_BUTTON' });
    await db.auditLog.create({ data: { actorType: 'SYSTEM', clinicId: w.a.clinicId, action: 'x' } });
    await expect(db.clinic.delete({ where: { id: w.a.clinicId } })).rejects.toThrow();
    await withRetention('clinic_offboarding', async (tx) => {
      await tx.auditLog.deleteMany({ where: { clinicId: w.a.clinicId } });
      await tx.consentRecord.deleteMany({ where: { clinicId: w.a.clinicId } });
    });
    await db.message.updateMany({ where: { clinicId: w.a.clinicId }, data: { clinicId: null } });
    await expect(db.clinic.delete({ where: { id: w.a.clinicId } })).resolves.toBeTruthy();
  });

  it('transcripts (90 days) and outbound text (90 days) are blanked with NULL, not sentinel values', async () => {
    const w = await buildWorld({ shared: true });
    const cutoff = new Date(Date.now() + 1000);
    expect(await scrubTranscriptsBefore(cutoff)).toBe(1);
    expect((await db.visit.findFirstOrThrow()).transcriptEnc).toBeNull();
    expect((await db.visit.findFirstOrThrow()).itemsEnc).toMatch(/^v1\./); // the plan stays
    expect(await scrubOutboundTextBefore(cutoff)).toBe(1);
    expect(await db.message.count({ where: { bodyEnc: null } })).toBe(1);
    expect(await db.message.count({ where: { direction: 'in', bodyEnc: { not: null } } })).toBe(1); // only outbound text goes at 90 days
    const res = await request(app).get(`/api/patients/${w.cp.id}/messages`).set('Cookie', w.cookies.ownerA).expect(200); // the API copes with blanked text
    expect(res.status).toBe(200);
  });

  it('erasing a person blanks their name, partner name, messages, flags and transcripts, and the app copes', async () => {
    const w = await buildWorld({ shared: true });
    await eraseProfile(w.profile.id);
    const p = await db.profile.findFirstOrThrow();
    expect(p.nameEnc).toBeNull();
    expect(p.erasedAt).not.toBeNull();
    expect(patientName((await loadPatient(w.cp.id))!)).toBe('');
    expect(await db.message.count({ where: { bodyEnc: { not: null } } })).toBe(0);
    expect(await db.flag.count({ where: { textEnc: { not: null } } })).toBe(0);
    expect((await db.visit.findFirstOrThrow()).transcriptEnc).toBeNull();
    expect((await db.visit.findFirstOrThrow()).itemsEnc).toMatch(/^v1\./); // the clinic's own prescription record stays
    expect((await db.auditLog.findMany()).map((r) => r.action)).toContain('erasure.execute');
    await request(app).get('/api/dashboard').set('Cookie', w.cookies.ownerA).expect(200);
    await request(app).get('/api/patients').set('Cookie', w.cookies.deskA).expect(200);
  });
});

describe('P1a-05: consent is one transaction, and a changed wording is a new version', () => {
  it('a failed consent write leaves nothing behind (no orphan text row, cache unchanged)', async () => {
    const w = await buildWorld({ shared: false });
    await expect(recordConsent({ profileId: 'no-such-profile', clinicId: w.a.clinicId, purpose: 'MESSAGING', action: 'GIVEN', language: 'te', channel: 'WHATSAPP_BUTTON' })).rejects.toThrow();
    expect(await db.consentText.count()).toBe(0);
    expect(await db.consentRecord.count()).toBe(0);
    expect((await db.clinicPatient.findFirstOrThrow()).messagingConsent).toBe('given'); // as the world was built
  });
  it('record and cache move together', async () => {
    const w = await buildWorld({ shared: false });
    await recordConsent({ profileId: w.profile.id, clinicId: w.a.clinicId, purpose: 'MESSAGING', action: 'WITHDRAWN', language: 'te', channel: 'WHATSAPP_TEXT' });
    expect((await db.clinicPatient.findFirstOrThrow()).messagingConsent).toBe('withdrawn');
    expect(await db.consentRecord.count()).toBe(1);
  });
  it('when the wording in code differs from the stored version, the record points at a new version', async () => {
    const w = await buildWorld({ shared: false });
    await db.consentText.create({ data: { key: 'messaging_consent', version: 1, language: 'te', body: 'an older wording' } });
    const r = await recordConsent({ profileId: w.profile.id, clinicId: w.a.clinicId, purpose: 'MESSAGING', action: 'GIVEN', language: 'te', channel: 'WHATSAPP_BUTTON' });
    const text = await db.consentText.findUniqueOrThrow({ where: { id: r.consentTextId } });
    expect(text.version).toBe(2);
    expect((await db.consentText.findFirstOrThrow({ where: { version: 1 } })).body).toBe('an older wording');
    const r2 = await recordConsent({ profileId: w.profile.id, clinicId: w.a.clinicId, purpose: 'MESSAGING', action: 'GIVEN', language: 'te', channel: 'WHATSAPP_BUTTON' });
    expect(r2.consentTextId).toBe(r.consentTextId); // unchanged wording reuses the version
  });
});

describe('P1a-04: a clinic cannot change a person-level field or attach itself to an existing profile', () => {
  it('a visit from clinic B never changes the language of the profile clinic A uses, and never links to it', async () => {
    const w = await buildWorld({ shared: true });
    const agentB = request.agent(app).set('Cookie', w.cookies.ownerB);
    const same = { patient: { name: WORLD.patientName, phone: WORLD.patientPhone, language: 'hi' }, items: parseDictation(normalize(WORLD.rx)).items, transcript: '' };
    await agentB.post('/api/visits').send(same).expect(201);
    expect((await db.profile.findUniqueOrThrow({ where: { id: w.profile.id } })).language).toBe('te');
    const bPatient = await db.clinicPatient.findFirstOrThrow({ where: { clinicId: w.b.clinicId } });
    expect(bPatient.profileId).not.toBe(w.profile.id); // a separate person-record until the phone holder links them (P2a)
    expect(await db.sharingGrant.count({ where: { clinicId: w.b.clinicId } })).toBe(0);
  });
  it('a repeat visit in the same clinic does not change the language either', async () => {
    const w = await buildWorld({ shared: true });
    const agentA = request.agent(app).set('Cookie', w.cookies.ownerA);
    const items = parseDictation(normalize(WORLD.rx)).items;
    // The same medicines again replace the current plan: the doctor has to have seen the "Replaces:" lines (F14, rule 2).
    const pre = await agentA.post('/api/visits/preview').send({ patient: { name: WORLD.patientName, phone: WORLD.patientPhone }, items }).expect(200);
    await agentA.post('/api/visits').send({ patient: { name: WORLD.patientName, phone: WORLD.patientPhone, language: 'hi' }, items, replacesSeen: pre.body.replaces.map((r: { key: string }) => r.key) }).expect(201);
    expect((await db.profile.findUniqueOrThrow({ where: { id: w.profile.id } })).language).toBe('te');
  });
});

describe('P1a-06 and P1a-09: later phases\' fields exist, and delivery status only moves forward', () => {
  it('stores the fields P2 needs', async () => {
    const w = await buildWorld({ shared: false });
    await db.clinicPatient.update({ where: { id: w.cp.id }, data: { optInByUserId: w.a.user.id, optInMethod: 'DOCTOR_TICK', optInAt: new Date() } });
    await db.visit.update({ where: { id: w.visit.id }, data: { remindersStoppedAt: new Date() } });
    await db.contact.updateMany({ data: { unreachableSince: new Date(), unknownNoticeAt: new Date() } });
    const ev = await db.doseEvent.create({ data: { clinicId: w.a.clinicId, clinicPatientId: w.cp.id, visitId: w.visit.id, itemId: 'i', scheduledTime: new Date(), status: 'undelivered', entry: {} } });
    expect(ev.status).toBe('undelivered');
  });
  it('a late "sent" does not undo "delivered", and "failed" does not undo "read"', async () => {
    const w = await buildWorld({ shared: false });
    const m = await db.message.findFirstOrThrow({ where: { direction: 'out' } });
    await db.message.update({ where: { id: m.id }, data: { waMessageId: 'wamid.X', status: 'sent' } });
    await applyDeliveryStatus('wamid.X', 'delivered');
    await applyDeliveryStatus('wamid.X', 'sent');
    expect((await db.message.findUniqueOrThrow({ where: { id: m.id } })).status).toBe('delivered');
    await applyDeliveryStatus('wamid.X', 'read');
    await applyDeliveryStatus('wamid.X', 'failed', 'late failure');
    await applyDeliveryStatus('wamid.X', 'delivered');
    const done = await db.message.findUniqueOrThrow({ where: { id: m.id } });
    expect(done.status).toBe('read');
    expect(done.error).toBeNull();
    expect(w.a.clinicId).toBeTruthy();
  });
});

describe('P1a-01 and P1a-07: test database settings and the seed', () => {
  it('the default database URLs match docker-compose (rem / rem), and an existing variable wins over .env', async () => {
    const { DEV_DATABASE_URL, TEST_DATABASE_URL, loadDotEnv } = await import('./dbDefaults');
    expect(DEV_DATABASE_URL).toBe('postgresql://rem:rem@localhost:5432/rem_dev');
    expect(TEST_DATABASE_URL).toBe('postgresql://rem:rem@localhost:5432/rem_test');
    const before = process.env.DATABASE_URL;
    loadDotEnv();
    expect(process.env.DATABASE_URL).toBe(before);
  });
  it('the demo seed refuses to run while a real WhatsApp token is configured', async () => {
    vi.stubEnv('WHATSAPP_TOKEN', 'real-looking-token');
    vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', '123');
    vi.resetModules();
    try {
      await expect(import('./scripts/seed')).rejects.toThrow(/WHATSAPP_TOKEN/);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

describe('P1b-04: the tenant repo polices nested relations', () => {
  const ctx = (id: string) => ({ clinic: { id } }) as Ctx;
  it('does not let an include walk from a profile or contact out to other clinics', async () => {
    const w = await buildWorld({ shared: true });
    const b = repo(ctx(w.b.clinicId));
    await expect(b.clinicPatient.findMany({ include: { profile: { include: { clinicPatients: true } } } })).rejects.toThrow(/other clinics/);
    await expect(b.clinicPatient.findMany({ select: { profile: { select: { contact: { select: { messages: true } } } } } })).rejects.toThrow(/other clinics/);
    await expect(b.clinicPatient.findMany({ include: { profile: { include: { sharingGrants: true, consentRecords: true } } } })).rejects.toThrow(/other clinics/);
    await expect(b.visit.findMany({ include: { doctor: { include: { memberships: true } } } })).rejects.toThrow(/other clinics/);
    // what the routes really use still works
    const a = repo(ctx(w.a.clinicId));
    const rows = await a.clinicPatient.findMany({ include: { profile: { include: { contact: true } }, partnerContact: true, clinic: true, visits: { include: { doseEvents: true } } } });
    expect(rows).toHaveLength(1);
    expect(await a.visit.findMany({ include: { doctor: true, doseEvents: true } })).toHaveLength(1);
  });
  it('rejects nested writes that could land in another clinic', async () => {
    const w = await buildWorld({ shared: true });
    const b = repo(ctx(w.b.clinicId));
    const mine = await b.clinicPatient.create({ data: { clinicId: w.b.clinicId, profileId: w.profile.id } });
    await expect(b.clinicPatient.update({ where: { id: mine.id }, data: { visits: { create: { clinicId: w.a.clinicId, doctorUserId: w.a.user.id, itemsEnc: 'x' } } } as never })).rejects.toThrow(/nested writes/);
    await expect(b.clinicPatient.create({ data: { clinicId: w.b.clinicId, profileId: w.profile.id, flags: { connect: { id: w.flag.id } } } as never })).rejects.toThrow(/nested writes/);
    expect(await db.visit.count({ where: { clinicId: w.a.clinicId } })).toBe(1);
  });
});

describe('P1b-05: ESLint covers dynamic import and the generated client internals', () => {
  const lint = async (code: string) => (await new ESLint().lintText(code, { filePath: 'server/http/probe.ts' }))[0].messages;
  it('flags import("../db") and a value import from generated/internal', async () => {
    expect((await lint("export const a = await import('../db');\n")).some((m) => m.ruleId === 'no-restricted-syntax')).toBe(true);
    expect((await lint("import { PrismaClient } from '../generated/internal/class';\nexport const x = PrismaClient;\n")).some((m) => m.ruleId === 'no-restricted-imports')).toBe(true);
    expect((await lint("import type { Prisma } from '../generated/internal/prismaNamespace';\nexport type X = Prisma.UserWhereInput;\n")).some((m) => m.ruleId === 'no-restricted-imports')).toBe(false);
  });
});
