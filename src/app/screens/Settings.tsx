import DictionarySettings from '../../rx/DictionarySettings';
import { Link, paths } from '../router';
import { useSession } from '../session';
import { Icon } from '../ui/Icon';
import { Button, Card, PageTitle } from '../ui/kit';
import { ThemePicker } from '../ui/ThemeToggle';
import AwayCard from './AwayCard';
import NotificationsCard from './NotificationsCard';

/** Settings (owner): notifications, away mode, mic test, Practice mode and log out. */
export default function Settings() {
  const { me, logout } = useSession();
  return (
    <div>
      <PageTitle>Settings</PageTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <NotificationsCard />
          <AwayCard />
        </div>
        <div className="space-y-4">
          <Card>
            <h2 className="text-lg font-semibold">Practice and voice</h2>
            <ul className="mt-2 divide-y divide-line">
              <li><Link to={paths.practice()} className="flex min-h-14 items-center gap-3 py-2"><Icon name="flask" className="text-primary" /><span className="flex-1"><span className="block text-base font-medium">Practice mode</span><span className="block text-sm text-muted">Try Rem with a pretend patient. Nothing is sent to real people.</span></span><Icon name="chevron" className="text-subtle" /></Link></li>
              <li><Link to={paths.micTest()} className="flex min-h-14 items-center gap-3 py-2"><Icon name="mic" className="text-primary" /><span className="flex-1"><span className="block text-base font-medium">Mic test</span><span className="block text-sm text-muted">Check that Rem hears you clearly.</span></span><Icon name="chevron" className="text-subtle" /></Link></li>
            </ul>
          </Card>
          <Card>
            <h2 className="mb-2 text-lg font-semibold">My dictionary</h2>
            <DictionarySettings />
          </Card>
          <Card>
            <h2 className="text-lg font-semibold">Appearance</h2>
            <p className="mt-1 text-sm text-muted">Dark is easier on the eyes in a dim room. Saved on this device only.</p>
            <ThemePicker />
          </Card>
          <Card>
            <h2 className="text-lg font-semibold">Account</h2>
            <p className="mt-1 text-base text-muted">{me?.doctor.name} · {me?.role === 'OWNER' ? 'Clinic owner' : 'Front desk'}</p>
            <Button className="mt-3" icon="logout" onClick={() => void logout()}>Log out</Button>
          </Card>
        </div>
      </div>
    </div>
  );
}
