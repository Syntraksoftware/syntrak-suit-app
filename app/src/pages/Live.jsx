// Live: the skier follows the suit. Sub-bar: suit status and the record / sync commands.
// Right: posture figures (5 Hz) and the suit. The 3D stage runs at display rate on its own.
import { useState } from 'react';
import Stage from '../stage/Stage.jsx';
import { useSuit, send } from '../useSuit.js';
import { posture } from '../posture.js';
import { Fig, Tag, Seg, Big, Row, onlineSet } from '../ui.jsx';

const VIEWS = [['front', 'Front'], ['side', 'Side'], ['top', 'Top'], ['free', 'Free'], ['split', 'Front + Side']];
const SHOWS = [['skin', 'Skier'], ['bones', 'Skeleton'], ['both', 'Both']];
const fmt = (v) => (v == null ? null : Math.round(v));

export default function Live() {
  const { state, sensors, pose } = useSuit((s) => s);
  const [view, setView] = useState('front'), [show, setShow] = useState('skin');
  const on = !!state?.connected, online = onlineSet(sensors), off = 13 - online.size;
  const p = on && pose ? posture(pose.cur.bones, online) : { kneeL: null, kneeR: null, lean: null, hipCm: null };
  const legsOff = [4, 5, 6, 7].some((sid) => !online.has(sid));
  const dev = state?.device, rec = !!state?.recording;
  return (
    <div className="page live">
      <div className="sub">
        {!on ? <Tag tone="warn">Not connected</Tag> : sensors && (
          <>
            <Tag tone={off ? 'warn' : 'ok'}>{off ? `${off} sensors offline` : 'All 13 online'}</Tag>
            <Tag>Calibrate on the watch</Tag>
            <Tag>{`${sensors.link.angle_hz.toFixed(1)} Hz`}</Tag>
          </>
        )}
        <span className="grow" />
        <button type="button" disabled={!on} onClick={() => send({ cmd: 'sync_time' })}>Sync time</button>
        <button type="button" className="primary" disabled={!on} onClick={() => send({ cmd: 'record', on: !rec })}>
          {rec ? '■ Stop recording' : '● Start recording'}
        </button>
      </div>
      <div className="live-ws pad">
        <div className="live-stage">
          <Stage view={view} show={show} />
          <div className="over">
            <Seg options={VIEWS} value={view} onChange={setView} />
            <Seg options={SHOWS} value={show} onChange={setShow} />
          </div>
          {pose?.cur?.frame != null && <span className="foot">{`Suit frame ${pose.cur.frame}`}</span>}
        </div>
        <div className="live-side">
          <Fig no="POSTURE" ti="SKIING STANCE" foot={on && legsOff ? <span className="hint">Knees and hip height need S4–S7 (legs)</span> : null}>
            <div className="tiles">
              <Big label="KNEE BEND L" value={fmt(p.kneeL)} unit="°" data-fig="kneeL" />
              <Big label="KNEE BEND R" value={fmt(p.kneeR)} unit="°" data-fig="kneeR" />
              <Big label="HIP HEIGHT" value={fmt(p.hipCm)} unit="cm" data-fig="hipCm" />
              <Big label="FORWARD LEAN" value={fmt(p.lean)} unit="°" data-fig="lean" />
            </div>
          </Fig>
          <Fig no="SUIT" ti={dev ? 'GEN1' : ''}>
            <div className="tiles">
              <Big label="BATTERY" value={on ? dev?.battery : null} unit="%" tone={dev?.battery < 20 ? 'bad' : undefined} />
              <Big label="ONLINE" value={on && sensors ? online.size : null} unit="/13" tone={on && off ? 'warn' : undefined} />
            </div>
            <Row k="Firmware">{on ? dev?.fw : null}</Row>
            <Row k="Recording" tone={rec ? 'warn' : 'k'}>{on ? (rec ? 'on' : 'off') : null}</Row>
          </Fig>
        </div>
      </div>
    </div>
  );
}
