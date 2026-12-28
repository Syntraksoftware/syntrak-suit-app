// Settings: how angles are shown (wrapped ±180° or as the suit sends them) , where downloads go and where our solver is.
import { useEffect, useState } from 'react';
import { useSuit, send } from '../useSuit.js';
import { angleMode } from '../sensors.js';
import { Fig, Seg, Row } from '../ui.jsx';
import pkg from '../../package.json';

// the keys App.jsx (tabKey) and Live.jsx listen for; nothing else is bound
const SHORTCUTS = [['1 – 8', 'Open a tab, in rail order'], ['R', 'Start or stop recording, on Live'], ['Esc', 'Cancel the check before recording']];

export default function Settings() {
  const downloads = useSuit((s) => s.downloads), state = useSuit((s) => s.state), solves = useSuit((s) => s.solves);
  const [mode, setMode] = useState(angleMode()), [dir, setDir] = useState(downloads?.dir ?? '');
  const [solver, setSolver] = useState(solves?.folder ?? '');
  useEffect(() => { if (solves?.folder) setSolver(solves.folder); }, [solves?.folder]);
  useEffect(() => { if (downloads?.dir) setDir(downloads.dir); }, [downloads?.dir]);
  const pick = (m) => { setMode(m); try { localStorage.setItem('suit.angles', m); } catch { /* private mode: keep the session choice */ } };
  return (
    <div className="page set">
      <div className="set-ws pad">
        <div className="set-col">
        <Fig no="DISPLAY">
          <Row k="Angles">
            <Seg options={[['wrapped', 'Wrapped ±180°'], ['raw', 'Raw (suit)']]} value={mode} onChange={pick} />
          </Row>
          <p className="hint">The suit sends Euler angles unwrapped (505° happens). Wrapped folds them into ±180° on Sensors and Graphs.</p>
        </Fig>
        <Fig no="DOWNLOADS">
          <Row k="Saving to">{downloads?.dir}</Row>
          <input className="search wide" value={dir} placeholder="~/Desktop/bvhdownload" onChange={(e) => setDir(e.target.value)} />
          <button type="button" disabled={!dir} onClick={() => send({ cmd: 'set_download_dir', path: dir })}>Change</button>
        </Fig>
        <Fig no="OUR SOLVER">
          <Row k="Runs from" tone={solves?.folder ? undefined : 'k'}>{solves?.folder || 'Not set up'}</Row>
          <Row k="Solved files go to">{solves?.takes}</Row>
          {solves?.problem && <p className="hint" role="alert">{solves.problem}</p>}
          <input className="search wide" value={solver} placeholder="The syntrak-motion folder on this Mac" onChange={(e) => setSolver(e.target.value)} />
          <button type="button" disabled={!solver} onClick={() => send({ cmd: 'set_solver_dir', path: solver })}>Use this solver</button>
          <p className="hint">Every recording is solved once it is saved. The results are on the SD card page.</p>
        </Fig>
        </div>
        <div className="set-col">
        <Fig no="ABOUT">
          <Row k="Suit" tone={state?.device?.name ? undefined : 'k'}>{state?.device?.name ?? 'Not connected'}</Row>
          <Row k="Hardware" tone={state?.device?.hw ? undefined : 'k'}>{state?.device?.hw ?? 'Not connected'}</Row>
          <Row k="Backend">ws://127.0.0.1:8765</Row>
          <Row k="App">{pkg.version}</Row>
        </Fig>
        <Fig no="SHORTCUTS">
          {SHORTCUTS.map(([k, what]) => <Row key={k} k={what}><kbd className="kk">{k}</kbd></Row>)}
        </Fig>
        </div>
      </div>
    </div>
  );
}
