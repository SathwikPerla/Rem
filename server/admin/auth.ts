import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { db } from '../db';
import type { AdminRole } from '../generated/client';
import { adminCan, type AdminAction } from './policy';
import { auditAdmin } from './audit';
import type { AdminConfig } from './config';
import { googleKeys, verifyIapJwt } from './iap';

export interface AdminCtx { id: string; email: string; name: string; role: AdminRole }
declare module 'express-serve-static-core' {
  interface Request {
    /** The console user, set by adminAuth. */
    admin?: AdminCtx;
  }
}

export const IAP_HEADER = 'x-goog-iap-jwt-assertion';
/** Sent by the console's own fetch calls. A cross-site form cannot add it, and adding it from another origin needs a CORS preflight we never grant. */
export const CSRF_HEADER = 'x-rem-admin';

/**
 * CSRF (IAP authenticates with a browser cookie, so the browser attaches it to cross-site requests too):
 *  - a state-changing request must carry Origin equal to ADMIN_ORIGIN and the x-rem-admin header, and a JSON body;
 *  - no CORS headers are ever sent, so no other origin can read an answer or pass a preflight;
 *  - in production the Host must be the admin host, so the doctor domain cannot reach this API.
 */
export function csrfGate(cfg: AdminConfig): RequestHandler {
  return function csrfGate(req, res, next) {
    res.setHeader('Cache-Control', 'no-store');
    if (cfg.production && req.hostname !== new URL(cfg.origin).hostname) return void res.status(404).json({ error: 'not_found' });
    if (['GET', 'HEAD'].includes(req.method)) return next();
    if (req.headers.origin !== cfg.origin) return void res.status(403).json({ error: 'bad_origin' });
    if (req.headers[CSRF_HEADER] !== '1') return void res.status(403).json({ error: 'csrf' });
    const hasBody = req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] ?? 0) > 0;
    if (hasBody && !req.is('application/json')) return void res.status(415).json({ error: 'json_required' });
    next();
  };
}

/** Who is calling: a verified IAP header (production), or the dev fallback; then an ACTIVE AdminUser with that email. */
export function adminAuth(cfg: AdminConfig): RequestHandler {
  const keyFor = cfg.keyFor ?? googleKeys();
  return async function adminAuth(req: Request, res: Response, next: NextFunction) {
    const header = req.headers[IAP_HEADER];
    let email: string | null = null;
    if (typeof header === 'string' && header) {
      if (!cfg.iapAudience) return void res.status(503).json({ error: 'admin_disabled' });
      email = await verifyIapJwt(header, cfg.iapAudience, keyFor);
    } else if (cfg.devEmail && !cfg.production) {
      email = cfg.devEmail;
      await db.adminUser.upsert({ where: { email }, create: { email, name: 'Dev admin', role: 'SUPER_ADMIN' }, update: {} });
    } else if (cfg.production && !cfg.iapAudience) {
      return void res.status(503).json({ error: 'admin_disabled' });
    }
    // The same answer for "no valid identity", "unknown email" and "deactivated", so the API does not say who is an admin.
    const admin = email ? await db.adminUser.findUnique({ where: { email } }) : null;
    if (!admin || !admin.active) return void res.status(401).json({ error: 'not_authorized' });
    if (!admin.lastLoginAt || Date.now() - admin.lastLoginAt.getTime() > 600_000) await db.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
    req.admin = { id: admin.id, email: admin.email, name: admin.name, role: admin.role };
    next();
  };
}

/**
 * A route names its action once: router.get(path, guard('clinics.read'), handler). A denial is audited and answers 403; a read that is
 * allowed is audited as a page view (01-features 5.17). Named after the action so the matrix test can read it off the router.
 */
export function guard(action: AdminAction): RequestHandler {
  const check: RequestHandler = async (req, res, next) => {
    const admin = req.admin!;
    if (!adminCan(admin.role, action)) {
      await auditAdmin(req, 'access.denied', { metadata: { action, role: admin.role } });
      return void res.status(403).json({ error: 'forbidden' });
    }
    if (req.method === 'GET') await auditAdmin(req, 'view', { metadata: { view: action, path: req.originalUrl.split('?')[0] } });
    next();
  };
  Object.defineProperty(check, 'name', { value: `guard:${action}` });
  return check;
}
