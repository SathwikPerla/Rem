import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { env, isProd } from './config';
import { log } from './log';

// Development fallbacks keep the server runnable out of the box; production refuses to start without real keys (config.ts).
const DEV_DATA_KEY = createHash('sha256').update('rem-dev-data-key').digest();
const dataKey = env.DATA_KEY ? Buffer.from(env.DATA_KEY, 'base64') : DEV_DATA_KEY;
if (dataKey.length !== 32) throw new Error('DATA_KEY must be 32 bytes, base64-encoded');
const hashKey = env.HASH_KEY || 'rem-dev-hash-key';
if (!env.DATA_KEY && !isProd) log.warn('data_key_missing', { detail: 'using a development key; do not use with real patient data' });

/** AES-256-GCM. Output: v1.<iv>.<tag>.<ciphertext>, base64url. */
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', dataKey, iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), body.toString('base64url')].join('.');
}

export function decrypt(blob: string): string {
  const [v, iv, tag, body] = blob.split('.');
  if (v !== 'v1' || !iv || !tag || body === undefined) throw new Error('Bad ciphertext');
  const d = createDecipheriv('aes-256-gcm', dataKey, Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8');
}

/** Keyed hash for looking up a phone number without storing it in clear. */
export function lookupHash(value: string): string {
  return createHmac('sha256', hashKey).update(value).digest('hex');
}

/** Keyed signature (base64url, 16 bytes) for links that must not be guessable or editable, e.g. the prescription PDF link in an SMS. */
export const sign = (value: string) => createHmac('sha256', `link:${hashKey}`).update(value).digest().subarray(0, 16).toString('base64url');

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');
export const otpCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Indian mobile → 10 digits, or null. */
export function normalizePhone(input: string): string | null {
  const d = input.replace(/\D/g, '');
  const m = d.match(/^(?:91|0)?([6-9]\d{9})$/);
  return m ? m[1] : null;
}

/** WhatsApp wants country code without "+". */
export const waNumber = (tenDigits: string) => `91${tenDigits}`;

export function maskPhone(tenDigits: string): string {
  return `${tenDigits.slice(0, 2)}xxxxxx${tenDigits.slice(-2)}`;
}
