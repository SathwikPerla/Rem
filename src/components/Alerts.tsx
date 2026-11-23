import { store, useStore } from '../state';
import { Button, simDate, simTime } from './ui';

const KIND = {
  emergency: { label: 'Emergency words', cls: 'border-rose-300 bg-rose-50 text-rose-900' },
  question: { label: 'Patient question', cls: 'border-amber-300 bg-amber-50 text-amber-900' },
  missed: { label: 'Missed dose', cls: 'border-slate-300 bg-slate-50 text-slate-800' },
};

export default function Alerts() {
  const flags = useStore((s) => s.flags);
  const open = [...flags].filter((f) => !f.resolved).reverse();
  const done = flags.filter((f) => f.resolved).length;
  const resolve = (id: string) => store.set((s) => ({ flags: s.flags.map((f) => (f.id === id ? { ...f, resolved: true } : f)) }));

  if (!open.length) return <p className="text-sm text-slate-500">No open alerts.{done ? ` ${done} resolved.` : ''}</p>;
  return (
    <ul className="space-y-2">
      {open.map((f) => (
        <li key={f.id} className={`flex items-start justify-between gap-3 rounded-lg border px-3 py-2 text-sm ${KIND[f.kind].cls}`}>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide">{KIND[f.kind].label} · {simDate(f.at)} {simTime(f.at)}</div>
            <div>{f.text}</div>
          </div>
          <Button variant="ghost" onClick={() => resolve(f.id)}>Resolve</Button>
        </li>
      ))}
    </ul>
  );
}
