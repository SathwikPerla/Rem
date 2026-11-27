/**
 * Token-level matching for the safety classifier: typo tolerance, stems and inflections, so the lists do not have to name every spelling.
 *  - Latin words are "squashed" (repeated letters collapse: "paain" = "pain", "moochu" = "mochu") on both sides before comparing.
 *  - A Latin term of 7+ letters tolerates one typo (10+: two); one of 5+ letters also matches as the start of a longer word ("swell" ~ "swelling").
 *    Shorter terms match exactly (after squashing), so "pain" never matches "gain" and "feeling" never matches "falling".
 *  - Native-script terms match as stems or inside a longer word (Indic words take suffixes and join words together).
 */
export const tokenize = (t: string): string[] => t.match(/[\p{L}\p{M}\p{N}']+/gu) ?? [];
export const squash = (w: string): string => (/^[a-z']+$/.test(w) ? w.replace(/(.)\1+/g, '$1') : w);
const latin = (w: string) => /^[a-z0-9']+$/.test(w);

function lev(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

export function tokenIs(tok: string, term: string): boolean {
  if (tok === term) return true;
  if (!latin(term)) return tok.startsWith(term) || (term.length >= 4 && tok.includes(term));
  if (term.length < 5) return false;
  if (tok.startsWith(term)) return true;
  if (term.length >= 6 && tok.length >= term.length + 2 && tok.includes(term)) return true; // agglutinated endings ("matladalekapotundi")
  if (term.length < 7) return false;
  const budget = term.length >= 10 ? 2 : 1;
  return lev(tok, term, budget) <= budget || (tok.length > term.length && lev(tok.slice(0, term.length), term, budget) <= budget);
}

export type Phrase = string[];
/** "no point in living" -> squashed tokens. */
export const phrase = (s: string): Phrase => tokenize(s.toLowerCase()).map(squash);
export const compile = (list: readonly string[]): Phrase[] => list.map(phrase);

/** Index of the first token where the phrase matches, or -1. */
export function find(tokens: readonly string[], ph: Phrase): number {
  for (let i = 0; i + ph.length <= tokens.length; i++) if (ph.every((p, k) => tokenIs(tokens[i + k], p))) return i;
  return -1;
}
export const anyOf = (tokens: readonly string[], set: readonly Phrase[]): boolean => set.some((ph) => find(tokens, ph) >= 0);
export const firstIndex = (tokens: readonly string[], set: readonly Phrase[]): number => {
  const hits = set.map((ph) => find(tokens, ph)).filter((i) => i >= 0);
  return hits.length ? Math.min(...hits) : -1;
};
