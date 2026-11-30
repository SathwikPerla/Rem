import { describe, expect, it } from 'vitest';
import { plain } from './normalize';
import { Vad, encodeWav, speechPath, toBase64 } from './wispr';

const on = { provider: 'wispr', wisprFailed: false, recorder: true, browser: true } as const;

describe('which speech engine the mic uses', () => {
  it.each([
    ['server says browser', { ...on, provider: 'browser' as const }, 'browser'],
    ['server says browser, no Chrome speech', { ...on, provider: 'browser' as const, browser: false }, 'type'],
    ['wispr on and usable', on, 'wispr'],
    ['wispr on, browser has no speech either: still wispr', { ...on, browser: false }, 'wispr'],
    ['wispr on but this browser cannot record: Chrome speech', { ...on, recorder: false }, 'browser'],
    ['wispr on, cannot record, no Chrome speech: typing', { ...on, recorder: false, browser: false }, 'type'],
    ['wispr failed this session: Chrome speech', { ...on, wisprFailed: true }, 'browser'],
    ['wispr failed, no Chrome speech: typing', { ...on, wisprFailed: true, browser: false }, 'type'],
  ] as const)('%s -> %s', (_n, o, want) => expect(speechPath({ ...o })).toBe(want));
});

describe('voice commands arrive as Wispr text: punctuation and capitals do not change what they mean', () => {
  it.each(['Confirm.', 'Confirm and send.', 'CONFIRM', 'Confirm, and send!'])('"%s"', (said) => expect(plain(said)).toMatch(/^(confirm|confirm and send)$/));
  it('a phrase that merely contains confirm is not the command', () => expect(plain('Please confirm the dose is 500.')).not.toMatch(/^(confirm|confirm and send)$/));
});

describe('pause detection', () => {
  // Feed 50 ms ticks: quiet (-70 dB) for the noise floor, then speech (-20 dB), then a pause.
  const run = (script: [number, number][]) => {
    const vad = new Vad();
    const events: [number, string][] = [];
    let t = 1000;
    for (const [db, ms] of script) for (let i = 0; i < ms / 50; i++, t += 50) {
      const e = vad.feed(db, t);
      if (e) events.push([t, e]);
    }
    return events.map(([, e]) => e);
  };
  it('starts on speech and ends after the pause, once', () => expect(run([[-70, 600], [-20, 1500], [-70, 2000]])).toEqual(['start', 'end']));
  it('a short pause inside a sentence does not end it', () => expect(run([[-70, 600], [-20, 800], [-70, 600], [-20, 800], [-70, 2000]])).toEqual(['start', 'end']));
  it('a click shorter than the minimum is not speech', () => expect(run([[-70, 600], [-20, 100], [-70, 3000]])).toEqual([]));
  it('steady noise raises the bar: it is not speech', () => expect(run([[-35, 600], [-33, 3000]])).toEqual([]));
  it('is cut at the maximum length (15 s), so long talk still reaches the screen', () => expect(run([[-70, 600], [-20, 15_050]])).toEqual(['start', 'end']));
});

describe('the clip sent to the server', () => {
  it('is a 16 kHz mono 16-bit WAV of the right length', () => {
    const wav = encodeWav(new Float32Array(16_000).fill(0.5));
    const v = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
    expect([v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true)]).toEqual([1, 16_000, 16]);
    expect(wav.length).toBe(44 + 32_000);
    expect(v.getInt16(44, true)).toBe(16384);
  });
  it('base64 round-trips a large clip', () => {
    const bytes = new Uint8Array(100_000).map((_, i) => i % 251);
    expect(Uint8Array.from(atob(toBase64(bytes)), (c) => c.charCodeAt(0))).toEqual(bytes);
  });
});
