import PracticeApp from '../../components/PracticeApp';
import { useSession } from '../session';

/** Practice mode inside the app shell: the old simulator, clearly labelled, never connected to the server. */
export default function PracticeRoute() {
  const { me } = useSession();
  return <PracticeApp doctorName={me?.doctor.name ?? 'Dr. Sharma'} clinic={me?.doctor.clinic ?? 'Sharma Clinic'} />;
}
