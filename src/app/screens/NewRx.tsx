import LiveRxScreen from '../../rx/LiveRx';

/** THE mount point for "New prescription": the Live Rx screen (P3b). `/new?patient=<id>` opens it for a patient the clinic already knows. */
export default function NewRx() {
  return <LiveRxScreen />;
}
