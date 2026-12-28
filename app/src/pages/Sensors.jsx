// Sensors: our suit on the skier with each strap's state, labels in two columns (the wearer's right on
// the left) and the selected sensor's angles. The link's health lives on Live.
import { useEffect, useRef, useState } from 'react';
import { useSuit } from '../useSuit.js';
import { go } from '../shell/useRoute.js';
import { createSuitFigure } from '../stage/suitFigure.js';
import { NAMES, stateOf, restartText, linkTone, layoutLabels, showAngle, LABEL_W } from '../sensors.js';
import { HISTORY_S } from '../store.js';
import { isHubOs } from '../hubos.js';
import { Fig, Tag, Row, Big, onlineSet } from '../ui.jsx';

const STATE_TEXT = { live: (s) => `sending · ${Math.round(s.rate)}/s`, stale: (s) => `slow · ${s.rate.toFixed(1)}/s`, off: () => 'off · strap it on' };
const AX = ['Y', 'X', 'Z'];   // label colours are in suit.css (.sens-side .bigfig[data-ax])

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
        const st = states[l.sid] ?? 'off', say = STATE_TEXT[st](entries[l.sid] ?? { rate: 0 }), again = entries[l.sid]?.restarts;
        return (
          <button type="button" key={l.sid} className={`slab ${st}${l.sid === picked ? ' sel' : ''}`} style={{ left: l.x, top: l.y }} onClick={() => onPick(l.sid)}>
            <b>{`S${l.sid}  ${NAMES[l.sid]}`}</b><span className={again ? 'again' : undefined}>{again ? `${say.split(' · ')[0]} · restarted ${again}×` : say}</span>
          </button>
        );
      })}
    </div>
  );
}
/** Pod to watch over CAN, as the watch counts it: one line per sensor, 0 to 60 Hz over the last minute. */
function WatchLink({ podRate, hubOs, on, picked, onPick }) {
  const [now, cur] = podRate.at(-1) ?? [];
  const X = (t) => 100 - ((now - t) / HISTORY_S) * 100, Y = (hz) => 19 - (Math.min(hz, 66) / 66) * 18;
  const weak = cur && Object.values(cur).filter((p) => linkTone(p) !== 'ok').length;
  return (
    <Fig no="SENSOR → WATCH" ti={cur ? (weak ? `${weak} WEAK OR OFF` : 'ALL GOOD') : ''} className="wlink"
      foot={cur && <span className="hint">Last 60 s, scale 0 to 60 Hz · normal is 60, or 20 plus about 104 raw while recording</span>}>
      {!cur ? <p className="hint">{!on ? 'Connect a suit to see how often each sensor reaches the watch.'
        : hubOs ? 'No rates from the watch yet. If this stays, its firmware is too old to send them.' : 'This watch firmware does not report it.'}</p>
        : Object.keys(NAMES).map(Number).map((sid) => {
          const p = cur[sid], tone = linkTone(p);
          return (
            <button type="button" key={sid} className={`wl ${tone}${sid === picked ? ' sel' : ''}`} onClick={() => onPick(sid)}>
              <span>{`S${sid} ${NAMES[sid]}`}</span>
              <svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">
                <polyline points={podRate.map(([t, pods]) => `${X(t).toFixed(1)},${Y(pods[sid].hz).toFixed(1)}`).join(' ')} />
              </svg>
              <b>{tone === 'off' ? 'off' : `${Math.round(p.hz)} Hz`}{p.raw > 0 && <small>{` +${Math.round(p.raw)}`}</small>}</b>
            </button>
          );
        })}
    </Fig>
  );
}

export default function Sensors({ params }) {
  const s = useSuit((x) => x), { state, sensors, pose } = s;
  const [picked, setPicked] = useState(Number(params?.get('s')) || 10);
  const on = !!state?.connected, online = onlineSet(sensors);
  const entries = Object.fromEntries(Object.entries(sensors?.sensors ?? {}).map(([k, v]) => [Number(k), v]));
  const states = Object.fromEntries([...Array(13)].map((_, i) => [i + 1, on ? stateOf(entries[i + 1]) : 'off']));
  const sel = entries[picked], ang = on ? pose?.cur?.angles?.[String(picked)] : null;
  return (
    <div className="page">
      <div className="sub">
        {on ? <Tag tone={online.size < 13 ? 'warn' : 'ok'}>{`${online.size} of 13 sending`}</Tag> : <Tag tone="warn">Not connected</Tag>}
      </div>
      <div className="sens-ws pad">
        <Fig no="SUIT" ti={on ? `${online.size} OF 13 SENDING` : ''} className="suitcard"
          foot={<span className="hint">Our 13 straps on the skier · click a label · ink: sending · orange: slow · grey: off · /s here is watch to app</span>}>
          <SuitFigure states={states} entries={entries} picked={picked} onPick={setPicked} />
        </Fig>
        <div className="sens-side">
          <Fig no={`S${picked} · ${NAMES[picked].toUpperCase()}`} ti="NOW" foot={<a href="#" onClick={(e) => { e.preventDefault(); go('graphs', `s=${picked}`); }}>Open in Graphs ›</a>}>
            <div className="tiles3">
              {AX.map((a, i) => <Big key={a} data-ax={a} label={a} value={ang ? `${showAngle(ang[i]).toFixed(1)}°` : null} />)}
            </div>
            <Row k="State">{on ? (sel?.online ? `${sel.still ? 'still' : 'moving'} · ${Math.round(sel.rate)}/s` : 'off') : null}</Row>
            <Row k="Restarted" tone={on && sel?.restarts ? 'warn' : undefined}>{on && sel ? restartText(sel) ?? 'no' : null}</Row>
            <Row k="Status byte">{on && sel?.online ? `0x${sel.status.toString(16).padStart(2, '0')}` : null}</Row>
          </Fig>
          <WatchLink podRate={s.podRate} hubOs={isHubOs(s)} on={on} picked={picked} onPick={setPicked} />
        </div>
      </div>
    </div>
  );
}
