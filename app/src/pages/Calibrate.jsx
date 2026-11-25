// Calibrate. Leo's firmware: instructions only. The watch starts and runs calibration and the suit doesn't
// report the result, so this page guides the poses and shows which sensors are sending; it never claims
// "calibrated". hub-os: the hub runs the steps and reports them (CAL_STATUS), so the page follows it,
// whoever started it (this page or a double press of the hub's key), and can start, cancel or redo a step.
import { useEffect, useRef } from 'react';
import { useSuit, send } from '../useSuit.js';
import { CAL_STEPS, POD, hubStage, isHubOs, resultText } from '../hubos.js';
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

const names = (ids) => ids.map((id) => POD[id]).join(', ');

function HubCal({ s }) {
  const { state, sensors, cal } = s, shown = cal ?? s.calDone;
  const on = !!state?.connected, stage = hubStage(s), running = !!cal?.step;
  const can = on && !running && !state.recording;
  const heard = cal ? new Set(cal.online) : onlineSet(sensors), moving = new Set(running ? cal.moving : []);
  const unheard = Object.keys(POD).map(Number).filter((id) => !heard.has(id));
  const secs = running ? Math.ceil(cal.ms_left / 1000) : 0;
  const live = () => (cal.step === 3 ? `${cal.squats} of 3 squats · ${secs} s left`
    : `${secs} s left · ${moving.size ? `${names([...moving])} moving` : 'Stay still'}`);
  return (
    <div className="page">
      <div className="sub">
        {on ? <Tag tone={{ Ready: 'ok', Recording: 'bad' }[stage] ?? 'warn'}>{stage}</Tag> : <Tag tone="warn">Not connected</Tag>}
        {on && <Tag>{`${heard.size} of 13 heard`}</Tag>}
        <span className="grow" />
        {running ? <button type="button" onClick={() => send({ cmd: 'cal_cancel' })}>Cancel</button>
          : <button type="button" className="primary" disabled={!can} onClick={() => send({ cmd: 'cal_start' })}>Start</button>}
      </div>
      <div className="pad cal-hub">
        <Fig no="STEPS" ti={running ? `STEP ${cal.step} OF 3` : stage === 'Calibrated' ? 'RESULT' : 'ON THE HUB'}
          foot={<span className="hint">A double press of the hub’s key also starts it; a short press cancels.</span>}>
          <div className="steps">
            {CAL_STEPS.map(([name, how], i) => {
              const n = i + 1, now = cal?.step === n, r = shown?.results?.[i], said = resultText(r);
              return (
                <div key={name} className={`stp ${now ? 'now' : said ? 'done' : 'todo'}`}>
                  <i>{now || !said ? n : r.result === 'good' ? '✓' : '!'}</i>
                  <div>
                    <b>{name}</b>
                    <p className={!now && said && r.result !== 'good' ? 'warn' : undefined}>{now ? live() : said ?? how}</p>
                    {!running && <button type="button" disabled={!can} onClick={() => send({ cmd: 'cal_redo', step: n })}>{`Redo step ${n}`}</button>}
                  </div>
                </div>
              );
            })}
          </div>
        </Fig>
        <Fig no="PODS" ti={running ? 'MOVING OR NOT HEARD' : 'HEARD'}
          foot={<span className="hint">{[unheard.length && `Not heard: ${names(unheard)}`, moving.size && `Moving: ${names([...moving])}`]
            .filter(Boolean).join(' · ') || (on ? 'All 13 heard' : '')}</span>}>
          <div className="pods">
            {Object.entries(POD).map(([id, name]) => (
              <Tag key={id} tone={!heard.has(+id) ? 'bad' : moving.has(+id) ? 'warn' : 'ok'}>{name}</Tag>
            ))}
          </div>
        </Fig>
      </div>
    </div>
  );
}

export default function Calibrate() {
  const s = useSuit((x) => x);
  if (isHubOs(s)) return <HubCal s={s} />;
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
