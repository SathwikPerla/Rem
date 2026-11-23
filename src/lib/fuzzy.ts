import { BRANDS, MEDICINES, riskyPartner } from '../data/medicines';

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** A simple phonetic key tuned for how Indian English speech engines spell drug names. */
export function phonetic(word: string): string {
  let s = word.toLowerCase().replace(/[^a-z]/g, '');
  s = s
    .replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k')
    .replace(/q/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's').replace(/w/g, 'v')
    .replace(/([tdbgks])h/g, '$1').replace(/h/g, '');
  const first = s[0] ?? '';
  return (first + s.slice(1).replace(/[aeiouy]/g, '')).replace(/(.)\1+/g, '$1');
}

const ratio = (a: string, b: string) => 1 - levenshtein(a, b) / Math.max(a.length, b.length, 1);

export function similarity(a: string, b: string): number {
  const x = a.toLowerCase().replace(/[^a-z0-9]/g, '');
  const y = b.toLowerCase().replace(/[^a-z0-9]/g, '');
  return 0.5 * ratio(x, y) + 0.5 * ratio(phonetic(x), phonetic(y));
}

export const key = (s: string) => s.toLowerCase().replace(/-/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

export type Match =
  | { kind: 'exact'; generic: string; brand?: string }
  | { kind: 'options'; options: string[] }
  | { kind: 'none' };

const GENERIC_BY_KEY = new Map(MEDICINES.map((m) => [key(m), m]));
GENERIC_BY_KEY.set('amoxicillin clavulanic acid', 'Amoxicillin-Clavulanate');
GENERIC_BY_KEY.set('vitamin d 3', 'Vitamin D3');

/** Medicine names the parser can anchor on exactly (generics, brands, doctor's own words). */
export function exactMatch(phrase: string, custom: string[]): Match {
  const k = key(phrase);
  if (!k) return { kind: 'none' };
  const g = GENERIC_BY_KEY.get(k);
  if (g) return { kind: 'exact', generic: g };
  if (BRANDS[k]) return { kind: 'exact', generic: BRANDS[k], brand: titleCase(k) };
  const c = custom.find((n) => key(n) === k);
  if (c) return { kind: 'exact', generic: c };
  return { kind: 'none' };
}

export const FUZZY_MIN = 0.62;

export function rank(phrase: string, custom: string[] = []): { name: string; score: number }[] {
  const best = new Map<string, number>();
  const consider = (cand: string, generic: string) => {
    const s = similarity(phrase, cand);
    if (s > (best.get(generic) ?? 0)) best.set(generic, s);
  };
  for (const m of MEDICINES) consider(m, m);
  for (const [b, g] of Object.entries(BRANDS)) if (b.length >= 4) consider(b, g);
  for (const c of custom) consider(c, c);
  return [...best.entries()].map(([name, score]) => ({ name, score })).sort((a, b) => b.score - a.score);
}

/**
 * Exact → accept. Otherwise fuzzy: known risky pairs always ask with both names;
 * two close candidates ask with both; a single near-certain candidate is accepted;
 * anything else asks to confirm the best guess.
 */
export function matchMedicine(phrase: string, custom: string[] = []): Match {
  const exact = exactMatch(phrase, custom);
  if (exact.kind === 'exact') return exact;
  const k = key(phrase);
  const prefixed = MEDICINES.filter((m) => key(m).startsWith(k + ' '));
  if (k && prefixed.length) return { kind: 'options', options: prefixed };
  const ranked = rank(phrase, custom).filter((r) => r.score >= FUZZY_MIN);
  if (!ranked.length) return { kind: 'none' };
  const [top, second] = ranked;
  const partner = riskyPartner(top.name);
  if (partner) return { kind: 'options', options: [top.name, partner] };
  if (second && top.score - second.score < 0.1) return { kind: 'options', options: [top.name, second.name] };
  if (top.score >= 0.88) return { kind: 'exact', generic: top.name };
  return { kind: 'options', options: [top.name] };
}

export function titleCase(s: string): string {
  return s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}
