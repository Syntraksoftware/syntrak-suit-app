// Calibrate. Leo's firmware: instructions only. The watch starts and runs calibration and the suit doesn't
// report the result, so this page guides the poses and shows which sensors are sending; it never claims
// "calibrated". hub-os runs and reports the steps itself: they live on Live (CalStrip), and this page is not in the rail.
import { useEffect, useRef, useState } from 'react';
import { useSuit, send } from '../useSuit.js';
import { CAL_STEPS, POD, resultText } from '../hubos.js';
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

export function PoseFigure({ kind, yaw }) {
  const el = useRef(null);
  useEffect(() => {
    let fig = null, gone = false;
    skierCopy().then((sk) => { if (sk && !gone) fig = staticFigure(el.current, pose(sk, kind), { yaw, rotate: true, view: [1.85, 1.95] }); });
    return () => { gone = true; fig?.dispose(); };
  }, [kind, yaw]);
  return <div ref={el} className="posefig" />;
}

const names = (ids) => ids.map((id) => POD[id]).join(', ');

/** What the running step asks for right now: '5 s left · R upper arm moving', '2 of 3 squats · 12 s left'. */
function calNow(cal) {
  const secs = Math.ceil(cal.ms_left / 1000);
  return cal.step === 3 ? `${cal.squats} of 3 squats · ${secs} s left`
    : `${secs} s left · ${cal.moving?.length ? `${names(cal.moving)} moving` : 'Stay still'}`;
}

const READY_MS = 3000;   // the lead-in of the two still steps
const RECORD_WAIT_MS = 5000;   // no recording by then: the hub refused or the link is gone

/** What is wrong with the last calibration, or null. */
function calWarning(s) {
  if (s.cal?.step) return null;
  const t = (s.cal ?? s.calDone)?.results?.[0]?.result;
  return t && t !== 'good' ? 'This calibration has no T-pose, so the figure would be wrong. Press Redo step 1.' : s.livePose?.cal?.note || null;
}

/** The calibration under the Live figure, in its panel: what to do now, and the three steps filling up. */
export function CalStrip({ s }) {
  const { cal, state } = s, step = cal?.step, shown = cal ?? s.calDone, warn = calWarning(s), rec = !!state?.recording;
  // Record and calibrate: the hub starts the steps only once it records, so wait for it to say so
  const [want, setWant] = useState(false);
  useEffect(() => {
    if (!want) return undefined;
    if (rec) { setWant(false); send({ cmd: 'cal_start' }); return undefined; }
    const t = setTimeout(() => setWant(false), RECORD_WAIT_MS);
    return () => clearTimeout(t);
  }, [want, rec]);
  const ready = (step === 1 || step === 2) && CAL_STEPS[step - 1][2] - cal.ms_left < READY_MS;
  const now = want ? 'Starting the recording…' : step ? (ready ? (step === 1 ? 'Arms out, get into position' : 'Arms down, get into position') : calNow(cal))
    : warn ?? (shown ? 'Calibrated. Stand straight: forward lean should be near 0°.' : rec ? 'Recording, not calibrated yet. The steps go into this recording.' : 'Not calibrated yet. Stand where the camera sees you, then press Record and calibrate.');
  return (
    <div className="cal-strip">
      <div className="cal-top"><b role="status" className={warn ? 'warn' : step ? 'big' : undefined}>{now}</b><span className="acts">
        {step ? <button type="button" onClick={() => send({ cmd: 'cal_cancel' })}>Cancel calibration</button> : (
          <>
            {!rec && <button type="button" disabled={want} onClick={() => send({ cmd: 'cal_start' })}>Only calibrate</button>}
            <button type="button" className="primary" disabled={want} onClick={() => (rec ? send({ cmd: 'cal_start' }) : (send({ cmd: 'record', on: true }), setWant(true)))}>
              {!rec ? 'Record and calibrate' : shown ? 'Calibrate again' : 'Calibrate now'}
            </button>
          </>
        )}</span></div>
      <div className="cal-segs">
        {CAL_STEPS.map(([name, , ms], i) => {
          const n = i + 1, r = shown?.results?.[i], said = resultText(r), bad = said && r.result !== 'good';
          const part = step === n ? (n === 3 ? Math.max(cal.squats / 3, 1 - cal.ms_left / ms) : 1 - cal.ms_left / ms) : said ? 1 : 0;
          return (
            <div key={name} className={`cal-seg${step === n ? ' now' : bad ? ' bad' : said ? ' good' : ''}`}>
              <span className="bar"><i style={{ width: `${Math.min(100, Math.max(0, part * 100))}%` }} /></span>
              <span className="lbl"><b>{`${n}. ${name}`}</b>
                {!step && shown ? <button type="button" onClick={() => send({ cmd: 'cal_redo', step: n })}>{`Redo step ${n}`}</button> : null}</span>
              <span className="res">{step === n ? `${Math.ceil(cal.ms_left / 1000)} s` : said ?? '·'}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function Calibrate() {
  const s = useSuit((x) => x);
  const { state, sensors } = s;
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
