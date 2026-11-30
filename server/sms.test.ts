import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from './config';
import { sendSms } from './sms';

const saved = { ...env };
afterEach(() => {
  Object.assign(env, saved);
  vi.unstubAllGlobals();
});
const twilio = (from = '+15005550006') => Object.assign(env, { SMS_PROVIDER: 'twilio', TWILIO_ACCOUNT_SID: 'AC123', TWILIO_AUTH_TOKEN: 'secret', TWILIO_FROM: from });

describe('SMS sender', () => {
  it('mock mode sends nothing and reports a mock success', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await sendSms('919876543210', 'hi')).toMatchObject({ ok: true, mock: true });
    expect(f).not.toHaveBeenCalled();
  });
  it('twilio without its settings refuses, without retrying', async () => {
    Object.assign(env, { SMS_PROVIDER: 'twilio', TWILIO_ACCOUNT_SID: undefined, TWILIO_AUTH_TOKEN: undefined, TWILIO_FROM: undefined });
    expect(await sendSms('919876543210', 'hi')).toMatchObject({ ok: false, error: 'twilio_not_configured', retryable: false });
  });
  it('twilio: posts To (+91...), From and Body with basic auth, and returns the message SID', async () => {
    twilio();
    const f = vi.fn(async () => new Response(JSON.stringify({ sid: 'SM1' }), { status: 201 }));
    vi.stubGlobal('fetch', f);
    expect(await sendSms('919876543210', 'Your prescription')).toEqual({ ok: true, id: 'SM1' });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from('AC123:secret').toString('base64')}`);
    const body = new URLSearchParams(String(init.body));
    expect([body.get('To'), body.get('From'), body.get('Body')]).toEqual(['+919876543210', '+15005550006', 'Your prescription']);
  });
  it('twilio: a Messaging Service SID goes as MessagingServiceSid', async () => {
    twilio('MG999');
    const f = vi.fn(async () => new Response(JSON.stringify({ sid: 'SM2' }), { status: 201 }));
    vi.stubGlobal('fetch', f);
    await sendSms('919876543210', 'x');
    const body = new URLSearchParams(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect([body.get('MessagingServiceSid'), body.get('From')]).toEqual(['MG999', null]);
  });
  it('twilio: 429 or 5xx may be retried; a 400 (e.g. unverified trial number) may not', async () => {
    twilio();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 21608, message: 'unverified number' }), { status: 400 })));
    expect(await sendSms('919876543210', 'x')).toMatchObject({ ok: false, retryable: false, error: 'Twilio 21608: unverified number' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    expect(await sendSms('919876543210', 'x')).toMatchObject({ ok: false, retryable: true });
  });
});

describe('Twilio WhatsApp', () => {
  it('prefixes both numbers with whatsapp:', async () => {
    twilio('+14155238886');
    const f = vi.fn(async () => new Response(JSON.stringify({ sid: 'SM3' }), { status: 201 }));
    vi.stubGlobal('fetch', f);
    expect(await sendSms('919876543210', 'Your prescription', true)).toEqual({ ok: true, id: 'SM3' });
    const body = new URLSearchParams(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect([body.get('To'), body.get('From')]).toEqual(['whatsapp:+919876543210', 'whatsapp:+14155238886']);
  });
});
