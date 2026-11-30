import express from 'express';
import helmet from 'helmet';
import { env, devRoutesEnabled } from './config';
import { log } from './log';
import { requestId } from './session';
import { authRouter } from './http/auth';
import { devRouter } from './http/dev';
import { publicRoute } from './http/guard';
import { rxPdfLink } from './http/rxLink';
import { healthRouter, opsRouter } from './http/health';
import { api } from './http/index';
import { staticSite } from './http/static';
import { webhook } from './http/webhook';

export interface AppOptions {
  /** Mount /api/dev/*. Defaults to ENABLE_DEV_ROUTES=true outside production; tests pass it explicitly. */
  devRoutes?: boolean;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  // "Use https" headers (HSTS, upgrade-insecure-requests) only when the app is served over https. On http://localhost (Docker, dev) Safari
  // obeys them, asks for the app's scripts over https and shows a blank page; Chrome happens to exempt localhost.
  const https = env.APP_ORIGIN.startsWith('https://');
  app.use(helmet({ strictTransportSecurity: https, contentSecurityPolicy: { directives: { upgradeInsecureRequests: https ? [] : null } } }));
  app.use(requestId);

  app.use(healthRouter, opsRouter(env.OPS_METRICS_TOKEN)); // /healthz /readyz, and /metrics /ops/alerts behind OPS_METRICS_TOKEN
  app.use('/webhook', webhook); // raw body: mounted before the JSON parser

  // One utterance of dictation audio arrives as base64 JSON (up to 60 s of 16 kHz WAV); everything else stays small.
  const smallJson = express.json({ limit: '100kb' });
  const audioJson = express.json({ limit: '3mb' });
  // Audio clips and whole-consultation transcripts (up to 60,000 characters, 3 bytes each in Indian scripts) need more room.
  // Notes can carry up to 4 prescription photos (resized in the browser; a PDF is sent as it is).
  const photoJson = express.json({ limit: '16mb' });
  const BIG = new Set(['/api/transcribe', '/api/dev/inbound', '/api/visits']);
  app.use((req, res, next) => (req.path === '/api/summarize' ? photoJson : BIG.has(req.path) ? audioJson : smallJson)(req, res, next));
  // Named so the authorization-matrix test can tell these apart from a handler someone mounts with use(path, fn).
  app.use('/api', function apiGate(req, res, next) {
    const origin = req.headers.origin;
    if (origin && origin !== env.APP_ORIGIN) return void res.status(403).json({ error: 'bad_origin' });
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') return void res.sendStatus(204);
    const hasBody = req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] ?? 0) > 0;
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) && hasBody && !req.is('application/json')) {
      return void res.status(415).json({ error: 'json_required' });
    }
    next();
  });

  app.get('/api/health', publicRoute, (_req, res) => void res.json({ ok: true, whatsapp: !!env.WHATSAPP_TOKEN, mode: env.WHATSAPP_TOKEN ? 'live' : 'mock', reminderSpeed: env.REMINDER_SPEED }));
  app.get('/api/p/:token', publicRoute, rxPdfLink); // the prescription PDF link in the SMS: signed and expiring, no login
  app.use('/api/auth', authRouter);
  if (options.devRoutes ?? devRoutesEnabled()) app.use('/api/dev', devRouter);
  app.use('/api', api);
  app.use('/api', function apiNotFound(_req, res) {
    res.status(404).json({ error: 'not_found' });
  });

  app.use(staticSite()); // the built web app, when dist/ exists (the container image)

  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    log.error('request_failed', err, { requestId: req.requestId, method: req.method });
    res.status(500).json({ error: 'server_error' });
  });
  return app;
}
