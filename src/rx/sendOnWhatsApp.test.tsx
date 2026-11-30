// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SendOnWhatsApp, { clickToChat, openInApp } from './SendOnWhatsApp';
import { shareVisit } from './server';
import { api } from '../api';
import { handSend } from '../lib/handSend';

vi.mock('./server', () => ({ shareVisit: vi.fn() }));
vi.mock('../api', () => ({ api: vi.fn(async () => ({ ok: true, status: 200, data: {} })) }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('clickToChat', () => {
  it('keeps the text exactly, including new lines, symbols and Indian scripts', () => {
    const text = 'నమస్కారం Ramesh,\n1. Metformin 500 mg & food? #1 100%\n• ఉప్పు తగ్గించండి';
    const url = new URL(clickToChat('919876543210', text));
    expect(url.origin + url.pathname).toBe('https://wa.me/919876543210');
    expect(url.searchParams.get('text')).toBe(text);
    const app = new URL(openInApp('919876543210', text));
    expect(app.protocol).toBe('whatsapp:');
    expect(app.searchParams.get('phone')).toBe('919876543210');
    expect(app.searchParams.get('text')).toBe(text);
  });
});

describe('SendOnWhatsApp', () => {
  it('links to the patient chat with the server text, without opening it by itself', async () => {
    const open = vi.spyOn(handSend, 'open').mockImplementation(() => {});
    vi.mocked(shareVisit).mockResolvedValue({ ok: true, phone: '919876543210', text: 'Hello\n*1. Metformin*' });
    render(<SendOnWhatsApp visitId="v1" name="Ramesh" />);
    const link = await screen.findByRole('link', { name: 'Send to patient' });
    expect(open).not.toHaveBeenCalled();
    expect(link.getAttribute('href')).toBe(openInApp('919876543210', 'Hello\n*1. Metformin*'));
    expect(screen.getByRole('link', { name: /Use the browser/ }).getAttribute('href')).toBe(clickToChat('919876543210', 'Hello\n*1. Metformin*'));
    expect(screen.getByText('1. Metformin').tagName).toBe('STRONG');
  });

  it('opens the patient chat by itself, once, right after "Confirm & send on WhatsApp"', async () => {
    const open = vi.spyOn(handSend, 'open').mockImplementation(() => {});
    vi.mocked(shareVisit).mockResolvedValue({ ok: true, phone: '919876543210', text: 'Hello' });
    handSend.request();
    render(<SendOnWhatsApp visitId="v3" name="Ramesh" />);
    await screen.findByRole('link', { name: 'Send to patient' });
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(openInApp('919876543210', 'Hello'));
    cleanup();
    render(<SendOnWhatsApp visitId="v3" name="Ramesh" />);
    await screen.findByRole('link', { name: 'Send to patient' });
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('drops an old request, so WhatsApp never opens long after the click', () => {
    vi.useFakeTimers();
    handSend.request();
    vi.advanceTimersByTime(9000);
    expect(handSend.take()).toBe(false);
    vi.useRealTimers();
  });

  it("without a recorded agreement, one tap records the doctor's tick and opens the patient chat", async () => {
    const open = vi.spyOn(handSend, 'open').mockImplementation(() => {});
    vi.mocked(shareVisit).mockResolvedValueOnce({ ok: false, error: 'no_consent' }).mockResolvedValue({ ok: true, phone: '919876543210', text: 'Hello' });
    render(<SendOnWhatsApp visitId="v4" name="Ramesh" />);
    const button = await screen.findByRole('button', { name: /Patient agreed/ });
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(button);
    await screen.findByRole('link', { name: 'Send to patient' });
    expect(api).toHaveBeenCalledWith('POST', '/api/visits/v4/opt-in', {});
    expect(open).toHaveBeenCalledWith(openInApp('919876543210', 'Hello'));
  });

  it('shows why, and no link, when the patient may not be messaged', async () => {
    vi.mocked(shareVisit).mockResolvedValue({ ok: false, error: 'patient_said_no' });
    render(<SendOnWhatsApp visitId="v2" name="Ramesh" />);
    await screen.findByText(/has said no to messages/);
    expect(screen.queryByRole('link')).toBeNull();
  });
});
