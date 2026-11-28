import { createPublicKey, verify, type KeyObject, type webcrypto } from 'node:crypto';

type Jwk = webcrypto.JsonWebKey & { kid?: string };

/**
 * Verifies the signed header Google Identity-Aware Proxy adds to every request (`x-goog-iap-jwt-assertion`):
 * ES256 only, signed by one of Google's published keys, issuer IAP, our audience, not expired.
 * https://cloud.google.com/iap/docs/signed-headers-howto
 */
export const IAP_KEYS_URL = 'https://www.gstatic.com/iap/verify/public_key-jwk';
const ISSUER = 'https://cloud.google.com/iap';
const SKEW_S = 60;

export type KeyFor = (kid: string) => Promise<KeyObject | null>;

const b64 = (s: string) => Buffer.from(s, 'base64url');
const json = (s: string): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(b64(s).toString('utf8'));
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/** Returns the verified email, or null for anything wrong with the token. Never throws. */
export async function verifyIapJwt(token: string, audience: string, keyFor: KeyFor, nowMs = Date.now()): Promise<string | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const header = json(parts[0]);
    const claims = json(parts[1]);
    if (!header || !claims || header.alg !== 'ES256' || typeof header.kid !== 'string') return null;
    const key = await keyFor(header.kid);
    if (!key) return null;
    const ok = verify('sha256', Buffer.from(`${parts[0]}.${parts[1]}`), { key, dsaEncoding: 'ieee-p1363' }, b64(parts[2]));
    if (!ok) return null;
    const now = nowMs / 1000;
    if (claims.iss !== ISSUER || claims.aud !== audience) return null;
    if (typeof claims.exp !== 'number' || claims.exp < now - SKEW_S) return null;
    if (typeof claims.iat !== 'number' || claims.iat > now + SKEW_S) return null;
    return typeof claims.email === 'string' && claims.email ? claims.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Google's keys, cached; an unknown key id triggers at most one refetch a minute (so rotated keys are picked up). */
export function googleKeys(fetchJwks: () => Promise<{ keys: Jwk[] }> = defaultFetch): KeyFor {
  let keys = new Map<string, KeyObject>();
  let fetchedAt = 0;
  return async (kid) => {
    const age = Date.now() - fetchedAt;
    if (!keys.has(kid) && age > 60_000) {
      const jwks = await fetchJwks();
      keys = new Map(jwks.keys.filter((k) => k.kid).map((k) => [k.kid!, createPublicKey({ key: k, format: 'jwk' })]));
      fetchedAt = Date.now();
    }
    return keys.get(kid) ?? null;
  };
}

async function defaultFetch() {
  const r = await fetch(IAP_KEYS_URL, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`iap_keys_${r.status}`);
  return (await r.json()) as { keys: Jwk[] };
}
