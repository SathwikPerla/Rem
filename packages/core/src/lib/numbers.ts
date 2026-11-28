const SMALL: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** "five hundred" → "500", "fifteen" → "15". Leaves other words alone. */
export function wordsToDigits(text: string): string {
  const tokens = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let current = 0;
  let total = 0;
  let active = false;
  let prefix = '';
  const flush = () => {
    if (active) out.push(prefix + String(total + current));
    else if (prefix) out.push(prefix);
    prefix = '';
    current = 0;
    total = 0;
    active = false;
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const next = tokens[i + 1];
    // Digit groups: "six fifty" → 650, "five fifteen" → 515 (a 1–9 word straight before a tens/teen word).
    if (t in SMALL && SMALL[t] >= 1 && SMALL[t] <= 9 && !active && next && (next in TENS || (next in SMALL && SMALL[next] >= 10))) {
      prefix += String(SMALL[t]);
      continue;
    }
    if (t === 'point' && (active || prefix) && next in SMALL && SMALL[next] <= 9) {
      let dec = '';
      while (tokens[i + 1] in SMALL && SMALL[tokens[i + 1]] <= 9) dec += String(SMALL[tokens[++i]]);
      out.push(`${prefix}${total + current}.${dec}`);
      prefix = '';
      current = 0;
      total = 0;
      active = false;
      continue;
    }
    if (t in SMALL) {
      current += SMALL[t];
      active = true;
    } else if (t in TENS) {
      current += TENS[t];
      active = true;
    } else if (t === 'hundred' && active) {
      current = (current || 1) * 100;
    } else if (t === 'thousand' && active) {
      total += (current || 1) * 1000;
      current = 0;
    } else if (t === 'and' && active && tokens[i + 1] && (tokens[i + 1] in SMALL || tokens[i + 1] in TENS) && /hundred|thousand/.test(tokens[i - 1] ?? '')) {
      continue;
    } else {
      flush();
      out.push(t);
    }
  }
  flush();
  return out.join(' ');
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS_W = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function intToWords(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS_W[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
  if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + intToWords(n % 100) : '');
  if (n < 100000) return intToWords(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + intToWords(n % 1000) : '');
  return String(n);
}

/** 500 → "five hundred", 0.5 → "zero point five". */
export function numberToWords(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const [int, dec] = String(n).split('.');
  let w = intToWords(Number(int));
  if (dec) w += ' point ' + dec.split('').map((d) => ONES[Number(d)]).join(' ');
  return w;
}

export function parseNum(s: string | undefined): number | undefined {
  if (!s) return undefined;
  if (s === 'half') return 0.5;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/** Pulls a 10-digit Indian mobile number out of text, allowing spaces ("98765 43210") or spoken digits. */
export function extractPhone(text: string): string | undefined {
  const digitWords: Record<string, string> = { zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };
  const tokens = text.toLowerCase().replace(/[,.-]/g, ' ').split(/\s+/);
  let seq = '';
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (/^\+?\d+$/.test(t)) seq += t.replace('+', '');
    else if (t in digitWords) seq += digitWords[t];
    else if ((t === 'double' || t === 'triple') && tokens[i + 1] in digitWords) {
      seq += digitWords[tokens[i + 1]].repeat(t === 'double' ? 2 : 3);
      i++;
    } else if (seq.length >= 10) break;
    else seq = '';
  }
  const m = seq.match(/(?:91|0)?([6-9]\d{9})$/) ?? seq.match(/([6-9]\d{9})/);
  return m ? m[1] : undefined;
}
