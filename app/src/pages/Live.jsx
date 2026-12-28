// Live: the skier follows the suit. Sub-bar: suit status and the record / sync commands.
// The stage takes the room; one tight column answers three questions: is the capture healthy (Capture),
// is the kit ready (Suit), what is the stance (Posture). Figures refresh at 5 Hz; the 3D runs on its own.
import { useEffect, useRef, useState } from 'react';
import Stage from '../stage/Stage.jsx';
import { useSuit, send } from '../useSuit.js';
import { go } from '../shell/useRoute.js';
import { posture } from '../posture.js';
import { notMeasured } from '../stage/proxy.js';
import { NAMES } from '../sensors.js';
import { isHubOs } from '../hubos.js';
import { CalStrip, PoseFigure } from './Calibrate.jsx';
import { Fig, Tag, Seg, Big, Row, Empty, onlineSet, LOW_BATTERY, BatteryVolts } from '../ui.jsx';

const VIEWS = [['front', 'Front'], ['side', 'Side'], ['top', 'Top'], ['free', 'Free'], ['split', 'Front + Side']];
const SHOWS = [['skin', 'Skier'], ['bones', 'Skeleton'], ['both', 'Both']];
const deg = (v) => (v == null ? null : `${Math.round(v)}°`);
const clock = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const unit = (u) => <small className="u">{u}</small>;
const typing = (e) => e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;

/** What's wrong before a recording starts: legs missing and a flat battery are found after, not before. */
export function preRecord(off, battery) {
  const why = [];
  if (off) why.push(`${off} sensor${off > 1 ? 's are' : ' is'} off`);
  if (battery != null && battery < LOW_BATTERY) why.push(`the battery is at ${battery}%`);
  return why.length ? `${why.join(' and ').replace(/^./, (c) => c.toUpperCase())}.` : null;
}

export default function Live({ active = true }) {
  const s = useSuit((x) => x), { up, state, sensors, pose, recSince, cal } = s, hub = isHubOs(s), step = cal?.step;   // recSince: the store's clock start, shared with the rail
  const [view, setView] = useState('front'), [show, setShow] = useState('skin');
  const on = !!state?.connected, online = onlineSet(sensors), off = 13 - online.size;
  const src = pose?.cur?.source, uncal = src === 'ours' && !pose.cur.calibrated;   // hub-os: our solve, needs a T-pose
  const p = on && pose && !uncal && step !== 1 && step !== 2 ?   // steps 1, 2: a provisional figure, no figures from it
     posture(pose.cur.bones, online) : { kneeL: null, kneeR: null, lean: null, hipCm: null };
  const gone = on ? notMeasured(pose?.cur, sensors) : [];      // limbs the stage leaves out
  const legsOff = [4, 5, 6, 7].some((sid) => !online.has(sid) || gone.includes(sid));
  const dev = state?.device, rec = !!state?.recording, link = sensors?.link, fpp = link?.frames_per_packet;
  const legs = (v) => (legsOff ? '· needs legs' : v);
  // Start recording asks first when something's off; Stop never asks
  const [ask, setAsk] = useState(null);
  const record = (sure = false) => {
    if (!on) return;
    const why = rec || sure ? null : preRecord(sensors ? off : 0, dev?.battery);
    if (why) return setAsk(why);
    setAsk(null);
    send({ cmd: 'record', on: !rec });
  };
  useEffect(() => { if (!on) setAsk(null); }, [on]);
  const keys = useRef(null);
  keys.current = (e) => {
    if (typing(e) || e.repeat) return;           // holding R sends one record command, not several
    if (e.key === 'Escape' && ask) setAsk(null);
    else if ((e.key === 'r' || e.key === 'R') && !ask) { e.preventDefault(); record(); }
  };
  useEffect(() => {
    if (!active) return undefined;               // kept-alive but hidden: R belongs to the tab on screen
    const onKey = (e) => keys.current(e);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [active]);
  return (
    <div className="page live">
      <div className="sub">
        {!on ? <Tag tone="warn">Not connected</Tag> : sensors && (
          <>
            <Tag tone={off ? 'warn' : 'ok'}>{off ? `${off} sensor${off === 1 ? '' : 's'} offline` : 'All 13 online'}</Tag>
            {gone.length > 0 && !gone.includes(1) && <Tag tone="warn">{`Not drawn: ${gone.map((p) => NAMES[p]).join(', ')}`}</Tag>}
            {!hub && <Tag>Calibrate on the watch</Tag>}
            <Tag>{`${link.angle_hz.toFixed(1)} Hz`}</Tag>
          </>
        )}
        <span className="grow" />
        {ask ? (
          <span className="ask" role="alert">
            <b>{ask}</b><span className="hint">Record anyway?</span>
            <button type="button" onClick={() => setAsk(null)}>Cancel</button>
            <button type="button" className="primary" onClick={() => record(true)}>Record anyway</button>
          </span>
        ) : (
          <>
            <button type="button" disabled={!on} onClick={() => send({ cmd: 'sync_time' })}>Sync time</button>
            <button type="button" className={hub && !rec ? undefined : 'primary'} disabled={!on} onClick={() => record()}>
              {rec ? '■ Stop recording' : '● Start recording'}{(!hub || rec) && <kbd className="key">R</kbd>}
            </button>
          </>
        )}
      </div>
      <div className={`live-ws pad${on ? '' : ' off'}`}>
        <div className="live-main"><div className="live-stage">
          <Stage view={view} show={show} />
          {on && (
            <div className="over">
              <Seg options={VIEWS} value={view} onChange={setView} />
              <Seg options={SHOWS} value={show} onChange={setShow} />
            </div>
          )}
          {on && uncal && !step && (
            <div className="live-empty"><Empty glyph="✦" title="The skier appears once you calibrate" /></div>
          )}
          {on && gone.includes(1) && (
            <div className="live-empty"><Empty glyph="◐" title="No data from the waist sensor">The skier is drawn from the waist outwards, so nothing can be shown without it.</Empty></div>
          )}
          {on && (step === 1 || step === 2) && (   // the pose to copy, beside the wearer's own
            <div className="live-guide"><PoseFigure key={step} kind={step === 1 ? 'tpose' : 'armsdown'} yaw={0} /><span>Copy this pose</span></div>
          )}
          {!on && (
            <div className="live-empty">
              <Empty glyph="◐" title={up ? 'No suit connected' : 'Backend not running'}
                action={<button type="button" className="primary" onClick={() => go('connect')}>Open Connect</button>}>
                {up ? 'Pair the suit over Bluetooth on Connect, then the skier follows it here.' : 'Start the backend, then pair the suit on Connect.'}
              </Empty>
            </div>
          )}
          {on && (
            <span className="foot">
              {rec && <b className="rec">{recSince == null ? '● REC' : `● REC ${clock(Date.now() - recSince)}`}</b>}
              {pose?.cur?.frame != null && `Suit frame ${pose.cur.frame}`}
              {src && <span data-source={src}>{src === 'ours' ? 'Our solver' : 'Leo’s engine'}</span>}
            </span>
          )}
        </div>{on && hub && <CalStrip s={s} />}</div>
        {on && (
          <div className="live-side">
            <Fig no="CAPTURE" ti="LIVE" foot={fpp != null && fpp < 0.9 ? <span className="hint">Below 1: packets repeat suit frames</span> : null}>
              <Row k="Angle packets">{link ? <>{link.angle_hz.toFixed(1)}{unit('/s')}</> : null}</Row>
              <Row k="IMU notifies">{link ? <>{Math.round(link.imu_hz)}{unit('/s')}</> : null}</Row>
              <Row k="Suit frame">{link?.frame ?? null}</Row>
              <Row k="Frames / packet" tone={fpp != null && fpp < 0.9 ? 'warn' : undefined}>{fpp != null ? fpp.toFixed(2) : null}</Row>
            </Fig>
            <Fig no="SUIT" ti={dev ? 'GEN1' : ''}>
              <div className="tiles">
                <Big label="BATTERY" value={dev?.battery} unit="%" tone={dev?.battery < LOW_BATTERY ? 'bad' : undefined} />
                <Big label="ONLINE" value={sensors ? online.size : null} unit="/13" tone={off ? 'warn' : undefined} />
              </div>
              <hr className="rule" />
              <BatteryVolts dev={dev} />
              <Row k="Firmware">{dev?.fw}</Row>
              <Row k="Recording" tone={rec ? 'warn' : 'k'}>{rec ? 'on' : 'off'}</Row>
            </Fig>
            <Fig no="POSTURE" ti="STANCE">
              <Row k="Forward lean" data-fig="lean">{deg(p.lean)}</Row>
              <Row k="Knee bend L · R" data-fig="knee" tone={legsOff ? 'k' : undefined}>
                {legs(p.kneeL == null && p.kneeR == null ? null : `${deg(p.kneeL) ?? '·'} · ${deg(p.kneeR) ?? '·'}`)}
              </Row>
              <Row k="Hip height" data-fig="hip" tone={legsOff ? 'k' : undefined}>{legs(p.hipCm == null ? null : <>{Math.round(p.hipCm)}{unit('cm')}</>)}</Row>
            </Fig>
          </div>
        )}
      </div>
    </div>
  );
}
