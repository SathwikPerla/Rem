import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env, isProd } from './config';
import { lookupHash, normalizePhone, otpCode, randomToken, safeEqual, sha256, encrypt, waNumber } from './crypto';
import { db } from './db';
import type { Doctor } from './generated/client';
import { doctorView } from './helpers';
import * as wa from './whatsapp';

const COOKIE = 'rem_session';
const SESSION_DAYS = 14;
const OTP_MINUTES = 5;
const MAX_ATTEMPTS = 5;

declare module 'express-serve-static-core' {
  interface Request {
    doctor?: Doctor;
  }
}

function cookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export async function requireDoctor(req: Request, res: Response, next: NextFunction) {
  const token = cookies(req)[COOKIE];
  if (!token) return void res.status(401).json({ error: 'login_required' });
  const s = await db.authSession.findUnique({ where: { id: sha256(token) }, include: { doctor: true } });
  if (!s || s.expiresAt < new Date()) return void res.status(401).json({ error: 'login_required' });
  req.doctor = s.doctor;
  next();
}

const allowed = (phone: string) => {
  const list = env.DOCTOR_PHONES.split(',').map((x) => normalizePhone(x.trim())).filter(Boolean);
  return list.length === 0 || list.includes(phone);
};

export const authRouter = Router();

const otpLimiter = rateLimit({ windowMs: 60 * 60_000, limit: env.NODE_ENV === 'test' ? 1000 : 10, standardHeaders: true, legacyHeaders: false });

authRouter.post('/otp/request', otpLimiter, async (req, res) => {
  const body = z.object({ phone: z.string().max(20) }).safeParse(req.body);
  const phone = body.success ? normalizePhone(body.data.phone) : null;
  if (!phone) return void res.status(400).json({ error: 'invalid_phone' });
  // Same reply for allowed and not-allowed numbers, so the list of doctors can't be probed.
  const reply = () => res.json({ ok: true, expiresInMinutes: OTP_MINUTES });
  if (!allowed(phone)) return void reply();
  const ph = lookupHash(phone);
  const recent = await db.otpCode.count({ where: { phoneHash: ph, createdAt: { gt: new Date(Date.now() - 10 * 60_000) } } });
  if (recent >= 3) return void res.status(429).json({ error: 'too_many_requests' });
  const code = otpCode();
  await db.otpCode.create({ data: { phoneHash: ph, codeHash: sha256(code + ph), expiresAt: new Date(Date.now() + OTP_MINUTES * 60_000) } });
  if (env.OTP_CHANNEL === 'whatsapp') await wa.sendOtpTemplate(waNumber(phone), code);
  else if (!isProd) console.log(`[rem] login code for ${phone.slice(0, 2)}xxxxxx${phone.slice(-2)}: ${code}`);
  reply();
});

authRouter.post('/otp/verify', async (req, res) => {
  const body = z.object({ phone: z.string().max(20), code: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  const phone = body.success ? normalizePhone(body.data.phone) : null;
  if (!body.success || !phone || !allowed(phone)) return void res.status(401).json({ error: 'invalid_code' });
  const ph = lookupHash(phone);
  const otp = await db.otpCode.findFirst({ where: { phoneHash: ph, consumed: false, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
  if (!otp || otp.attempts >= MAX_ATTEMPTS) return void res.status(401).json({ error: 'invalid_code' });
  if (!safeEqual(otp.codeHash, sha256(body.data.code + ph))) {
    await db.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    return void res.status(401).json({ error: 'invalid_code' });
  }
  const used = await db.otpCode.updateMany({ where: { id: otp.id, consumed: false }, data: { consumed: true } });
  if (!used.count) return void res.status(401).json({ error: 'invalid_code' });
  const doctor =
    (await db.doctor.findUnique({ where: { phoneHash: ph } })) ??
    (await db.doctor.create({ data: { name: 'Dr.', phoneHash: ph, phoneEnc: encrypt(phone) } }));
  const token = randomToken();
  await db.authSession.create({ data: { id: sha256(token), doctorId: doctor.id, expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) } });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: SESSION_DAYS * 86_400_000, path: '/' });
  res.json({ ok: true, doctor: doctorView(doctor) });
});

authRouter.post('/logout', async (req, res) => {
  const token = cookies(req)[COOKIE];
  if (token) await db.authSession.deleteMany({ where: { id: sha256(token) } });
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});
