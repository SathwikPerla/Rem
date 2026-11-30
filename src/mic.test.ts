// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ opts: null as null | { onFinal: (t: string, c: number) => void; onFailure: (r: string) => void }, started: 0, stopped: 0, said: [] as [string, number][] }));
vi.mock('./lib/wispr', async (orig) => ({
  ...(await orig<typeof import('./lib/wispr')>()),
  WisprListener: class {
    listening = false; // always reports idle, so each toggle starts it
    constructor(o: NonNullable<typeof h.opts>) { h.opts = o; }
    async start() { h.started++; }
    stop() { h.stopped++; }
  },
}));
vi.mock('./engine', () => ({ handleDoctorText: vi.fn(async (t: string, c: number) => void h.said.push([t, c])) }));

import { noSpeechBanner, speechDownBanner, toggleDoctorMic } from './mic';
import { setSpeechProvider, speechCfg } from './lib/wispr';
import { initialState, store } from './state';

const chrome = { started: 0 };
class FakeRecognition {
  lang = ''; continuous = false; interimResults = false; maxAlternatives = 1;
  onresult = null; onerror = null; onend = null; onstart = null;
  start() { chrome.started++; }
  stop() {}
  abort() {}
}

beforeEach(() => {
  store.replace({ ...initialState() });
  Object.assign(h, { started: 0, stopped: 0, said: [] }); // opts stay: mic.ts builds its Wispr listener once
  chrome.started = 0;
  vi.stubGlobal('MediaRecorder', class {});
  vi.stubGlobal('AudioContext', class {});
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => ({}) }, configurable: true });
  setSpeechProvider('wispr');
});
afterEach(() => {
  vi.unstubAllGlobals();
  setSpeechProvider('browser');
});

describe('the doctor mic with Wispr Flow on', () => {
  it('(first, before Chrome speech is warm) with the browser provider, the default, Wispr is never started', () => {
    setSpeechProvider('browser');
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
    toggleDoctorMic();
    expect(h.started).toBe(0);
    expect(chrome.started).toBe(1);
  });

  it('records through Wispr, not Chrome speech', () => {
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
    toggleDoctorMic();
    expect(h.started).toBe(1);
    expect(chrome.started).toBe(0);
  });

  it('feeds the text into the same engine entry point as Chrome speech', () => {
    toggleDoctorMic();
    h.opts!.onFinal('Confirm and send.', 0.9);
    expect(h.said).toEqual([['Confirm and send.', 0.9]]);
  });

  it('on an error it falls back to Chrome speech with a short message', () => {
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
    toggleDoctorMic();
    h.opts!.onFailure('failed');
    expect(speechCfg.wisprFailed).toBe(true);
    expect(store.get().ui.banner).toBe(speechDownBanner());
    expect(chrome.started).toBe(1);
  });

  it('with no Chrome speech either it falls back to typing', () => {
    toggleDoctorMic();
    h.opts!.onFailure('not_configured');
    expect(store.get().ui.banner).toBe(noSpeechBanner());
    expect(store.get().ui.speechSupported).toBe(false);
    expect(store.get().ui.listening).toBe(false);
  });

  it('with Sarvam on, the warning names Sarvam, not Wispr Flow', () => {
    setSpeechProvider('sarvam');
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
    toggleDoctorMic();
    h.opts!.onFailure('failed');
    expect(store.get().ui.banner).toBe('Sarvam AI could not be reached. Using browser speech: please say that again.');
  });
});
