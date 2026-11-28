import { useEffect, useState } from 'react';
import { useRoute } from './app/router';
import { SessionProvider, useSession } from './app/session';
import Shell from './app/shell/Shell';
import Clinic from './app/screens/ClinicPage';
import { DeskPatients, DeskToday } from './app/screens/Desk';
import Practice from './app/screens/Practice';
import Help from './app/screens/Help';
import Inbox from './app/screens/Inbox';
import Login from './app/screens/Login';
import MicTest from './app/screens/MicTest';
import More from './app/screens/More';
import NewRx from './app/screens/NewRx';
import PatientDetail from './app/screens/PatientDetail';
import Patients from './app/screens/Patients';
import Settings from './app/screens/Settings';
import Setup from './app/screens/Setup';
import Today from './app/screens/Today';
import { Button, EmptyState } from './app/ui/kit';

function Splash({ text }: { text: string }) {
  return <div role="status" className="flex min-h-dvh items-center justify-center text-base text-muted">{text}</div>;
}

function OwnerScreens() {
  const route = useRoute();
  switch (route.name) {
    case 'today': return <Today />;
    case 'patients': return <Patients />;
    case 'patient': return <PatientDetail id={route.id} />;
    case 'inbox': return <Inbox />;
    case 'new': return <NewRx />;
    case 'clinic': return <Clinic />;
    case 'settings': return <Settings />;
    case 'more': return <More />;
    case 'practice': return <Practice />;
    case 'mictest': return <MicTest />;
    case 'help': return <Help />;
    default: return <EmptyState title="Page not found" />;
  }
}

function DeskScreens() {
  const route = useRoute();
  const { clinic } = useSession();
  switch (route.name) {
    case 'today': return <DeskToday languages={clinic?.languages} />;
    case 'patients': return <DeskPatients languages={clinic?.languages} />;
    case 'more': return <More />;
    case 'help': return <Help />;
    default: return <DeskToday languages={clinic?.languages} />;
  }
}

function Gate() {
  const { status, me, clinic, retry } = useSession();
  const route = useRoute();
  const [setupOpen, setSetupOpen] = useState<boolean | null>(null);

  useEffect(() => {
    if (status === 'ready' && me?.role === 'OWNER' && clinic && setupOpen === null) setSetupOpen(!clinic.setup.complete);
    if (status === 'anon') setSetupOpen(null);
  }, [status, me, clinic, setupOpen]);

  if (status === 'loading') return <Splash text="Loading Rem…" />;
  if (status === 'unreachable') {
    return <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-4 text-center"><h1 className="text-xl font-semibold">Can’t reach Rem</h1><p className="text-base text-muted">Check your internet connection and try again.</p><Button variant="primary" onClick={retry}>Try again</Button></main>;
  }
  if (status === 'anon' || !me) return route.name === 'invite' ? <Login invite={route.token} /> : <Login />;
  if (me.role === 'OWNER' && setupOpen === null) return <Splash text="Loading Rem…" />;
  if (me.role === 'OWNER' && setupOpen) return <Setup onFinish={() => setSetupOpen(false)} />;
  // A logged-in person who opens /login or an invite link goes to Today.
  if (route.name === 'login' || route.name === 'invite') { history.replaceState(null, '', '/'); }
  return <Shell>{me.role === 'OWNER' ? <OwnerScreens /> : <DeskScreens />}</Shell>;
}

export default function App() {
  return <SessionProvider><Gate /></SessionProvider>;
}

