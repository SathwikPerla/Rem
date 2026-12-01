import { languageName } from '@rem/core';
import { updatePatient } from '../core';
import { adherence } from '../reminders';
import { useStore } from '../state';
import { simDate, simTime } from './ui';

export default function History() {
  const patients = useStore((s) => s.patients);
  const visits = useStore((s) => s.visits);
  const doctor = useStore((s) => s.doctor);
  useStore((s) => s.doseEvents);
  useStore((s) => s.clockMs);

  if (!patients.length) return <p className="text-sm text-slate-500">No patients yet.</p>;

  return (
    <div className="space-y-4">
      {patients.map((p) => {
        const allowed = p.sharing.allowedDoctorIds.includes(doctor.id);
        const pv = visits.filter((v) => v.patientId === p.id).sort((a, b) => b.date - a.date);
        return (
          <div key={p.id} className="rounded-xl border border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
              <div className="text-sm">
                <span className="font-semibold">{p.name}</span>
                <span className="text-slate-500"> · {p.phone ?? '—'} · {p.language ? languageName(p.language) : '—'}</span>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-slate-600" title="Simulates the patient's own choice. In the app the patient sets this by replying 'share with doctor' or 'stop sharing'.">
                <input
                  type="checkbox"
                  className="accent-emerald-600"
                  checked={allowed}
                  onChange={(e) => {
                    const ids = new Set(p.sharing.allowedDoctorIds);
                    if (e.target.checked) ids.add(doctor.id);
                    else ids.delete(doctor.id);
                    updatePatient(p.id, { sharing: { allowedDoctorIds: [...ids] } });
                  }}
                />
                Patient shares history with {doctor.name}
              </label>
            </div>
            {!allowed ? (
              <p className="px-3 py-2 text-sm text-slate-500">🔒 {p.name} has not shared their history with you. They can reply “share with doctor” on WhatsApp.</p>
            ) : !pv.length ? (
              <p className="px-3 py-2 text-sm text-slate-500">No confirmed visits yet.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="px-3 py-1.5">Date</th><th className="px-3 py-1.5">Items</th><th className="px-3 py-1.5 text-right">Adherence</th></tr>
                </thead>
                <tbody>
                  {pv.map((v) => {
                    const a = adherence(v);
                    return (
                      <tr key={v.id} className="border-t border-slate-100 align-top">
                        <td className="whitespace-nowrap px-3 py-1.5">{simDate(v.date)}<div className="text-xs text-slate-500">{simTime(v.date)}</div></td>
                        <td className="px-3 py-1.5">{v.items.map((i) => `${i.name}${i.dose !== undefined && i.type === 'medicine' ? ' ' + i.dose + ' ' + (i.unit ?? '') : ''}`).join(', ')}</td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right">
                          {a.scheduled ? <>{a.taken} / {a.scheduled} <span className="text-xs text-slate-500">({Math.round((a.taken / a.scheduled) * 100)}%)</span></> : <span className="text-slate-400">no doses due yet</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
    </div>
  );
}
