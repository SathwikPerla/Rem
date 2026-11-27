import { createHmac } from 'node:crypto';
import express, { Router } from 'express';
import { env, isProd } from '../config';
import { safeEqual } from '../crypto';
import { storeWebhook } from '../inbox';
import { log } from '../log';
import { publicRoute } from './guard';

export const webhook = Router();

// Meta's one-time verification handshake.
webhook.get('/whatsapp', publicRoute, (req, res) => {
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

/**
 * Replies and delivery receipts. The signature is checked on the raw body, every message and receipt is stored in the inbox, and only then
 * does Meta get its 200 (if storing fails, Meta gets a 500 and redelivers). The worker processes the events; nothing is handled here.
 * There is no per-IP limit: the signature is the guard, and a limit would drop real events at peak.
 */
webhook.post('/whatsapp', publicRoute, express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!validSignature(raw, req.header('x-hub-signature-256'))) return void res.sendStatus(401);
  let body: unknown;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    return void res.sendStatus(200); // not something we can ever process: do not make Meta retry it
  }
  try {
    await storeWebhook(body);
  } catch (e) {
    log.error('webhook_store_failed', e);
    return void res.sendStatus(500);
  }
  res.sendStatus(200);
});
