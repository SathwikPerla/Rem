import { z } from 'zod';

try {
  process.loadEnvFile('.env');
} catch {
  /* no .env file: rely on the environment */
}

// Dose times are clinic-local (India) regardless of where the server runs.
process.env.TZ = process.env.TZ || 'Asia/Kolkata';

const Env = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(8787),
  DATABASE_URL: z.string().default('file:./server/data/rem.db'),
  /** 32 bytes, base64. Encrypts phone numbers and transcripts. */
  DATA_KEY: z.string().optional(),
  /** Any long random string. Keyed hash for phone lookups. */
  HASH_KEY: z.string().optional(),
  /** Comma-separated 10-digit numbers allowed to log in as doctors. Empty = anyone (development only). */
  DOCTOR_PHONES: z.string().default(''),
  /** Origin of the web app, for CORS and cookies (e.g. https://rem.example.com). */
  APP_ORIGIN: z.string().default('http://127.0.0.1:5173'),
  /** console = print the OTP to the server log (development); whatsapp = send via an authentication template. */
  OTP_CHANNEL: z.enum(['console', 'whatsapp']).default('console'),

  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_GRAPH_VERSION: z.string().default('v23.0'),
  /** Prefix of the approved message templates (see docs/WHATSAPP_TEMPLATES.md). */
  WHATSAPP_TEMPLATE_PREFIX: z.string().default('rem_'),

  /** Optional: Google Cloud Text-to-Speech API key for voice notes in Indian languages. */
  GOOGLE_TTS_API_KEY: z.string().optional(),

  /** Speeds up reminder timing for live testing: 60 = repeat every 15 s, missed after 2 min. */
  REMINDER_SPEED: z.coerce.number().min(1).max(600).default(1),
});

export const env = Env.parse(process.env);
export const isProd = env.NODE_ENV === 'production';
export const whatsappLive = !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);

if (isProd) {
  const missing = ['DATA_KEY', 'HASH_KEY', 'DOCTOR_PHONES', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN'].filter(
    (k) => !process.env[k],
  );
  if (missing.length) throw new Error(`Missing required settings for production: ${missing.join(', ')}`);
}
