// Our solver: the pods' raw quaternions through our own raw-to-BVH chain (backend/live.py, raw2bvh vendored from
// syntrak-motion), drawn as a stick figure, so the algorithm can be checked live against the person in the suit.
// Calibration: three captures, each after a 3 s countdown, or taken by itself during the watch's calibration (hub-os).
// No figure until there is a T-pose.
import { useEffect, useRef, useState } from 'react';
import { createLiveFigure } from '../stage/liveFigure.js';
import { useSuit, send, getLivePose } from '../useSuit.js';
import { go } from '../shell/useRoute.js';
import { POD } from '../hubos.js';
import { Fig, Tag, Seg, Row, Empty } from '../ui.jsx';

const VIEWS = [['front', 'Front'], ['side', 'Side'], ['top', 'Top'], ['3d', '3/4']];
const CAPTURES = [
  ['tpose', 'Capture T-pose', 'Press, get into a T-pose, arms straight out, and hold still when told.'],
  ['armsdown', 'Capture arms down', 'Press, let your arms hang at your sides, and hold still when told. Needs the T-pose too.'],
  ['squat', 'Capture squats', 'Press, get ready, then do 2–3 slow squats, feet flat, then stand. Takes 8 s. Needs the T-pose too.'],
];
const PHASE = { ready: 'Get into position…', hold: 'Hold still…' };   // backend/live.py: READY_S, then the hold
const pods = (ids) => ids.map((i) => `S${i} ${POD[i]}`).join(', ');

function Figure({ view, persp }) {
  const el = useRef(null), fig = useRef(null);
  useEffect(() => {
    fig.current = createLiveFigure(el.current, { getLive: getLivePose });
    return () => { fig.current.dispose(); fig.current = null; };
  }, []);
  useEffect(() => { fig.current?.setView(view); }, [view]);
  useEffect(() => { fig.current?.setPerspective(persp); }, [persp]);
  return <div ref={el} className="stage3d" />;
}

export default function Solver() {
  const { up, state, livePose: lp } = useSuit((s) => s);
  const [view, setView] = useState('front');
  const [persp, setPersp] = useState(false);
  const on = !!state?.connected, cal = lp?.cal, busy = !!cal?.capturing;
  const missing = lp?.missing ?? [];
  return (
    <div className="page live">
      <div className="sub">
        {!on ? <Tag tone="warn">Not connected</Tag> : (
          <>
            <Tag tone={cal?.reference ? 'ok' : 'warn'}>{cal?.reference ? 'Reference: your T-pose' : 'Not calibrated'}</Tag>
            {lp && <Tag tone={missing.length ? 'warn' : 'ok'}>{missing.length ? `${missing.length} pods missing` : 'All 13 pods'}</Tag>}
          </>
        )}
        <span className="grow" />
        <span className="hint">Raw pod quaternions through our raw-to-BVH chain (syntrak-motion c5101df)</span>
      </div>
      <div className={`live-ws pad${on ? '' : ' off'}`}>
        <div className="live-stage">
          <Figure view={view} persp={persp} />
          {on && (
            <div className="over">
              <Seg options={VIEWS} value={view} onChange={setView} />
              <label className="hint"><input type="checkbox" checked={persp} onChange={(e) => setPersp(e.target.checked)} /> 3D perspective</label>
              <span className="hint">Drag to rotate · scroll to zoom · right-drag to pan · blue left, orange right</span>
            </div>
          )}
          {on && cal?.reference && (
            <span className="axkey">Each sensor’s own turn since the T-pose: <b style={{ color: '#e11d48' }}>side</b> <b style={{ color: '#16a34a' }}>up</b> <b style={{ color: '#7c3aed' }}>front</b> · turning about up drifts with time</span>
          )}
          {on && !cal?.reference && (
            <div className="live-empty"><Empty glyph="✦" title="Calibrate first: double-press the watch key, or use Capture T-pose" /></div>
          )}
          {!on && (
            <div className="live-empty">
              <Empty glyph="✦" title={up ? 'No suit connected' : 'Backend not running'}
                action={<button type="button" className="primary" onClick={() => go('connect')}>Open Connect</button>}>
                Connect a hub-os suit: its pods’ raw quaternions drive this figure through our own solver.
              </Empty>
            </div>
          )}
        </div>
        {on && (
          <div className="live-side">
            <Fig no="CALIBRATE" ti={!busy ? 'OURS' : cal.phase === 'ready' ? 'GET READY' : cal.capturing === 'squat' ? 'SQUAT' : 'HOLD STILL'}
              foot={<span className="hint">Each capture counts down 3 s; T-pose and arms down then average 2 s of every pod, squats record 8 s.
                The watch’s calibration captures all three by itself. Calibration is lost when the suit disconnects.</span>}>
              {cal?.by === 'watch' && <p className="hint2">Capturing from the watch’s calibration.</p>}
              {cal?.note && <p className="hint2" data-note>{cal.note}</p>}
              {CAPTURES.map(([pose, label, how]) => (
                <div key={pose} data-cap={pose}>
                  <p className="hint2">{how}</p>
                  <button type="button" className={cal?.[pose] ? undefined : 'primary'} disabled={busy}
                    onClick={() => send({ cmd: 'live_capture', pose })}>
                    {cal?.capturing === pose ? `${pose === 'squat' && cal.phase === 'hold' ? 'Squat…' : PHASE[cal.phase]} ${Math.ceil(cal.remaining_s)}`
                      : cal?.[pose] ? `✓ ${label} again` : label}
                  </button>
                  {cal?.uncaptured?.[pose]?.length > 0 && <p className="hint2">No samples from {pods(cal.uncaptured[pose])}</p>}
                </div>
              ))}
            </Fig>
            <Fig no="MOUNTS" ti={cal?.armsdown || cal?.squat ? 'MEASURED' : cal?.tpose ? 'TILT ONLY' : 'NOMINAL'}
              foot={<span className="hint">Arms, g1–g2: angle between the two gravity readings, 90° when right; off by more than 20°: rejected, the table is kept.
                Legs: turn about the vertical ± its spread over the squats; spread over 15° or too few frames: rejected, tilt only.</span>}>
              {Object.entries(cal?.arms ?? {}).map(([i, r]) => (
                <Row key={i} k={`S${i} ${POD[i]}`} tone={r.rejected ? 'bad' : undefined} data-arm={i}>
                  {`g1–g2 ${Math.round(r.g12_deg)}°`}{r.rejected ? ' · rejected' : ` · moved ${Math.round(r.delta_deg)}°`}
                </Row>
              ))}
              {Object.entries(cal?.legs ?? {}).map(([i, r]) => (
                <Row key={i} k={`S${i} ${POD[i]}`} tone={r.rejected ? 'bad' : undefined} data-leg={i}>
                  {r.spread_deg == null ? 'no squat seen · rejected'
                    : `turn ${r.phi_deg > 0 ? '+' : ''}${Math.round(r.phi_deg)}° ± ${Math.round(r.spread_deg)}°${r.rejected ? ' · rejected' : ''}`}
                </Row>
              ))}
              {cal?.tilt && Object.keys(cal.tilt).length > 0 && (() => {
                const [i, d] = Object.entries(cal.tilt).sort((a, b) => b[1] - a[1])[0];
                return <Row k="Worst tilt off the table">{`S${i} ${POD[i]} · ${Math.round(d)}°`}</Row>;
              })()}
              {!cal?.armsdown && <p className="hint2">Capture the T-pose and arms down to measure the arm mounts.</p>}
              {!cal?.squat && <p className="hint2">Capture the T-pose and squats to measure the leg mounts.</p>}
            </Fig>
            <Fig no="PODS" ti={missing.length ? 'MISSING' : 'ALL IN'}>
              {missing.length ? (
                <p className="hint2" data-missing>
                  Not drawn (nor what hangs off them): {missing.map((i) => `S${i} ${POD[i]}${lp.bad?.[i] ? ` (${lp.bad[i]})` : ''}`).join(', ')}
                </p>
              ) : <p className="hint2">Every pod is in the frame.</p>}
            </Fig>
          </div>
        )}
      </div>
    </div>
  );
}
