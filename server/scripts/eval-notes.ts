/**
 * Scores the real Gemini model on the made-up consultations (server/consultCases). Needs LLM_PROVIDER=gemini and LLM_API_KEY.
 *   npx tsx server/scripts/eval-notes.ts
 */
import { NOTE_GROUPS, groundConsult } from '@rem/core';
import { consultConfigured, geminiCall, stripIdentity } from '../consult';
import { CASES } from '../consultCases/cases';

if (!consultConfigured()) {
  console.log('Set LLM_PROVIDER=gemini and LLM_API_KEY in .env first.');
  process.exit(1);
}
const PAUSE_MS = 4000; // free-tier rate limits are tight
const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []);
/** The same fact, allowing for different wording: most of the expected words are in the note. */
const covers = (got: string, want: string) => { const g = words(got); const w = [...words(want)]; return w.filter((x) => g.has(x)).length >= Math.ceil(w.length * 0.6); };

let found = 0, wanted = 0, wrong = 0, returned = 0, kept = 0;
const times: number[] = [];
for (const c of CASES) {
  const text = stripIdentity(c.transcript, []);
  const t0 = Date.now();
  let raw: unknown;
  try {
    raw = await geminiCall(text, AbortSignal.timeout(60_000));
  } catch (e) {
    console.log(`\n${c.name}: FAILED ${e instanceof Error ? e.message : 'error'}`);
    if (e instanceof Error && e.message === 'gemini_key_rejected') process.exit(1);
    continue;
  }
  times.push(Date.now() - t0);
  await new Promise((r) => setTimeout(r, PAUSE_MS));
  const sent = NOTE_GROUPS.reduce((n, g) => n + (((raw as Record<string, unknown[]>)[g] ?? []).length), 0);
  const { notes } = groundConsult(raw, text);
  returned += sent;
  kept += notes.length;
  const missing = c.expect.filter((x) => !notes.some((n) => n.group === x.group && covers(n.text, x.text)));
  const bad = notes.filter((n) => c.never?.some((r) => r.group === n.group && words(n.text).has(r.word.toLowerCase()) && !(r.unless && words(n.text).has(r.unless.toLowerCase()))));
  wanted += c.expect.length;
  found += c.expect.length - missing.length;
  wrong += bad.length;
  console.log(`\n${c.name}: ${times.at(-1)} ms, model sent ${sent}, validator kept ${notes.length}`);
  for (const n of notes) console.log(`  + ${n.group}: ${n.text}`);
  for (const x of missing) console.log(`  MISSING ${x.group}: ${x.text}`);
  for (const n of bad) console.log(`  WRONG ${n.group}: ${n.text}`);
}
const sorted = [...times].sort((a, b) => a - b);
console.log(`\nExpected notes found: ${found}/${wanted} · wrong notes: ${wrong} · validator kept ${kept}/${returned} · median ${sorted[Math.floor(sorted.length / 2)] ?? '-'} ms, slowest ${sorted.at(-1) ?? '-'} ms`);
