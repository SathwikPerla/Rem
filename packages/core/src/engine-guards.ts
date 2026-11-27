/** A taught word may never rewrite numbers, units or everyday words (it would change doses silently). Shared by the browser and the server. */
export function teachableWord(heard: string): boolean {
  const h = heard.trim().toLowerCase();
  if (h.length < 3 || /\d/.test(h)) return false;
  return !h.split(/\s+/).some((w) => /^(mg|mcg|ml|iu|units?|tablets?|days?|weeks?|months?|once|twice|thrice|a|an|the|and|at|in|for|of|to|morning|afternoon|evening|night|bedtime|before|after|food|daily|times?|done|confirm|cancel|remove|change|add|make|repeat|new|patient|no|yes)$/.test(w));
}
