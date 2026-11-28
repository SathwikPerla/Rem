import { Link, paths } from '../router';
import { useSession } from '../session';
import { Icon, type IconName } from '../ui/Icon';
import { Button, Card, PageTitle } from '../ui/kit';

/** The phone's "More" tab: everything that is not one of the four main tabs. */
export default function More() {
  const { me, clinic, logout } = useSession();
  const owner = me?.role === 'OWNER';
  const items: { to: string; label: string; sub: string; icon: IconName }[] = owner
    ? [
        { to: paths.clinic(), label: 'Clinic', sub: 'Details, opening hours, languages, front desk logins', icon: 'clinic' },
        { to: paths.settings(), label: 'Settings', sub: 'Notifications, away mode, Practice mode', icon: 'settings' },
        { to: paths.help(), label: 'Help', sub: 'How Rem works and who to call', icon: 'help' },
      ]
    : [{ to: paths.help(), label: 'Help', sub: 'What you can do here', icon: 'help' }];
  return (
    <div>
      <PageTitle>More</PageTitle>
      <p className="mb-3 text-base text-muted">{clinic?.name ?? me?.doctor.clinic} · {me?.doctor.name}</p>
      <Card className="p-2">
        <ul className="divide-y divide-line">
          {items.map((i) => (
            <li key={i.to}><Link to={i.to} className="flex min-h-16 items-center gap-3 px-2 py-2"><Icon name={i.icon} className="h-6 w-6 text-primary" /><span className="flex-1"><span className="block text-lg font-medium">{i.label}</span><span className="block text-sm text-muted">{i.sub}</span></span><Icon name="chevron" className="text-subtle" /></Link></li>
          ))}
        </ul>
      </Card>
      <Button className="mt-4 w-full" icon="logout" onClick={() => void logout()}>Log out</Button>
    </div>
  );
}
