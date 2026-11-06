// Settings: how angles are shown (wrapped ±180° or as the suit sends them) and where downloads go.
import { useEffect, useState } from 'react';
import { useSuit, send } from '../useSuit.js';
import { angleMode } from '../sensors.js';
import { Fig, Seg, Row } from '../ui.jsx';

export default function Settings() {
  const downloads = useSuit((s) => s.downloads), state = useSuit((s) => s.state);
  const [mode, setMode] = useState(angleMode()), [dir, setDir] = useState(downloads?.dir ?? '');
  useEffect(() => { if (downloads?.dir) setDir(downloads.dir); }, [downloads?.dir]);
  const pick = (m) => { setMode(m); try { localStorage.setItem('suit.angles', m); } catch { /* private mode: keep the session choice */ } };
  return (
    <div className="page">
      <div className="sub" />
      <div className="set-ws pad">
        <Fig no="DISPLAY">
          <Row k="Angles">
            <Seg options={[['wrapped', 'Wrapped ±180°'], ['raw', 'Raw (suit)']]} value={mode} onChange={pick} />
          </Row>
          <p className="hint">The suit sends Euler angles unwrapped (505° happens). Wrapped folds them into ±180° on Sensors and Graphs.</p>
        </Fig>
        <Fig no="DOWNLOADS">
          <div className="bl">FOLDER ON THIS MAC</div>
          <input className="search wide" value={dir} placeholder="~/Desktop/bvhdownload" onChange={(e) => setDir(e.target.value)} />
          <button type="button" disabled={!dir} onClick={() => send({ cmd: 'set_download_dir', path: dir })}>Use this folder</button>
        </Fig>
        <Fig no="ABOUT">
          <Row k="Suit">{state?.device?.name ?? null}</Row>
          <Row k="Hardware">{state?.device?.hw ?? null}</Row>
          <Row k="Backend">ws://127.0.0.1:8765</Row>
        </Fig>
      </div>
    </div>
  );
}
