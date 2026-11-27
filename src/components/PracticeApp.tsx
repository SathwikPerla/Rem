import { useEffect } from 'react';
import DoctorPanel from './DoctorPanel';
import PhoneFrame from './PhoneFrame';
import TopBar from './TopBar';
import { advanceClock, awaitingReply, MIN } from '../reminders';
import { setMode } from '../live';
import { setUi, store, useStore } from '../state';

/**
 * Practice mode: the Phase 1 simulator (demo clock, Simulate menu, simulated patient phone). Everything stays in this browser:
 * `setMode('demo')` unplugs the server, so nothing is ever sent to a real patient.
 */
export default function PracticeApp({ doctorName, clinic }: { doctorName: string; clinic: string }) {
  const toast = useStore((s) => s.ui.toast);

  useEffect(() => {
    void setMode('demo');
    store.set((s) => ({ onboarded: true, doctor: { ...s.doctor, name: doctorName, clinic } }));
  }, [doctorName, clinic]);

  useEffect(() => {
    const t = setInterval(() => advanceClock(store.get().demoMode && awaitingReply() ? MIN : 1000), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setUi({ toast: null }), 9000);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <div className="-mx-4 -mt-4 min-h-screen lg:-mt-0">
      <div role="status" className="bg-amber-100 px-4 py-3 text-center text-base font-semibold text-amber-900">
        PRACTICE MODE · nothing here is sent to real patients. Use it to learn Rem or show it to someone.
      </div>
      <TopBar practice />
      {toast && (
        <div className="mx-auto mt-3 max-w-7xl px-4">
          <div className="flex items-start justify-between gap-3 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm text-indigo-900">
            <span>{toast}</span>
            <button className="min-h-12 min-w-12 text-indigo-500 hover:text-indigo-800" onClick={() => setUi({ toast: null })} aria-label="Dismiss">✕</button>
          </div>
        </div>
      )}
      <main className="mx-auto grid max-w-7xl gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <DoctorPanel />
        <PhoneFrame />
      </main>
    </div>
  );
}
