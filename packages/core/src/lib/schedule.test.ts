import { describe, expect, it } from 'vitest';
import type { Item, Repeat } from '../types';
import { itemStatus, newItem, readbackText, syncItem } from './item';
import { normalize } from './normalize';
import { parseDictation } from './parser';
import { HOUR, MIN, buildDoseDrafts } from './schedule';
import { localParts, nextLocalTime, startOfLocalDay, zonedToUtc } from './zone';
import { planLine, repeatPhrase } from './i18n';

const parse = (t: string) => parseDictation(normalize(t)).items;
const IST = 'Asia/Kolkata';
const NY = 'America/New_York';

/** A tiny deterministic generator so the property tests are repeatable. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const pick = <T>(r: () => number, xs: T[]) => xs[Math.floor(r() * xs.length)];

function med(times: string[], days: number, repeat?: Repeat): Item {
  const it = newItem('medicine', 'Metformin');
  it.dose = 500;
  it.unit = 'mg';
  it.schedule = times.map((time) => ({ time, slot: 'custom' as const, food: 'any' as const }));
  it.durationValue = days;
  it.durationUnit = 'day';
  if (repeat) it.repeat = repeat;
  return syncItem(it);
}
const hhmm = (ms: number, tz: string) => {
  const p = localParts(ms, tz);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
};
const ymd = (ms: number, tz: string) => {
  const p = localParts(ms, tz);
  return Date.UTC(p.year, p.month - 1, p.day) / (24 * HOUR);
};

describe('time zone arithmetic (IANA, never the machine zone)', () => {
  it('IST has no daylight saving: 08:00 local is always 02:30 UTC', () => {
    for (let m = 1; m <= 12; m++) expect(zonedToUtc(2026, m, 15, 8, 0, IST)).toBe(Date.UTC(2026, m - 1, 15, 2, 30));
  });
  it('a daylight-saving zone moves its UTC offset but keeps the wall clock', () => {
    expect(zonedToUtc(2026, 3, 7, 8, 0, NY)).toBe(Date.UTC(2026, 2, 7, 13, 0)); // EST, UTC-5
    expect(zonedToUtc(2026, 3, 9, 8, 0, NY)).toBe(Date.UTC(2026, 2, 9, 12, 0)); // EDT, UTC-4
  });
  it('round-trips: the local fields of zonedToUtc are what was asked for (all minutes of a day, three zones)', () => {
    for (const tz of [IST, NY, 'Asia/Kathmandu']) {
      for (let min = 0; min < 24 * 60; min += 7) {
        const ms = zonedToUtc(2026, 11, 27, Math.floor(min / 60), min % 60, tz);
        expect(hhmm(ms, tz)).toBe(`${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`);
      }
    }
  });
  it('start of the local day and the next 08:00 wrap midnight correctly', () => {
    const lateNight = zonedToUtc(2026, 11, 27, 23, 50, IST);
    expect(startOfLocalDay(lateNight, IST)).toBe(zonedToUtc(2026, 11, 27, 0, 0, IST));
    expect(nextLocalTime(lateNight, IST, '08:00')).toBe(zonedToUtc(2026, 11, 28, 8, 0, IST));
    expect(nextLocalTime(zonedToUtc(2026, 11, 27, 6, 0, IST), IST, '08:00')).toBe(zonedToUtc(2026, 11, 27, 8, 0, IST));
  });
});

describe('daily schedules', () => {
  it('property: every dose is strictly after "after", sorted, and at its slot time in the patient zone, for random plans', () => {
    const r = rng(7);
    for (let n = 0; n < 200; n++) {
      const tz = pick(r, [IST, NY, 'Europe/London', 'Asia/Kathmandu']);
      const start = Date.UTC(2026, Math.floor(r() * 12), 1 + Math.floor(r() * 28), Math.floor(r() * 24), Math.floor(r() * 60));
      const times = pick(r, [['08:00'], ['08:00', '20:30'], ['00:15', '23:45'], ['06:00', '14:00', '22:00']]);
      const days = 1 + Math.floor(r() * 20);
      const drafts = buildDoseDrafts([med(times, days)], start, start, tz);
      expect(drafts.every((d, i) => d.scheduledTime > start && (i === 0 || d.scheduledTime >= drafts[i - 1].scheduledTime))).toBe(true);
      expect(drafts.every((d) => hhmm(d.scheduledTime, tz) === d.entry.time && times.includes(d.entry.time))).toBe(true);
      expect(drafts.length).toBeLessThanOrEqual(days * times.length);
      expect(drafts.length).toBeGreaterThanOrEqual(days * times.length - times.length);
    }
  });
  it('midnight wrap: a plan confirmed at 23:30 IST starts with tomorrow\'s early slot and the day count is calendar days', () => {
    const start = zonedToUtc(2026, 11, 27, 23, 30, IST);
    const d = buildDoseDrafts([med(['00:15', '23:45'], 2)], start, start, IST);
    expect(d.map((x) => [localParts(x.scheduledTime, IST).day, x.entry.time])).toEqual([[27, '23:45'], [28, '00:15'], [28, '23:45']]);
  });
  it('the result does not depend on the machine zone: UTC and IST wall clocks give the same instants', () => {
    const start = Date.UTC(2026, 10, 27, 0, 0);
    const a = buildDoseDrafts([med(['08:00', '20:30'], 3)], start, start, IST).map((x) => x.scheduledTime);
    expect(a[0]).toBe(zonedToUtc(2026, 11, 27, 8, 0, IST));
    expect(a[1]).toBe(zonedToUtc(2026, 11, 27, 20, 30, IST));
  });
  it('across a daylight-saving change the wall-clock time holds and the UTC instant moves by an hour', () => {
    const start = zonedToUtc(2026, 3, 6, 12, 0, NY);
    const d = buildDoseDrafts([med(['08:00'], 4)], start, start, NY);
    expect(d.map((x) => hhmm(x.scheduledTime, NY))).toEqual(['08:00', '08:00', '08:00']);
    expect(d[1].scheduledTime - d[0].scheduledTime).toBe(23 * HOUR); // 7 Mar to 8 Mar crosses spring-forward (2 AM on the 8th)
    expect(d[2].scheduledTime - d[1].scheduledTime).toBe(24 * HOUR);
  });
  it('follow-up reminders fall on the day before the visit at 09:00 and are not tracked', () => {
    const fu = syncItem({ ...newItem('followup', 'Follow-up visit'), durationValue: 2, durationUnit: 'week', schedule: [{ time: '09:00', slot: 'morning', food: 'any' }] });
    const start = zonedToUtc(2026, 11, 27, 10, 0, IST);
    const [d] = buildDoseDrafts([fu], start, start, IST);
    expect(d).toMatchObject({ scheduledTime: zonedToUtc(2026, 12, 10, 9, 0, IST), tracked: false, kind: 'followup' });
  });
});

describe('weekly schedules', () => {
  it('property: doses fall only on the named weekdays, once per slot per such day', () => {
    const r = rng(11);
    for (let n = 0; n < 100; n++) {
      const days = [...new Set([0, 1, 2, 3, 4, 5, 6].filter(() => r() < 0.3))];
      if (!days.length) continue;
      const weeks = 1 + Math.floor(r() * 6);
      const start = zonedToUtc(2026, 1 + Math.floor(r() * 12), 1 + Math.floor(r() * 28), 7, 0, IST);
      const drafts = buildDoseDrafts([med(['08:00'], weeks * 7, { kind: 'weekly', days })], start, start, IST);
      expect(drafts.every((d) => days.includes(localParts(d.scheduledTime, IST).weekday))).toBe(true);
      expect(drafts.length).toBeGreaterThanOrEqual(days.length * (weeks - 1));
      expect(drafts.length).toBeLessThanOrEqual(days.length * (weeks + 1));
    }
  });
  it('twice a week on Monday and Thursday for 2 weeks is 4 doses', () => {
    const start = zonedToUtc(2026, 11, 29, 7, 0, IST); // a Sunday
    expect(localParts(start, IST).weekday).toBe(0);
    const d = buildDoseDrafts([med(['08:00'], 14, { kind: 'weekly', days: [1, 4] })], start, start, IST);
    expect(d.map((x) => localParts(x.scheduledTime, IST).weekday)).toEqual([1, 4, 1, 4]);
  });
});

describe('alternate days', () => {
  it('property: consecutive doses are exactly two calendar days apart', () => {
    const r = rng(3);
    for (let n = 0; n < 100; n++) {
      const tz = pick(r, [IST, NY]);
      const start = Date.UTC(2026, Math.floor(r() * 12), 1 + Math.floor(r() * 28), Math.floor(r() * 24), 0);
      const drafts = buildDoseDrafts([med(['08:00'], 14, { kind: 'alternate' })], start, start, tz);
      expect(drafts.length).toBeGreaterThanOrEqual(6);
      for (let i = 1; i < drafts.length; i++) expect(ymd(drafts[i].scheduledTime, tz) - ymd(drafts[i - 1].scheduledTime, tz)).toBe(2);
    }
  });
  it('a plan confirmed after today\'s slot starts tomorrow, not in two days', () => {
    const start = zonedToUtc(2026, 11, 27, 21, 0, IST);
    const [first] = buildDoseDrafts([med(['08:00'], 14, { kind: 'alternate' })], start, start, IST);
    expect(first.scheduledTime).toBe(zonedToUtc(2026, 11, 28, 8, 0, IST));
  });
});

describe('every N hours', () => {
  it('property: gaps are exactly N hours on the absolute clock, the first dose is the one said, the window is the duration', () => {
    const r = rng(5);
    for (let n = 0; n < 150; n++) {
      const tz = pick(r, [IST, NY]);
      const hours = pick(r, [2, 3, 4, 6, 8, 12, 5]);
      const first = pick(r, ['06:00', '22:00', '23:30', '00:10']);
      const days = 1 + Math.floor(r() * 5);
      const start = Date.UTC(2026, Math.floor(r() * 12), 1 + Math.floor(r() * 28), Math.floor(r() * 24), 0);
      const drafts = buildDoseDrafts([med([first], days, { kind: 'every_hours', hours })], start, start, tz);
      for (let i = 1; i < drafts.length; i++) expect(drafts[i].scheduledTime - drafts[i - 1].scheduledTime).toBe(hours * HOUR);
      expect(drafts.every((d) => d.scheduledTime > start && d.entry.time === hhmm(d.scheduledTime, tz))).toBe(true);
    }
  });
  it('every 8 hours from 22:00 wraps midnight: 22:00, 06:00, 14:00', () => {
    const start = zonedToUtc(2026, 11, 27, 9, 0, IST);
    const d = buildDoseDrafts([med(['22:00'], 2, { kind: 'every_hours', hours: 8 })], start, start, IST);
    expect(d.slice(0, 4).map((x) => hhmm(x.scheduledTime, IST))).toEqual(['22:00', '06:00', '14:00', '22:00']);
    expect(d.at(-1)!.scheduledTime).toBeLessThan(zonedToUtc(2026, 11, 29, 0, 0, IST));
  });
  it('if the first dose time has passed today, the sequence stays on the clock from the first dose', () => {
    const start = zonedToUtc(2026, 11, 27, 10, 0, IST);
    const [d] = buildDoseDrafts([med(['06:00'], 2, { kind: 'every_hours', hours: 8 })], start, start, IST);
    expect(hhmm(d.scheduledTime, IST)).toBe('14:00');
  });
  it('a 6-hour sequence is 6 real hours apart across a daylight-saving change', () => {
    const start = zonedToUtc(2026, 3, 7, 0, 0, NY);
    const d = buildDoseDrafts([med(['06:00'], 3, { kind: 'every_hours', hours: 6 })], start, start, NY);
    for (let i = 1; i < d.length; i++) expect(d[i].scheduledTime - d[i - 1].scheduledTime).toBe(6 * HOUR);
  });
});

describe('listed, not reminded (SOS, as needed, taper)', () => {
  it('produce no doses at all', () => {
    const it = parse('Paracetamol 650 only if needed for 3 days')[0];
    expect(it.listedOnly).toBe('as_needed');
    expect(buildDoseDrafts([it], Date.now(), Date.now(), IST)).toEqual([]);
  });
});

describe('the parser understands the new schedules and never guesses a time', () => {
  it('weekly with a day: green, "every Sunday", one slot', () => {
    const [a] = parse('Vitamin D3 60000 units every Sunday morning for 8 weeks');
    expect(a.repeat).toEqual({ kind: 'weekly', days: [0] });
    expect(a.times).toEqual(['08:00']);
    expect(itemStatus(a)).toBe('green');
    expect(readbackText([a])).toContain('every Sunday');
  });
  it('twice a week with two days', () => {
    const [a] = parse('Methylcobalamin 1500 mcg twice a week on monday and thursday at night for 1 month');
    expect(a.repeat).toEqual({ kind: 'weekly', days: [1, 4] });
    expect(a.freq).toBeUndefined();
    expect(itemStatus(a)).toBe('green');
  });
  it('weekly without a day is red: the day is asked, never guessed', () => {
    const [a] = parse('Vitamin D3 60000 units once a week morning for 8 weeks');
    expect(a.flags).toContain('missing:days');
    expect(itemStatus(a)).toBe('red');
  });
  it('"twice a week" with one day named is not accepted silently', () => {
    const [a] = parse('Methylcobalamin 1500 mcg twice a week on mondays at night for 1 month');
    expect(itemStatus(a)).not.toBe('green');
  });
  it('alternate days', () => {
    const [a] = parse('Prednisolone 10 alternate days morning after food for 2 weeks');
    expect(a.repeat).toEqual({ kind: 'alternate' });
    expect(itemStatus(a)).toBe('green');
    expect(readbackText([a])).toContain('every other day');
  });
  it('every 8 hours with a first dose time is green', () => {
    const [a] = parse('Amoxicillin 500 every 8 hours starting 6 am for 5 days');
    expect(a.repeat).toEqual({ kind: 'every_hours', hours: 8 });
    expect(a.times).toEqual(['06:00']);
    expect(itemStatus(a)).toBe('green');
    expect(readbackText([a])).toContain('every 8 hours, first dose at 6 AM');
  });
  it('every 8 hours without a first dose time is red (asked), and "morning" is not accepted as a time', () => {
    for (const t of ['Amoxicillin 500 every 8 hours for 5 days', 'Amoxicillin 500 every 8 hours in the morning for 5 days']) {
      const [a] = parse(t);
      expect(a.schedule).toEqual([]);
      expect(a.flags).toContain('missing:times');
      expect(itemStatus(a)).toBe('red');
    }
  });
  it('an unreasonable interval stays unsupported', () => {
    expect(parse('Amoxicillin 500 every 40 hours starting 6 am for 5 days')[0].unsupported).toBeDefined();
    expect(itemStatus(parse('Vitamin D3 60000 once in 15 days 3 months')[0])).toBe('red');
    expect(itemStatus(parse('Vitamin D3 60000 units monthly for 6 months at 9 am')[0])).not.toBe('green');
  });
  it('SOS / as needed / PRN are listed, not reminded, and green without times or duration', () => {
    for (const t of ['Dolo 650 sos', 'Paracetamol 500 as needed for pain', 'Cetirizine 10 prn', 'Dolo 650 when needed']) {
      const [a] = parse(t);
      expect(a.listedOnly, t).toBe('as_needed');
      expect(a.schedule, t).toEqual([]);
      expect(itemStatus(a), t).toBe('green');
    }
    expect(readbackText(parse('Dolo 650 sos for 3 days'))).toContain('only when needed');
    expect(readbackText(parse('Dolo 650 sos for 3 days'))).toContain('no reminders');
  });
  it('a taper is listed, not reminded', () => {
    const [a] = parse('Prednisolone 20 tapering over 2 weeks');
    expect(a.listedOnly).toBe('taper');
    expect(itemStatus(a)).toBe('green');
    expect(buildDoseDrafts([a], Date.now(), Date.now())).toEqual([]);
  });
  it('as needed with fixed times, or two schedules in one segment, is kept as said and blocks Confirm', () => {
    expect(itemStatus(parse('Dolo 650 sos at night for 3 days')[0])).toBe('red');
    const [a] = parse('Dolo 650 every 8 hours as needed for 3 days');
    expect(a.unsupported).toBeTruthy();
    expect(itemStatus(a)).toBe('red');
  });
  it('a plain daily plan is unchanged', () => {
    const [a] = parse('Metformin 500 after breakfast for 1 month');
    expect(a.repeat).toBeUndefined();
    expect(a.listedOnly).toBeUndefined();
  });
});

describe('patient-language lines for the new schedules', () => {
  it('every language has fixed phrases, weekday names come from locale data, and nothing falls back to English', () => {
    const [weekly] = parse('Vitamin D3 60000 units every Sunday morning for 8 weeks');
    const [sos] = parse('Dolo 650 sos for 3 days');
    const [hourly] = parse('Amoxicillin 500 every 8 hours starting 6 am for 5 days');
    for (const lang of ['hi', 'te', 'ta', 'kn'] as const) {
      for (const it of [weekly, sos, hourly]) expect(planLine(it, lang), lang).not.toMatch(/only when needed|every Sunday|every 8 hours/);
      expect(repeatPhrase(weekly, lang)).not.toContain('{');
    }
    expect(planLine(sos, 'en')).toContain('only when needed (no reminders)');
    expect(repeatPhrase(hourly, 'en')).toBe('every 8 hours, first dose 6:00 AM');
  });
});

describe('sanity', () => {
  it('MIN and HOUR are what they say', () => {
    expect(HOUR).toBe(60 * MIN);
  });
});
