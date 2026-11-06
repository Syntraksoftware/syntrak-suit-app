import Shell from './shell/Shell.jsx';
import { useRoute } from './shell/useRoute.js';
import Connect from './pages/Connect.jsx';
import Live from './pages/Live.jsx';
import Calibrate from './pages/Calibrate.jsx';
import Sensors from './pages/Sensors.jsx';
import Graphs from './pages/Graphs.jsx';
import SdCard from './pages/SdCard.jsx';
import Log from './pages/Log.jsx';
import Settings from './pages/Settings.jsx';

const PAGES = { connect: Connect, live: Live, calibrate: Calibrate, sensors: Sensors, graphs: Graphs, sd: SdCard, log: Log, settings: Settings };

export default function App() {
  const { key, params } = useRoute();
  const Page = PAGES[key];
  return (
    <Shell route={key}>
      <Page params={params} />
    </Shell>
  );
}
