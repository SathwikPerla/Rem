import { describe, expect, it } from 'vitest';
import type { OwnerPatientRow } from './client';
import { opdProblem } from './logic/opd';
import { interstitialFor } from './logic/urgent';
import { DECEASED_COPY, patientMessage, STOP_KINDS, validPauseDate } from './logic/stop';
import { mobileDigits } from './logic/phone';
import { keyBytes } from './push';
import { matchRoute } from './router';
import { filterPatients } from './screens/Patients';

describe('stop wording (PRODUCT_PLAN 4.2: two different stops)', () => {
  it('"Doctor stopped this medicine" says the doctor stopped it', () => {
    expect(patientMessage('doctor_stopped', 'Dr. Sharma', 'Amlodipine 5 mg')).toBe('Dr Sharma has stopped Amlodipine 5 mg.');
  });
  it('"Reminders only" says the medicines are not changed and to ask the doctor', () => {
    expect(patientMessage('reminders_only', 'Sharma', 'Amlodipine')).toBe('Reminders for Amlodipine have stopped. Your medicines are not changed. Ask Dr Sharma before changing any medicine.');
  });
  it('the two kinds have different labels, and reminders-only never says the medicine was stopped', () => {
    expect(STOP_KINDS.doctor_stopped.label).not.toBe(STOP_KINDS.reminders_only.label);
    expect(patientMessage('reminders_only', 'S', 'X')).not.toMatch(/has stopped X/);
    expect(DECEASED_COPY.summary).toMatch(/Nothing is sent/);
  });
  it('a pause must end after today', () => {
    const today = new Date(2026, 10, 27);
    expect(validPauseDate('2026-11-27', today)).toBe(false);
    expect(validPauseDate('2026-11-26', today)).toBe(false);
    expect(validPauseDate('2026-11-28', today)).toBe(true);
    expect(validPauseDate('', today)).toBe(false);
  });
});

describe('P0 interstitial gating', () => {
  it('shows for an unacknowledged urgent flag, once per foreground, and never for an acknowledged one', () => {
    expect(interstitialFor({ unacknowledged: ['a'], shown: new Set(), dictating: false })).toBe('a');
    expect(interstitialFor({ unacknowledged: [], shown: new Set(), dictating: false })).toBeNull(); // acknowledged: not in the list
    expect(interstitialFor({ unacknowledged: ['a'], shown: new Set(['a']), dictating: false })).toBeNull();
    expect(interstitialFor({ unacknowledged: ['a', 'b'], shown: new Set(['a']), dictating: false })).toBe('b');
  });
  it('does not cover a prescription being dictated (the banner and push carry it there)', () => {
    expect(interstitialFor({ unacknowledged: ['a'], shown: new Set(), dictating: true })).toBeNull();
  });
});

describe('opening hours', () => {
  it('requires at least one window and sane times', () => {
    expect(opdProblem({})).toMatch(/at least one day/);
    expect(opdProblem({ mon: [{ open: '09:00', close: '13:00' }] })).toBeNull();
    expect(opdProblem({ mon: [{ open: '13:00', close: '09:00' }] })).toMatch(/after opening/);
    expect(opdProblem({ mon: [{ open: '09:00', close: '13:00' }, { open: '12:00', close: '14:00' }] })).toMatch(/overlap/);
  });
});

describe('routes, phones, search, push key', () => {
  it('matches the app routes', () => {
    expect(matchRoute('/')).toEqual({ name: 'today' });
    expect(matchRoute('/patients/abc')).toEqual({ name: 'patient', id: 'abc' });
    expect(matchRoute('/inbox')).toEqual({ name: 'inbox' });
    expect(matchRoute('/inbox/f1')).toEqual({ name: 'inbox', id: 'f1' });
    expect(matchRoute('/invite/tok')).toEqual({ name: 'invite', token: 'tok' });
    expect(matchRoute('/mic-test')).toEqual({ name: 'mictest' });
    expect(matchRoute('/nope/nope/nope')).toEqual({ name: 'notfound' });
  });
  it('accepts Indian mobile numbers only', () => {
    expect(mobileDigits('+91 98765 43210')).toBe('9876543210');
    expect(mobileDigits('12345')).toBeNull();
  });
  const row = (name: string, last4: string, consent: OwnerPatientRow['consent']): OwnerPatientRow => ({ id: name, name, last4, language: 'te', consent, sharing: false, hasPartner: false, onToday: false, phone: '', lastVisit: null, adherence: null });
  it('searches by name or last 4 digits and filters', () => {
    const rows = [row('Ramesh Kumar', '3210', 'given'), row('Sita Devi', '4455', 'pending')];
    expect(filterPatients(rows, 'ram', 'all', new Set()).map((p) => p.name)).toEqual(['Ramesh Kumar']);
    expect(filterPatients(rows, '4455', 'all', new Set()).map((p) => p.name)).toEqual(['Sita Devi']);
    expect(filterPatients(rows, '', 'waiting', new Set()).map((p) => p.name)).toEqual(['Sita Devi']);
    expect(filterPatients(rows, '', 'active', new Set()).map((p) => p.name)).toEqual(['Ramesh Kumar']);
    expect(filterPatients(rows, '', 'flags', new Set(['Ramesh Kumar'])).map((p) => p.name)).toEqual(['Ramesh Kumar']);
  });
  it('decodes a VAPID key', () => {
    expect(Array.from(keyBytes('AQID'))).toEqual([1, 2, 3]);
  });
});
