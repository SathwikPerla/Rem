// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlagDetail as Detail, PatientDetail as PD } from './client';
import { DeskPatients, DeskToday } from './screens/Desk';
import FlagDetail from './screens/FlagDetail';
import { DosesTab } from './screens/PatientDetail';
import StopSheet from './screens/StopSheet';
import UrgentInterstitial from './screens/UrgentInterstitial';
import { clearQueryCache } from './query';

type Handler = (method: string, body: unknown) => { status?: number; json: unknown };
const calls: { method: string; path: string; body: unknown }[] = [];
function stubApi(routes: Record<string, Handler>) {
  calls.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init?.method ?? 'GET', path, body });
    const h = routes[`${init?.method ?? 'GET'} ${path}`];
    const r = h ? h(init?.method ?? 'GET', body) : { status: 404, json: { error: 'not_found' } };
    return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, json: async () => r.json } as Response;
  }));
}
beforeEach(() => clearQueryCache());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const identity = { id: 'p1', name: 'Ramesh Kumar', last4: '3210', language: 'te' as const, consent: 'given' as const, sharing: false, hasPartner: false, onToday: true };
const detail = (over: Partial<PD> = {}): PD => ({
  patient: { ...identity, phone: '98xxxxxx10', canRead: true, pausedUntil: null, pause: null, deceasedAt: null, partner: null },
  plans: [{ id: 'v1', version: 1, status: 'active', supersedesId: null, date: '2026-11-27', confirmedAt: '2026-11-27T05:00:00Z', planSentAt: '2026-11-27T05:00:00Z', remindersStoppedAt: null, doctor: 'Dr. Sharma', items: [{ id: 'i1', type: 'medicine', name: 'Amlodipine', dose: 5, unit: 'mg', schedule: [{ time: '20:30', slot: 'night', food: 'any' }] }, { id: 'i2', type: 'medicine', name: 'Metformin', dose: 500, unit: 'mg', schedule: [{ time: '08:00', slot: 'morning', food: 'after' }] }] }],
  doses: null,
  health: { details: { conditions: [], allergies: [] }, visits: [] },
  ...over,
});

describe('tier hiding (T2 follows sharing)', () => {
  it('an unshared patient shows why doses are hidden and no adherence numbers', () => {
    const { container } = render(<DosesTab detail={detail()} />);
    expect(screen.getByText(/hasn’t shared this with your clinic/)).toBeTruthy();
    expect(container.textContent).not.toMatch(/taken|\d+%/);
  });
  it('a sharing patient shows the 7-day strip with symbols', () => {
    const days = Array.from({ length: 7 }, (_, i) => ({ date: `2026-11-${21 + i}`, taken: 2, late: 0, missed: i === 3 ? 1 : 0, pending: 0, skipped: 0 }));
    render(<DosesTab detail={detail({ doses: { days, totals: { taken: 14, missed: 1, scheduled: 15 } } })} />);
    expect(screen.getByText(/14 of 15/)).toBeTruthy();
    expect(screen.getAllByText(/✗1/).length).toBe(1);
  });
});

describe('stop sheet', () => {
  it('shows the exact patient wording for each kind and a confirm step before anything is sent', async () => {
    stubApi({ 'POST /api/patients/p1/plan-actions': () => ({ json: { ok: true } }) });
    const done = vi.fn();
    render(<StopSheet detail={detail()} doctor="Dr. Sharma" onClose={() => {}} onDone={done} />);
    fireEvent.click(screen.getByLabelText(/Stop reminders only/));
    fireEvent.change(screen.getByLabelText('Which medicine?'), { target: { value: 'i1' } });
    fireEvent.click(screen.getByText('Continue'));
    expect(screen.getByText('Reminders for Amlodipine have stopped. Your medicines are not changed. Ask Dr Sharma before changing any medicine.')).toBeTruthy();
    expect(calls.length).toBe(0); // nothing sent yet
    fireEvent.click(screen.getByText('Stop reminders and tell the patient'));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/api/patients/p1/plan-actions', body: { kind: 'reminders_only', targets: [{ visitId: 'v1', itemId: 'i1' }] } });
  });
  it('"Doctor stopped" uses the other wording; deceased says nothing is sent; a pause needs a future date', async () => {
    stubApi({});
    render(<StopSheet detail={detail()} doctor="Sharma" onClose={() => {}} onDone={() => {}} />);
    fireEvent.click(screen.getByLabelText(/Doctor stopped this medicine/));
    fireEvent.click(screen.getByText('Continue'));
    expect(screen.getByText('Dr Sharma has stopped your medicines.')).toBeTruthy();
    fireEvent.click(screen.getByText('Back'));
    fireEvent.click(screen.getByLabelText(/Mark as deceased/));
    fireEvent.click(screen.getByText('Continue'));
    expect(screen.getByText(/Nothing will be sent/)).toBeTruthy();
    fireEvent.click(screen.getByText('Back'));
    fireEvent.click(screen.getByLabelText(/Pause until a date/));
    expect((screen.getByText('Continue') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Pause until'), { target: { value: '2000-01-01' } });
    expect((screen.getByText('Continue') as HTMLButtonElement).disabled).toBe(true);
  });
  it('says so when the server refuses, and changes nothing', async () => {
    stubApi({});
    render(<StopSheet detail={detail()} doctor="Sharma" onClose={() => {}} onDone={() => {}} />);
    fireEvent.click(screen.getByLabelText(/Mark as deceased/));
    fireEvent.click(screen.getByText('Continue'));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as deceased' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Something went wrong|not found|could not be found/i));
  });
});

const flag = (over: Partial<Detail> = {}): Detail => ({
  id: 'f1', priority: 'P0', kind: 'emergency', at: new Date().toISOString(), text: 'chest pain', acknowledgedAt: null, acknowledgedBy: null, resolvedAt: null, outcome: null, canReply: true,
  patient: { id: 'p1', name: 'Ramesh Kumar', phone: '9876543210', language: 'te', partner: { name: 'Lakshmi', phone: '9123456780', language: 'hi' } },
  windowClosesAt: new Date(Date.now() + 3_600_000).toISOString(), quickReplies: [], note: null, ...over,
});

describe('urgent interstitial', () => {
  it('shows the 108 guidance and tel: calls, has no close button, and acknowledges with "I\'m on it"', async () => {
    stubApi({ 'POST /api/inbox/f1/acknowledge': () => ({ json: { ok: true } }) });
    const acked = vi.fn();
    render(<UrgentInterstitial flag={flag()} onAcknowledged={acked} onOpen={() => {}} />);
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(screen.getByText(/call 108 \(ambulance\)/)).toBeTruthy();
    expect(screen.getByText(/Call Ramesh/).closest('a')?.getAttribute('href')).toBe('tel:+919876543210');
    expect(screen.getByText(/Call Lakshmi/).closest('a')?.getAttribute('href')).toBe('tel:+919123456780');
    expect(screen.queryByLabelText(/close/i)).toBeNull();
    fireEvent.click(screen.getByText("I'm on it"));
    await waitFor(() => expect(acked).toHaveBeenCalled());
    expect(calls[0].path).toBe('/api/inbox/f1/acknowledge');
  });
  it('adds Tele-MANAS for self-harm', () => {
    render(<UrgentInterstitial flag={flag({ kind: 'self_harm' })} onAcknowledged={() => {}} onOpen={() => {}} />);
    expect(screen.getByText('14416')).toBeTruthy();
  });
});

describe('quick replies', () => {
  it('after 24 hours the doctor sees "Call instead" and no reply buttons', async () => {
    stubApi({ 'GET /api/inbox/f1': () => ({ json: { flag: flag({ priority: 'P1', kind: 'question', canReply: false, windowClosesAt: null, quickReplies: [] }) } }) });
    render(<FlagDetail id="f1" />);
    await waitFor(() => expect(screen.getByText(/Call instead/)).toBeTruthy());
    expect(screen.queryByText(/Send to Ramesh/)).toBeNull();
  });
  it('inside the window shows the exact translated text before sending, then sends the chosen key', async () => {
    const q = [{ key: 'seen', label: 'I have seen your message', preview: 'Dr Sharma (Clinic) నుండి సందేశం: మీ సందేశం చూశాను.' }];
    stubApi({
      'GET /api/inbox/f1': () => ({ json: { flag: flag({ priority: 'P1', kind: 'question', quickReplies: q }) } }),
      'POST /api/inbox/f1/quick-reply': () => ({ json: { ok: true, text: q[0].preview } }),
    });
    render(<FlagDetail id="f1" />);
    await waitFor(() => screen.getByLabelText('I have seen your message'));
    fireEvent.click(screen.getByLabelText('I have seen your message'));
    expect(screen.getByText(q[0].preview)).toBeTruthy();
    fireEvent.click(screen.getByText('Send to Ramesh'));
    await waitFor(() => expect(calls.some((c) => c.path === '/api/inbox/f1/quick-reply' && (c.body as { key: string }).key === 'seen')).toBe(true));
  });
});

describe('front desk lite', () => {
  const t0 = [identity, { ...identity, id: 'p2', name: 'Sita Devi', last4: '4455', consent: 'pending' as const, onToday: false }];
  it('shows only name, last 4 digits, language and consent, and asks only T0 endpoints', async () => {
    stubApi({ 'GET /api/today': () => ({ json: { patients: t0 } }), 'GET /api/patients': () => ({ json: { patients: t0 } }) });
    const { container, unmount } = render(<DeskToday />);
    await waitFor(() => screen.getByText('Ramesh Kumar'));
    unmount();
    const r = render(<DeskPatients />);
    await waitFor(() => screen.getByText('Sita Devi'));
    const text = container.textContent! + r.container.textContent!;
    expect(text).toMatch(/••••3210/);
    expect(text).not.toMatch(/Amlodipine|Metformin|taken|adherence|dose|\d+%/i);
    const paths = calls.map((c) => c.path);
    expect(paths.every((p) => p === '/api/today' || p === '/api/patients')).toBe(true);
    expect(JSON.stringify(t0)).not.toMatch(/phone/); // the T0 shape carries no full number
  });
});
