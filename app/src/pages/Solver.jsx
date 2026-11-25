// Our solver: the pods' raw quaternions through our own raw-to-BVH chain (backend/live.py, raw2bvh vendored from
// syntrak-motion), drawn as a stick figure, so the algorithm can be checked live against the person in the suit.
// Calibration is the app's own (two captures), not the hub's.
import { useEffect, useRef, useState } from 'react';
import { createLiveFigure } from '../stage/liveFigure.js';
import { useSuit, send, getLivePose } from '../useSuit.js';
import { go } from '../shell/useRoute.js';
import { POD } from '../hubos.js';
import { Fig, Tag, Seg, Row, Empty } from '../ui.jsx';

const VIEWS = [['front', 'Front'], ['side', 'Side']];
const CAPTURES = [
  ['tpose', 'Capture T-pose', 'Stand in a T-pose, arms straight out, hold still, press.'],
  ['armsdown', 'Capture arms down', 'Arms hanging at your sides, hold still, press. Needs the T-pose too.'],
];
const pods = (ids) => ids.map((i) => `S${i} ${POD[i]}`).join(', ');

function Figure({ view }) {
  const el = useRef(null), fig = useRef(null);
  useEffect(() => {
    fig.current = createLiveFigure(el.current, { getLive: getLivePose });
    return () => { fig.current.dispose(); fig.current = null; };
  }, []);
  useEffect(() => { fig.current?.setView(view); }, [view]);
  return <div ref={el} className="stage3d" />;
}

export default function Solver() {
  const { up, state, livePose: lp } = useSuit((s) => s);
  const [view, setView] = useState('front');
  const on = !!state?.connected, cal = lp?.cal, busy = !!cal?.capturing;
  const missing = lp?.missing ?? [];
  const ref = { tpose: 'Reference: your T-pose', 'first frame': 'Not calibrated: reference is the first frame' }[cal?.reference];
  return (
    <div className="page live">
      <div className="sub">
        {!on ? <Tag tone="warn">Not connected</Tag> : (
          <>
            <Tag tone={cal?.reference === 'tpose' ? 'ok' : 'warn'}>{ref ?? 'Waiting for all 13 pods'}</Tag>
            {lp && <Tag tone={missing.length ? 'warn' : 'ok'}>{missing.length ? `${missing.length} pods missing` : 'All 13 pods'}</Tag>}
          </>
        )}
        <span className="grow" />
        <span className="hint">Raw pod quaternions through our raw-to-BVH chain (syntrak-motion a5c656b)</span>
      </div>
      <div className={`live-ws pad${on ? '' : ' off'}`}>
        <div className="live-stage">
          <Figure view={view} />
          {on && <div className="over"><Seg options={VIEWS} value={view} onChange={setView} /></div>}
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
            <Fig no="CALIBRATE" ti={busy ? 'HOLD STILL' : 'OURS'}
              foot={<span className="hint">Each capture averages 1 s of every pod. Calibration is lost when the suit disconnects.</span>}>
              {CAPTURES.map(([pose, label, how]) => (
                <div key={pose} data-cap={pose}>
                  <p className="hint2">{how}</p>
                  <button type="button" className={cal?.[pose] ? undefined : 'primary'} disabled={busy}
                    onClick={() => send({ cmd: 'live_capture', pose })}>
                    {cal?.capturing === pose ? 'Capturing…' : cal?.[pose] ? `✓ ${label} again` : label}
                  </button>
                  {cal?.uncaptured?.[pose]?.length > 0 && <p className="hint2">No samples from {pods(cal.uncaptured[pose])}</p>}
                </div>
              ))}
            </Fig>
            <Fig no="MOUNTS" ti={cal?.armsdown ? 'MEASURED' : cal?.tpose ? 'TILT ONLY' : 'NOMINAL'}
              foot={<span className="hint">g1–g2: angle between the two gravity readings, 90° when right. Off by more than 20°: rejected, the table is kept.</span>}>
              {Object.entries(cal?.arms ?? {}).map(([i, r]) => (
                <Row key={i} k={`S${i} ${POD[i]}`} tone={r.rejected ? 'bad' : undefined} data-arm={i}>
                  {`g1–g2 ${Math.round(r.g12_deg)}°`}{r.rejected ? ' · rejected' : ` · moved ${Math.round(r.delta_deg)}°`}
                </Row>
              ))}
              {cal?.tilt && Object.keys(cal.tilt).length > 0 && (() => {
                const [i, d] = Object.entries(cal.tilt).sort((a, b) => b[1] - a[1])[0];
                return <Row k="Worst tilt off the table">{`S${i} ${POD[i]} · ${Math.round(d)}°`}</Row>;
              })()}
              {!cal?.armsdown && <p className="hint2">Capture both poses to measure the arm mounts.</p>}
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
