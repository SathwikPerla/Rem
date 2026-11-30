import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { normalize, parseDictation } from '@rem/core';
import { createApp } from './app';
import { db } from './db';
import { ACTIONS, type Action } from './policy';
import { sttHook } from './stt';
import { WORLD, buildWorld, resetDb, silentWav, type World } from './test/helpers';

/**
 * The authorization matrix (PRODUCT_PLAN 11.3): every route x who is asking x (for patient data) whether the patient shares
 * with the clinic -> the status it must answer. The router is read off the real Express app, so a route that is added without
 * a row here fails the first test below, and a row for a route that no longer exists fails it too.
 */
const app = createApp({ devRoutes: true });
sttHook.provider = { name: 'wispr', transcribe: async () => 'ok' }; // the matrix never reaches a real speech service

// ───────────── reading the router ─────────────

interface LayerLike { name: string; rawPath?: string | string[]; route?: { path: string; methods: Record<string, boolean>; stack: { name: string }[] }; handle: { stack?: LayerLike[] } }
interface Found { key: string; handlers: string[] }

function walk(stack: LayerLike[], prefix: string, mounted: string[] = []): Found[] {
  const out: Found[] = [];
  for (const l of stack) {
    const path = typeof l.rawPath === 'string' ? l.rawPath : '/';
    if (l.route) {
      for (const m of Object.keys(l.route.methods)) out.push({ key: `${m.toUpperCase()} ${join(prefix, l.route.path)}`, handlers: l.route.stack.map((s) => s.name) });
    } else if (l.name === 'router' && l.handle.stack) {
      out.push(...walk(l.handle.stack, join(prefix, path), mounted));
    } else if (path !== '/') {
      // use('/some/path', fn): a handler that answers requests without being a route. It would need no matrix row, so it is listed here.
      mounted.push(`${join(prefix, path)} ${l.name}`);
    }
  }
  return out;
}

/** Handlers mounted with use(path, fn) that are allowed because they are not endpoints: the /api origin and body-type gate, and the /api 404. */
const ALLOWED_MOUNTED = ['/api apiGate', '/api apiNotFound'];
const mountedHandlers = (a: unknown): string[] => {
  const m: string[] = [];
  walk(routerStack(a), '', m);
  return m;
};
const join = (a: string, b: string) => (a + '/' + b).replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
const routerStack = (a: unknown) => (a as { router: { stack: LayerLike[] } }).router.stack;

// ───────────── the matrix ─────────────

type Actor = 'anon' | 'ownerSame' | 'ownerOther' | 'deskSame' | 'deskOther';
const ACTORS: Actor[] = ['anon', 'deskOther', 'ownerOther', 'deskSame', 'ownerSame']; // the allowed one acts last: it may change the data
type Expect = Record<Actor, number>;

const EVERYONE_IN = (own: number, other = own): Expect => ({ anon: 401, ownerSame: own, ownerOther: other, deskSame: own, deskOther: other });
const OWNER_ONLY = (own: number, other: number): Expect => ({ anon: 401, ownerSame: own, ownerOther: other, deskSame: 403, deskOther: 403 });

interface Row {
  action: Action | 'public';
  /** :param -> fixture */
  params?: Record<string, (w: World) => string>;
  body?: (w: World, who: Actor) => object;
  expect: Expect | ((grant: boolean) => Expect);
  /** The row depends on whether the patient shares with clinic A. */
  grant?: boolean;
  /** Public routes answer every caller the same way. */
  publicStatus?: number;
  /** Extra check on the owner's own answer, given whether the patient shares (rule 4: T2 disappears when sharing stops). */
  owner?: (text: string, shared: boolean) => void;
}

const T2_TEXT = WORLD.replyText;
const T2_ABSENT_UNSHARED = (text: string, shared: boolean) => {
  if (shared) expect(text).toContain(T2_TEXT);
  else expect(text).not.toContain(T2_TEXT);
};

const patientId = (w: World) => w.cp.id;
const visitBody = () => ({ patient: { name: 'New Person', phone: '9111111111', language: 'te' }, items: parseDictation(normalize(WORLD.rx)).items, transcript: WORLD.rx });

const CLINIC_BODY = {
  name: 'Sharma Clinic', phone: '040 2345 6789', address: 'Road 3, Banjara Hills', city: 'Hyderabad', timezone: 'Asia/Kolkata', languages: ['en', 'te'],
  opdHours: { mon: [{ open: '09:00', close: '13:00' }], tue: [{ open: '09:00', close: '13:00' }] },
};

let otpPhone = 0;
const MATRIX: Record<string, Row> = {
  'GET /api/health': { action: 'public', publicStatus: 200, expect: EVERYONE_IN(200) },
  'GET /healthz': { action: 'public', publicStatus: 200, expect: EVERYONE_IN(200) },
  // The test database is built from the migration SQL directly, so it has no _prisma_migrations table: not ready, by design (health.test.ts covers ready).
  'GET /readyz': { action: 'public', publicStatus: 503, expect: EVERYONE_IN(503) },
  // Ops endpoints are off (404) without OPS_METRICS_TOKEN, which the test environment does not set; health.test.ts covers the token.
  'GET /metrics': { action: 'public', publicStatus: 404, expect: EVERYONE_IN(404) },
  'GET /ops/alerts': { action: 'public', publicStatus: 404, expect: EVERYONE_IN(404) },
  // Any phone may ask for a code (doctors sign up themselves); a fresh number per call so the per-phone code limit is not what answers.
  'POST /api/auth/otp/request': { action: 'public', publicStatus: 200, body: () => ({ phone: `98${String(++otpPhone).padStart(8, '0')}` }), expect: EVERYONE_IN(200) },
  'POST /api/auth/otp/verify': { action: 'public', publicStatus: 401, body: () => ({ phone: '9999999999', code: '123456' }), expect: EVERYONE_IN(401) },
  'POST /api/auth/invites/accept': { action: 'public', publicStatus: 401, body: () => ({ phone: '9999999999', code: '123456', token: 'x'.repeat(30) }), expect: EVERYONE_IN(401) },
  'POST /api/auth/logout': { action: 'public', publicStatus: 200, expect: EVERYONE_IN(200) },
  'GET /webhook/whatsapp': { action: 'public', publicStatus: 403, expect: EVERYONE_IN(403) },
  'GET /api/p/:token': { action: 'public', publicStatus: 404, params: { token: () => 'not-a-valid-token' }, expect: EVERYONE_IN(404) },
  'POST /webhook/whatsapp': { action: 'public', publicStatus: 401, body: () => ({ entry: [] }), expect: EVERYONE_IN(401) },

  'GET /api/me': { action: 'me.read', expect: EVERYONE_IN(200) },
  'PATCH /api/me': { action: 'me.update', body: () => ({ name: 'Renamed' }), expect: EVERYONE_IN(200) },

  'GET /api/clinic/members': { action: 'clinic.members.read', expect: OWNER_ONLY(200, 200) }, // an owner always sees their OWN clinic
  'POST /api/clinic/invites': { action: 'clinic.members.manage', body: () => ({ phone: '9000000055' }), expect: OWNER_ONLY(201, 201) },
  'DELETE /api/clinic/invites/:id': { action: 'clinic.members.manage', params: { id: (w) => w.invite.id }, expect: OWNER_ONLY(200, 404) },
  'DELETE /api/clinic/members/:id': { action: 'clinic.members.manage', params: { id: (w) => w.deskAMembership.id }, expect: OWNER_ONLY(200, 404) },

  'GET /api/patients': {
    action: 'patient.list', grant: true, expect: EVERYONE_IN(200),
    owner: (text, shared) => {
      const p = (JSON.parse(text).patients as { name: string; adherence: unknown }[]).find((x) => x.name === WORLD.patientName)!;
      if (shared) expect(p.adherence).not.toBeNull();
      else expect(p.adherence).toBeNull(); // adherence is T2
    },
  },
  'POST /api/patients': { action: 'patient.create', body: (_w, who) => ({ name: 'Sita Devi', phone: `92222222${ACTORS.indexOf(who)}${ACTORS.indexOf(who)}`, language: 'hi' }), expect: EVERYONE_IN(201) },
  'GET /api/patients/:id': { action: 'patient.read', params: { id: patientId }, expect: EVERYONE_IN(200, 404) },
  'GET /api/patients/:id/history': {
    action: 'patient.history.read', params: { id: patientId }, grant: true,
    expect: (grant) => ({ anon: 401, ownerSame: grant ? 200 : 403, ownerOther: 404, deskSame: 403, deskOther: 403 }),
  },
  'GET /api/patients/:id/messages': { action: 'patient.messages.read', params: { id: patientId }, grant: true, expect: OWNER_ONLY(200, 404), owner: T2_ABSENT_UNSHARED },

  'GET /api/today': { action: 'today.read', expect: EVERYONE_IN(200) },
  'POST /api/today': { action: 'today.manage', body: (w) => ({ patientId: w.cp.id }), expect: EVERYONE_IN(200, 404) },
  'DELETE /api/today/:patientId': { action: 'today.manage', params: { patientId }, expect: EVERYONE_IN(200, 404) },

  'POST /api/patients/:id/connect-code': { action: 'patient.connect', params: { id: patientId }, expect: OWNER_ONLY(200, 404) },
  'POST /api/patients/:id/opt-in': { action: 'patient.connect', params: { id: patientId }, expect: OWNER_ONLY(200, 404) },
  'POST /api/visits': { action: 'visit.create', body: visitBody, expect: OWNER_ONLY(201, 201) },
  'POST /api/parse': { action: 'visit.parse', body: () => ({ segment: 'metformin 500 once at night 30 days' }), expect: OWNER_ONLY(200, 200) },
  'POST /api/summarize': { action: 'visit.parse', body: () => ({ transcript: 'fever since two days' }), expect: OWNER_ONLY(200, 200) },
  'POST /api/transcribe': { action: 'speech.transcribe', body: () => ({ audio: silentWav(0.5).toString('base64') }), expect: OWNER_ONLY(200, 200) },
  'GET /api/patients/:id/rx-header': { action: 'visit.create', params: { id: patientId }, expect: OWNER_ONLY(200, 404) },
  'GET /api/dictionary': { action: 'dictionary.manage', expect: OWNER_ONLY(200, 200) },
  'PUT /api/dictionary': { action: 'dictionary.manage', body: () => ({ share: false }), expect: OWNER_ONLY(200, 200) },
  'GET /api/dashboard': {
    action: 'dashboard.read', grant: true, expect: OWNER_ONLY(200, 200),
    owner: (text, shared) => {
      T2_ABSENT_UNSHARED(text, shared);
      const d = JSON.parse(text) as { patients: { name: string; adherence: unknown }[] };
      expect(d.patients.find((x) => x.name === WORLD.patientName)!.adherence === null).toBe(!shared);
    },
  },
  'POST /api/visits/preview': { action: 'visit.create', body: () => ({ patient: { name: 'New Person', phone: '9111111111' }, items: parseDictation(normalize(WORLD.rx)).items }), expect: OWNER_ONLY(200, 200) },
  'GET /api/visits/:id/share': { action: 'visit.create', params: { id: (w) => w.visit.id }, expect: OWNER_ONLY(200, 404) },
  'POST /api/visits/:id/opt-in': { action: 'patient.connect', params: { id: (w) => w.visit.id }, expect: OWNER_ONLY(200, 404) },
  'POST /api/visits/:id/cancel': { action: 'visit.cancel', params: { id: (w) => w.visit.id }, expect: OWNER_ONLY(409, 404) }, // already released: too late, never cancellable
  'GET /api/patients/:id/plan': { action: 'plan.read', params: { id: patientId }, expect: OWNER_ONLY(200, 404) },
  'POST /api/patients/:id/plan-actions': { action: 'plan.stop', params: { id: patientId }, body: () => ({ kind: 'doctor_stopped', wholePlan: true }), expect: OWNER_ONLY(201, 404) },
  'POST /api/plan-actions/:id/resolve': { action: 'plan.stop', params: { id: () => 'no-such-action' }, body: () => ({ decision: 'resume' }), expect: OWNER_ONLY(404, 404) },
  'POST /api/flags/:id/resolve': { action: 'flag.resolve', params: { id: (w) => w.flag.id }, expect: OWNER_ONLY(200, 404) },

  // ── the doctor app (P3a) ──
  'GET /api/clinic': { action: 'clinic.read', expect: OWNER_ONLY(200, 200) }, // an owner always sees their OWN clinic
  'PUT /api/clinic': { action: 'clinic.update', body: () => CLINIC_BODY, expect: OWNER_ONLY(200, 200) },
  'PUT /api/clinic/away': { action: 'clinic.update', body: () => ({ from: new Date().toISOString(), until: new Date(Date.now() + 2 * 86_400_000).toISOString(), delegatePhone: '9000000042' }), expect: OWNER_ONLY(200, 200) },
  'DELETE /api/clinic/away': { action: 'clinic.update', expect: OWNER_ONLY(200, 200) },
  'GET /api/me/notifications': { action: 'me.settings.update', expect: OWNER_ONLY(200, 200) },
  'PUT /api/me/notifications': { action: 'me.settings.update', body: () => ({ afterHoursAlerts: false }), expect: OWNER_ONLY(200, 200) },
  'GET /api/overview': { action: 'overview.read', grant: true, expect: OWNER_ONLY(200, 200) },
  'GET /api/patients/:id/detail': {
    action: 'plans.read', params: { id: patientId }, grant: true, expect: OWNER_ONLY(200, 404),
    owner: (text, shared) => {
      const d = JSON.parse(text) as { plans: unknown[]; doses: unknown };
      expect(d.plans.length).toBe(1); // the clinic's own plans (T1) are always there
      expect(d.doses === null).toBe(!shared); // doses and adherence (T2) only while the patient shares
    },
  },
  'GET /api/inbox': { action: 'flag.read', grant: true, expect: OWNER_ONLY(200, 200), owner: T2_ABSENT_UNSHARED },
  'GET /api/inbox/:id': { action: 'flag.read', params: { id: (w) => w.flag.id }, grant: true, expect: (grant) => ({ anon: 401, ownerSame: grant ? 200 : 404, ownerOther: 404, deskSame: 403, deskOther: 403 }) },
  'POST /api/inbox/:id/acknowledge': { action: 'flag.acknowledge', params: { id: (w) => w.flag.id }, expect: OWNER_ONLY(200, 404) },
  'POST /api/inbox/:id/resolve': { action: 'flag.resolve', params: { id: (w) => w.flag.id }, body: () => ({ outcome: 'no_action' }), expect: OWNER_ONLY(200, 404) },
  // The world's patient never wrote within 24 hours, so a quick reply is refused (409) for the owner; the answer for the flag's own clinic is what matters here.
  'POST /api/inbox/:id/quick-reply': { action: 'flag.reply', params: { id: (w) => w.flag.id }, grant: true, body: () => ({ key: 'seen' }), expect: (grant) => ({ anon: 401, ownerSame: grant ? 409 : 404, ownerOther: 404, deskSame: 403, deskOther: 403 }) },
  'GET /api/push/config': { action: 'push.manage', expect: OWNER_ONLY(200, 200) },
  'POST /api/push/devices': { action: 'push.manage', body: () => ({ subscription: { endpoint: 'https://push.example.test/abc', keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(20) } } }), expect: OWNER_ONLY(201, 201) },
  'DELETE /api/push/devices': { action: 'push.manage', body: () => ({ endpoint: 'https://push.example.test/abc' }), expect: OWNER_ONLY(200, 200) },
  'POST /api/push/test': { action: 'push.manage', expect: OWNER_ONLY(200, 200) },

  'POST /api/dev/inbound': { action: 'dev.use', body: () => ({ from: '9000099999', text: 'hello' }), expect: OWNER_ONLY(200, 200) },
  'POST /api/dev/tick': { action: 'dev.use', body: () => ({}), expect: OWNER_ONLY(200, 200) },
};

const found = walk(routerStack(app), '');

describe('the matrix covers exactly the routes that exist', () => {
  it('every route in the app has a matrix row (a new route fails here until it is listed)', () => {
    const missing = found.map((f) => f.key).filter((k) => !(k in MATRIX));
    expect(missing, `Routes with no authorization-matrix row: ${missing.join(', ')}`).toEqual([]);
  });
  it('every matrix row is a real route', () => {
    const keys = new Set(found.map((f) => f.key));
    const stale = Object.keys(MATRIX).filter((k) => !keys.has(k));
    expect(stale, `Matrix rows with no route: ${stale.join(', ')}`).toEqual([]);
  });
  it('no endpoint hides in a use(path, fn) handler: only the known gate and 404 are mounted that way', () => {
    expect(mountedHandlers(app).sort()).toEqual([...ALLOWED_MOUNTED].sort());
    const probe = createApp({ devRoutes: true });
    probe.use('/api/sneaky', function sneaky(_req, res) { res.json({}); });
    expect(mountedHandlers(probe)).toContain('/api/sneaky sneaky');
  });
  it('every route is either marked public or guarded by the action its row names', () => {
    for (const f of found) {
      const row = MATRIX[f.key];
      if (!row) continue;
      if (row.action === 'public') expect(f.handlers, f.key).toContain('publicRoute');
      else expect(f.handlers, f.key).toContain(`guard:${row.action}`);
    }
  });
  it('every action in the policy is used by at least one route or by the handlers that check it (no dead actions)', () => {
    const used = new Set(Object.values(MATRIX).map((r) => r.action));
    // These are asked inside handlers with a resource (sharing, owner-only fields), not by a route guard.
    const inHandler = new Set<Action>(['me.settings.update', 'clinic.update', 'patient.adherence.read', 'patient.replies.read']);
    for (const a of ACTIONS) expect(used.has(a) || inHandler.has(a), a).toBe(true);
  });
});

// ───────────── the requests ─────────────

const concrete = (key: string, row: Row, w: World) => {
  const [method, path] = key.split(' ');
  return { method: method.toLowerCase() as 'get' | 'post' | 'patch' | 'delete', path: path.replace(/:(\w+)/g, (_m, p: string) => row.params![p](w)) };
};

const cookieFor = (w: World, who: Actor) => ({ anon: '', ownerSame: w.cookies.ownerA, ownerOther: w.cookies.ownerB, deskSame: w.cookies.deskA, deskOther: w.cookies.deskB })[who];

// What another clinic must never see in any answer.
// (ownerOther / deskOther are members of clinic B using clinic A's ids. On list-style routes they simply get clinic B's own, empty data.)
const SECRETS = [WORLD.patientName, 'Ramesh', WORLD.patientPhone, WORLD.patientPhone.slice(-4), 'Metformin', WORLD.planText, WORLD.replyText, WORLD.inviteePhone];

describe.each(Object.entries(MATRIX))('%s', (key, row) => {
  const variants = row.grant ? [true, false] : [true];
  describe.each(variants)('patient shares with clinic A: %s', (shared) => {
    let w: World;
    beforeEach(async () => {
      await resetDb();
      w = await buildWorld({ shared });
    });
    it('answers each caller as the matrix says', async () => {
      const want = typeof row.expect === 'function' ? row.expect(shared) : row.expect;
      for (const who of ACTORS) {
        const { method, path } = concrete(key, row, w);
        const req = request(app)[method](path.startsWith('/') ? path : `/${path}`).set('Origin', 'http://127.0.0.1:5173');
        const cookie = cookieFor(w, who);
        if (cookie) req.set('Cookie', cookie);
        const res = await (row.body ? req.send(row.body(w, who)) : method === 'get' ? req : req.send({}));
        expect(res.status, `${key} as ${who}`).toBe(row.publicStatus ?? want[who]);
        // Another clinic's callers and the front desk never receive this clinic's data, whatever the status.
        if (who === 'ownerOther' || who === 'deskOther') for (const s of SECRETS) expect(res.text, `${key} as ${who} leaked ${s}`).not.toContain(s);
        if (who === 'ownerSame' && res.status === 200) row.owner?.(res.text, shared);
        if (who === 'deskSame' && res.status === 200) for (const s of ['Metformin', WORLD.planText, WORLD.replyText]) expect(res.text, `${key} as front desk leaked ${s}`).not.toContain(s);
      }
    });
  });
});

describe('the matrix test does fail for a route it does not list', () => {
  it('reports a route added without a row', () => {
    const probe = createApp({ devRoutes: true });
    probe.get('/api/unlisted-probe', (_req, res) => void res.json({}));
    const missing = walk(routerStack(probe), '').map((f) => f.key).filter((k) => !(k in MATRIX));
    expect(missing).toEqual(['GET /api/unlisted-probe']);
  });
});

it('database sanity: the world built for the matrix really has the patient in clinic A only', async () => {
  await resetDb();
  const w = await buildWorld({ shared: true });
  expect(await db.clinicPatient.count({ where: { clinicId: w.a.clinicId } })).toBe(1);
  expect(await db.clinicPatient.count({ where: { clinicId: w.b.clinicId } })).toBe(0);
});

// ───────────── every read of patient data is audited ─────────────

describe('PHI reads write exactly one audit row, and a refused read writes access.denied', () => {
  const READS: { path: (w: World) => string; action: string; needsGrant: boolean }[] = [
    { path: (w) => `/api/patients/${w.cp.id}`, action: 'patient.read', needsGrant: false },
    { path: (w) => `/api/patients/${w.cp.id}/history`, action: 'patient.history.read', needsGrant: true },
    { path: (w) => `/api/patients/${w.cp.id}/messages`, action: 'patient.messages.read', needsGrant: false },
    { path: () => '/api/dashboard', action: 'dashboard.read', needsGrant: false },
  ];
  const audited = async () => (await db.auditLog.findMany({ orderBy: { id: 'asc' } })).map((r) => ({ action: r.action, targetId: r.targetId, meta: r.metadata as Record<string, unknown> }));

  it.each(READS)('$action', async ({ path, action, needsGrant }) => {
    await resetDb();
    const w = await buildWorld({ shared: true });
    const before = (await audited()).length;
    await request(app).get(path(w)).set('Cookie', w.cookies.ownerA).expect(200);
    const rows = (await audited()).slice(before);
    expect(rows.map((r) => r.action)).toEqual([action]);
    if (path(w).includes('/patients/')) expect(rows[0].targetId).toBe(w.cp.id);
    if (action === 'patient.history.read' || action === 'patient.messages.read') expect(rows[0].meta.phoneRevealed).toBe(true); // those views carry the full phone
    // refused: another clinic's member, or a patient who does not share (history)
    const b4 = (await audited()).length;
    if (path(w).includes('/patients/')) {
      await request(app).get(path(w)).set('Cookie', w.cookies.ownerB).expect(404);
      expect((await audited()).slice(b4).map((r) => [r.action, r.meta.reason])).toEqual([['access.denied', 'other_clinic']]);
    }
    if (needsGrant) {
      await db.sharingGrant.deleteMany();
      const b5 = (await audited()).length;
      await request(app).get(path(w)).set('Cookie', w.cookies.ownerA).expect(403);
      expect((await audited()).slice(b5).map((r) => [r.action, r.meta.reason])).toEqual([['access.denied', 'not_shared']]);
    }
  });
});
