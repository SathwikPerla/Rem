import { useState } from 'react';
import { store } from '../state';
import { Button } from './ui';

export const SPEECH_PROFILES: { code: string; label: string }[] = [
  { code: 'en-IN', label: 'English, Indian accent (best for mixed Hinglish)' },
  { code: 'hi-IN', label: 'Hindi (हिंदी)' },
  { code: 'te-IN', label: 'Telugu (తెలుగు)' },
  { code: 'ta-IN', label: 'Tamil (தமிழ்)' },
  { code: 'kn-IN', label: 'Kannada (ಕನ್ನಡ)' },
  { code: 'en-GB', label: 'English, British accent' },
  { code: 'en-US', label: 'English, American accent' },
];

export default function Onboarding() {
  const d = store.get().doctor;
  const [name, setName] = useState(d.name);
  const [clinic, setClinic] = useState(d.clinic);
  const [lang, setLang] = useState(d.languageProfile);

  const save = () => {
    store.set((s) => ({ onboarded: true, doctor: { ...s.doctor, name: name.trim() || 'Dr. Sharma', clinic: clinic.trim(), languageProfile: lang } }));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="onb-title" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h1 id="onb-title" className="text-lg font-semibold">Welcome to Rem</h1>
        <p className="mt-1 text-sm text-slate-600">Speak the prescription once. Rem reads it back, and only after you confirm does the patient get the plan and reminders in their own language.</p>
        <div className="mt-4 space-y-3">
          <label className="block text-sm">
            <span className="font-medium">Your name (as patients see it)</span>
            <input autoFocus className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="block text-sm">
            <span className="font-medium">Clinic</span>
            <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" value={clinic} onChange={(e) => setClinic(e.target.value)} />
          </label>
          <label className="block text-sm">
            <span className="font-medium">Speech language and accent</span>
            <select className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" value={lang} onChange={(e) => setLang(e.target.value)}>
              {SPEECH_PROFILES.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}
            </select>
            <span className="mt-1 block text-xs text-slate-500">You can teach Rem words it mishears later, in the Dictionary tab.</span>
            {lang !== 'en-IN' && <span className="mt-1 block text-xs font-medium text-amber-700">Phase 1 works best with English, Indian accent. With other profiles Chrome writes in native script, so commands like "done" and medicine names may not be recognised: type them instead.</span>}
          </label>
        </div>
        <Button variant="primary" className="mt-5 w-full py-2" onClick={save}>Start</Button>
      </div>
    </div>
  );
}
