// Settings: how angles are shown (wrapped ±180° or as the suit sends them) and where downloads go.
import { useEffect, useState } from 'react';
import { useSuit, send } from '../useSuit.js';
import { angleMode } from '../sensors.js';
import { Fig, Seg, Row } from '../ui.jsx';
import pkg from '../../package.json';

// the keys App.jsx (tabKey) and Live.jsx listen for; nothing else is bound
const SHORTCUTS = [['1 – 8', 'Open a tab, in rail order'], ['R', 'Start or stop recording, on Live'], ['Esc', 'Cancel the check before recording']];

export default function Settings() {
  const downloads = useSuit((s) => s.downloads), state = useSuit((s) => s.state);
  const [mode, setMode] = useState(angleMode()), [dir, setDir] = useState(downloads?.dir ?? '');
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
