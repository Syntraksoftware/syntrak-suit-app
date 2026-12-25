import { useEffect, useState } from 'react';
import Shell from './shell/Shell.jsx';
import { ROUTES } from './shell/routes.js';
import { useRoute, go } from './shell/useRoute.js';
import { useSuit, PageActive, send, dispatch } from './useSuit.js';
import { isHubOs, hubStage, onWatch } from './hubos.js';
import Connect from './pages/Connect.jsx';
import Live from './pages/Live.jsx';
import Calibrate from './pages/Calibrate.jsx';
import Sensors from './pages/Sensors.jsx';
import Graphs from './pages/Graphs.jsx';
import Solver from './pages/Solver.jsx';
import SdCard from './pages/SdCard.jsx';
import Log from './pages/Log.jsx';
import Settings from './pages/Settings.jsx';

const PAGES = { connect: Connect, live: Live, calibrate: Calibrate, sensors: Sensors, graphs: Graphs, solver: Solver, sd: SdCard, log: Log, settings: Settings };
const TOAST_MS = { ok: 3500, bad: 7000 };

// Telos's suit chip: the dot is green only while a suit is connected. hub-os: its stage, as on its screen.
function Chip() {
  const s = useSuit((x) => x), { up, state } = s;
  const on = up && state?.connected;
  const text = !up ? 'Backend · not running' : !on ? 'Suit · not connected' : isHubOs(s) ? `Suit · ${hubStage(s)}` : 'Suit · connected';
  return (
    <button type="button" className="chip" onClick={() => go('connect')}>
      <span className={on ? 'dot-on' : 'dot-off'}>●</span> {text}
    </button>
  );
}

/** A suit that dropped without anyone asking: say so on every tab, louder if it was recording. */
export function LostBanner() {
  const lost = useSuit((s) => (s.up ? s.state?.lost : null));
  if (!lost) return null;
  const tried = lost.attempt ? `attempt ${lost.attempt} of ${lost.tries}` : 'starting';
  return (
    <div className={`lost ${lost.recording ? 'bad' : 'warn'}`} role="alert">
      <b>{lost.recording ? `Lost ${lost.name} while it was recording.` : `Lost the Bluetooth link to ${lost.name}.`}</b>
      <span>
        {lost.gave_up ? `Couldn't reconnect after ${lost.tries} tries.` : `Reconnecting · ${tried}…`}
        {lost.recording && ' The app can’t tell if the recording carried on: check the SD card once it’s back.'}
      </span>
      <span className="grow" />
      {lost.gave_up ? (
        <>
          <button type="button" onClick={() => send({ cmd: 'stop_reconnect' })}>Dismiss</button>
          <button type="button" onClick={() => { send({ cmd: 'stop_reconnect' }); go('connect'); }}>Open Connect</button>
          <button type="button" className="primary" onClick={() => send({ cmd: 'reconnect' })}>Try again</button>
        </>
      ) : <button type="button" onClick={() => send({ cmd: 'stop_reconnect' })}>Stop trying</button>}
    </div>
  );
}

function Toast({ n }) {
  useEffect(() => {
    const t = setTimeout(() => dispatch({ type: 'dismiss', id: n.id }), TOAST_MS[n.tone]);
    return () => clearTimeout(t);
  }, [n.id, n.tone]);
  return (
    <div className={`toast ${n.tone}`} role="status">
      <span>{n.tone === 'bad' ? '!' : '✓'}</span>{n.text}
      <button type="button" aria-label="Dismiss" onClick={() => dispatch({ type: 'dismiss', id: n.id })}>×</button>
    </div>
  );
}

export function Toasts() {
  const notices = useSuit((s) => s.notices);
  return <div className="toasts">{notices.map((n) => <Toast key={n.id} n={n} />)}</div>;
}

// 1–9 open the tabs in rail order; never while typing or with a modifier (⌘1 belongs to the system)
const typing = (e) => e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
export function tabKey(e) {
  if (typing(e)) return null;
  const i = Number(e.key) - 1;
  return Number.isInteger(i) && ROUTES[i] ? ROUTES[i].key : null;
}

// A page is built the first time it's opened and then kept: switching away only hides it, so coming
// back doesn't rebuild the 3D stage or reload the skier (that was the lag). Hidden pages pause their 3D.
export default function App() {
  const { key, params } = useRoute();
  const [visited, setVisited] = useState(() => [key]);
  useEffect(() => { setVisited((v) => (v.includes(key) ? v : [...v, key])); }, [key]);
  useEffect(() => {
    const onKey = (e) => { const k = tabKey(e); if (k) go(k); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  // errors seen = errors counted while the Log tab is on screen
  const errors = useSuit((s) => s.errors);
  useEffect(() => { if (key === 'log') dispatch({ type: 'log_seen' }); }, [key, errors]);
  const calPage = useSuit(onWatch);
  useEffect(() => { if (key === 'calibrate' && !calPage) go('live'); }, [key, calPage]);   // hub-os calibrates on Live
  const open = visited.includes(key) ? visited : [...visited, key];
  return (
    <Shell route={key} chip={<Chip />}>
      <LostBanner />
      {open.map((k) => {
        const Page = PAGES[k];
        return (
          <div key={k} className="pagewrap" hidden={k !== key}>
            <PageActive.Provider value={k === key}><Page params={params} active={k === key} /></PageActive.Provider>
          </div>
        );
      })}
      <Toasts />
    </Shell>
  );
}
