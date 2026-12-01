import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { acceptInvite, canLogIn, loginAccount, type Account } from '../accounts';
import { audit, auditAnonymous } from '../audit';
import { env } from '../config';
import { normalizePhone } from '../crypto';
import { doctorView } from '../helpers';
import { consumeLoginCode, endSession, optionalSession, OTP_MINUTES, sendLoginCode, startSession } from '../session';
import { publicRoute } from './guard';

export const authRouter = Router();

// A demo that shows the code gets a higher limit: judges on one Wi-Fi share an IP.
const otpLimiter = rateLimit({ windowMs: 60 * 60_000, limit: env.NODE_ENV === 'test' ? 1000 : env.SHOW_LOGIN_CODE === 'true' ? 200 : 10, standardHeaders: true, legacyHeaders: false });
const phoneOf = (x: unknown) => (typeof x === 'string' ? normalizePhone(x) : null);

authRouter.post('/otp/request', publicRoute, otpLimiter, async (req, res) => {
  const body = z.object({ phone: z.string().max(20) }).safeParse(req.body);
  const phone = body.success ? normalizePhone(body.data.phone) : null;
  if (!phone) return void res.status(400).json({ error: 'invalid_phone' });
  // Same reply for members and strangers, so the list of doctors can't be probed.
  const reply = (code?: string) => res.json({ ok: true, expiresInMinutes: OTP_MINUTES, ...(code ? { code } : {}) });
  if (!(await canLogIn(phone))) return void reply();
  const sent = await sendLoginCode(phone);
  if (!sent) return void res.status(429).json({ error: 'too_many_requests' });
  // Local setups, and hosted demos with SHOW_LOGIN_CODE=true, show the code on the login screen.
  reply(sent.code);
});

async function signedIn(req: Request, res: Response, a: Account) {
  await startSession(res, a);
  await auditAnonymous(req, { actorType: 'USER', actorId: a.user.id, clinicId: a.clinic.id, action: 'auth.login', metadata: { role: a.role } });
  res.json({ ok: true, doctor: doctorView(a.user, a.clinic), role: a.role });
}

authRouter.post('/otp/verify', publicRoute, async (req, res) => {
  const body = z.object({ phone: z.string().max(20), code: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  const phone = body.success ? normalizePhone(body.data.phone) : null;
  if (!body.success || !phone || !(await consumeLoginCode(phone, body.data.code))) return void res.status(401).json({ error: 'invalid_code' });
  const account = await loginAccount(phone);
  if (account === 'invite_pending') return void res.status(409).json({ error: 'invite_pending' });
  if (!account) return void res.status(401).json({ error: 'invalid_code' });
  await signedIn(req, res, account);
});

/** An invited phone joins a clinic: its own login code plus the invite token. */
authRouter.post('/invites/accept', publicRoute, async (req, res) => {
  const body = z.object({ phone: z.string().max(20), code: z.string().regex(/^\d{6}$/), token: z.string().min(20).max(100), name: z.string().trim().max(80).optional() }).safeParse(req.body);
  const phone = body.success ? phoneOf(body.data.phone) : null;
  if (!body.success || !phone || !(await consumeLoginCode(phone, body.data.code))) return void res.status(401).json({ error: 'invalid_code' });
  const r = await acceptInvite(body.data.token, phone, body.data.name);
  if (!r.ok) return void res.status(r.error === 'invalid_invite' ? 404 : 409).json({ error: r.error });
  await audit({ actorType: 'USER', actorId: r.account.user.id, clinicId: r.account.clinic.id, action: 'invite.accept', targetType: 'Invite', targetId: r.inviteId, requestId: req.requestId, metadata: { role: r.account.role, newUser: r.created } });
  await signedIn(req, res, r.account);
});

authRouter.post('/logout', publicRoute, async (req, res) => {
  const ctx = await optionalSession(req);
  await endSession(req, res);
  if (ctx) await auditAnonymous(req, { actorType: 'USER', actorId: ctx.user.id, clinicId: ctx.clinic.id, action: 'auth.logout' });
  res.json({ ok: true });
});
