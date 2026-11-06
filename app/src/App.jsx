import { useEffect, useState } from 'react';
import Shell from './shell/Shell.jsx';
import { useRoute, go } from './shell/useRoute.js';
import { useSuit, PageActive } from './useSuit.js';
import Connect from './pages/Connect.jsx';
import Live from './pages/Live.jsx';
import Calibrate from './pages/Calibrate.jsx';
import Sensors from './pages/Sensors.jsx';
import Graphs from './pages/Graphs.jsx';
import SdCard from './pages/SdCard.jsx';
import Log from './pages/Log.jsx';
import Settings from './pages/Settings.jsx';

const PAGES = { connect: Connect, live: Live, calibrate: Calibrate, sensors: Sensors, graphs: Graphs, sd: SdCard, log: Log, settings: Settings };

// Telos's suit chip: the dot is green only while a suit is connected.
function Chip() {
  const { up, state } = useSuit((s) => ({ up: s.up, state: s.state }));
  const on = up && state?.connected;
  const text = !up ? 'Backend · not running' : on ? 'Suit · connected' : 'Suit · not connected';
  return (
    <button type="button" className="chip" onClick={() => go('connect')}>
      <span className={on ? 'dot-on' : 'dot-off'}>●</span> {text}
    </button>
  );
}

// A page is built the first time it's opened and then kept: switching away only hides it, so coming
// back doesn't rebuild the 3D stage or reload the skier (that was the lag). Hidden pages pause their 3D.
export default function App() {
  const { key, params } = useRoute();
  const [visited, setVisited] = useState(() => [key]);
  useEffect(() => { setVisited((v) => (v.includes(key) ? v : [...v, key])); }, [key]);
  const open = visited.includes(key) ? visited : [...visited, key];
  return (
    <Shell route={key} chip={<Chip />}>
      {open.map((k) => {
        const Page = PAGES[k];
        return (
          <div key={k} className="pagewrap" hidden={k !== key}>
            <PageActive.Provider value={k === key}><Page params={params} active={k === key} /></PageActive.Provider>
          </div>
        );
      })}
    </Shell>
  );
}
