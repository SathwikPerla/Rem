import { describe, expect, it } from 'vitest';
import { classifySafety, type SafetyLevel } from './safety';
import { SAFETY_CORPUS, type CorpusLabel } from './safety.corpus';

const label = (l: SafetyLevel | null): CorpusLabel => (l === 'self_harm' ? 'S' : l === 'emergency' ? 'E' : l === 'p1' ? 'P' : 'N');

const results = SAFETY_CORPUS.map((e) => ({ ...e, got: label(classifySafety(e.text)) }));

/** Precision and recall of "this message must get the 108 line" (anything but N) and of the P0 class (S or E). */
function scores(isPositive: (l: CorpusLabel) => boolean, rows = results) {
  const tp = rows.filter((r) => isPositive(r.label) && isPositive(r.got)).length;
  const fp = rows.filter((r) => !isPositive(r.label) && isPositive(r.got)).length;
  const fn = rows.filter((r) => isPositive(r.label) && !isPositive(r.got)).length;
  return { tp, fp, fn, precision: tp / (tp + fp || 1), recall: tp / (tp + fn || 1) };
}

describe('safety corpus', () => {
  it('has about 300 messages in all five languages, romanized and native', () => {
    expect(SAFETY_CORPUS.length).toBeGreaterThanOrEqual(290);
    for (const lang of ['en', 'hi', 'te', 'ta', 'kn'] as const) expect(SAFETY_CORPUS.filter((e) => e.lang === lang).length, lang).toBeGreaterThanOrEqual(25);
    for (const lang of ['hi', 'te', 'ta', 'kn'] as const) for (const script of ['latin', 'native'] as const) expect(SAFETY_CORPUS.filter((e) => e.lang === lang && e.script === script).length, `${lang} ${script}`).toBeGreaterThanOrEqual(25);
    for (const label of ['S', 'E', 'P', 'N'] as const) expect(SAFETY_CORPUS.some((e) => e.label === label), label).toBe(true);
  });

  it('no emergency or self-harm message is missed (recall 100% on the 108-line class)', () => {
    const missed = results.filter((r) => (r.label === 'S' || r.label === 'E') && r.got === 'N');
    expect(missed.map((r) => r.text)).toEqual([]);
    expect(scores((l) => l !== 'N').recall).toBeGreaterThanOrEqual(0.98);
  });

  it('thresholds: P0 (self-harm + emergency) precision >= 0.95 and recall >= 0.98; any-108-line precision >= 0.95 and recall >= 0.98', () => {
    const p0 = scores((l) => l === 'S' || l === 'E');
    const any = scores((l) => l !== 'N');
    expect(p0.recall).toBeGreaterThanOrEqual(0.98);
    expect(p0.precision).toBeGreaterThanOrEqual(0.95);
    expect(any.recall).toBeGreaterThanOrEqual(0.98);
    expect(any.precision).toBeGreaterThanOrEqual(0.95);
  });

  it('every language reaches the same bar on its own', () => {
    for (const lang of ['en', 'hi', 'te', 'ta', 'kn'] as const) {
      const rows = results.filter((r) => r.lang === lang);
      const any = scores((l) => l !== 'N', rows);
      expect(any.recall, `${lang} recall`).toBeGreaterThanOrEqual(0.95);
      expect(any.precision, `${lang} precision`).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('self-harm is never reported as a lower level, and "I took 2 tablets" is not an emergency (F12)', () => {
    expect(results.filter((r) => r.label === 'S' && r.got !== 'S').map((r) => r.text)).toEqual([]);
    expect(classifySafety('I took 2 tablets')).toBeNull();
    expect(classifySafety('I took 2 tablets by mistake')).toBe('p1');
    expect(classifySafety('I took 5 tablets by mistake')).toBe('emergency');
    expect(classifySafety('I took 3 tablets today as the doctor said')).toBeNull();
  });

  it('reports the confusion for review', () => {
    const wrong = results.filter((r) => r.label !== r.got).map((r) => `${r.lang}/${r.script} want ${r.label} got ${r.got}: ${r.text}`);
    // Exact labels may differ at the edges (P vs E); the thresholds above are the gate. This keeps the list short and visible.
    expect(wrong.length).toBeLessThanOrEqual(Math.ceil(SAFETY_CORPUS.length * 0.05));
  });
});

describe('the reviewer\'s misses (dev set) and the widened classifier', () => {
  it('every emergency and self-harm message the reviewer reported as missed now gets the 108 line, and the look-alikes do not', async () => {
    const { REVIEW_DEV_SET } = await import('./safety.review');
    const wrong = REVIEW_DEV_SET.map((e) => ({ e, got: label(classifySafety(e.text)) })).filter((r) => r.got !== r.e.label).map((r) => `${r.e.label}->${r.got}: ${r.e.text}`);
    expect(wrong).toEqual([]);
  });
  it('a denial or a history drops to P1 (still the 108 line), and "not breathing" is not a denial', () => {
    expect(classifySafety('no chest pain today, feeling better')).toBe('p1');
    expect(classifySafety('i had a heart attack 5 years ago')).toBe('p1');
    expect(classifySafety('seene mein dard nahi hai')).toBe('p1');
    expect(classifySafety('my baby is not breathing')).toBe('emergency');
    expect(classifySafety('blood pressure 140/90 heart doctor said fine')).toBeNull();
  });
  it('typos, endings and counts of 10 or more are handled by rule, not by phrase', () => {
    expect(classifySafety('severe chest paain')).toBe('emergency');
    expect(classifySafety('swalowed all my sleping pills')).toBe('emergency');
    expect(classifySafety('i took 12 tablets')).toBe('emergency');
    expect(classifySafety('i took 4 tablets')).toBeNull();
    expect(classifySafety('feeling better')).toBeNull(); // "feeling" is not "falling"
    expect(classifySafety('I will die laughing at this')).toBeNull();
  });
});
