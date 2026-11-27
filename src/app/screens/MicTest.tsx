import MicTest from '../../rx/MicTest';
import { navigate, paths } from '../router';

/** The mount point for the microphone test (P3b). Settings and More link here. */
export default function MicTestScreen() {
  return <MicTest onFinish={() => navigate(paths.settings())} />;
}
