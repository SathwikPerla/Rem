import { Router } from 'express';
import { z } from 'zod';
import { auditRequest } from '../audit';
import { pushEnabled, registerDevice, removeDevice, sendPush, vapidPublicKey } from '../push';
import { guard } from './guard';

/** Registering this browser for push (PRODUCT_PLAN 4.3). Payloads carry no patient data (see push.ts). */
export const pushRouter = Router();

const Sub = z.object({ endpoint: z.url().max(1000), keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(10).max(100) }) });

pushRouter.get('/push/config', guard('push.manage'), (_req, res) => void res.json({ enabled: pushEnabled(), publicKey: vapidPublicKey() }));

pushRouter.post('/push/devices', guard('push.manage'), async (req, res) => {
  if (!pushEnabled()) return void res.status(503).json({ error: 'push_not_configured' });
  const body = z.object({ subscription: Sub }).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  await registerDevice(req.ctx!, body.data.subscription);
  await auditRequest(req, 'push.register');
  res.status(201).json({ ok: true });
});

pushRouter.delete('/push/devices', guard('push.manage'), async (req, res) => {
  const body = z.object({ endpoint: z.string().max(1000) }).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  await removeDevice(req.ctx!, body.data.endpoint);
  res.json({ ok: true });
});

/** "Send me a test": proves this device gets notifications. The text is the fixed test sentence. */
pushRouter.post('/push/test', guard('push.manage'), async (req, res) => {
  res.json(await sendPush(req.ctx!.user.id, { kind: 'test' }));
});
