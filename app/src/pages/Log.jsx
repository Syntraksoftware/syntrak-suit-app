// Log: everything the backend and the suit said, filterable. Live shows the store's last 2000 lines; every session is also
// saved to a file (backend/logbook.py), and the menu opens an earlier one, or this one from its start.
// Pause stops following (lines keep arriving underneath); Clear hides what's there so far.
// The panel fills the window and scrolls inside: it follows the newest line while you're at the bottom, stays put
// once you scroll up, and Jump to latest takes you back down.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSuit, send } from '../useSuit.js';
import { Fig, Seg, Row, Empty } from '../ui.jsx';
import { explain, facts } from '../logline.js';

const SOURCES = [['all', 'All'], ['suit', 'Suit'], ['files', 'Files'], ['firmware', 'Firmware'], ['warn', 'Errors'], ['debug', 'Debug']];
const clock = (at) => (at ? new Date(at).toLocaleTimeString('en-GB', { hour12: false }) : '');
// All = what a person needs; debug detail (characteristic dump, reply sizes, per-frame lines) only under Debug
const wanted = (source, l) => (source === 'all' ? l.source !== 'debug' : l.source === source);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const BOTTOM_PX = 8;      // this close to the bottom counts as at the bottom
const ASK_MS = 200;       // typing in the search: ask for a saved log once it pauses
const day = (at) => new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const stamp = (at) => (at ? `${new Date(at).toLocaleDateString('sv-SE')} ${clock(at)}` : '');

/** '2026-12-26_130153.txt' and its last line's time → 'Sat 26 Dec 2026 · 13:01 to 14:20' */
export function sessionLabel({ name, end }) {
  const m = /^(\d{4})-(\d\d)-(\d\d)_(\d\d)(\d\d)/.exec(name);
  return m ? `${day(new Date(+m[1], m[2] - 1, +m[3]))} · ${m[4]}:${m[5]} to ${clock(end).slice(0, 5)}` : name;
}

/** One line. An error leads with what happened and what to do; the original line stays under it, small.
    A click opens what was going on when it was written. */
function Line({ l, before, open, onToggle }) {
  const err = l.source === 'warn', say = err ? explain(l.line) : null;
  const rep = l.n > 1 && <span className="rep">{`×${l.n}`}</span>;
  return (
    <>
    <div className={`ll${err ? ' err' : ''}${open ? ' open' : ''}`} role="button" tabIndex={0} aria-expanded={open}
      onClick={() => { if (!String(getSelection?.() ?? '')) onToggle(); }}       // selecting text to copy is not a click
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}>
      <span className="tm" title={stamp(l.at)}>{clock(l.at)}</span>
      <span className={`lt src-${l.source}`}>{err ? 'ERROR' : l.source.toUpperCase()}</span>
      {say ? <span className="lm"><b>{say.title}</b>{rep}{say.next && <span className="next">{say.next}</span>}<span className="orig">{l.line}</span></span>
        : <span className="lm">{l.line}{rep}</span>}
    </div>
    {open && <Details l={l} before={before} />}
    </>
  );
}

function Details({ l, before }) {
  const rows = facts(l, before), trace = l.detail?.trace;
  const text = [`[${l.source}] ${l.line}`, ...rows.map(([k, v]) => `${k}: ${v}`), trace].filter(Boolean).join('\n');
  return (
    <div className="ld">
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {trace && <pre>{trace}</pre>}
      {!l.detail && <p className="hint">No more was noted for this line.</p>}
      <button type="button" onClick={() => navigator.clipboard?.writeText(text)}>Copy details</button>
    </div>
  );
}
// a row's place in the list moves as old lines roll off, so an opened one is known by its first time and its words
const idOf = (l) => `${l.first ?? l.at}|${l.source}|${l.line}`;

export default function Log({ active = true }) {
  const log = useSuit((s) => s.log), up = useSuit((s) => s.up);
  const sessions = useSuit((s) => s.logSessions), history = useSuit((s) => s.logHistory);
  const [pick, setPick] = useState('');                       // a saved session's file name; '' = live
  const [source, setSource] = useState('all'), [q, setQ] = useState('');
  const [frozen, setFrozen] = useState(null), [cut, setCut] = useState(null), [debug, setDebug] = useState(false);
  // Clear remembers the last line, not a count: once the log is full, old lines roll off the front
  const src = frozen ?? log, all = src.slice(src.indexOf(cut) + 1);
  const old = pick && history?.name === pick ? history : null;
  useEffect(() => { if (active && up) send({ cmd: 'log_list' }); }, [active, up]);
  useEffect(() => {
    if (!pick || !up) return undefined;
    const t = setTimeout(() => send({ cmd: 'log_read', name: pick, source, q }), ASK_MS);
    return () => clearTimeout(t);
  }, [pick, source, q, up]);
  const shown = pick ? old?.lines ?? [] : all.filter((l) => wanted(source, l) && (!q || l.line.toLowerCase().includes(q.toLowerCase())));
  const errors = pick ? old?.errors : all.filter((l) => l.source === 'warn').length;
  const box = useRef(null), [atEnd, setAtEnd] = useState(true), [open, setOpen] = useState(() => new Set());
  const toggle = (id) => {
    setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
    setAtEnd(false);                                          // hold still: following would scroll the opened row away
  };
  const toEnd = () => { box.current.scrollTop = box.current.scrollHeight; setAtEnd(true); };
  const onScroll = () => { const b = box.current; setAtEnd(b.scrollHeight - b.scrollTop - b.clientHeight <= BOTTOM_PX); };
  useLayoutEffect(() => { if (atEnd) box.current.scrollTop = box.current.scrollHeight; });
  const exportTxt = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([shown.map((l) => `${stamp(l.at)} [${l.source}] ${l.line}`).join('\n')], { type: 'text/plain' }));
    a.download = pick || 'syntrak-log.txt';
    a.click();
  };
  return (
    <div className="page">
      <div className="sub">
        <Seg options={SOURCES} value={source} onChange={setSource} />
        <input className="search" placeholder="Search the log" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="grow" />
        {!pick && <button type="button" onClick={() => setFrozen(frozen ? null : log)}>{frozen ? 'Follow' : 'Pause'}</button>}
        {!pick && <button type="button" onClick={() => setCut(log[log.length - 1] ?? null)}>Clear</button>}
        <button type="button" onClick={exportTxt}>Export .txt</button>
      </div>
      <div className="log-ws pad">
        <Fig no={pick ? 'SAVED LOG' : 'SYSTEM LOG'} ti={!pick ? 'LAST 2000 LINES' : old?.cut ? `LAST ${shown.length} OF ${shown.length + old.cut}` : ''} className="log-fig" foot={<>
          <span className="hint">{pick ? 'Search looks through the whole session' : frozen ? 'Paused' : 'Newest at the bottom'}</span>
          {!atEnd && <button type="button" className="read" onClick={toEnd}>Jump to latest ↓</button>}
        </>}>
          <div ref={box} onScroll={onScroll} className={`logb${shown.length ? '' : ' empty'}`}>
            {shown.map((l, i) => <Line key={i} l={l} before={shown[i - 1]} open={open.has(idOf(l))} onToggle={() => toggle(idOf(l))} />)}
            {!shown.length && pick && <p className="hint">{old ? 'No lines match' : 'Reading the saved log…'}</p>}
            {!shown.length && !pick && <Empty glyph="≡" title="Nothing logged yet">Lines appear here as the backend and the suit talk: connects, files, firmware messages, errors.</Empty>}
          </div>
        </Fig>
        <div className="log-side">
          <Fig no="SESSION">
            <select className="logpick" aria-label="Session" value={pick} onChange={(e) => { setPick(e.target.value); setAtEnd(true); }}>
              <option value="">Live</option>
              {(sessions?.items ?? []).map((i) => (
                <option key={i.name} value={i.name}>{i.name === sessions.current ? 'This session, from the start' : sessionLabel(i)}</option>
              ))}
            </select>
            <Row k="Lines">{pick ? old?.total : all.length}</Row>
            <Row k="Errors" tone={errors ? 'warn' : undefined}>{errors == null ? null : plural(errors, 'error')}</Row>
            <Row k="Firmware messages">{pick ? old?.firmware : all.filter((l) => l.source === 'firmware').length}</Row>
            {sessions && <p className="hint logdir">{`Every session is saved in ${sessions.dir}`}</p>}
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
