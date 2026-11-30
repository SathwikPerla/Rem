import { Button } from '../app/ui/kit';

/** Phones only: the next step of the prescription, always in reach above the bottom menu (the form is long on a small screen). */
export default function PhoneActionBar({ hasPatient, hasItems, busy, onSend }: { hasPatient: boolean; hasItems: boolean; busy: boolean; onSend: () => void }) {
  const focus = (selector: string) => {
    const el = document.querySelector<HTMLElement>(selector);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.focus({ preventScroll: true });
  };
  return (
    <div className="fixed inset-x-0 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-20 px-4 lg:hidden">
      <div className="mx-auto max-w-xl rounded-xl border border-line bg-surface p-2 shadow-lg">
        {!hasPatient ? (
          <Button variant="primary" className="w-full" onClick={() => focus('input[aria-label="Patient name"]')}>Add patient</Button>
        ) : !hasItems ? (
          <Button variant="primary" className="w-full" onClick={() => focus('input[placeholder^="Add · Paracetamol"]')}>Add a medicine</Button>
        ) : (
          <Button variant="primary" className="w-full" disabled={busy} onClick={onSend}>{busy ? 'Getting ready…' : 'Send to patient'}</Button>
        )}
      </div>
    </div>
  );
}
