import { isValidTimeZone, type PatientLang } from '@rem/core';
import { decrypt, maskPhone } from './crypto';
import { db } from './db';
import { pilotLanguages } from './config';
import { isOfferedLang, offeredLanguages } from './share/offered';
import type { Prisma } from './generated/client';
import type { Ctx } from './policy';

/**
 * The clinic's own settings (PRODUCT_PLAN 4.2 Onboarding / Clinic settings) and the owner's notification and away-mode choices.
 * The target is always the caller's clinic or user, never an id a route passes in.
 */

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export interface OpdWindow { open: string; close: string }
export type OpdHours = Partial<Record<Weekday, OpdWindow[]>>;

/** Opening hours as the owner typed them: at most three windows a day, each closing after it opens, none overlapping. */
export function validOpdHours(h: OpdHours): boolean {
  let any = false;
  for (const d of WEEKDAYS) {
    const w = [...(h[d] ?? [])].sort((a, b) => a.open.localeCompare(b.open));
    if (w.length > 3) return false;
    for (let i = 0; i < w.length; i++) {
      if (w[i].open >= w[i].close) return false;
      if (i > 0 && w[i].open < w[i - 1].close) return false;
      any = true;
    }
  }
  return any;
}

export const validTimezone = isValidTimeZone;

const hoursOf = (raw: unknown): OpdHours => (raw && typeof raw === 'object' ? (raw as OpdHours) : {});
const hasHours = (h: OpdHours) => WEEKDAYS.some((d) => (h[d]?.length ?? 0) > 0);

type ClinicRow = Prisma.ClinicGetPayload<object>;

/** What the owner still has to fill in before the clinic counts as set up. Hours are required: the bot's honest "clinic closed" line and the urgent escalation depend on them. */
export function missingSetup(c: Pick<ClinicRow, 'name' | 'phone' | 'address' | 'languages' | 'opdHours'>): string[] {
  const out: string[] = [];
  if (!c.name.trim()) out.push('name');
  if (!c.phone?.trim()) out.push('phone');
  if (!c.address?.trim()) out.push('address');
  if (!c.languages.length) out.push('languages');
  if (!hasHours(hoursOf(c.opdHours))) out.push('opdHours');
  return out;
}

export type AwayState = 'off' | 'scheduled' | 'active';
export const awayState = (c: Pick<ClinicRow, 'awayFrom' | 'awayUntil'>, now = new Date()): AwayState =>
  !c.awayFrom || !c.awayUntil || c.awayUntil <= now ? 'off' : c.awayFrom > now ? 'scheduled' : 'active';

export function clinicSettingsView(c: ClinicRow) {
  const missing = missingSetup(c);
  return {
    id: c.id,
    name: c.name,
    phone: c.phone ?? '',
    address: c.address ?? '',
    city: c.city ?? '',
    timezone: c.timezone,
    languages: c.languages as PatientLang[],
    opdHours: hoursOf(c.opdHours),
    status: c.status,
    setup: { complete: missing.length === 0, missing },
    pilotLanguages: pilotLanguages(),
    /** Everything the doctor may choose: the pilot languages, then the machine-translated ones. */
    offeredLanguages: offeredLanguages(),
    away: {
      state: awayState(c),
      from: c.awayFrom,
      until: c.awayUntil,
      // The delegate number is shown masked: the owner typed it, and settings pages are often open on a shared screen.
      delegate: c.awayDelegatePhoneEnc ? maskPhone(decrypt(c.awayDelegatePhoneEnc)) : null,
    },
  };
}

export interface ClinicSettingsInput {
  name: string;
  phone: string;
  address: string;
  city?: string;
  timezone: string;
  languages: PatientLang[];
  opdHours: OpdHours;
}

/** Only the offered languages may be chosen: Rem's own, and the machine-translated ones the doctor sends by hand. */
export const offerableLanguages = (langs: readonly string[]): PatientLang[] => [...new Set(langs)].filter(isOfferedLang);

export const updateClinicSettings = (ctx: Pick<Ctx, 'clinic'>, i: ClinicSettingsInput) =>
  db.clinic.update({
    where: { id: ctx.clinic.id },
    data: { name: i.name, displayName: i.name.slice(0, 30), phone: i.phone, address: i.address, city: i.city || null, timezone: i.timezone, languages: i.languages, opdHours: i.opdHours as Prisma.InputJsonObject },
  });

export const setAfterHoursAlerts = (ctx: Pick<Ctx, 'user'>, on: boolean) => db.user.update({ where: { id: ctx.user.id }, data: { afterHoursAlerts: on } });
