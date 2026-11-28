import { Router, type RequestHandler } from 'express';
import { auditRequest } from '../audit';
import { can, type Action } from '../policy';
import { requireAuth } from '../session';

/**
 * The one way a route declares who may call it: `router.get(path, guard('patient.list'), handler)`.
 * It asks can() for the role-level answer, records a denial in the audit log, and answers 403. Rules that depend on the
 * record (another clinic, patient sharing) are checked in the handler with can(ctx, action, resource).
 * The function is named after its action so the authorization-matrix test can read it off the router.
 */
export function guard(action: Action): RequestHandler {
  const check: RequestHandler = async (req, res, next) => {
    const d = can(req.ctx!, action);
    if (d.allow) return void next();
    await auditRequest(req, 'access.denied', { metadata: { action, reason: d.reason } });
    res.status(403).json({ error: 'forbidden' });
  };
  Object.defineProperty(check, 'name', { value: `guard:${action}` });
  return check;
}

/** Marks a route that needs no login (health, login, webhooks). The matrix test requires every such route to say so. */
export const publicRoute: RequestHandler = function publicRoute(_req, _res, next) {
  next();
};

/** A router whose every route needs a logged-in member. The session is checked once here; each route then names its own action. */
export function authedRouter(): Router {
  const r = Router();
  r.use(requireAuth);
  return r;
}
