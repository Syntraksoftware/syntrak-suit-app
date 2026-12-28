// Sensors: our suit on the skier with each strap's state, labels in two columns (the wearer's right on
// the left), the selected sensor's angles, and the two legs of the data's way here: sensor to watch, watch to computer.
import { useEffect, useRef, useState } from 'react';
import { useSuit } from '../useSuit.js';
import { go } from '../shell/useRoute.js';
import { createSuitFigure } from '../stage/suitFigure.js';
import { NAMES, stateOf, restartText, linkTone, bleTone, ownAngles, layoutLabels, LABEL_W } from '../sensors.js';
import { HISTORY_S } from '../store.js';
import { isHubOs } from '../hubos.js';
import { Fig, Tag, Row, Big, onlineSet } from '../ui.jsx';

const STATE_TEXT = { live: (s) => `sending · ${Math.round(s.rate)}/s`, stale: (s) => `slow · ${s.rate.toFixed(1)}/s`, off: () => 'off · strap it on', unlinked: () => 'watch not connected', stuck: () => 'watch hears it, no data here' };
const AX = ['Y', 'X', 'Z'];   // label colours are in suit.css (.sens-side .bigfig[data-ax])

function SuitFigure({ states, entries, why, picked, onPick }) {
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
        const st = states[l.sid] ?? 'off', say = STATE_TEXT[why(l.sid, st)](entries[l.sid] ?? { rate: 0 }), e = entries[l.sid], again = (e?.restarts ?? 0) + (e?.likely ?? 0);
        return (
          <button type="button" key={l.sid} className={`slab ${st}${l.sid === picked ? ' sel' : ''}`} style={{ left: l.x, top: l.y }} onClick={() => onPick(l.sid)}>
            <b>{`S${l.sid}  ${NAMES[l.sid]}`}</b><span className={again ? 'again' : undefined}>{again ? `${st === 'live' ? '' : `${say.split(' · ')[0]} · `}restarted ${again}×${e.likely ? '?' : ''}` : say}</span>
          </button>
        );
      })}
    </div>
  );
}
/** One leg of a sensor's way to this computer: a line and a rate per sensor over the last minute. idle(sid): nothing to pass on. */
function LinkTable({ no, hist, top, toneOf, idle = () => false, empty, foot, picked, onPick }) {
  const [now, cur] = hist.at(-1) ?? [];
  const X = (t) => 100 - ((now - t) / HISTORY_S) * 100, Y = (hz) => 19 - (Math.min(hz, top * 1.1) / (top * 1.1)) * 18;
  const weak = cur && Object.keys(NAMES).filter((sid) => !idle(sid) && toneOf(cur[sid]) !== 'ok').length;
  return (
    <Fig no={no} ti={!empty && cur ? (weak ? `${weak} WEAK OR OFF` : 'ALL GOOD') : ''} className="wlink" foot={!empty && cur && <span className="hint">{foot}</span>}>
      {empty || !cur ? <p className="hint">{empty || 'Waiting for the first second…'}</p>
        : Object.keys(NAMES).map(Number).map((sid) => {
          const p = cur[sid], tone = idle(sid) ? 'idle' : toneOf(p);
          return (
            <button type="button" key={sid} className={`wl ${tone}${sid === picked ? ' sel' : ''}`} onClick={() => onPick(sid)}>
              <span>{`S${sid} ${NAMES[sid]}`}</span>
              <svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">
                <polyline points={hist.map(([t, pods]) => `${X(t).toFixed(1)},${Y(pods[sid]?.hz ?? 0).toFixed(1)}`).join(' ')} />
              </svg>
              <b>{tone === 'idle' ? 'no input' : tone === 'off' ? 'off' : `${Math.round(p.hz)} Hz`}{p?.raw > 0 && <small>{` +${Math.round(p.raw)}`}</small>}</b>
            </button>
          );
        })}
    </Fig>
  );
}

export default function Sensors({ params }) {
  const s = useSuit((x) => x), { state, sensors } = s;
  const [picked, setPicked] = useState(Number(params?.get('s')) || 10);
  const on = !!state?.connected, online = onlineSet(sensors);
  const entries = Object.fromEntries(Object.entries(sensors?.sensors ?? {}).map(([k, v]) => [Number(k), v]));
  const states = Object.fromEntries([...Array(13)].map((_, i) => [i + 1, on ? stateOf(entries[i + 1]) : 'off']));
  const heard = s.podRate.at(-1)?.[1];                       // by the watch
  const why = (sid, st) => (st !== 'off' ? st : !on ? 'unlinked' : heard?.[sid]?.hz > 0 ? 'stuck' : 'off');   // which leg is broken
  const sel = entries[picked], ang = on && sel?.online && sel.q ? ownAngles(sel.q) : null;
  return (
    <div className="page">
      <div className="sub">
        {on ? <Tag tone={online.size < 13 ? 'warn' : 'ok'}>{`${online.size} of 13 sending`}</Tag> : <Tag tone="warn">Not connected</Tag>}
      </div>
      <div className="sens-ws pad">
        <Fig no="SUIT" ti={on ? `${online.size} OF 13 SENDING` : ''} className="suitcard"
          foot={<span className="hint">Our 13 straps on the skier · click a label to see that sensor</span>}>
          <SuitFigure states={states} entries={entries} why={why} picked={picked} onPick={setPicked} />
          <dl className="suitkey" aria-label="Key">
            <dt className="live">sending · 20/s</dt><dd>20 readings a second reach this computer. Normal.</dd>
            <dt className="stale">slow</dt><dd>Fewer than 5 a second</dd>
            <dt className="off">off</dt><dd>None for 2 seconds</dd>
            <dt className="again">restarted 2×</dt><dd>It lost power or reset, twice. With a ?: some are only likely (the watch lost it for 1.2 to 4 s)</dd>
            <dt className="sel">blue outline</dt><dd>The one you clicked, shown on the right</dd>
          </dl>
        </Fig>
        <div className="sens-side">
          <Fig no={`S${picked} · ${NAMES[picked].toUpperCase()}`} ti="NOW" foot={<a href="#" onClick={(e) => { e.preventDefault(); go('graphs', `s=${picked}`); }}>Open in Graphs ›</a>}>
            <div className="tiles3">
              {AX.map((a, i) => <Big key={a} data-ax={a} label={a} value={ang ? `${ang[i].toFixed(1)}°` : null} />)}
            </div>
            <p className="hint">This sensor's own angles: Y turns about the vertical, X and Z lean.</p>
            <Row k="State">{on ? (sel?.online ? `${sel.still ? 'still' : 'moving'} · ${Math.round(sel.rate)}/s` : 'off') : null}</Row>
            <Row k="Restarted" tone={on && (sel?.restarts || sel?.likely) ? 'warn' : undefined}>{on && sel ? restartText(sel) ?? 'no' : null}</Row>
            <Row k="Status byte">{on && sel?.online ? `0x${sel.status.toString(16).padStart(2, '0')}` : null}</Row>
          </Fig>
          <LinkTable no="1 · SENSOR → WATCH" hist={s.podRate} top={60} toneOf={linkTone} picked={picked} onPick={setPicked}
            foot="Cable, counted by the watch · normal is 60 Hz, or 20 plus about 104 raw while recording"
            empty={!on ? 'Not known: the watch is not connected to this computer.' : s.podRate.length ? null
              : isHubOs(s) ? 'No rates from the watch yet. If this stays, its firmware is too old to send them.' : 'This watch firmware does not report it.'} />
          <LinkTable no="2 · WATCH → COMPUTER" hist={s.bleRate} top={20} toneOf={bleTone} idle={(sid) => heard?.[sid]?.hz === 0} picked={picked} onPick={setPicked}
            foot="Bluetooth, counted here · normal is 20 Hz · no input: the watch does not hear that sensor"
            empty={!on && 'The watch is not connected to this computer. Open Connect.'} />
        </div>
      </div>
    </div>
  );
}
