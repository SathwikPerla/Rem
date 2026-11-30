import { useEffect, useRef, useState } from 'react';
import { advanceClock, jumpToNextDose, MIN, nextDoseTime } from '../reminders';
import { SCENARIOS, runScenario } from '../scenarios';
import { initialState, setUi, store, useStore } from '../state';
import { Button, simDate, simTime } from './ui';
import { devTick, setMode, useLive } from '../live';
import { ThemeToggle } from '../app/ui/ThemeToggle';

export default function TopBar({ practice = false }: { practice?: boolean }) {
  const clock = useStore((s) => s.clockMs);
  const demo = useStore((s) => s.demoMode);
  useStore((s) => s.doseEvents);
  const next = nextDoseTime();
  const mode = useLive((s) => s.mode);
  const wa = useLive((s) => s.whatsapp);
  const live = !practice && mode === 'live';
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => menuRef.current && !menuRef.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const reset = () => {
    if (!confirm('Delete all patients, visits and messages on this device?')) return;
    const fresh = initialState();
    store.replace({ ...fresh, onboarded: true, doctor: store.get().doctor });
  };

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
        <div className="flex items-baseline gap-2">
          <span className="text-xl font-bold text-emerald-700">Rem</span>
          <span className="hidden text-xs text-slate-500 sm:inline">voice prescriptions → WhatsApp reminders</span>
        </div>

        {!practice && (
        <div className="flex rounded-lg border border-slate-300 p-0.5 text-sm" role="group" aria-label="Mode">
          {(['demo', 'live'] as const).map((m) => (
            <button key={m} className={`min-h-9 rounded-md px-3 ${mode === m ? 'bg-emerald-600 font-semibold text-white' : 'text-slate-700 hover:bg-slate-100'}`} aria-pressed={mode === m} onClick={() => void setMode(m)}>
              {m === 'demo' ? 'Demo (browser)' : 'Live (server)'}
            </button>
          ))}
        </div>
        )}

        {live ? (
          <div className="flex items-center gap-2 text-sm">
            <span className="rounded-lg bg-slate-900 px-3 py-1 text-white">WhatsApp: {wa === 'live' ? 'real' : wa === 'mock' ? 'mock' : '…'}</span>
            <Button onClick={() => void devTick()} title="Run the server's reminder scheduler now (development)">Run scheduler now</Button>
          </div>
        ) : (
        <>
        <div className="flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-1 font-mono text-sm text-white" title="Simulated demo clock">
          <span className="text-slate-400">{simDate(clock)}</span>
          <span className="font-semibold">{simTime(clock)}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            onClick={() => !jumpToNextDose() && setUi({ toast: 'No upcoming doses. Send a plan first.' })}
            title={next ? `Next dose at ${simDate(next)} ${simTime(next)}` : 'No upcoming doses'}
          >
            ⏭ Next dose{next ? <span className="text-xs text-slate-500">{simTime(next)}</span> : null}
          </Button>
          <Button variant="ghost" className="hidden sm:inline-flex" onClick={() => advanceClock(15 * MIN)} title="Advance the clock 15 minutes">+15 min</Button>
          <Button variant="ghost" className="hidden sm:inline-flex" onClick={() => advanceClock(120 * MIN)} title="Advance the clock 2 hours">+2 h</Button>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-sm" title="While a dose is waiting for a reply, demo mode runs the clock 60× faster: the 15-minute repeat arrives every 15 seconds and the dose is marked missed after 2 minutes.">
          <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={demo} onChange={(e) => store.set({ demoMode: e.target.checked })} />
          Demo mode <span className="text-xs text-slate-500">({demo ? 'repeats every 15 s' : 'real time'})</span>
        </label>
        </>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          {!live && <div className="relative" ref={menuRef}>
            <Button onClick={() => setOpen((o) => !o)} aria-expanded={open}>Simulate ▾</Button>
            {open && (
              <div className="absolute right-0 z-30 mt-1 max-h-[calc(100vh-5rem)] w-72 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                {SCENARIOS.map((s) => (
                  <button
                    key={s.id}
                    className="block w-full px-3 py-2 text-left hover:bg-slate-50"
                    onClick={() => {
                      setOpen(false);
                      void runScenario(s.id);
                    }}
                  >
                    <div className="text-sm font-medium">{s.label}</div>
                    <div className="text-xs text-slate-500">{s.hint}</div>
                  </button>
                ))}
              </div>
            )}
          </div>}
          <Button variant="ghost" onClick={reset} title="Delete all data on this device">Reset</Button>
          {!practice && <ThemeToggle />}
        </div>
      </div>
    </header>
  );
}
