import { BRANDS_NEED_NUMBER, defaultUnit, doseLooksHigh } from '../data/medicines';
import type { DoseSlot, DurationUnit, Food, Item, ListedOnly, Repeat, Slot } from '../types';
import { exactMatch, key, matchMedicine, titleCase, type Match } from './fuzzy';
import { newItem, slotTime, syncItem } from './item';
import { parseNum } from './numbers';

export interface Uncertain {
  itemIndex: number;
  field: string;
  reason: string;
}

export interface ParseOutput {
  items: Item[];
  uncertain: Uncertain[];
  /** Raw (normalised) text of each item's segment, for joining speech chunks. */
  segments: string[];
  /** Text before the first medicine/routine: usually the tail of the previous item. */
  prefix: string;
}

const STOP = new Set(`a an the and or for of to in at on by with without after before once twice thrice daily
day days week weeks month months year years tablet tablets tab tabs capsule capsules cap caps syrup injection inj
drop drops puff puffs mg mcg gram grams g units unit ml iu morning afternoon evening night bedtime breakfast lunch
dinner food meal meals empty stomach every each next come back follow up review visit walk walking minutes minute
hour hours report reports test tests sugar blood pressure bp exercise yoga diet no not please patient new done okay
ok that this it is are was take takes taking give start continue add then also plus times time about around only
him her his them they he she you your me my we our am pm half one two three four five six seven eight nine ten
same dose doses change remove make repeat cancel confirm hello right left side all just like than more less much
should must can will would may might stop keep need needs needed have has had get got go going sir madam doctor
mister mr mrs ms good fine well tell see check avoid sorry actually says said say saying fever cough cold pain
phone number mobile age weight height level levels reading readings value since last current old today tomorrow
yesterday hmm umm uh so now there here what which when where why how this these those both all each sugar
fasting random post prandial hba1c creatinine report reports scan xray x-ray ecg temperature complaint complaints
history follow week weeks noon midnight till until upto approximately approx maybe around nearly years old male female`.split(/\s+/));

const MED_PREFIX = new Set(['tablet', 'tab', 'tabs', 'capsule', 'cap', 'syrup', 'injection', 'inj', 'start', 'give', 'add', 'take', 'continue', 'also']);
const MULTI_START = new Set(['insulin', 'vitamin', 'calcium', 'folic', 'ferrous', 'amoxicillin']);
/** Brand suffixes that mean a different product (combination or release form): never collapse to the base drug. */
const COMBO_SUFFIX = new Set(['h', 'd', 'l', 'm', 'g', 'am', 'av', 'ct', 'cv', 'lc', 'ls', 'gp', 'mf', 'ln', 'sr', 'er', 'xr', 'xl', 'cr', 'od', 'dsr', 'plus', 'forte', 'trio', 'mv', 'lp', 'ds', 'kid', 'p']);
const DOSE_UNITS = /^(mg|mcg|g|gram|grams|iu|units?|ml|tablets?|tabs?|caps?|capsules?)$/;

export const ROUTINE_WORDS: Record<string, string> = {
  walk: 'Walk', walking: 'Walk', exercise: 'Exercise', exercises: 'Exercise', yoga: 'Yoga', jog: 'Jogging',
  jogging: 'Jogging', running: 'Running', swimming: 'Swimming', cycling: 'Cycling', diet: 'Diet',
  meditation: 'Meditation', pranayam: 'Pranayam', pranayama: 'Pranayam',
};
/** Hindi/Telugu/Tamil/Kannada "come (back)": the follow-up starts at the duration before it ("2 weeks after aana"). */
const COME_WORDS = new Set(['aana', 'aaiye', 'aayiye', 'aaye', 'aaiyega', 'aao', 'dikhaiye', 'dikhana', 'milna', 'miliye', 'randi', 'rawali', 'vaanga', 'varungal', 'banni', 'baa']);

type Anchor =
  | { kind: 'medicine'; start: number; len: number; match: Match; heard: string }
  | { kind: 'unknown'; start: number; len: number; heard: string; combo?: boolean }
  | { kind: 'routine'; start: number; len: number }
  | { kind: 'followup'; start: number; len: number };

const isNum = (t?: string) => !!t && /^\d+(\.\d+)?$/.test(t);
const doseLikeAfter = (tokens: string[], i: number) =>
  isNum(tokens[i]) && tokens[i].replace('.', '').length <= 5 && (tokens[i + 1] === undefined || !/^\d{5,}$/.test(tokens[i]));

function findAnchors(tokens: string[], custom: string[]): Anchor[] {
  const anchors: Anchor[] = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    const n1 = tokens[i + 1];
    const prev = tokens[i - 1];
    const twoWord = (t === 'come' && n1 === 'back') || (t === 'follow' && n1 === 'up') || (t === 'next' && n1 === 'visit') || (t === 'see' && n1 === 'me');
    if (twoWord && !/^(till|until|upto|before)$/.test(prev ?? '')) {
      anchors.push({ kind: 'followup', start: i, len: 2 });
      i += 2;
      continue;
    }
    if (t === 'review' || t === 'revisit') {
      anchors.push({ kind: 'followup', start: i, len: 1 });
      i += 1;
      continue;
    }
    if (COME_WORDS.has(t)) {
      // "2 week after aana": pull the duration in front of the verb into the follow-up.
      let s = i;
      while (s > 0 && i - s < 4 && /^(\d+|days?|weeks?|months?|after|later|in)$/.test(tokens[s - 1])) s--;
      if (s < i && anchors.length && anchors[anchors.length - 1].start >= s) s = i;
      anchors.push({ kind: 'followup', start: s, len: i - s + 1 });
      i += 1;
      continue;
    }
    if ((t === 'no' && n1 === 'sugar') || t === 'avoid' || (t === 'check' && !isNum(n1)) || ROUTINE_WORDS[t]) {
      anchors.push({ kind: 'routine', start: i, len: 1 });
      i += 1;
      continue;
    }
    let found = false;
    for (let n = 3; n >= 1 && !found; n--) {
      if (i + n > tokens.length) continue;
      const phrase = tokens.slice(i, i + n).join(' ');
      const m = exactMatch(phrase, custom);
      if (m.kind !== 'exact') continue;
      const after = tokens[i + n];
      if (after && COMBO_SUFFIX.has(after) && !custom.some((c) => key(c) === key(`${phrase} ${after}`))) {
        anchors.push({ kind: 'unknown', start: i, len: n + 1, heard: `${phrase} ${after}`, combo: true });
        i += n + 1;
        found = true;
        continue;
      }
      if (n === 1 && BRANDS_NEED_NUMBER.has(t) && !isNum(n1)) continue;
      anchors.push({ kind: 'medicine', start: i, len: n, match: m, heard: phrase });
      i += n;
      found = true;
    }
    if (found) continue;
    const word = /^[a-z][a-z0-9]*$/.test(t) && !STOP.has(t) && t.length >= 4;
    const afterPrefix = prev !== undefined && MED_PREFIX.has(prev);
    const numberFollows = doseLikeAfter(tokens, i + 1);
    // A near-match to a medicine at the start of a chunk is a medicine even with no number: "metaprolol at night for 30 days".
    const atStart = i === 0 || /^(days?|weeks?|months?|daily|night|morning|evening|dinner|breakfast|lunch|food|bedtime)$/.test(prev ?? '');
    const looksLikeName = word && t.length >= 6 && atStart && !numberFollows && matchMedicine(t, custom).kind === 'options';
    if (word && (numberFollows || afterPrefix || MULTI_START.has(t) || looksLikeName)) {
      const two = MULTI_START.has(t) && n1 && !isNum(n1) && !STOP.has(n1) ? `${t} ${n1}` : null;
      const m = matchMedicine(two ?? t, custom);
      const len = two ? 2 : 1;
      if (m.kind !== 'none') anchors.push({ kind: 'medicine', start: i, len, match: m, heard: two ?? t });
      // An unknown word only counts as a medicine when it looks like one: "<word> 20 mg", "tablet <word>".
      else if (afterPrefix || (numberFollows && (DOSE_UNITS.test(tokens[i + 2] ?? '') || /^(once|twice|thrice|daily|morning|night|after|before|at)$/.test(tokens[i + 2] ?? '')))) {
        anchors.push({ kind: 'unknown', start: i, len: 1, heard: t });
      }
      i += len;
      continue;
    }
    i++;
  }
  return anchors;
}

// ---------- dose times ----------

const MEAL_SLOT: Record<string, Slot> = {
  breakfast: 'morning', lunch: 'afternoon', dinner: 'night',
  morning: 'morning', afternoon: 'afternoon', evening: 'evening', night: 'night', bedtime: 'bedtime',
};
const MEALS = new Set(['breakfast', 'lunch', 'dinner']);

const ENTRY_RE = /(?:(\d+(?:\.\d+)?|half)\s*(tablets?|tabs?|capsules?|caps?|puffs?)?\s+)?(?:(before|after)\s+(?:the\s+)?|(?:at|in|every|each|by)\s+(?:the\s+)?)?(?:(\d{1,2}(?::\d{2})?)\s*(am|pm)|(\d{1,2}:\d{2})|\b(breakfast|lunch|dinner|morning|afternoon|evening|night|bedtime)\b)/g;
const SEPARATOR = /\b(and|aur|then|plus|also)\b|[,&]/;

interface RawEntry {
  start: number;
  end: number;
  qty?: number;
  qtyRejected?: boolean;
  rel?: Food;
  clock?: { h: number; m: number; ap?: 'am' | 'pm' };
  word?: string;
}

export interface EntriesResult {
  entries: DoseSlot[];
  /** Text with every recognised time phrase removed. */
  rest: string;
  /** A time without am/pm that could not be placed. */
  ambiguous: boolean;
}

/**
 * Finds dose times ("1 tablet after breakfast", "at night", "9:30 pm"). Words in one phrase
 * ("at night before sleep", "9 at night") make one dose, not two. A number counts as a tablet
 * count only with "tablet" after it, or when it is small (≤ 4) and the dose is already known.
 */
export function parseEntries(text: string, fallbackFood: Food, globalQty?: number, smallCountOk = false): EntriesResult {
  const raws: RawEntry[] = [];
  for (const m of text.matchAll(ENTRY_RE)) {
    const r: RawEntry = { start: m.index!, end: m.index! + m[0].length };
    if (m[1] !== undefined) {
      const q = parseNum(m[1]);
      if (q !== undefined && (m[2] || (smallCountOk && q <= 4))) r.qty = q;
      else r.qtyRejected = true;
    }
    if (m[3]) r.rel = m[3] as Food;
    if (m[4]) {
      const [h, mm] = m[4].split(':').map(Number);
      r.clock = { h, m: mm || 0, ap: m[5] as 'am' | 'pm' };
    } else if (m[6]) {
      const [h, mm] = m[6].split(':').map(Number);
      r.clock = { h, m: mm };
    } else r.word = m[7];
    raws.push(r);
  }

  // Group words of the same dose.
  const groups: RawEntry[][] = [];
  for (const r of raws) {
    const last = groups[groups.length - 1];
    const prev = last?.[last.length - 1];
    const between = prev ? text.slice(prev.end, r.start) : '';
    if (last && !SEPARATOR.test(between) && between.trim().split(/\s+/).filter(Boolean).length <= 2 && r.qty === undefined) last.push(r);
    else groups.push([r]);
  }

  let ambiguous = false;
  const entries: DoseSlot[] = [];
  let prevRel: Food | undefined;
  groups.forEach((g, gi) => {
    const words = g.map((r) => r.word).filter(Boolean) as string[];
    let rel = g.find((r) => r.rel)?.rel;
    // "before breakfast and dinner": the relation carries to the next meal.
    if (!rel && prevRel && gi > 0 && words.some((w) => MEALS.has(w))) rel = prevRel;
    prevRel = rel ?? (words.some((w) => MEALS.has(w)) ? prevRel : undefined);
    const food = rel ?? fallbackFood;
    const slots = words.map((w) => MEAL_SLOT[w]);
    let slot: Slot | undefined = slots.includes('bedtime') ? 'bedtime' : slots[0];
    // A meal word with a relation ("before dinner") sets the slot over a plain time word.
    const mealWord = words.find((w) => MEALS.has(w));
    if (mealWord && !slots.includes('bedtime')) slot = MEAL_SLOT[mealWord];
    const clock = g.find((r) => r.clock)?.clock;
    const qty = g.find((r) => r.qty !== undefined)?.qty ?? globalQty;
    let time: string;
    if (clock) {
      let h = clock.h;
      if (clock.ap) h = (h % 12) + (clock.ap === 'pm' ? 12 : 0);
      else if (h >= 13) {
        /* 24-hour time */
      } else if (slot === 'morning') h = h % 12;
      else if (slot) h = (h % 12) + 12;
      else {
        // "at 9" with no am/pm and no time of day: don't guess.
        ambiguous = true;
        return;
      }
      if (h > 23 || clock.m > 59) {
        ambiguous = true;
        return;
      }
      time = `${String(h).padStart(2, '0')}:${String(clock.m).padStart(2, '0')}`;
      entries.push({ time, slot: slot ?? 'custom', food, qty });
    } else if (slot) {
      entries.push({ time: slotTime(slot, food), slot, food, qty });
    }
  });

  const seen = new Set<string>();
  const unique = entries.filter((e) => {
    const k = e.slot + e.time;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  let rest = text;
  for (const r of [...raws].reverse()) if (!r.qtyRejected) rest = rest.slice(0, r.start) + ' ' + rest.slice(r.end);
  // A rejected tablet count keeps its number in `rest`, so the caller can flag it.
  for (const r of [...raws].reverse()) {
    if (r.qtyRejected) {
      const seg = text.slice(r.start, r.end);
      const num = seg.match(/^\s*(\d+(?:\.\d+)?|half)/)?.[0] ?? '';
      rest = rest.slice(0, r.start) + ` ${num} ` + rest.slice(r.end);
    }
  }
  return { entries: unique, rest, ambiguous };
}

// ---------- durations and frequency ----------

const DUR_RE = /(?:for\s+)?(\d+(?:\.\d+)?)\s*(days?|weeks?|months?|years?)\b/;

export function parseDuration(text: string): { value: number; unit: DurationUnit; match: string } | undefined {
  const m = text.match(DUR_RE);
  if (!m) return undefined;
  const n = Number(m[1]);
  const u = m[2].replace(/s$/, '');
  if (u === 'year') return { value: n * 12, unit: 'month', match: m[0] };
  return { value: n, unit: u as DurationUnit, match: m[0] };
}

export function parseFreq(text: string): { n: number; match: string } | undefined {
  const m = text.match(/\b(once|twice|thrice|(\d) times)(?: a day| daily| per day| in a day)?\b/);
  if (!m) return undefined;
  const n = m[1] === 'once' ? 1 : m[1] === 'twice' ? 2 : m[1] === 'thrice' ? 3 : Number(m[2]);
  return { n, match: m[0] };
}

// ---------- schedules other than "every day at these times" ----------

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WEEKDAY_RE = new RegExp(`\\b(?:(?:every|each|on)\\s+)?(${WEEKDAYS.join('|')})(s?)\\b`, 'g');
const AS_NEEDED_RE = /\b(?:sos|as (?:and when )?(?:needed|required)|when(?:ever)? (?:needed|required)|if (?:needed|required)|prn)\b/;
const TAPER_RE = /\b(?:taper(?:ing|ed)?(?: (?:off|down|dose))?|step[- ]down)\b/;
const ALTERNATE_RE = /\b(?:on )?alternate days?(?: basis)?\b|\bevery other day\b/;
const EVERY_HOURS_RE = /\bevery (\d+) hours?\b|\b(\d+) hourly\b/;
const PER_WEEK_RE = /\b(?:(once|twice|thrice)|(\d+) times?) (?:a|per|every|in a) week\b|\bweekly\b|\bevery week\b/;
/** Still not supported: they never turn into a daily plan, the doctor is asked to say something else. */
const UNSUPPORTED_RE = /\b(?:(?:once|twice|thrice|\d+ times?) (?:a|per|every|in a) month|monthly|fortnightly|once in \d+ (?:days?|weeks?|months?)|every \d+ (?:days?|weeks?|months?)|every month|every \d+ hours?)\b/;

/** Weekdays named in an answer to "on which day?" (0 = Sunday). Unlike parseCadence, a bare name counts here because the question was asked. */
export function parseWeekdays(text: string): number[] {
  const found = new Set<number>();
  for (const m of text.toLowerCase().matchAll(new RegExp(`\\b(${WEEKDAYS.join('|')})s?\\b`, 'g'))) found.add(WEEKDAYS.indexOf(m[1]));
  return [...found].sort();
}

export interface Cadence {
  repeat?: Repeat;
  listedOnly?: ListedOnly;
  unsupported?: string;
  /** The number of days said ("twice a week") does not match the weekdays named. */
  daysMismatch?: boolean;
  /** The text with every cadence phrase removed. */
  rest: string;
}

/**
 * Finds weekly, alternate-day and every-N-hours schedules and "listed, not reminded" items (SOS, as needed, taper) in one segment.
 * If the segment says two different things ("every 8 hours as needed") nothing is dropped silently: it becomes `unsupported`, which blocks Confirm.
 */
export function parseCadence(text: string): Cadence {
  let rest = text;
  const found: { kind: 'listed' | 'alternate' | 'hours' | 'weekly'; said: string }[] = [];
  const out: Cadence = { rest: text };
  const take = (re: RegExp, kind: (typeof found)[number]['kind'], apply: (m: RegExpMatchArray) => void) => {
    const m = rest.match(re);
    if (!m) return;
    found.push({ kind, said: m[0].trim() });
    apply(m);
    rest = rest.replace(m[0], ' ');
  };
  take(AS_NEEDED_RE, 'listed', () => { out.listedOnly = 'as_needed'; });
  take(TAPER_RE, 'listed', () => { out.listedOnly ??= 'taper'; });
  take(ALTERNATE_RE, 'alternate', () => { out.repeat = { kind: 'alternate' }; });
  take(EVERY_HOURS_RE, 'hours', (m) => {
    const hours = Number(m[1] ?? m[2]);
    if (hours >= 2 && hours <= 24) out.repeat = { kind: 'every_hours', hours };
    else out.unsupported = m[0].trim();
  });

  const days = new Set<number>();
  let said = '';
  // "on Monday and Thursday": one weekday with "every/on/each" (or a plural) makes the whole list a schedule; a bare name alone is not one.
  const named = [...rest.matchAll(WEEKDAY_RE)];
  const scheduled = named.some((m) => /^(every|each|on)\b/.test(m[0]) || m[2]);
  const day = scheduled
    ? rest.replace(WEEKDAY_RE, (m: string, name: string) => {
        days.add(WEEKDAYS.indexOf(name));
        said = said || m.trim();
        return ' ';
      })
    : rest;
  const perWeek = day.match(PER_WEEK_RE);
  if (days.size || perWeek) {
    found.push({ kind: 'weekly', said: said || perWeek![0].trim() });
    out.repeat = { kind: 'weekly', days: [...days].sort() };
    const n = perWeek ? (perWeek[1] ? { once: 1, twice: 2, thrice: 3 }[perWeek[1]] : Number(perWeek[2])) : undefined;
    if (n !== undefined && days.size && n !== days.size) out.daysMismatch = true;
    rest = perWeek ? day.replace(perWeek[0], ' ') : day;
  }

  const unsupported = rest.match(UNSUPPORTED_RE);
  if (unsupported) {
    out.unsupported = out.unsupported ?? unsupported[0];
    rest = rest.replace(unsupported[0], ' ');
  }
  // Two different schedules in one segment: keep what was said and make the doctor sort it out.
  if (new Set(found.map((f) => f.kind)).size > 1) {
    out.unsupported = out.unsupported ?? found.map((f) => f.said).join(' ');
    delete out.repeat;
    delete out.listedOnly;
  }
  out.rest = rest;
  return out;
}

function segmentFood(text: string): Food | undefined {
  if (/\bafter food\b/.test(text)) return 'after';
  if (/\bbefore food\b|\bempty stomach\b/.test(text)) return 'before';
  return undefined;
}

export function proposalFor(freq: number, food: Food, qty?: number): DoseSlot[] | undefined {
  const slots: Slot[] | undefined =
    freq === 2 ? ['morning', 'night'] : freq === 3 ? ['morning', 'afternoon', 'night'] : freq === 4 ? ['morning', 'afternoon', 'evening', 'bedtime'] : undefined;
  return slots?.map((slot) => ({ slot, food, time: slotTime(slot, food), qty }));
}

function normUnit(u: string): string {
  if (u === 'gram' || u === 'grams') return 'g';
  if (u === 'unit' || u === 'units') return 'units';
  if (u === 'iu') return 'IU';
  return u;
}

const LONGEST_DAYS = 365;

function parseMedicine(item: Item, rest: string): Item {
  const cadence = parseCadence(` ${rest} `);
  let w = cadence.rest;
  if (cadence.unsupported) item.unsupported = cadence.unsupported;
  if (cadence.repeat) item.repeat = cadence.repeat;
  if (cadence.listedOnly) item.listedOnly = cadence.listedOnly;
  if (cadence.daysMismatch) item.uncertain = [...item.uncertain, 'days'];
  const dm = w.match(/\s(\d+(?:\.\d+)?)\s*(mg|mcg|g|gram|grams|iu|units?|ml)\b/);
  if (dm) {
    item.dose = Number(dm[1]);
    item.unit = normUnit(dm[2]);
    w = w.replace(dm[0], ' ');
  } else {
    const bare = w.match(/^\s(\d+(?:\.\d+)?)\b(?!\s*(?:tablets?|tabs?|capsules?|caps?|puffs?|times|days?|weeks?|months?|years?|minutes?|am|pm|:))/);
    if (bare) {
      item.dose = Number(bare[1]);
      w = w.replace(bare[0], ' ');
    }
  }
  if (item.dose !== undefined && !item.unit) item.unit = defaultUnit(item.name);
  if (item.dose !== undefined && item.nameState === 'ok' && doseLooksHigh(item.name, item.dose, item.unit)) item.uncertain = [...item.uncertain, 'dose_high'];
  const dur = parseDuration(w);
  if (dur) {
    item.durationValue = dur.value;
    item.durationUnit = dur.unit;
    w = w.replace(dur.match, ' ');
    if (dur.value * (dur.unit === 'month' ? 30 : dur.unit === 'week' ? 7 : 1) > LONGEST_DAYS) item.uncertain = [...item.uncertain, 'duration'];
  }
  const freq = parseFreq(w);
  if (freq) w = w.replace(freq.match, ' ');
  const food = segmentFood(w);
  if (/\bempty stomach\b/.test(w)) item.notes = 'empty stomach';
  w = w.replace(/\b(after|before) food\b|\bempty stomach\b/g, ' ');
  const gq = w.match(/(\d+(?:\.\d+)?|half)\s*(?:tablets?|tabs?|capsules?|caps?)\b/);
  const globalQty = gq ? parseNum(gq[1]) : undefined;
  const parsed = parseEntries(w, food ?? 'any', undefined, item.dose !== undefined);
  item.schedule = parsed.entries.map((e) => ({ ...e, qty: e.qty ?? globalQty }));
  // Every N hours: the first dose time must be a clock time the doctor said. A word like "morning" would be a guess, so it is dropped and asked.
  if (item.repeat?.kind === 'every_hours') {
    const clock = item.schedule.filter((e) => e.slot === 'custom');
    if (clock.length !== item.schedule.length) item.uncertain = [...item.uncertain, 'times'];
    item.schedule = clock.slice(0, 1);
    if (clock.length > 1) item.uncertain = [...item.uncertain, 'times'];
  }
  if (item.listedOnly && item.schedule.length) item.unsupported = 'as needed, at set times';
  let left = parsed.rest;
  if (gq) left = left.replace(gq[0], ' ');
  if (parsed.ambiguous) item.uncertain = [...item.uncertain, 'times'];
  // Any number Rem could not place is a value it would otherwise have to guess: ask instead.
  if (/(^|\s)(\d+(?:\.\d+)?|half)(?=\s|$)/.test(left) && !item.uncertain.includes('dose')) item.uncertain = [...item.uncertain, 'dose'];
  if (freq) {
    item.freq = freq.n;
    if (item.schedule.length !== freq.n) item.proposal = proposalFor(freq.n, food ?? item.schedule[0]?.food ?? 'any', globalQty ?? item.schedule[0]?.qty);
  }
  return item;
}

function parseRoutine(tokens: string[]): Item {
  const text = tokens.join(' ');
  const head = tokens[0];
  let name = ROUTINE_WORDS[head];
  if (!name) {
    const stopAt = tokens.findIndex((t, idx) => idx > 0 && (isNum(t) || t === 'every' || t === 'daily' || t === 'for' || t in MEAL_SLOT));
    name = titleCase(tokens.slice(0, stopAt === -1 ? tokens.length : stopAt).join(' '));
  }
  const item = newItem('routine', name);
  const amt = text.match(/(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|km|kilometres?|kilometers?|steps)\b/);
  if (amt) {
    item.dose = Number(amt[1]);
    item.unit = amt[2].startsWith('min') ? 'minutes' : amt[2].startsWith('hour') ? 'hours' : amt[2] === 'steps' ? 'steps' : 'km';
  }
  let rest = amt ? text.replace(amt[0], ' ') : text;
  const cadence = parseCadence(rest);
  rest = cadence.rest;
  // "As needed" has no meaning for a walk or a diet: it is kept as said and blocks Confirm.
  const unsupported = cadence.unsupported ?? (cadence.listedOnly ? 'as needed' : undefined);
  if (unsupported) item.unsupported = unsupported;
  if (cadence.repeat?.kind === 'every_hours') item.unsupported = item.unsupported ?? `every ${cadence.repeat.hours} hours`;
  else if (cadence.repeat) item.repeat = cadence.repeat;
  if (cadence.daysMismatch) item.uncertain = [...item.uncertain, 'days'];
  const dur = parseDuration(rest);
  if (dur) {
    item.durationValue = dur.value;
    item.durationUnit = dur.unit;
  }
  const parsed = parseEntries(dur ? rest.replace(dur.match, ' ') : rest, 'any');
  item.schedule = parsed.entries;
  if (parsed.ambiguous) item.uncertain = [...item.uncertain, 'times'];
  return item;
}

function parseFollowup(tokens: string[]): Item {
  const text = tokens.join(' ');
  const item = newItem('followup', 'Follow-up visit');
  const dur = parseDuration(text);
  if (dur) {
    item.durationValue = dur.value;
    item.durationUnit = dur.unit;
  }
  const notes = text.match(/\b(?:with|bring|carry)\s+(?:a\s+|the\s+|your\s+|his\s+|her\s+)?(.+)$/);
  if (notes) item.notes = notes[1].replace(DUR_RE, '').trim();
  item.schedule = [{ time: '09:00', slot: 'morning', food: 'any' }];
  return item;
}

function medicineFromAnchor(a: Extract<Anchor, { kind: 'medicine' | 'unknown' }>): Item {
  if (a.kind === 'unknown') {
    const it = newItem('medicine', titleCase(a.heard));
    it.nameState = 'unknown';
    it.heardAs = a.heard;
    if (a.combo) it.notes = 'combination or special form: type the full name';
    return it;
  }
  const m = a.match;
  if (m.kind === 'exact') {
    const it = newItem('medicine', m.generic);
    it.brand = m.brand;
    if (key(a.heard) !== key(m.generic) && !m.brand) it.heardAs = a.heard;
    return it;
  }
  const options = m.kind === 'options' ? m.options : [];
  const it = newItem('medicine', options[0] ?? titleCase(a.heard));
  it.nameState = 'ambiguous';
  it.candidates = options;
  it.heardAs = a.heard;
  return it;
}

/** Parse one segment that is known to belong to an existing item (used to join speech chunks). */
export function reparseSegment(existing: Item, segText: string, custom: string[]): Item | undefined {
  const out = parseDictation(segText, custom);
  const first = out.items[0];
  if (!first || out.items.length !== 1 || first.type !== existing.type) return undefined;
  return syncItem({ ...first, id: existing.id, uncertain: [...new Set([...existing.uncertain.filter((u) => u !== 'dose'), ...first.uncertain])], confidence: existing.confidence });
}

const TIME_WORDS = new Set(['daily', 'every', 'each', 'morning', 'afternoon', 'evening', 'night', 'bedtime']);

export interface ParseOptions {
  /** Words before the first item belong to it ("after food, metformin 500"), not to an earlier item. */
  attachPrefix?: boolean;
}

export function parseDictation(text: string, custom: string[] = [], opts: ParseOptions = {}): ParseOutput {
  const tokens = text.split(/\s+/).filter(Boolean);
  const anchors = findAnchors(tokens, custom);
  const items: Item[] = [];
  const segments: string[] = [];
  const bounds = anchors.map((a, idx) => ({ start: a.start, end: idx + 1 < anchors.length ? anchors[idx + 1].start : tokens.length }));

  // "…30 days, daily evening walk": time words just before a routine belong to the routine.
  for (let idx = 0; idx + 1 < anchors.length; idx++) {
    if (anchors[idx + 1].kind !== 'routine') continue;
    let s = bounds[idx].end;
    while (s - 1 > bounds[idx].start + anchors[idx].len && TIME_WORDS.has(tokens[s - 1])) s--;
    if (s < bounds[idx].end) {
      const before = tokens.slice(bounds[idx].start + anchors[idx].len, s).join(' ');
      if (DUR_RE.test(before) || /\b(morning|afternoon|evening|night|bedtime|breakfast|lunch|dinner|pm|am)\b/.test(before)) {
        bounds[idx].end = s;
        bounds[idx + 1].start = s;
      }
    }
  }

  const prefixTokens = tokens.slice(0, anchors[0]?.start ?? tokens.length);
  anchors.forEach((a, idx) => {
    const { start, end } = bounds[idx];
    const segTokens = tokens.slice(start, end);
    const lead = idx === 0 && opts.attachPrefix ? prefixTokens : [];
    let item: Item;
    if (a.kind === 'routine') item = parseRoutine([...tokens.slice(a.start, end), ...tokens.slice(start, a.start), ...lead]);
    else if (a.kind === 'followup') item = parseFollowup([...segTokens, ...lead]);
    else item = parseMedicine(medicineFromAnchor(a), [...tokens.slice(a.start + a.len, end), ...lead].join(' '));
    items.push(syncItem(item));
    segments.push([...segTokens, ...lead].join(' '));
  });

  // "…both for 1 month" / "all for 30 days": the duration applies to every medicine still missing one.
  const shared = text.match(/\b(?:both|all|dono|sab|sabhi)\b\s+(?:for\s+)?(\d+)\s*(days?|weeks?|months?)\b/);
  if (shared) {
    const d = parseDuration(`${shared[1]} ${shared[2]}`)!;
    items.forEach((it, i) => {
      if (it.type === 'medicine' && it.durationValue === undefined) items[i] = syncItem({ ...it, durationValue: d.value, durationUnit: d.unit });
    });
  }

  const prefix = opts.attachPrefix ? '' : prefixTokens.join(' ');
  return { items, uncertain: [], segments, prefix };
}
