import { createRequire } from 'node:module';
import type { PushSubscription } from 'web-push';
import { env } from './config';
import { decrypt, encrypt } from './crypto';
import { db } from './db';
import { log } from './log';
import type { Ctx } from './policy';

// web-push is CommonJS: load it the way Node itself does, so it works under tsx, vitest and a compiled build.
const webpush = createRequire(import.meta.url)('web-push') as typeof import('web-push');

/**
 * Web push to the doctor's phone or browser (PRODUCT_PLAN 4.3, 9). The payload carries no patient data, ever: a PWA cannot hide a
 * notification on the lock screen, so the text is one of a few fixed sentences chosen by `kind`. sendPush takes a kind, not text,
 * so a caller cannot put a name or a message into a notification.
 *
 * P2b's escalation plugs in here: its notifier calls sendPush(userId, { kind: 'urgent' }) for the owner (or the away delegate's own login).
 */
export type PushKind = 'urgent' | 'questions' | 'test';
export interface PushPayload { kind: PushKind }

export const PUSH_TEXT: Record<PushKind, { title: string; body: string }> = {
  urgent: { title: 'Rem', body: 'Urgent message from a patient — open Rem' },
  questions: { title: 'Rem', body: 'New messages from patients — open Rem' },
  test: { title: 'Rem', body: 'Notifications are on for this device.' },
};

export const pushEnabled = (): boolean => !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
export const vapidPublicKey = (): string | null => env.VAPID_PUBLIC_KEY ?? null;

/** What actually delivers one notification. Replaced in tests so no push service is ever called. */
export type PushTransport = (sub: PushSubscription, body: string, opts: { TTL: number; urgency: 'high' | 'normal' }) => Promise<void>;
const realTransport: PushTransport = async (sub, body, opts) => {
  await webpush.sendNotification(sub, body, { ...opts, vapidDetails: { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY!, privateKey: env.VAPID_PRIVATE_KEY! } });
};
let transport: PushTransport = realTransport;
export const setPushTransport = (t: PushTransport | null) => void (transport = t ?? realTransport);

export interface DeviceSubscription { endpoint: string; keys: { p256dh: string; auth: string } }

const endpointOf = (token: string): string | null => {
  try {
    return (JSON.parse(decrypt(token)) as DeviceSubscription).endpoint;
  } catch {
    return null;
  }
};

/** Remembers this browser for this login session. The subscription (it can push to the device) is stored encrypted. Registering again replaces the old entry. */
export async function registerDevice(ctx: Pick<Ctx, 'user' | 'sessionId'>, sub: DeviceSubscription): Promise<void> {
  const mine = await db.deviceToken.findMany({ where: { sessionId: ctx.sessionId, revokedAt: null } });
  const same = mine.find((t) => endpointOf(t.token) === sub.endpoint);
  if (same) {
    await db.deviceToken.update({ where: { id: same.id }, data: { token: encrypt(JSON.stringify(sub)), lastSeenAt: new Date() } });
    return;
  }
  await db.deviceToken.create({ data: { userId: ctx.user.id, sessionId: ctx.sessionId, platform: 'WEB', token: encrypt(JSON.stringify(sub)) } });
}

export async function removeDevice(ctx: Pick<Ctx, 'user'>, endpoint: string): Promise<number> {
  const mine = await db.deviceToken.findMany({ where: { userId: ctx.user.id, revokedAt: null } });
  const ids = mine.filter((t) => endpointOf(t.token) === endpoint).map((t) => t.id);
  return (await db.deviceToken.updateMany({ where: { id: { in: ids } }, data: { revokedAt: new Date() } })).count;
}

export const deviceCount = (ctx: Pick<Ctx, 'user'>) => db.deviceToken.count({ where: { userId: ctx.user.id, revokedAt: null, session: { revokedAt: null, expiresAt: { gt: new Date() } } } });

/** A push service answers 404 or 410 once the browser has dropped the subscription: such a device is revoked, not retried. */
const gone = (e: unknown) => typeof e === 'object' && e !== null && 'statusCode' in e && (e.statusCode === 404 || e.statusCode === 410);

/** Sends one fixed notification to every device the user has logged in on. Returns how many were accepted by the push service. */
export async function sendPush(userId: string, payload: PushPayload): Promise<{ sent: number }> {
  if (!pushEnabled() && transport === realTransport) return { sent: 0 };
  const text = PUSH_TEXT[payload.kind];
  const body = JSON.stringify({ kind: payload.kind, ...text, tag: payload.kind, url: '/inbox' });
  const devices = await db.deviceToken.findMany({ where: { userId, revokedAt: null, session: { revokedAt: null, expiresAt: { gt: new Date() } } } });
  let sent = 0;
  for (const d of devices) {
    let sub: DeviceSubscription;
    try {
      sub = JSON.parse(decrypt(d.token)) as DeviceSubscription;
    } catch {
      continue;
    }
    try {
      await transport(sub, body, { TTL: payload.kind === 'urgent' ? 3600 : 6 * 3600, urgency: payload.kind === 'urgent' ? 'high' : 'normal' });
      sent++;
    } catch (e) {
      if (gone(e)) await db.deviceToken.update({ where: { id: d.id }, data: { revokedAt: new Date() } });
      else log.error('push_failed', e, { deviceId: d.id });
    }
  }
  return { sent };
}
