// Log: everything the backend and the suit said, filterable. The store keeps the last 2000 lines.
// Pause stops following (lines keep arriving underneath); Clear hides what's there so far.
import { useState } from 'react';
import { useSuit, send } from '../useSuit.js';
import { Fig, Seg, Row, Empty } from '../ui.jsx';

const SOURCES = [['all', 'All'], ['suit', 'Suit'], ['files', 'Files'], ['firmware', 'Firmware'], ['warn', 'Errors'], ['debug', 'Debug']];
const clock = (at) => (at ? new Date(at).toLocaleTimeString('en-GB', { hour12: false }) : '');
// All = what a person needs; debug detail (characteristic dump, reply sizes, per-frame lines) only under Debug
const wanted = (source, l) => (source === 'all' ? l.source !== 'debug' : l.source === source);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default function Log() {
  const log = useSuit((s) => s.log);
  const [source, setSource] = useState('all'), [q, setQ] = useState('');
  const [frozen, setFrozen] = useState(null), [cut, setCut] = useState(null), [debug, setDebug] = useState(false);
  // Clear remembers the last line, not a count: once the log is full, old lines roll off the front
  const src = frozen ?? log, all = src.slice(src.indexOf(cut) + 1);
  const shown = all.filter((l) => wanted(source, l) && (!q || l.line.toLowerCase().includes(q.toLowerCase())));
  const exportTxt = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([shown.map((l) => `${clock(l.at)} [${l.source}] ${l.line}`).join('\n')], { type: 'text/plain' }));
    a.download = 'syntrak-log.txt';
    a.click();
  };
  return (
    <div className="page">
      <div className="sub">
        <Seg options={SOURCES} value={source} onChange={setSource} />
        <input className="search" placeholder="Search the log" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="grow" />
        <button type="button" onClick={() => setFrozen(frozen ? null : log)}>{frozen ? 'Follow' : 'Pause'}</button>
        <button type="button" onClick={() => setCut(log[log.length - 1] ?? null)}>Clear</button>
        <button type="button" onClick={exportTxt}>Export .txt</button>
      </div>
      <div className="log-ws pad">
        <Fig no="SYSTEM LOG" ti="LAST 2000 LINES" foot={<span className="hint">{frozen ? 'Paused' : 'Newest at the bottom'}</span>}>
          <div className={`logb${shown.length ? '' : ' empty'}`}>
            {shown.map((l, i) => <div key={i} className={`ll${l.source === 'warn' ? ' err' : ''}`}><span className="tm">{clock(l.at)}</span><span className={`lt src-${l.source}`}>{l.source === 'warn' ? 'ERROR' : l.source.toUpperCase()}</span><span className="lm">{l.line}{l.n > 1 && <span className="rep">{`×${l.n}`}</span>}</span></div>)}
            {!shown.length && <Empty glyph="≡" title="Nothing logged yet">Lines appear here as the backend and the suit talk: connects, files, firmware messages, errors.</Empty>}
          </div>
        </Fig>
        <div className="log-side">
          <Fig no="SESSION">
            <Row k="Lines">{all.length}</Row>
            <Row k="Errors" tone={all.some((l) => l.source === 'warn') ? 'warn' : undefined}>{plural(all.filter((l) => l.source === 'warn').length, 'error')}</Row>
            <Row k="Firmware messages">{all.filter((l) => l.source === 'firmware').length}</Row>
            <hr className="rule" />
            <label className="check">
              <input type="checkbox" checked={debug} onChange={(e) => { setDebug(e.target.checked); send({ cmd: 'debug_log', on: e.target.checked }); }} />
              Write angle_log.txt and per-frame lines
            </label>
            <p className="hint">Off keeps the animation smooth. Turn on only while tuning.</p>
          </Fig>
        </div>
      </div>
    </div>
  );
}
