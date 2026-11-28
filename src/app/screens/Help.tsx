import { useSession } from '../session';
import { Card, PageTitle } from '../ui/kit';

/** A short, honest help page. It says what Rem does and does not do, and where to turn when something is urgent. */
export default function Help() {
  const { me } = useSession();
  const owner = me?.role === 'OWNER';
  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle>Help</PageTitle>
      <div className="space-y-4">
        {owner ? (
          <>
            <Card><h2 className="text-lg font-semibold">How Rem works</h2><ol className="mt-2 list-decimal space-y-1 pl-5 text-base"><li>You say or type the prescription. Rem shows it as cards.</li><li>Rem reads it back. Nothing reaches the patient until you confirm.</li><li>The patient agrees on WhatsApp, then gets the plan and reminders in their own language.</li></ol></Card>
            <Card><h2 className="text-lg font-semibold">Rem records only what you say</h2><p className="mt-1 text-base">Rem never suggests a medicine or a dose, and never advises a patient. If a patient asks a medical question, it comes to your Inbox.</p></Card>
            <Card><h2 className="text-lg font-semibold">Urgent messages</h2><p className="mt-1 text-base">If a patient writes emergency words, Rem tells them to call 108 and shows you a red full-screen alert. Tap “I’m on it”, call the patient, then mark it handled with an outcome.</p></Card>
          </>
        ) : (
          <Card><h2 className="text-lg font-semibold">Front desk</h2><p className="mt-1 text-base">You can add patients, find them by name or the last 4 digits of their phone, and manage today’s list. You see each patient’s name, last 4 digits, language and whether they agreed to messages. Medicines and messages are only for the doctor.</p></Card>
        )}
      </div>
    </div>
  );
}
