import { useState } from 'react';
import { me, push, type Notifications } from '../client';
import { enablePush, PUSH_RESULT_TEXT, pushPermission, type EnableResult } from '../push';
import { useOnline, useQuery } from '../query';
import { Banner, Button, Card, ErrorState, Skeleton } from '../ui/kit';

/** After-hours urgent alerts (ON by default for the owner, with the honest warning) and this device's push. */
export default function NotificationsCard() {
  const online = useOnline();
  const q = useQuery<Notifications>('/api/me/notifications');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<EnableResult | 'test' | 'saved' | null>(null);
  const [testText, setTestText] = useState<string | null>(null);
  const on = q.data?.afterHoursAlerts;

  async function toggle(next: boolean) {
    setBusy(true);
    const r = await me.setAfterHoursAlerts(next);
    setBusy(false);
    if (r.ok) {
      setResult('saved');
      void q.refresh();
    }
  }
  async function enable() {
    setBusy(true);
    const r = await enablePush();
    setBusy(false);
    setResult(r);
    void q.refresh();
  }
  async function test() {
    const r = await push.test();
    setTestText(r.ok ? (r.data.sent ? 'Test sent. It should arrive in a few seconds.' : 'No device is registered yet. Turn notifications on first.') : 'Could not send the test.');
  }

  return (
    <Card aria-labelledby="notif-title">
      <h2 id="notif-title" className="text-lg font-semibold">Notifications</h2>
      {q.loading && <Skeleton className="mt-3 h-16" />}
      {q.error && !q.data && <div className="mt-3"><ErrorState kind={q.error} onRetry={() => void q.refresh()} /></div>}
      {q.data && (
        <div className="mt-3 space-y-4">
          <label className="flex min-h-12 items-start gap-3">
            <input type="checkbox" role="switch" className="mt-1 h-6 w-6 accent-emerald-700" checked={!!on} disabled={busy || !online} onChange={(e) => void toggle(e.target.checked)} />
            <span>
              <span className="block text-base font-medium">Urgent alerts after clinic hours</span>
              <span className="block text-sm text-muted">{on ? 'On. You are alerted at night and on holidays.' : 'Off. You will see urgent messages when the clinic opens.'} Patients are told the clinic is closed and to call 108.</span>
            </span>
          </label>
          {!on && <Banner tone="warn" icon="alert">With alerts off, an urgent message sent at night waits until the clinic opens. The patient is still told to call 108.</Banner>}
          <div className="border-t border-line pt-4">
            <p className="text-base font-medium">This device</p>
            <p className="text-sm text-muted">{q.data.push.devices > 0 ? `Notifications are on (${q.data.push.devices} ${q.data.push.devices === 1 ? 'device' : 'devices'}).` : 'Notifications are off.'} They never show patient names or messages: only “Urgent message from a patient — open Rem”.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => void enable()} disabled={busy || !online || pushPermission() === 'unsupported'}>Turn on notifications</Button>
              {q.data.push.devices > 0 && <Button onClick={() => void test()} disabled={!online}>Send a test</Button>}
            </div>
            {result && result !== 'saved' && result !== 'test' && <p role="status" className="mt-2 text-sm text-muted">{PUSH_RESULT_TEXT[result]}</p>}
            {testText && <p role="status" className="mt-2 text-sm text-muted">{testText}</p>}
          </div>
        </div>
      )}
    </Card>
  );
}
