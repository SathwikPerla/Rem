import { push } from './client';

/**
 * Web push for this browser (PRODUCT_PLAN 4.3). The notification text is fixed by the server and carries no patient data.
 * Needs the service worker (registered in main.tsx in production builds) and a VAPID key on the server.
 */
export const pushSupported = (): boolean => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const pushPermission = (): NotificationPermission | 'unsupported' => (pushSupported() ? Notification.permission : 'unsupported');

/** The server's VAPID public key is URL-safe base64; the browser wants bytes. */
export function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export type EnableResult = 'enabled' | 'denied' | 'unsupported' | 'not_configured' | 'failed';

export async function enablePush(): Promise<EnableResult> {
  if (!pushSupported()) return 'unsupported';
  const cfg = await push.config();
  if (!cfg.ok || !cfg.data.enabled || !cfg.data.publicKey) return 'not_configured';
  if ((await Notification.requestPermission()) !== 'granted') return 'denied';
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(cfg.data.publicKey) }));
    const r = await push.register(sub.toJSON());
    return r.ok ? 'enabled' : 'failed';
  } catch {
    return 'failed';
  }
}

export const PUSH_RESULT_TEXT: Record<EnableResult, string> = {
  enabled: 'Notifications are on for this device.',
  denied: 'Notifications are blocked. Allow them for Rem in your browser settings, then try again.',
  unsupported: 'This browser cannot show notifications. On a phone, add Rem to your home screen first.',
  not_configured: 'Notifications are not set up on the server yet.',
  failed: 'Could not turn notifications on. Please try again.',
};
