import { timingSafeEqual } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { ALERT_NAMES, alerts, prometheus, readiness, snapshot, type AlertName } from '../metrics';
import { publicRoute } from './guard';

/** Liveness and readiness: no login, no data. Cloud Run probes these; the worker serves them too (it has no other HTTP). */
export const healthRouter = Router();
healthRouter.get('/healthz', publicRoute, (_req, res) => void res.json({ ok: true }));
healthRouter.get('/readyz', publicRoute, async (_req, res) => {
  const r = await readiness();
  res.status(r.ready ? 200 : 503).json(r);
});

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Ops endpoints. Off (404) until OPS_METRICS_TOKEN is set; then they need `Authorization: Bearer <token>`. */
export function opsRouter(token: string | undefined): Router {
  const r = Router();
  const gate: RequestHandler = (req, res, next) => {
    if (!token) return void res.status(404).json({ error: 'not_found' });
    const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!given || !same(given, token)) return void res.status(401).json({ error: 'unauthorized' });
    next();
  };
  r.get('/metrics', publicRoute, gate, async (_req, res) => {
    res.type('text/plain; version=0.0.4').send(prometheus(await snapshot()));
  });
  // 200 when nothing fires, 503 when something does: one Cloud Monitoring uptime check per ?check= value turns that into an alert.
  r.get('/ops/alerts', publicRoute, gate, async (req, res) => {
    const only = typeof req.query.check === 'string' ? req.query.check : undefined;
    if (only && !ALERT_NAMES.includes(only as AlertName)) return void res.status(400).json({ error: 'unknown_check' });
    const list = alerts(await snapshot()).filter((a) => !only || a.name === only);
    const firing = list.some((a) => a.firing);
    res.status(firing ? 503 : 200).json({ ok: !firing, alerts: list });
  });
  return r;
}
