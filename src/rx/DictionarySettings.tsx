import { useEffect, useState } from 'react';
import { Banner, Button, Card } from '../app/ui/kit';
import { loadDictionary, saveDictionary, type DictEntry } from './server';

/**
 * My dictionary (PRODUCT_PLAN 4.2): the doctor's taught words, kept on the server so they follow the doctor to any device, plus the
 * "Help improve Rem's medicine list (anonymous)" choice, which is OFF until the doctor turns it on. P3a mounts this in Settings.
 */
export default function DictionarySettings() {
  const [entries, setEntries] = useState<DictEntry[] | null>(null);
  const [share, setShare] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void loadDictionary().then((d) => (d ? (setEntries(d.entries), setShare(d.share)) : setError('Could not load your dictionary.')));
  }, []);

  const save = async (v: { entries?: DictEntry[]; share?: boolean }) => {
    const d = await saveDictionary(v);
    if (!d) return void setError('Could not save. Nothing was changed.');
    setError(null);
    setEntries(d.entries);
    setShare(d.share);
  };

  if (error && !entries) return <Banner tone="bad" icon="alert" role="alert">{error}</Banner>;
  if (!entries) return <p role="status" className="text-muted">Loading…</p>;
  return (
    <div className="space-y-4">
      <Card>
        <label className="flex min-h-12 items-start gap-3 text-base text-ink">
          <input type="checkbox" className="mt-1 h-6 w-6 shrink-0" checked={share} onChange={(e) => void save({ share: e.target.checked })} />
          <span>Help improve Rem’s medicine list (anonymous)<span className="block text-sm text-muted">Off unless you turn it on. Only the words you teach are shared, never anything about a patient.</span></span>
        </label>
      </Card>
      {error && <Banner tone="bad" icon="alert" role="alert">{error}</Banner>}
      <Card>
        {entries.length === 0 ? <p className="text-base text-muted">Words you teach appear here.</p> : (
          <ul className="divide-y divide-line">
            {entries.map((e) => (
              <li key={e.heard} className="flex min-h-12 items-center justify-between gap-2 py-2 text-base text-ink">
                <span>“{e.heard}” → <b>{e.correct}</b></span>
                <Button variant="ghost" aria-label={`Forget ${e.heard}`} onClick={() => void save({ entries: entries.filter((x) => x.heard !== e.heard) })}>Forget</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
