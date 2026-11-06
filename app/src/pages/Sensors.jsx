// Sensors: our suit on the skier with each strap's state, labels in two columns (the wearer's right on
// the left), the selected sensor's angles, and the link's health.
import { useEffect, useRef, useState } from 'react';
import { useSuit } from '../useSuit.js';
import { go } from '../shell/useRoute.js';
import { createSuitFigure } from '../stage/suitFigure.js';
import { NAMES, stateOf, layoutLabels, showAngle, LABEL_W } from '../sensors.js';
import { Fig, Tag, Row, Big, onlineSet } from '../ui.jsx';

const STATE_TEXT = { live: (s) => `sending · ${Math.round(s.rate)}/s`, stale: (s) => `slow · ${s.rate.toFixed(1)}/s`, off: () => 'off · strap it on' };
const AX = [['Y', 'var(--est)'], ['X', 'var(--dev)'], ['Z', 'var(--flat)']];

function SuitFigure({ states, entries, picked, onPick }) {
  const el = useRef(null), fig = useRef(null);
  const [labels, setLabels] = useState([]);
  useEffect(() => {
    let gone = false;
    createSuitFigure(el.current, {
      onLayout: (pts, w) => setLabels(layoutLabels(pts, w)),
    }).then((f) => { if (gone) f?.dispose(); else fig.current = f; });
    return () => { gone = true; fig.current?.dispose(); };
  }, []);
  useEffect(() => { fig.current?.setStates(states); }, [states]);
  return (
    <div ref={el} className="suitfig">
      {!labels.length && <span className="loading">Drawing the suit…</span>}
      <svg className="leaders">{/* CSS pixels, same as the labels */}
        {labels.map((l) => {
          const edge = l.side === 'left' ? l.x + LABEL_W : l.x;
          return <path key={l.sid} d={`M${l.px} ${l.py} L${l.side === 'left' ? edge + 20 : edge - 20} ${l.y} L${edge} ${l.y}`} />;
        })}
      </svg>
      {labels.map((l) => {
        const st = states[l.sid] ?? 'off';
        return (
          <button type="button" key={l.sid} className={`slab ${st}${l.sid === picked ? ' sel' : ''}`} style={{ left: l.x, top: l.y }} onClick={() => onPick(l.sid)}>
            <b>{`S${l.sid}  ${NAMES[l.sid]}`}</b><span>{STATE_TEXT[st](entries[l.sid] ?? { rate: 0 })}</span>
          </button>
        );
      })}
    </div>
  );
}
export default function Sensors({ params }) {
  const { state, sensors, pose } = useSuit((s) => s);
  const [picked, setPicked] = useState(Number(params?.get('s')) || 10);
  const on = !!state?.connected, online = onlineSet(sensors);
  const entries = Object.fromEntries(Object.entries(sensors?.sensors ?? {}).map(([k, v]) => [Number(k), v]));
  const states = Object.fromEntries([...Array(13)].map((_, i) => [i + 1, on ? stateOf(entries[i + 1]) : 'off']));
  const sel = entries[picked], ang = on ? pose?.cur?.angles?.[String(picked)] : null;
  const link = sensors?.link, fpp = link?.frames_per_packet;
  return (
    <div className="page">
      <div className="sub">
        {on ? <Tag tone={online.size < 13 ? 'warn' : 'ok'}>{`${online.size} of 13 sending`}</Tag> : <Tag tone="warn">Not connected</Tag>}
        <Tag>Calibrate on the watch</Tag>
      </div>
      <div className="sens-ws pad">
        <Fig no="SUIT" ti={on ? `${online.size} OF 13 SENDING` : ''} className="suitcard"
          foot={<span className="hint">Our 13 straps on the skier · click a label · ink: sending · orange: slow · grey: off</span>}>
          <SuitFigure states={states} entries={entries} picked={picked} onPick={setPicked} />
        </Fig>
        <div className="sens-side">
          <Fig no={`S${picked} · ${NAMES[picked].toUpperCase()}`} ti="NOW">
            <div className="legend">
              {ang ? AX.map(([a, c], i) => <span key={a}><i style={{ background: c }} />{`${a} ${showAngle(ang[i]).toFixed(1)}°`}</span>)
                : <span className="hint">{on ? 'No data: sensor is off' : 'Connect a suit'}</span>}
            </div>
            <Row k="Status">{on ? (sel?.online ? `${sel.still ? 'still' : 'moving'} · ${Math.round(sel.rate)}/s` : 'off') : null}</Row>
            <Row k="Status byte">{on && sel?.online ? `0x${sel.status.toString(16).padStart(2, '0')}` : null}</Row>
            <Row k="Graph"><a href="#" onClick={(e) => { e.preventDefault(); go('graphs', `s=${picked}`); }}>Open in Graphs ›</a></Row>
          </Fig>
          <Fig no="LINK" ti="LAST SECOND">
            <div className="tiles">
              <Big label="ANGLE PACKETS" value={on && link ? link.angle_hz.toFixed(1) : null} unit="/s" />
              <Big label="IMU NOTIFIES" value={on && link ? Math.round(link.imu_hz) : null} unit="/s" />
              <Big label="SUIT FRAME" value={on ? link?.frame ?? null : null} />
              <Big label="FRAMES / PACKET" value={on && fpp != null ? fpp.toFixed(2) : null} tone={fpp != null && fpp < 0.9 ? 'warn' : undefined} />
            </div>
          </Fig>
        </div>
      </div>
    </div>
  );
}
