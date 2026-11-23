import { useEffect } from 'react';
import DoctorPanel from './components/DoctorPanel';
import Onboarding from './components/Onboarding';
import PhoneFrame from './components/PhoneFrame';
import TopBar from './components/TopBar';
import { advanceClock, awaitingReply, MIN } from './reminders';
import { setUi, store, useStore } from './state';

export default function App() {
  const onboarded = useStore((s) => s.onboarded);
  const toast = useStore((s) => s.ui.toast);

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
    <div className="min-h-screen text-slate-900">
     <div inert={!onboarded}>
      <TopBar />
      {toast && (
        <div className="mx-auto mt-3 max-w-7xl px-4">
          <div className="flex items-start justify-between gap-3 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm text-indigo-900">
            <span>{toast}</span>
            <button className="text-indigo-500 hover:text-indigo-800" onClick={() => setUi({ toast: null })} aria-label="Dismiss">✕</button>
          </div>
        </div>
      )}
      <main className="mx-auto grid max-w-7xl gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <DoctorPanel />
        <PhoneFrame />
      </main>
     </div>
      {!onboarded && <Onboarding />}
    </div>
  );
}
