import { LANGS, type Lang } from '@rem/core';
import { z } from 'zod';

import { DEV_DATABASE_URL, loadDotEnv } from './dbDefaults';

loadDotEnv();

const Env = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(8787),
  /** PostgreSQL connection string. */
  DATABASE_URL: z.string().default(DEV_DATABASE_URL),
  /** 32 bytes, base64. Encrypts phone numbers and transcripts. */
  DATA_KEY: z.string().optional(),
  /** Any long random string. Keyed hash for phone lookups. */
  HASH_KEY: z.string().optional(),
  /** Mounts /api/dev/* (act as a patient, run the scheduler). Never in production. */
  ENABLE_DEV_ROUTES: z.enum(['true', 'false']).default('false'),
  /** Address the server binds to. 0.0.0.0 so it is reachable inside a container. */
  HOST: z.string().default('0.0.0.0'),
  /** Origin of the web app, for CORS and cookies (e.g. https://rem.example.com). */
  APP_ORIGIN: z.string().default('http://127.0.0.1:5173'),
  /** console = print the OTP to the server log (development); whatsapp = send via an authentication template. */
  OTP_CHANNEL: z.enum(['console', 'whatsapp']).default('console'),
  /** Free hosting with a single service (e.g. Render free): run the worker's jobs inside the API process. Normally the worker is its own process. */
  /** Proxies in front of the server (to find the visitor's real IP for rate limits). 1 = Render/Railway/Cloud Run alone; 2 = behind Vercel's rewrite too. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  RUN_WORKER_IN_API: z.enum(['true', 'false']).default('false'),
  /**
   * Demo login for a hosted demo (hackathon judges): this one 10-digit phone logs in with the fixed 6-digit DEMO_LOGIN_CODE, and no code is
   * sent. Every other phone is unchanged. Allowed in production on purpose; leave both unset for real clinics.
   */
  DEMO_LOGIN_PHONE: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^[6-9]\d{9}$/).optional()),
  DEMO_LOGIN_CODE: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^\d{6}$/).optional()),

  /**
   * Hosted demo only: show the login code on the login screen, in production too. Anyone with the link can then log in with any number and
   * see that account's data, so use it with made-up patients only.
   */
  SHOW_LOGIN_CODE: z.enum(['true', 'false']).default('false'),

  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_GRAPH_VERSION: z.string().default('v23.0'),
  /** Prefix of the approved message templates (see docs/WHATSAPP_TEMPLATES.md). */
  WHATSAPP_TEMPLATE_PREFIX: z.string().default('rem_'),

  /** How the patient gets the confirmed prescription: sms = one SMS with the prescription and a private link to the PDF (consent and reminders stay on
   * WhatsApp); whatsapp = the PDF as a WhatsApp document after the plan. */
  RX_CHANNEL: z.enum(['sms', 'whatsapp']).default('sms'),
  /** SMS sending. mock = the SMS is stored and shown in the app but nothing leaves the server; twilio = sent with the Twilio settings below. */
  SMS_PROVIDER: z.enum(['mock', 'twilio']).default('mock'),
  /** Twilio (console.twilio.com → Account info). TWILIO_FROM is your Twilio phone number (+1...) or a Messaging Service SID (MG...). */
  TWILIO_ACCOUNT_SID: z.preprocess((v) => (v === '' ? undefined : v), z.string().startsWith('AC').optional()),
  TWILIO_AUTH_TOKEN: z.preprocess((v) => (v === '' ? undefined : v), z.string().optional()),
  TWILIO_FROM: z.preprocess((v) => (v === '' ? undefined : v), z.string().optional()),
  /** How Twilio delivers the prescription message: a plain SMS, or WhatsApp through Twilio (the sandbox number is +14155238886). */
  TWILIO_CHANNEL: z.enum(['sms', 'whatsapp']).default('sms'),
  /** Days the PDF link in the prescription SMS keeps working. */
  RX_LINK_DAYS: z.coerce.number().min(1).max(365).default(30),

  /** Languages whose templates are generated for Meta submission and may be sent outside the 24-hour window (e.g. en,hi). A language not listed here gets session messages only. */
  PILOT_LANGUAGES: z.string().default('en,hi'),
  /** Fixed privacy-notice link inside the consent text. Changing it changes the template text, which needs a new Meta review. */
  PRIVACY_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().url().optional()),
  /** Who to write to with a privacy complaint (shown in "Help & privacy"). */
  GRIEVANCE_CONTACT: z.string().default('grievance@rem.health'),
  /** The WhatsApp number patients scan to connect (digits with country code, no +): the QR opens wa.me/<number>?text=JOIN <code>. */
  WHATSAPP_DISPLAY_NUMBER: z.string().optional(),
  /** At least this long between two messages to the same person (WhatsApp pair rate limit). Emergency replies ignore it. */
  OUTBOX_SPACING_MS: z.coerce.number().min(0).default(6000),
  /** Per-sender sending rate. Emergency replies ignore it. */
  WHATSAPP_MAX_PER_SECOND: z.coerce.number().min(1).default(80),

  /** Web push for the doctor app (`npx web-push generate-vapid-keys`). Without them, push is simply off. The subject is a mailto: or https: contact for the push services. */
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default('mailto:support@rem.health'),

  /** The Rem on-call number (10 digits) that gets a `doctor_alert` when a P0 is not acknowledged within 30 minutes of clinic hours. */
  OPS_ALERT_PHONE: z.string().optional(),
  /** Bearer token for /metrics and /ops/alerts (ops only). Without it both answer 404. */
  OPS_METRICS_TOKEN: z.string().min(24).optional(),

  /** Doctor dictation: `browser` = Chrome's built-in speech (default), `wispr` = Wispr Flow, `sarvam` = Sarvam AI (Saaras v4), both through POST /api/transcribe. Keys never reach the browser. */
  STT_PROVIDER: z.enum(['browser', 'wispr', 'sarvam']).default('browser'),
  SARVAM_API_KEY: z.string().optional(),
  /** Sarvam output: `translit` (default, Latin letters, what the parser reads), or transcribe | codemix | verbatim | translate. */
  SARVAM_STT_MODE: z.enum(['transcribe', 'translate', 'verbatim', 'translit', 'codemix']).default('translit'),
  WISPR_API_KEY: z.string().optional(),
  /** Wispr Flow API base URL (the official one by default). */
  WISPR_API_URL: z.string().default('https://platform-api.wisprflow.ai/api/v1/dash'),

  /** Optional: Google Cloud Text-to-Speech API key for voice notes in Indian languages. */
  GOOGLE_TTS_API_KEY: z.string().optional(),

  /** Speeds up reminder timing for live testing: 60 = repeat every 15 s, missed after 2 min. */
  REMINDER_SPEED: z.coerce.number().min(1).max(600).default(1),
  /** The plan is held on the server this long after the doctor confirms, so "undo" works (PRODUCT_PLAN decision 9). */
  UNDO_HOLD_MS: z.coerce.number().min(0).default(10_000),

  /** Server-side dictation parsing (PRODUCT_PLAN F10). The key never reaches the browser. With no key the rule parser alone is used. */
  LLM_PROVIDER: z.enum(['none', 'anthropic', 'openai', 'gemini']).default('none'),
  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().default('claude-sonnet-5-5'),
  /** Only for an OpenAI-compatible provider. */
  LLM_BASE_URL: z.string().optional(),
});

export const env = Env.parse(process.env);

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/;

/**
 * Fail safe: the server counts as production when NODE_ENV says so, when it runs on Cloud Run (K_SERVICE), or when NODE_ENV was
 * left unset while the app is served from a real address. A container that forgets NODE_ENV=production therefore still refuses to
 * boot with the development key or dev routes, instead of silently running in development mode.
 */
export const isProduction = (e: { NODE_ENV: string; APP_ORIGIN?: string }, raw: { NODE_ENV?: string; K_SERVICE?: string } = process.env): boolean =>
  e.NODE_ENV === 'production' || !!raw.K_SERVICE || (!raw.NODE_ENV && !!e.APP_ORIGIN && !LOCAL_ORIGIN.test(e.APP_ORIGIN));

export const isProd = isProduction(env);

/** Dev routes exist only when asked for explicitly, and never in production. */
export const devRoutesEnabled = (e: { NODE_ENV: string; APP_ORIGIN?: string; ENABLE_DEV_ROUTES: string } = env): boolean => !isProduction(e) && e.ENABLE_DEV_ROUTES === 'true';
export const pilotLanguages = (e: { PILOT_LANGUAGES: string } = env): Lang[] =>
  e.PILOT_LANGUAGES.split(',').map((x) => x.trim()).filter((x): x is Lang => (LANGS as string[]).includes(x));
export const whatsappLive = !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);

if (isProd) {
  const missing = ['DATA_KEY', 'HASH_KEY', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN', 'PRIVACY_URL'].filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`Missing required settings for production: ${missing.join(', ')}`);
  const devOnly = ['ENABLE_DEV_ROUTES'].filter((k) => process.env[k] && process.env[k] !== 'false');
  if (devOnly.length) throw new Error(`Development-only settings must not be set in production: ${devOnly.join(', ')}`);
}
