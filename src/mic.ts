import { io } from './core';
import { handleDoctorText } from './engine';
import { Listener, recognitionSupported, speak, stopSpeaking } from './lib/speech';
import { setUi, store } from './state';

export const NOISY_BANNER = 'Too noisy, move closer to the mic or type below.';

io.speak = (text, lang) => speak(text, lang);
io.interrupt = stopSpeaking;

let doctorMic: Listener | null = null;

function ensure(): Listener {
  doctorMic ??= new Listener({
    lang: store.get().doctor.languageProfile,
    continuous: true,
    onInterim: (t) => setUi({ interim: t }),
    onFinal: (t, c) => {
      setUi({ interim: '', banner: null });
      void handleDoctorText(t, c);
    },
    onState: (listening) => setUi({ listening }),
    onSilence: () => setUi({ banner: NOISY_BANNER }),
    onBlocked: () => setUi({ micBlocked: true, listening: false }),
  });
  return doctorMic;
}

export function toggleDoctorMic() {
  if (!recognitionSupported()) {
    setUi({ speechSupported: false });
    return;
  }
  const m = ensure();
  m.opts.lang = store.get().doctor.languageProfile;
  if (m.listening) m.stop();
  else m.start();
}

export function setDoctorMicLang(lang: string) {
  doctorMic?.setLang(lang);
}
