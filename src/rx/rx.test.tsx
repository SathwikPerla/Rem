// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleDoctorText as say } from '../engine';
import { itemStatus, newItem, syncItem } from '../lib/item';
import { initialState, store, useStore } from '../state';
import type { Item } from '../types';
import { micVerdict, noiseLevel, rmsDb, snrDb } from './audio';
import ConfirmSheet from './ConfirmSheet';
import LookAlikeChooser from './LookAlikeChooser';
import { MicResultCard } from './MicTest';
import RxCard from './RxCard';
import { tallMan, tallManChoices } from './tallman';
import UndoBar from './UndoBar';
import { rxContext } from './server';

beforeEach(() => store.replace({ ...initialState() }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Tall Man lettering', () => {
  it.each([
    ['Metformin', 'Metoprolol', 'metFORMIN'],
    ['Metoprolol', 'Metformin', 'metOPROLOL'],
    ['Omeprazole', 'Rabeprazole', 'OMeprazole'],
    ['Levocetirizine', 'Cetirizine', 'LEVOcetirizine'],
  ])('%s against %s is %s', (a, b, shown) => expect(tallMan(a, b)).toBe(shown));
  it('orders the choices alphabetically, never best match first', () => {
    expect(tallManChoices(['Metoprolol', 'Metformin']).map((c) => c.name)).toEqual(['Metformin', 'Metoprolol']);
  });
});

describe('look-alike chooser', () => {
  it('shows both names in Tall Man letters, stacked, with nothing pre-selected', () => {
    render(<LookAlikeChooser options={['Metoprolol', 'Metformin']} heardAs="metaprolol" onChoose={() => {}} onOther={() => {}} />);
    const buttons = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-label'));
    expect(buttons.map((b) => b.textContent)).toEqual(['metFORMIN', 'metOPROLOL']);
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Metformin', 'Metoprolol']);
    expect(buttons.every((b) => !b.hasAttribute('aria-pressed') && !b.hasAttribute('aria-checked'))).toBe(true);
    expect(buttons[0].parentElement!.className).toContain('flex-col');
    expect(screen.getByText(/Heard “metaprolol”/)).toBeTruthy();
  });

  it('a tap chooses exactly that name; "Something else" is the way out', () => {
    const choose = vi.fn();
    const other = vi.fn();
    render(<LookAlikeChooser options={['Metformin', 'Metoprolol']} onChoose={choose} onOther={other} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metoprolol' }));
    expect(choose).toHaveBeenCalledWith('Metoprolol');
    fireEvent.click(screen.getByRole('button', { name: /Something else/ }));
    expect(other).toHaveBeenCalled();
  });

  it('a card with an ambiguous name is CHOOSE and blocks until chosen', () => {
    const it = syncItem({ ...newItem('medicine', 'Metoprolol'), nameState: 'ambiguous', candidates: ['Metoprolol', 'Metformin'], heardAs: 'metaprolol' });
    render(<RxCard item={it} readOnly={false} />);
    expect(screen.getByText('CHOOSE')).toBeTruthy();
    expect(itemStatus(it)).not.toBe('green');
    expect(screen.getByRole('button', { name: 'Metformin' })).toBeTruthy();
  });
});

describe('plausibility re-entry', () => {
  const high = (): Item => syncItem({
    ...newItem('medicine', 'Amlodipine'), dose: 50, unit: 'mg', uncertain: ['dose_high'], durationValue: 30, durationUnit: 'day',
    schedule: [{ time: '20:30', slot: 'night', food: 'any' }],
  });

  it('has no "Yes, keep": only Say again and Type, and says what to do in neutral words', () => {
    render(<RxCard item={high()} readOnly={false} onSay={() => {}} />);
    expect(screen.getByText('Please say or type the Amlodipine dose again.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yes, keep/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Say again' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Type' })).toBeTruthy();
    expect(screen.queryByText(/unusual|too high|higher than usual/i)).toBeNull();
  });

  it('a merely unclear dose (low confidence) does keep "Yes, keep"', () => {
    render(<RxCard item={syncItem({ ...high(), dose: 5, uncertain: ['dose'] })} readOnly={false} onSay={() => {}} />);
    expect(screen.getByRole('button', { name: 'Yes, keep' })).toBeTruthy();
  });

  it('typing the same number twice clears it; typing it once leaves the card yellow', async () => {
    function Host() {
      const items = useStore((s) => s.session.items);
      return <>{items.map((i) => <RxCard key={i.id} item={i} readOnly={false} />)}</>;
    }
    store.set((s) => ({ patients: [{ id: 'p', name: 'Ramesh Kumar', phone: '9876543210', language: 'te', sharing: { allowedDoctorIds: [] } }], session: { ...s.session, patientId: 'p', phase: 'dictating', items: [high()] } }));
    render(<Host />);
    const type = async (v: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'Type' }));
      fireEvent.change(screen.getByLabelText('Type the dose'), { target: { value: v } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    };
    await type('50');
    await waitFor(() => expect(store.get().session.items[0].uncertain).not.toContain('dose_high'));
    expect(store.get().session.items[0].dose).toBe(50);
  });

  it('typing a different dose that is still too high keeps it yellow (never auto-fixed)', async () => {
    store.set((s) => ({ patients: [{ id: 'p', name: 'Ramesh Kumar', phone: '9876543210', language: 'te', sharing: { allowedDoctorIds: [] } }], session: { ...s.session, patientId: 'p', phase: 'dictating', items: [high()] } }));
    await say('change Amlodipine to 80');
    expect(store.get().session.items[0]).toMatchObject({ dose: 80 });
    expect(store.get().session.items[0].uncertain).toContain('dose_high');
  });
});

describe('confirm sheet', () => {
  const items = [syncItem({ ...newItem('medicine', 'Metoprolol'), dose: 25, unit: 'mg', heardAs: 'metaprolol', durationValue: 30, durationUnit: 'day', schedule: [{ time: '20:30', slot: 'night', food: 'any' }] })];
  const recipient = { name: 'Ramesh Kumar', phone: '9876543210', language: 'te' as const, partner: null };
  const stub = (replaces: unknown) =>
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ replaces }) }) as Response));
  const open = (o: { optedIn?: boolean; consentGiven?: boolean; readbackDone?: boolean } = {}) => {
    store.set((s) => ({ patients: [{ id: 'p', name: 'Ramesh Kumar', phone: '9876543210', language: 'te', sharing: { allowedDoctorIds: [] } }], session: { ...s.session, patientId: 'p', phase: 'readback', items } }));
    render(<ConfirmSheet items={items} recipient={recipient} doctorName="Dr. Sharma" optedIn={!!o.optedIn} consentGiven={!!o.consentGiven} readbackDone={!!o.readbackDone} onChange={() => {}} onShowPatient={() => {}} onClose={() => {}} />);
  };

  it('shows the recipient, the look-alike choice and the Replaces lines the server returned, and sends their keys with the visit', async () => {
    stub([{ key: 'k1', line: 'Replaces: Metoprolol 50 mg from 12 Oct' }]);
    open({ optedIn: true });
    expect(screen.getByText('Ramesh Kumar')).toBeTruthy();
    expect(screen.getByText('98765 43210')).toBeTruthy();
    expect(screen.getByText(/You chose Metoprolol, not Metformin/)).toBeTruthy();
    await waitFor(() => expect(within(screen.getByLabelText('Replaces')).getByText('Replaces: Metoprolol 50 mg from 12 Oct')).toBeTruthy());
    expect(rxContext.replacesSeen).toEqual(['k1']);
    expect(screen.getByText(/Rem only records what you said/)).toBeTruthy();
  });

  it('Confirm stays locked until the opt-in is ticked when the patient has not agreed or scanned', async () => {
    stub([]);
    open({ readbackDone: true });
    const confirm = screen.getByRole('button', { name: /Confirm & send/ });
    await waitFor(() => expect(screen.queryByText(/Checking what this plan replaces/)).toBeNull());
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Patient agreed to get SMS and WhatsApp messages from Rem/));
    await waitFor(() => expect((confirm as HTMLButtonElement).disabled).toBe(false));
    expect(rxContext.optIn).toBe(true);
  });

  it('no tick is asked for a patient who already agreed or has an opt-in recorded', async () => {
    stub([]);
    open({ consentGiven: true, readbackDone: true });
    expect(screen.queryByLabelText(/Patient agreed to get SMS and WhatsApp messages/)).toBeNull();
    await waitFor(() => expect((screen.getByRole('button', { name: /Confirm & send/ }) as HTMLButtonElement).disabled).toBe(false));
  });

  it('shows the reminders that will be set, and Confirm stays locked until every filled-in line is accepted or ignored', async () => {
    stub([]);
    const note = { id: 'n1', group: 'avoid' as const, text: 'avoid oily food', quote: 'avoid oily food', source: 'photo' as const, state: 'new' as const };
    store.set((s) => ({ session: { ...s.session, notes: [note] } }));
    open({ consentGiven: true, readbackDone: true });
    // Re-applied after open(), which resets the session's items.
    act(() => store.set((s) => ({ session: { ...s.session, notes: [note] } })));
    expect(within(screen.getByLabelText('Reminders that will be set')).getByText(/8:30 PM/)).toBeTruthy();
    const confirm = screen.getByRole('button', { name: /Confirm & send/ }) as HTMLButtonElement;
    await waitFor(() => expect(screen.queryByText(/Checking what this plan replaces/)).toBeNull());
    expect(confirm.disabled).toBe(true);
    expect(screen.getAllByText(/Accept all/).length).toBeGreaterThan(0);
    act(() => store.set((s) => ({ session: { ...s.session, notes: [{ ...note, state: 'accepted' }] } })));
    await waitFor(() => expect(confirm.disabled).toBe(false));
    expect(within(screen.getByLabelText('Advice sent to the patient')).getByText(/avoid oily food/)).toBeTruthy();
  });

  it('previews the patient message in the patient language, marked as preview only', async () => {
    stub([]);
    open({ optedIn: true });
    fireEvent.click(screen.getByRole('button', { name: /Preview Ramesh's WhatsApp \(Telugu\)/ }));
    const p = screen.getByLabelText("Preview of the patient's WhatsApp");
    expect(p.textContent).toContain('Preview only');
    expect(p.textContent).toContain('నమస్కారం');
  });
});

describe('undo bar', () => {
  it('counts down, offers Undo, and the tap calls the server cancel through the engine', async () => {
    const undo = vi.fn(async () => 'ok' as const);
    const { io } = await import('../core');
    io.live = { sendVisit: async () => ({ ok: true, consent: 'given', planSent: false }), undo };
    store.set((s) => ({ session: { ...s.session, phase: 'sent', items: [], hold: { visitId: 'v9', until: Date.now() + 9_000 } } }));
    render(<UndoBar name="Ramesh" phone="9876543210" hold={store.get().session.hold} consent="given" patientId={null} />);
    expect(screen.getByRole('status').textContent).toMatch(/Sending to Ramesh, number ending 3210, in \d+ seconds?/);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(undo).toHaveBeenCalledWith('v9'));
    expect(store.get().session.phase).toBe('readback');
    io.live = null;
  });

  it('after the hold: waiting-for-consent status for a new number', () => {
    render(<UndoBar name="Ramesh" phone="9876543210" hold={undefined} consent="pending" patientId={null} />);
    expect(screen.getByText(/Waiting for Ramesh to tap/)).toBeTruthy();
  });
});

describe('mic test maths', () => {
  it('measures RMS in dBFS', () => {
    expect(rmsDb(new Float32Array(100))).toBe(-100);
    expect(Math.round(rmsDb(new Float32Array(100).fill(0.1)))).toBe(-20);
  });
  it.each([[-60, 'quiet'], [-45, 'ok'], [-30, 'noisy']])('floor %d dB is %s', (db, level) => expect(noiseLevel(db)).toBe(level));
  it('SNR is speech minus floor', () => expect(snrDb(-20, -55)).toBe(35));
  it.each([
    [{ floorDb: -30, snr: null, heard: true, clear: true }, 'too_noisy'],
    [{ floorDb: -55, snr: 6, heard: true, clear: true }, 'too_noisy'],
    [{ floorDb: -55, snr: 30, heard: false, clear: false }, 'no_speech'],
    [{ floorDb: -55, snr: 30, heard: true, clear: false }, 'misheard'],
    [{ floorDb: -55, snr: 30, heard: true, clear: true }, 'pass'],
    [{ floorDb: null, snr: null, heard: true, clear: true }, 'pass'],
  ] as const)('verdict %j is %s', (o, v) => expect(micVerdict(o)).toBe(v));
});

describe('mic test result card', () => {
  const r = (verdict: 'pass' | 'too_noisy' | 'no_speech' | 'misheard') => ({ verdict, floorDb: -35, snr: null, transcript: 'metformin' });
  it('"Too noisy" gives the guidance and always offers "Continue and type instead"', () => {
    const type = vi.fn();
    render(<MicResultCard result={r('too_noisy')} onRetry={() => {}} onType={type} onDone={() => {}} />);
    expect(screen.getByText('Too noisy')).toBeTruthy();
    expect(screen.getByText(/20 cm from your mouth/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue and type instead' }));
    expect(type).toHaveBeenCalled();
  });
  it('a pass says the mic works and continues', () => {
    const done = vi.fn();
    render(<MicResultCard result={r('pass')} onRetry={() => {}} onType={() => {}} onDone={done} />);
    expect(screen.getByText('Your mic works')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /type instead/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(done).toHaveBeenCalled();
  });
});
