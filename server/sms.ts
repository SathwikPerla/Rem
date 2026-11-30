import { env } from './config';
import type { SendResult } from './whatsapp';

/**
 * Plain-text SMS to an Indian mobile (91 + 10 digits). Only the outbox worker calls this.
 * mock: stored as sent and shown in the app; nothing leaves the server. twilio: sent with Twilio's Messages API, as an SMS or, with
 * `whatsapp`, on WhatsApp through Twilio (both numbers get the whatsapp: prefix; the sandbox only reaches phones that sent it "join <code>").
 * Real delivery in India through an Indian route needs a DLT-registered sender ID and template; a Twilio trial only sends to verified numbers.
 */
export async function sendSms(to: string, text: string, whatsapp = false): Promise<SendResult> {
  if (env.SMS_PROVIDER === 'mock') return { ok: true, id: `mock-sms-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, mock: true };
  const sid = env.TWILIO_ACCOUNT_SID;
  const token = env.TWILIO_AUTH_TOKEN;
  const from = env.TWILIO_FROM;
  if (!sid || !token || !from) return { ok: false, error: 'twilio_not_configured', retryable: false, timeout: false };
  const wa = whatsapp ? 'whatsapp:' : '';
  const form = new URLSearchParams({ To: `${wa}+${to.replace(/^\+/, '')}`, Body: text, ...(from.startsWith('MG') ? { MessagingServiceSid: from } : { From: `${wa}${from.replace(/^whatsapp:/, '')}` }) });
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
    if (!res.ok || !data.sid) {
      return { ok: false, error: `Twilio ${data.code ?? res.status}: ${data.message ?? `HTTP ${res.status}`}`, status: res.status, retryable: res.status === 429 || res.status >= 500, timeout: false };
    }
    return { ok: true, id: data.sid };
  } catch (e) {
    const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    return { ok: false, error: e instanceof Error ? e.message : String(e), retryable: true, timeout };
  }
}
