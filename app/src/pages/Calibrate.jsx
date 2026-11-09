// Calibrate: instructions only. The watch starts and runs calibration and the suit doesn't report the
// result, so this page guides the poses and shows which sensors are sending; it never claims "calibrated".
import { useEffect, useRef } from 'react';
import { useSuit } from '../useSuit.js';
import { skierCopy, pose, staticFigure } from '../stage/poses.js';
import { NAMES } from '../sensors.js';
import { Fig, Tag, onlineSet } from '../ui.jsx';

const STEPS = [
  ['Put on all 13 sensors', 'Strap each one on and switch it on. The count above shows how many are sending.'],
  ['Start calibration on the watch', 'The watch runs the calibration; follow the poses below while it does.'],
  ['T-pose', 'Feet together, arms straight out to the sides, level with the shoulders. Hold still 3 s.'],
  ['Arms forward', 'Both arms straight out in front, level, palms in. Hold still 3 s.'],
  ['Check with a squat', 'Squat once on Live: the skier should squat with you, knees matching.'],
];

function PoseFigure({ kind, yaw }) {
  const el = useRef(null);
  useEffect(() => {
    let fig = null, gone = false;
    skierCopy().then((sk) => { if (sk && !gone) fig = staticFigure(el.current, pose(sk, kind), { yaw, rotate: true, view: [1.85, 1.95] }); });
    return () => { gone = true; fig?.dispose(); };
  }, [kind, yaw]);
  return <div ref={el} className="posefig" />;
}

export default function Calibrate() {
  const { state, sensors } = useSuit((s) => s);
  const on = !!state?.connected, online = on ? onlineSet(sensors) : new Set();
  const allOn = online.size === 13;
  // no sensors message yet: which are off is unknown, so no warning (as the rail)
  const off = on && sensors ? [...Array(13)].map((_, i) => i + 1).filter((id) => !online.has(id)) : [];
  const lbl = (id) => `S${id} ${NAMES[id]}`;
  const warn = !off.length ? null : off.length === 1 ? `${lbl(off[0])} is off. Switch it on.`
    : off.length <= 3 ? `${off.slice(0, -1).map(lbl).join(', ')} and ${lbl(off[off.length - 1])} are off.`
    : `${off.length} sensors are off: ${off.map((id) => `S${id}`).join(', ')}.`;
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
              <div key={title} className={`stp ${cls(i)}`}><i>{cls(i) === 'done' ? '✓' : i + 1}</i><div><b>{title}</b><p style={i === 0 && warn ? { color: 'var(--warn)' } : undefined}>{i === 0 && warn ? warn : text}</p></div></div>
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
      </div>
    </div>
  );
}
