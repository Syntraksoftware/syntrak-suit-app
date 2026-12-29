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
/** Every sensor's way to this computer, a leg per column: a line and a rate over the last minute.
 *  leg = { no, hist, top, toneOf, idle(sid): nothing to pass on }. A leg with no history yet reads ·. */
function LinkTable({ legs, empty, foot, picked, onPick }) {
  const sids = Object.keys(NAMES).map(Number);
  const cols = legs.map((l) => {
    const [now, cur] = l.hist.at(-1) ?? [], idle = l.idle ?? (() => false);
    const tone = (sid) => (!cur ? 'idle' : idle(sid) ? 'idle' : l.toneOf(cur[sid]));
    return { ...l, cur, tone, weak: cur && sids.filter((sid) => !['ok', 'idle'].includes(tone(sid))).length,
      line: (sid) => l.hist.map(([t, pods]) => `${(100 - ((now - t) / HISTORY_S) * 100).toFixed(1)},${(19 - (Math.min(pods[sid]?.hz ?? 0, l.top * 1.1) / (l.top * 1.1)) * 18).toFixed(1)}`).join(' ') };
  });
  return (
    <Fig no="LINKS" ti={empty ? '' : 'LAST 60 S'} className="wlink" foot={!empty && <span className="hint">{foot}</span>}>
      {empty ? <p className="hint">{empty}</p> : (
        <>
          <div className="wlh"><span />{cols.map((c) => (
            <span key={c.no}>{c.no}<b className={c.weak ? 'warn' : undefined}>{!c.cur ? '·' : c.weak ? `${c.weak} weak or off` : 'all good'}</b></span>
          ))}</div>
          {sids.map((sid) => (
            <button type="button" key={sid} className={`wl${sid === picked ? ' sel' : ''}`} onClick={() => onPick(sid)}>
              <span>{`S${sid} ${NAMES[sid]}`}</span>
              {cols.map((c) => {
                const p = c.cur?.[sid], tone = c.tone(sid);
                return (
                  <span key={c.no} className={`lk ${tone}`}>
                    <svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true"><polyline points={c.line(sid)} /></svg>
                    <b>{!c.cur ? '·' : tone === 'idle' ? 'no input' : tone === 'off' ? 'off' : `${Math.round(p.hz)} Hz`}{p?.raw > 0 && <small>{` +${Math.round(p.raw)}`}</small>}</b>
                  </span>
                );
              })}
            </button>
          ))}
        </>
      )}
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
            <dt className="live">sending · 20/s</dt><dd>Readings a second. Normal</dd>
            <dt className="stale">slow</dt><dd>Fewer than 5 a second</dd>
            <dt className="off">off</dt><dd>None for 2 seconds</dd>
            <dt className="again">restarted 2×</dt><dd title="Likely: the watch lost it for 1.2 to 4 s">Lost power or reset. A ? means some are only likely</dd>
            <dt className="sel">blue outline</dt><dd>Shown on the right</dd>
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
          <LinkTable picked={picked} onPick={setPicked}
            legs={[{ no: '1 · Sensor → watch', hist: s.podRate, top: 60, toneOf: linkTone },
              { no: '2 · Watch → computer', hist: s.bleRate, top: 20, toneOf: bleTone, idle: (sid) => heard?.[sid]?.hz === 0 }]}
            empty={!on ? 'The watch is not connected to this computer. Open Connect.' : !s.podRate.length && !s.bleRate.length ? 'Waiting for the first second…' : null}
            foot={<>1: cable, normal is 60 Hz, or 20 plus about 104 raw while recording. 2: Bluetooth, normal is 20 Hz.
              {!s.podRate.length && <><br />{isHubOs(s) ? 'No rates from the watch yet. If this stays, its firmware is too old to send them.' : 'This watch firmware does not report 1.'}</>}
              {Object.values(heard ?? {}).some((p) => p.hz === 0) && <><br />No input: the watch does not hear that sensor.</>}</>} />
        </div>
      </div>
    </div>
  );
}
