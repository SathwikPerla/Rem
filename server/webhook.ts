import { createHmac } from 'node:crypto';
import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env, isProd } from './config';
import { safeEqual } from './crypto';
import { db } from './db';
import { handleInbound } from './inbound';
import { parseWebhook } from './whatsapp';

export const webhook = Router();

webhook.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false }));

// Meta's one-time verification handshake.
webhook.get('/whatsapp', (req, res) => {
  const { 'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': challenge } = req.query as Record<string, string | undefined>;
  if (mode === 'subscribe' && token && env.WHATSAPP_VERIFY_TOKEN && safeEqual(token, env.WHATSAPP_VERIFY_TOKEN) && challenge) return void res.status(200).type('text/plain').send(challenge);
  res.sendStatus(403);
});

export function validSignature(raw: Buffer, header: string | undefined): boolean {
  if (!env.WHATSAPP_APP_SECRET) return !isProd; // unsigned requests are only tolerated in development
  if (!header?.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', env.WHATSAPP_APP_SECRET).update(raw).digest('hex');
  return safeEqual(header.slice(7), expected);
}

/** Replies and delivery receipts. The raw body is needed to check Meta's signature. */
webhook.post('/whatsapp', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!validSignature(raw, req.header('x-hub-signature-256'))) return void res.sendStatus(401);
  res.sendStatus(200); // answer fast; Meta retries slow endpoints
  let body: unknown;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    return;
  }
  const { messages, statuses } = parseWebhook(body);
  void (async () => {
    for (const st of statuses) {
      await db.message.updateMany({ where: { waMessageId: st.id }, data: { status: st.status, error: st.error } }).catch(() => undefined);
    }
    for (const m of messages) await handleInbound(m).catch((e) => console.error('[inbound]', e instanceof Error ? e.message : e));
  })();
});
