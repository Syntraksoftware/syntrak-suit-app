// Connect: scan for suits, connect, and see how far the link got. Everything here comes from the
// backend's state message (and whether sensor snapshots are arriving).
import { useState, useEffect, useRef } from 'react';
import { useSuit, send } from '../useSuit.js';
import { Fig, Tag, Row, Big, onlineSet, LOW_BATTERY, BatteryVolts } from '../ui.jsx';
import { go } from '../shell/useRoute.js';
import { ROOT } from './SdCard.jsx';
import { folderInfo, sortFolders } from '../sdfiles.js';
import { onWatch } from '../hubos.js';
import { NAMES, stateOf, restartText } from '../sensors.js';

const SAY = { live: 'sending', stale: 'slow', off: 'off' };

/** Just connected, the question is "are all the straps on?": every sensor, two columns, by id. */
function SensorList({ sensors }) {
  if (!sensors) return <p className="hint">Waiting for the suit's sensor data…</p>;
  return (
    <div className="sgrid">
      {[...Array(13)].map((_, i) => {
        const sid = i + 1, s = sensors.sensors?.[String(sid)], st = stateOf(s), again = restartText(s);
        return (
          <div key={sid} className={`srow${st === 'off' ? ' off' : ''}`} data-sid={sid}>
            <span><span className={`sd${st === 'live' ? '' : st === 'stale' ? ' warn' : ' off'}`} />{`S${sid} ${NAMES[sid]}`}</span><em className={again ? 'warn' : undefined}>{again ? `${SAY[st]} · restarted ${again}` : SAY[st]}</em>
          </div>
        );
      })}
    </div>
  );
}

const CHANNELS = [
  ['2011 · notify', 'angles, info, files'],
  ['2012 · notify', 'sensor quaternions'],
  ['2013 · write', 'commands'],
  ['2014 · notify', 'not used yet', 'warn'],
];

function Step({ done, title, text }) {
  return (
    <div className={`stp ${done ? 'done' : 'todo'}`}>
      <i>{done ? '✓' : ''}</i>
      <div><b>{title}</b><p>{text}</p></div>
    </div>
  );
}

export default function Connect() {
  const s = useSuit((x) => x), { up, state, sensors, files } = s;
  const [picked, setPicked] = useState(null);
  const scanning = !!state?.scanning, connected = !!state?.connected, devices = state?.devices ?? [];
  // only the suit you picked: never fall back to the first one found (that connected on its own)
  const dev = state?.device, target = devices.some((d) => d.address === picked) ? picked : null;
  const steps = [
    [devices.length > 0 || connected, 'Found the suit', devices.length ? `${devices.length} Syntrak device${devices.length > 1 ? 's' : ''} in range.` : 'Scan to look for suits.'],
    [connected, 'Connected', 'Bluetooth link up.'],
    [connected && !!dev, "Read the suit's channels", 'Hardware, firmware and battery received.'],
    [connected && !!sensors, 'Listening', 'Angles and file replies (2011), sensor quaternions (2012).'],
    [connected, 'Ready for commands', 'Record, sync time and files go out on 2013, written with response.'],
  ];
  // the SD panel needs the root listed as soon as the suit is connected (once; the reply fills files[ROOT])
  const asked = useRef(false);
  const listed = !!files?.[ROOT];
  useEffect(() => {
    if (connected && !listed && !asked.current) { asked.current = true; send({ cmd: 'list_dir', path: ROOT }); }
    if (!connected) asked.current = false;
  }, [connected, listed]);
  const details = (
    <>
      <div className="steps">{steps.map(([done, title, text]) => <Step key={title} done={done} title={title} text={text} />)}</div>
      <div className="need">
        <b>Slower link on Mac:</b> the fast connection-interval request (7.5 to 15 ms) only works on Windows, so the Mac uses the system default.
      </div>
      <div className="chan">{CHANNELS.map(([k, v, tone]) => <Row key={k} k={k} tone={tone}>{v}</Row>)}</div>
    </>
  );
  const done = steps.filter((s) => s[0]).length;
  const folders = sortFolders((files?.[ROOT] ?? []).filter((i) => i.type === 'dir'));
  const body = connected ? (
    <div className="conn-ws pad on">
      <div className="conn-main">
        <Fig no="CONNECTED" ti="GEN1">
          <div className="suitrow">
            <div className="sx"><b>{dev?.name ?? 'Syntrak suit'}</b><span>{state?.address}</span></div>
            <Tag tone="ok">Connected</Tag>
          </div>
          <div className="tiles3">
            <Big label="BATTERY" value={dev ? dev.battery : null} unit="%" tone={dev?.battery != null && dev.battery < LOW_BATTERY ? 'bad' : undefined} />
            <Big label="SENSORS" value={sensors ? onlineSet(sensors).size : null} unit="/13" />
            <Big label="LINK" value={sensors?.link ? sensors.link.angle_hz.toFixed(1) : null} unit="/s" />
          </div>
          <div className="acts">
            <button type="button" className="primary" onClick={() => go('live')}>{onWatch(s) ? 'Go to Live ›' : 'Calibrate and record on Live ›'}</button>
            {onWatch(s) && <button type="button" onClick={() => go('calibrate')}>Calibrate</button>}
            <button type="button" className="right" onClick={() => send({ cmd: 'disconnect' })}>Disconnect</button>
          </div>
          <details className="disc">
            <summary>Connection details · {done} of {steps.length} steps · {CHANNELS.length} channels</summary>
            {details}
          </details>
        </Fig>
        <Fig no="THIS SUIT" ti={dev ? 'GEN1' : ''}>
          <Row k="Hardware">{dev?.hw}</Row>
          <Row k="Firmware">{dev?.fw}</Row>
          <BatteryVolts dev={dev} />
          <Row k="Recording" tone="k">{state.recording ? 'on' : 'off'}</Row>
        </Fig>
        <Fig no="SENSORS" ti={sensors ? `${onlineSet(sensors).size} OF 13 SENDING` : ''} className="grow"
          foot={<button type="button" className="link" onClick={() => go('sensors')}>Open Sensors ›</button>}>
          <SensorList sensors={sensors} />
        </Fig>
      </div>
      <Fig no="ON THE SD CARD" ti="NEWEST FIRST" className="conn-sd"
        foot={<><button type="button" className="link" onClick={() => go('sd')}>Open SD card ›</button>
          {listed && <span className="hint right">{folders.length} folder{folders.length === 1 ? '' : 's'}</span>}</>}>
        {!listed ? <p className="hint">Reading the SD card…</p>
          : folders.map((f) => {
            const { label, future } = folderInfo(f.name), n = files[`${ROOT}/${f.name}`]?.length;
            return (
              <div key={f.name} className="trow" onClick={() => go('sd')}>
                <span className="tname">{label}</span>
                {future && <span className="tag warn">clock wasn't synced</span>}
                <span className="k">{n == null ? '' : `${n} recording${n === 1 ? '' : 's'}`}</span>
              </div>
            );
          })}
      </Fig>
    </div>
  ) : (
    <div className="conn-ws pad">
      <Fig no="NEARBY SUITS" ti={`${devices.length} FOUND`}
        foot={<><span className="hint">{target ? 'Double-click a suit to connect' : devices.length ? 'Pick a suit first' : 'Double-click a suit to connect'}</span>
          <button type="button" className="primary" style={{ marginLeft: 'auto' }} disabled={!target}
            onClick={() => send({ cmd: 'connect', address: target })}>Connect</button></>}>
        {devices.map((d) => (
          <div key={d.address} className={`suit${d.address === target ? ' picked' : ''}`}
            onClick={() => setPicked(d.address)} onDoubleClick={() => send({ cmd: 'connect', address: d.address })}>
            <div className="sx"><b>{d.name}</b><span>{d.address}</span></div>
          </div>
        ))}
        <p className="hint2">Scans for 5 s for Bluetooth names starting with “Syntrak”.</p>
      </Fig>
      <Fig no="CONNECTION" ti={`${done} OF ${steps.length}`}>
        <div className="steps">{steps.map(([d, title, text]) => <Step key={title} done={d} title={title} text={text} />)}</div>
        <div className="need">
          <b>Slower link on Mac:</b> the fast connection-interval request (7.5 to 15 ms) only works on Windows, so the Mac uses the system default.
        </div>
      </Fig>
      <div className="conn-side">
        <Fig no="THIS SUIT" ti="">
          <Row k="Hardware" /><Row k="Firmware" /><Row k="Battery" /><Row k="Recording" tone="k" />
        </Fig>
        <Fig no="CHANNELS" ti="4">
          {CHANNELS.map(([k, v, tone]) => <Row key={k} k={k} tone={tone}>{v}</Row>)}
        </Fig>
      </div>
    </div>
  );
  return (
    <div className="page">
      <div className="sub">
        {!up ? <Tag tone="warn">Backend not running</Tag> : <Tag tone={connected ? 'ok' : 'warn'}>{connected ? 'Connected' : 'Not connected'}</Tag>}
        <Tag>macOS · CoreBluetooth</Tag>
        <span className="grow" />
        {!connected && <button type="button" disabled>Disconnect</button>}
        <button type="button" className="primary" disabled={!up || scanning} onClick={() => send({ cmd: 'scan' })}>
          {scanning ? 'Scanning…' : 'Scan again'}
        </button>
      </div>
      {body}
    </div>
  );
}
