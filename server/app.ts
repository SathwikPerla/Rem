import express from 'express';
import helmet from 'helmet';
import { api } from './routes';
import { authRouter } from './auth';
import { env, isProd } from './config';
import { handleInbound } from './inbound';
import { tick } from './scheduler';
import { webhook } from './webhook';
import { requireDoctor } from './auth';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());

  app.use('/webhook', webhook); // raw body: mounted before the JSON parser

  app.use(express.json({ limit: '100kb' }));
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && origin !== env.APP_ORIGIN) return void res.status(403).json({ error: 'bad_origin' });
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') return void res.sendStatus(204);
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) && !req.is('application/json') && req.headers['content-length'] !== '0') {
      return void res.status(415).json({ error: 'json_required' });
    }
    next();
  });

  app.get('/api/health', (_req, res) => void res.json({ ok: true, whatsapp: !!env.WHATSAPP_TOKEN, mode: env.WHATSAPP_TOKEN ? 'live' : 'mock', reminderSpeed: env.REMINDER_SPEED }));
  app.use('/api/auth', authRouter);

  if (!isProd) {
    // Development helpers: act as the patient/partner phone, and run the scheduler at a chosen time.
    app.post('/api/dev/inbound', requireDoctor, async (req, res) => {
      const b = (req.body ?? {}) as { from?: string; text?: string; payload?: string };
      if (!b.from) return void res.status(400).json({ error: 'from_required' });
      await handleInbound({ from: b.from, id: `dev-${Date.now()}-${Math.random().toString(36).slice(2)}`, at: new Date(), kind: b.payload ? 'button' : 'text', text: b.text ?? '', payload: b.payload });
      res.json({ ok: true });
    });
    app.post('/api/dev/tick', requireDoctor, async (req, res) => {
      const at = (req.body as { at?: string })?.at;
      await tick(at ? new Date(at) : new Date());
      res.json({ ok: true });
    });
  }

  app.use('/api', api);
  app.use('/api', (_req, res) => void res.status(404).json({ error: 'not_found' }));

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[error]', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'server_error' });
  });
  return app;
}
