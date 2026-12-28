// Graphs: one trace card per chosen sensor (Y/X/Z over the last 10/30/60 s), drawn from the store's
// history at 5 Hz. Choose sensors by chip or by group (both in the sub-bar); offline sensors are dashed.
import { useEffect, useRef, useState } from 'react';
import { useSuit } from '../useSuit.js';
import { NAMES, angleMode, wrap180 } from '../sensors.js';
import { GROUPS, series, segments } from '../trace.js';
import { Fig, Tag, Seg, onlineSet } from '../ui.jsx';

const AXES = [['Y', '#2673f2'], ['X', '#fa8c1a'], ['Z', '#b3b8c2']];
const WINDOWS = [[10, '10 s'], [30, '30 s'], [60, '60 s']];
const GROUP_OPTS = [['all', 'All'], ['trunk', 'Trunk'], ['arms', 'Arms'], ['legs', 'Legs']];

function Trace({ history, now, win, axes, mode }) {
  const cv = useRef(null);
  useEffect(() => {
    const c = cv.current, ctx = c?.getContext('2d');
    if (!ctx) return;
    const w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio;
    if (c.width !== w * dpr) { c.width = w * dpr; c.height = h * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const L = 36, top = mode === 'raw' ? 540 : 180, Y = (v) => 8 + ((top - v) / (2 * top)) * (h - 16), X = (t) => L + ((t - (now - win)) / win) * (w - L - 6);
    ctx.font = '11px Syntrak, system-ui'; ctx.fillStyle = '#9a9eb0'; ctx.strokeStyle = 'rgba(19,24,64,.08)';
    for (const v of [top, top / 2, 0, -top / 2, -top]) { ctx.beginPath(); ctx.moveTo(L, Y(v)); ctx.lineTo(w, Y(v)); ctx.stroke(); ctx.fillText(String(v), 0, Y(v) + 4); }
    AXES.forEach(([, colour], i) => {
      if (!axes[i]) return;
      ctx.strokeStyle = colour; ctx.lineWidth = 1.6;
      for (const seg of segments(series(history, i, now, win, mode))) {
        ctx.beginPath();
        seg.forEach(([t, v], k) => (k ? ctx.lineTo(X(t), Y(v)) : ctx.moveTo(X(t), Y(v))));
        ctx.stroke();
      }
    });
  });
  return <canvas ref={cv} className="tracecv" />;
}

export default function Graphs({ params }) {
  const { state, sensors, history, pose } = useSuit((s) => s);
  const preset = Number(params?.get('s'));
  const [chosen, setChosen] = useState(() => new Set(preset ? [preset] : GROUPS.arms));
  const [group, setGroup] = useState(preset ? null : 'arms');
  const [axes, setAxes] = useState([true, true, true]), [win, setWin] = useState(10);
  const [frozen, setFrozen] = useState(null);                 // Pause keeps the picture, data keeps coming
  const on = !!state?.connected, online = onlineSet(sensors), mode = angleMode();
  const view = frozen ?? { history, now: pose?.tCur ?? 0 };
  const toggle = (sid) => { const n = new Set(chosen); n.has(sid) ? n.delete(sid) : n.add(sid); setChosen(n); setGroup(null); };
  return (
    <div className="page graphs">
      <div className="sub">
        <Seg options={GROUP_OPTS} value={group} onChange={(g) => { setGroup(g); setChosen(new Set(GROUPS[g])); }} />
        <span className="subchips">
          {GROUPS.all.map((sid) => (
            <button type="button" key={sid} title={`S${sid} ${NAMES[sid]}`} aria-label={`S${sid} ${NAMES[sid]}`} aria-pressed={chosen.has(sid)}
              className={`chip2${chosen.has(sid) ? ' on' : ''}${online.has(sid) ? '' : ' off'}`} onClick={() => toggle(sid)}>{`S${sid}`}</button>
          ))}
        </span>
        <span className="grow" />
        <span className="seg2">
          {AXES.map(([a], i) => <button type="button" key={a} className={axes[i] ? 'on' : ''} onClick={() => setAxes(axes.map((x, j) => (j === i ? !x : x)))}>{a}</button>)}
        </span>
        <Seg options={WINDOWS} value={win} onChange={setWin} />
        {!on && <Tag tone="warn">Not connected</Tag>}
        <button type="button" onClick={() => setFrozen(frozen ? null : { history, now: pose?.tCur ?? 0 })}>{frozen ? 'Resume' : 'Pause'}</button>
      </div>
      <div className="gridg">
        {[...chosen].sort((a, b) => a - b).map((sid) => {
          const h = view.history[String(sid)], last = h?.at(-1);
          return (
            <Fig key={sid} no={`S${sid} · ${NAMES[sid].toUpperCase()}`} ti={online.has(sid) ? `LAST ${win} S` : 'OFF'} className="gc">
              {!on ? <div className="empty">Connect a suit to see its angles</div>
                : !online.has(sid) ? <div className="empty">Sensor is off · strap it on and switch it on</div>
                  : <Trace history={h} now={view.now} win={win} axes={axes} mode={mode} />}
              <div className="legend">
                {AXES.map(([a, c], i) => axes[i] && <span key={a}><i style={{ background: c }} />{`${a} ${last && on ? (mode === 'raw' ? last[i + 1] : wrap180(last[i + 1])).toFixed(1) : '·'}°`}</span>)}
              </div>
            </Fig>
          );
        })}
        {!chosen.size && <p className="hint">Pick sensors above.</p>}
      </div>
    </div>
  );
}
