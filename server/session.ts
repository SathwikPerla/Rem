import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Account } from './accounts';
import { env, isProd } from './config';
import { lookupHash, maskPhone, otpCode, randomToken, safeEqual, sha256 } from './crypto';
import { db } from './db';
import { log } from './log';
import { enqueue } from './outbox';
import type { Ctx } from './policy';

export const COOKIE = 'rem_session';
const SESSION_DAYS = 14;
export const OTP_MINUTES = 5;
const MAX_ATTEMPTS = 5;

declare module 'express-serve-static-core' {
  interface Request {
    /** The logged-in user, their clinic and role. Set by requireAuth. */
    ctx?: Ctx;
    requestId: string;
  }
}

/** Gives every request an id (also returned as X-Request-Id) so a log line, an audit row and a bug report can be tied together. */
export function requestId(req: Request, res: Response, next: NextFunction) {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
}

function cookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** The session behind this request's cookie, with the member's current role. Null if there is none, it expired, or the membership ended. */
async function sessionOf(req: Request): Promise<Ctx | null> {
  const token = cookies(req)[COOKIE];
  if (!token) return null;
  const s = await db.authSession.findUnique({ where: { id: sha256(token) }, include: { user: true, clinic: true } });
  if (!s || s.revokedAt || s.expiresAt < new Date() || s.user.status !== 'ACTIVE' || !s.clinic) return null;
  if (s.clinic.status !== 'ACTIVE' && s.clinic.status !== 'PENDING') return null;
  // Checked on every request, so removing a member locks them out at once.
  const m = await db.membership.findUnique({ where: { userId_clinicId: { userId: s.userId, clinicId: s.clinic.id } } });
  if (!m || m.status !== 'ACTIVE') return null;
  return { user: s.user, clinic: s.clinic, role: m.role, sessionId: s.id, requestId: req.requestId };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const ctx = await sessionOf(req);
  if (!ctx) return void res.status(401).json({ error: 'login_required' });
  req.ctx = ctx;
  next();
}

/** For routes that work with or without a session (logout). */
export const optionalSession = (req: Request) => sessionOf(req);

// ───────────────────────────── login codes ─────────────────────────────

/** The demo phone (DEMO_LOGIN_PHONE + DEMO_LOGIN_CODE): a fixed code, nothing sent. */
const isDemoPhone = (phone: string) => !!env.DEMO_LOGIN_PHONE && !!env.DEMO_LOGIN_CODE && phone === env.DEMO_LOGIN_PHONE;
/** Wrong demo codes in the last 10 minutes: the fixed code cannot be guessed by trying (10 tries, then wait). */
let demoMisses: number[] = [];
export const resetDemoLogin = () => { demoMisses = []; };

/** Show the login code on the login screen: only when codes are not really sent (OTP_CHANNEL=console) and never in production. */
export const showLoginCode = (prod: boolean = isProd) => env.SHOW_LOGIN_CODE === 'true' || (env.OTP_CHANNEL === 'console' && !prod);

/** Creates and sends a login code. Returns false when the phone asked too often; otherwise the code itself when it is shown on screen. */
export async function sendLoginCode(phone: string): Promise<false | { code?: string }> {
  if (isDemoPhone(phone)) return showLoginCode() ? { code: env.DEMO_LOGIN_CODE } : {};
  const ph = lookupHash(phone);
  const recent = await db.otpCode.count({ where: { phoneHash: ph, createdAt: { gt: new Date(Date.now() - 10 * 60_000) } } });
  if (recent >= 3) return false;
  const code = otpCode();
  await db.otpCode.create({ data: { phoneHash: ph, codeHash: sha256(code + ph), expiresAt: new Date(Date.now() + OTP_MINUTES * 60_000) } });
  // Queued like every other message; the worker sends it with the authentication template.
  if (env.OTP_CHANNEL === 'whatsapp') await enqueue({ to: { phone }, language: 'en', class: 'otp', side: 'doctor', text: 'Rem login code', template: { name: 'otp', params: [code] }, expiresAt: new Date(Date.now() + OTP_MINUTES * 60_000) });
  else if (!isProd) log.devLoginCode(maskPhone(phone), code);
  return showLoginCode() ? { code } : {};
}

/** Checks a login code: five tries, expires, works once. */
export async function consumeLoginCode(phone: string, code: string): Promise<boolean> {
  if (isDemoPhone(phone)) {
    const now = Date.now();
    demoMisses = demoMisses.filter((t) => now - t < 10 * 60_000);
    if (demoMisses.length >= 10) return false;
    if (safeEqual(code, env.DEMO_LOGIN_CODE!)) return true;
    demoMisses.push(now);
    return false;
  }
  const ph = lookupHash(phone);
  const otp = await db.otpCode.findFirst({ where: { phoneHash: ph, consumed: false, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
  if (!otp || otp.attempts >= MAX_ATTEMPTS) return false;
  if (!safeEqual(otp.codeHash, sha256(code + ph))) {
    await db.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    return false;
  }
  const used = await db.otpCode.updateMany({ where: { id: otp.id, consumed: false }, data: { consumed: true } });
  return used.count === 1;
}

// ───────────────────────────── sessions ─────────────────────────────

export async function startSession(res: Response, a: Account): Promise<string> {
  const token = randomToken();
  const id = sha256(token);
  await db.authSession.create({ data: { id, userId: a.user.id, clinicId: a.clinic.id, expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) } });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: SESSION_DAYS * 86_400_000, path: '/' });
  return id;
}

export async function endSession(req: Request, res: Response) {
  const token = cookies(req)[COOKIE];
  if (token) await db.authSession.deleteMany({ where: { id: sha256(token) } });
  res.clearCookie(COOKIE, { path: '/' });
}
