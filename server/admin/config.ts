import { z } from 'zod';
import { devRoutesEnabled, isProd } from '../config';

/** Settings of the super admin console (PRODUCT_PLAN 7). Read once; tests pass their own AdminConfig to createAdminApp. */
const Env = z.object({
  /** Origin of the admin console (https://admin.<domain>). Mutating requests must come from exactly this origin. */
  ADMIN_ORIGIN: z.string().default('http://127.0.0.1:5176'),
  /** The IAP audience: /projects/<number>/global/backendServices/<id>. Without it the admin API refuses every request in production. */
  IAP_AUDIENCE: z.string().optional(),
  /** Development only (needs ENABLE_DEV_ROUTES=true): act as this admin without Google IAP. Never honoured in production. */
  ADMIN_DEV_EMAIL: z.string().email().optional(),
  /** Estimated WhatsApp price in paise per message (PRODUCT_PLAN 15: about 11.5 to 14.5 paise). Re-check against Meta's rate card. */
  WA_RATE_UTILITY_PAISE: z.coerce.number().min(0).default(13),
  WA_RATE_SERVICE_PAISE: z.coerce.number().min(0).default(13),
  WA_RATE_AUTH_PAISE: z.coerce.number().min(0).default(13),
});

export interface AdminConfig {
  origin: string;
  production: boolean;
  iapAudience?: string;
  /** Set only outside production with ENABLE_DEV_ROUTES=true. */
  devEmail?: string;
  rates: { utility: number; service: number; auth: number };
  /** Google's public IAP keys; tests replace it. */
  keyFor?: (kid: string) => Promise<import('node:crypto').KeyObject | null>;
}

export function adminConfigFromEnv(raw: NodeJS.ProcessEnv = process.env): AdminConfig {
  const e = Env.parse(raw);
  return {
    origin: e.ADMIN_ORIGIN.replace(/\/$/, ''),
    production: isProd,
    iapAudience: e.IAP_AUDIENCE,
    devEmail: !isProd && devRoutesEnabled() ? e.ADMIN_DEV_EMAIL?.toLowerCase() : undefined,
    rates: { utility: e.WA_RATE_UTILITY_PAISE, service: e.WA_RATE_SERVICE_PAISE, auth: e.WA_RATE_AUTH_PAISE },
  };
}
