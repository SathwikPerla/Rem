import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { healthRouter, opsRouter } from './http/health';
import { staticSite } from './http/static';
import { alerts, prometheus, readiness, snapshot, THRESHOLDS, type Snapshot } from './metrics';
import { resetDb } from './test/helpers';

const TOKEN = 'ops-token-ops-token-ops-token';
const app = (token: string | undefined) => express().use(healthRouter, opsRouter(token));
const auth = { Authorization: `Bearer ${TOKEN}` };

const quiet: Snapshot = {
  schedulerLagSeconds: 0, remindersDue: 0, outboxQueued: 0, outboxOldestSeconds: 0, sent1h: 0, failed1h: 0, failedByCode1h: {},
  webhookBacklog: 0, webhookOldestSeconds: 0, webhookErrors1h: 0, p0Unacknowledged: 0, p0OldestSeconds: 0,
};
const firing = (s: Snapshot) => alerts(s).filter((a) => a.firing).map((a) => a.name);

describe('alert rules', () => {
  it('stay quiet on a quiet system', () => expect(firing(quiet)).toEqual([]));
  it('scheduler lag fires above 2 minutes, not at 2 minutes', () => {
    expect(firing({ ...quiet, schedulerLagSeconds: THRESHOLDS.schedulerLagSeconds })).toEqual([]);
    expect(firing({ ...quiet, schedulerLagSeconds: THRESHOLDS.schedulerLagSeconds + 1 })).toEqual(['scheduler_lag']);
  });
  it('delivery failure fires above 2% of a real sample, and ignores a tiny one', () => {
    expect(firing({ ...quiet, sent1h: 100, failed1h: 3 })).toEqual(['delivery_failure']);
    expect(firing({ ...quiet, sent1h: 100, failed1h: 2 })).toEqual([]);
    expect(firing({ ...quiet, sent1h: 5, failed1h: 5 })).toEqual([]);
  });
  it('webhook errors fire on an old unprocessed event or on repeated errors', () => {
    expect(firing({ ...quiet, webhookOldestSeconds: 301 })).toEqual(['webhook_errors']);
    expect(firing({ ...quiet, webhookErrors1h: THRESHOLDS.webhookErrors1h })).toEqual(['webhook_errors']);
  });
  it('an unacknowledged P0 fires after 10 minutes', () => {
    expect(firing({ ...quiet, p0Unacknowledged: 1, p0OldestSeconds: 599 })).toEqual([]);
    expect(firing({ ...quiet, p0Unacknowledged: 1, p0OldestSeconds: 601 })).toEqual(['p0_unacked']);
  });
  it('Prometheus text has the metrics and only numeric-code labels', () => {
    const text = prometheus({ ...quiet, failed1h: 2, failedByCode1h: { '131026': 2, 'bad"code': 1 } });
    expect(text).toContain('rem_scheduler_lag_seconds 0');
    expect(text).toContain('rem_failed_messages_1h{code="131026"} 2');
    expect(text).toContain('rem_failed_messages_1h{code="bad_code"} 1');
  });
});

describe('snapshot', () => {
  beforeEach(resetDb);

  it('is all zeros on an empty database', async () => expect(await snapshot()).toEqual(quiet));

  it('counts an old unacknowledged P0 and an old unprocessed webhook event, and nothing about them but numbers', async () => {
    const clinic = await db.clinic.create({ data: { name: 'Clinic', status: 'ACTIVE' } });
    const now = new Date();
    const old = new Date(now.getTime() - 20 * 60_000);
    await db.flag.create({ data: { clinicId: clinic.id, priority: 'P0', kind: 'emergency', createdAt: old } });
    await db.flag.create({ data: { clinicId: clinic.id, priority: 'P0', kind: 'emergency', createdAt: old, acknowledgedAt: now } });
    await db.webhookEvent.create({ data: { payloadEnc: 'v1.x.y.z', receivedAt: old } });
    const s = await snapshot(now);
    expect(s.p0Unacknowledged).toBe(1);
    expect(s.p0OldestSeconds).toBeGreaterThanOrEqual(1199);
    expect(s.webhookBacklog).toBe(1);
    expect(firing(s)).toEqual(['webhook_errors', 'p0_unacked']);
    expect(JSON.stringify(s)).not.toMatch(/Clinic|v1\./);
  });
});

describe('ops endpoints', () => {
  beforeEach(resetDb);

  it('are off (404) without a token configured', async () => {
    expect((await request(app(undefined)).get('/metrics').set(auth)).status).toBe(404);
    expect((await request(app(undefined)).get('/ops/alerts').set(auth)).status).toBe(404);
  });
  it('refuse a missing or wrong token', async () => {
    for (const path of ['/metrics', '/ops/alerts']) {
      expect((await request(app(TOKEN)).get(path)).status, path).toBe(401);
      expect((await request(app(TOKEN)).get(path).set('Authorization', 'Bearer nope')).status, path).toBe(401);
      expect((await request(app(TOKEN)).get(path).set('Authorization', TOKEN)).status, path).toBe(401);
    }
  });
  it('/metrics answers Prometheus text with the token', async () => {
    const res = await request(app(TOKEN)).get('/metrics').set(auth);
    expect(res.status).toBe(200);
    expect(res.text).toContain('rem_p0_unacknowledged 0');
  });
  it('/ops/alerts answers 200 when quiet and 503 when the checked alert fires', async () => {
    expect((await request(app(TOKEN)).get('/ops/alerts').set(auth)).status).toBe(200);
    const clinic = await db.clinic.create({ data: { name: 'Clinic', status: 'ACTIVE' } });
    await db.flag.create({ data: { clinicId: clinic.id, priority: 'P0', kind: 'emergency', createdAt: new Date(Date.now() - 20 * 60_000) } });
    const res = await request(app(TOKEN)).get('/ops/alerts?check=p0_unacked').set(auth);
    expect(res.status).toBe(503);
    expect(res.body.alerts).toEqual([expect.objectContaining({ name: 'p0_unacked', firing: true })]);
    expect((await request(app(TOKEN)).get('/ops/alerts?check=scheduler_lag').set(auth)).status).toBe(200);
    expect((await request(app(TOKEN)).get('/ops/alerts?check=nonsense').set(auth)).status).toBe(400);
  });
});

describe('liveness and readiness', () => {
  afterAll(() => db.$executeRawUnsafe('DROP TABLE IF EXISTS _prisma_migrations'));

  it('/healthz is ok without touching the database', async () => {
    const res = await request(app(undefined)).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('is not ready while migrations are pending, and ready once every shipped migration is applied', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-'));
    for (const m of ['001_a', '002_b']) {
      mkdirSync(join(dir, m));
      writeFileSync(join(dir, m, 'migration.sql'), 'SELECT 1;');
    }
    await db.$executeRawUnsafe('DROP TABLE IF EXISTS _prisma_migrations');
    expect(await readiness(dir)).toEqual({ ready: false, reason: 'migrations_pending' }); // no table at all
    await db.$executeRawUnsafe('CREATE TABLE _prisma_migrations (migration_name text, finished_at timestamptz, rolled_back_at timestamptz)');
    await db.$executeRawUnsafe("INSERT INTO _prisma_migrations VALUES ('001_a', now(), NULL), ('002_b', NULL, NULL)");
    expect(await readiness(dir)).toEqual({ ready: false, reason: 'migrations_pending' }); // 002 not finished
    await db.$executeRawUnsafe("UPDATE _prisma_migrations SET finished_at = now() WHERE migration_name = '002_b'");
    expect(await readiness(dir)).toEqual({ ready: true });
    expect((await request(app(undefined)).get('/readyz')).status).toBe(503); // the real migrations dir has more than these two
    await db.$executeRawUnsafe("UPDATE _prisma_migrations SET rolled_back_at = now() WHERE migration_name = '001_a'");
    expect((await readiness(dir)).ready).toBe(false); // rolled back does not count
  });
});

describe('static site', () => {
  const dist = mkdtempSync(join(tmpdir(), 'dist-'));
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'index.html'), '<html>rem app</html>');
  writeFileSync(join(dist, 'assets', 'a.js'), 'x');
  const site = express().use(staticSite(dist)).use((_req, res) => void res.status(404).json({ error: 'not_found' }));

  it('serves index.html for client routes and assets as immutable files', async () => {
    expect((await request(site).get('/patients/123')).text).toContain('rem app');
    const asset = await request(site).get('/assets/a.js');
    expect(asset.status).toBe(200);
    expect(asset.headers['cache-control']).toContain('immutable');
  });
  it('never answers an /api or /webhook path with HTML, and ignores non-GET', async () => {
    expect((await request(site).get('/api/nope')).status).toBe(404);
    expect((await request(site).get('/webhook/x')).status).toBe(404);
    expect((await request(site).post('/patients/123')).status).toBe(404);
  });
  it('mounts nothing when there is no build', async () => {
    const none = express().use(staticSite(join(dist, 'missing')));
    expect((await request(none).get('/')).status).toBe(404);
  });
});

describe('security headers on plain http', () => {
  it('no HSTS or upgrade-insecure-requests when the app origin is http (Safari would load nothing on http://localhost)', async () => {
    const { createApp } = await import('./app');
    const res = await request(createApp()).get('/healthz');
    expect(res.headers['strict-transport-security']).toBeUndefined();
    expect(res.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
  });
});
