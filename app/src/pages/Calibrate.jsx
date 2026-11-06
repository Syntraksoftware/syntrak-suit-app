// Calibrate: instructions only. The watch starts and runs calibration and the suit doesn't report the
// result, so this page guides the poses and shows which sensors are sending; it never claims "calibrated".
import { useEffect, useRef } from 'react';
import { useSuit } from '../useSuit.js';
import { skierCopy, pose, staticFigure } from '../stage/poses.js';
import { NAMES } from '../sensors.js';
import { Fig, Tag, onlineSet } from '../ui.jsx';

const STEPS = [
  ['Put on all 13 sensors', 'Strap each one on and switch it on; the list on the right shows which are sending.'],
  ['Start calibration on the watch', 'The watch runs the calibration; follow the poses below while it does.'],
  ['T-pose', 'Feet together, arms straight out to the sides, level with the shoulders. Hold still 3 s.'],
  ['Arms forward', 'Both arms straight out in front, level, palms in. Hold still 3 s.'],
  ['Check with a squat', 'Squat once on Live: the skier should squat with you, knees matching.'],
];

function PoseFigure({ kind, yaw }) {
  const el = useRef(null);
  useEffect(() => {
    let fig = null, gone = false;
    skierCopy().then((sk) => { if (sk && !gone) fig = staticFigure(el.current, pose(sk, kind), { yaw, rotate: true }); });
    return () => { gone = true; fig?.dispose(); };
  }, [kind, yaw]);
  return <div ref={el} className="posefig" />;
}

export default function Calibrate() {
  const { state, sensors } = useSuit((s) => s);
  const on = !!state?.connected, online = on ? onlineSet(sensors) : new Set();
  const allOn = online.size === 13;
  const cls = (i) => (i === 0 ? (allOn ? 'done' : 'now') : i === 1 && allOn ? 'now' : 'todo');
  return (
    <div className="page">
      <div className="sub">
        {on ? <Tag tone={allOn ? 'ok' : 'warn'}>{`${online.size} of 13 sending`}</Tag> : <Tag tone="warn">Not connected</Tag>}
        <Tag>Calibration runs on the watch</Tag>
      </div>
      <div className="cal-ws pad">
        <Fig no="STEPS" ti="FOLLOW ALONG"
          foot={<span className="need" style={{ margin: 0, flex: 1 }}><b>On the watch:</b> calibration is started and finished there; the suit doesn't tell the app the result, so nothing here marks it done.</span>}>
          <div className="steps">
            {STEPS.map(([title, text], i) => (
              <div key={title} className={`stp ${cls(i)}`}><i>{cls(i) === 'done' ? '✓' : i + 1}</i><div><b>{title}</b><p>{text}</p></div></div>
            ))}
          </div>
        </Fig>
        <div className="cal-poses">
          <Fig no="POSE 1" ti="T-POSE" className="posecard" foot={<><span className="hint">Arms out to the sides, level · drag to turn</span><span className="read">hold 3 s</span></>}>
            <PoseFigure kind="tpose" yaw={0} />
          </Fig>
          <Fig no="POSE 2" ti="ARMS FORWARD" className="posecard" foot={<><span className="hint">Arms straight in front, level · drag to turn</span><span className="read">hold 3 s</span></>}>
            <PoseFigure kind="forward" yaw={-0.75} />
          </Fig>
        </div>
        <Fig no="SENSORS" ti="SENDING">
          {[...Array(13)].map((_, i) => {
            const sid = i + 1, ok = online.has(sid);
            return <div key={sid} className={`srow${ok ? '' : ' off'}`}><span><span className={`sd${ok ? '' : ' off'}`} />{`S${sid} ${NAMES[sid]}`}</span><em>{ok ? 'sending' : 'off'}</em></div>;
          })}
        </Fig>
      </div>
    </div>
  );
}
