import { io } from './core';
import { handleDoctorText, handleHeard } from './engine';
import { Listener, recognitionSupported, speak, stopSpeaking } from './lib/speech';
import { WisprListener, speechCfg, speechPath, WISPR_CONFIDENCE } from './lib/wispr';
import { setUi } from './state';

/**
 * The doctor never picks a speech language. Wispr detects it per clip. Chrome's built-in speech (no Wispr key) cannot detect and needs
 * one, so it listens as Indian English, which also writes Hinglish in Latin letters, the form Rem's parser reads best.
 */
export const BROWSER_SPEECH_LANG = 'en-IN';

export const NOISY_BANNER = 'Too noisy, move closer to the mic or type below.';

/** What the mic heard: a command to Rem (practice mode), or the consultation being listened to (Live Rx). */
const heard = (text: string, confidence: number) => void (io.ambient ? handleHeard : handleDoctorText)(text, confidence);
/** Quiet is normal while a consultation is being listened to. */
const silence = () => { if (!io.ambient) setUi({ banner: NOISY_BANNER }); };

io.speak = (text, lang) => speak(text, lang);
io.interrupt = stopSpeaking;

let doctorMic: Listener | null = null;

function ensure(): Listener {
  doctorMic ??= new Listener({
    lang: BROWSER_SPEECH_LANG,
    continuous: true,
    onInterim: (t) => setUi({ interim: t }),
    onFinal: (t, c) => {
      setUi({ interim: '', banner: null });
      heard(t, c);
    },
    onState: (listening) => setUi({ listening }),
    onSilence: silence,
    onBlocked: () => setUi({ micBlocked: true, listening: false }),
    onError: (message) => setUi({ banner: message }),
  });
  return doctorMic;
}

export const WISPR_DOWN_BANNER = 'Wispr Flow could not be reached. Using browser speech: please say that again.';
export const NO_SPEECH_BANNER = 'Wispr Flow could not be reached and this browser has no speech input. Type below.';

let wisprMic: WisprListener | null = null;

/** Wispr Flow dictation: each utterance is sent to the server and its text enters the same pipeline as browser speech. */
function ensureWispr(): WisprListener {
  wisprMic ??= new WisprListener({
    onInterim: (t) => setUi({ interim: t }),
    onFinal: (t) => {
      setUi({ interim: '', banner: null });
      heard(t, WISPR_CONFIDENCE);
    },
    onState: (listening) => setUi({ listening }),
    onTranscribing: (transcribing) => setUi({ transcribing }),
    onSilence: silence,
    onBlocked: () => setUi({ micBlocked: true, listening: false }),
    onFailure: () => {
      // Wispr is out for this session: Chrome speech if there is any, else typing.
      speechCfg.wisprFailed = true;
      setUi({ transcribing: false, interim: '' });
      if (!recognitionSupported()) return void setUi({ banner: NO_SPEECH_BANNER, speechSupported: false, listening: false });
      setUi({ banner: WISPR_DOWN_BANNER });
      ensure().start();
    },
  });
  return wisprMic;
}

export function toggleDoctorMic() {
  const path = speechPath();
  if (path === 'type') {
    setUi({ speechSupported: false });
    return;
  }
  if (path === 'wispr') {
    const w = ensureWispr();
    if (w.listening) w.stop();
    else void w.start();
    return;
  }
  const m = ensure();
  if (m.listening) m.stop();
  else m.start();
}


