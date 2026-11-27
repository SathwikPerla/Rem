import express from 'express';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { log } from '../log';
import { requestId } from '../session';
import { adminRoutes } from '../http/admin/index';
import { adminAuth, csrfGate } from './auth';
import { adminConfigFromEnv, type AdminConfig } from './config';
import { AdminError } from './errors';

/**
 * The super admin API, mounted at /admin-api and served only on the admin host. It is its own Express app: its own security headers,
 * CSRF gate, JSON parser and error handler, and a different login (Google IAP) from the doctor app. It has no CORS at all.
 */
export function createAdminApp(cfg: AdminConfig = adminConfigFromEnv()) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(requestId);
  app.use(csrfGate(cfg));
  app.use(express.json({ limit: '20kb' }));
  app.use(adminAuth(cfg));
  app.use(adminRoutes);
  app.use(function adminNotFound(_req, res) {
    res.status(404).json({ error: 'not_found' });
  });
  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof AdminError) return void res.status(err.status).json({ error: err.code });
    if (err instanceof ZodError) return void res.status(400).json({ error: 'invalid_request' });
    if (err instanceof SyntaxError) return void res.status(400).json({ error: 'invalid_json' });
    log.error('admin_request_failed', err, { requestId: req.requestId, method: req.method });
    res.status(500).json({ error: 'server_error' });
  });
  return app;
}
