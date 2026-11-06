// Connect: scan for suits, connect, and see how far the link got. Everything here comes from the
// backend's state message (and whether sensor snapshots are arriving).
import { useState } from 'react';
import { useSuit, send } from '../useSuit.js';
import { Fig, Tag, Row } from '../ui.jsx';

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
  const { up, state, sensors } = useSuit((s) => s);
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
  return (
    <div className="page">
      <div className="sub">
        {!up ? <Tag tone="warn">Backend not running</Tag> : <Tag tone={connected ? 'ok' : 'warn'}>{connected ? 'Connected' : 'Not connected'}</Tag>}
        <Tag>macOS · CoreBluetooth</Tag>
        <span className="grow" />
        <button type="button" disabled={!connected} onClick={() => send({ cmd: 'disconnect' })}>Disconnect</button>
        <button type="button" className="primary" disabled={!up || scanning} onClick={() => send({ cmd: 'scan' })}>
          {scanning ? 'Scanning…' : 'Scan again'}
        </button>
      </div>
      <div className="conn-ws pad">
        <Fig no="NEARBY SUITS" ti={`${devices.length} FOUND`}
          foot={<><span className="hint">{target || connected ? 'Double-click a suit to connect' : devices.length ? 'Pick a suit first' : 'Double-click a suit to connect'}</span>
            <button type="button" className="primary" style={{ marginLeft: 'auto' }} disabled={!target || connected}
              onClick={() => send({ cmd: 'connect', address: target })}>Connect</button></>}>
          {devices.map((d) => (
            <div key={d.address} className={`suit${d.address === state?.address ? ' on' : ''}${d.address === target ? ' picked' : ''}`}
              onClick={() => setPicked(d.address)} onDoubleClick={() => send({ cmd: 'connect', address: d.address })}>
              <div className="sx"><b>{d.name}</b><span>{d.address}</span></div>
              {d.address === state?.address && <Tag tone="ok">Connected</Tag>}
            </div>
          ))}
          <p className="hint2">Scans for 5 s for Bluetooth names starting with “Syntrak”.</p>
        </Fig>
        <Fig no="CONNECTION" ti={`${steps.filter((s) => s[0]).length} OF ${steps.length}`}>
          <div className="steps">{steps.map(([done, title, text]) => <Step key={title} done={done} title={title} text={text} />)}</div>
          <div className="need">
            <b>Slower link on Mac:</b> the fast connection-interval request (7.5 to 15 ms) only works on Windows, so the Mac uses the system default.
          </div>
        </Fig>
        <div className="conn-side">
          <Fig no="THIS SUIT" ti={dev ? 'GEN1' : ''}>
            <Row k="Hardware">{connected ? dev?.hw : null}</Row>
            <Row k="Firmware">{connected ? dev?.fw : null}</Row>
            <Row k="Battery">{connected && dev ? `${dev.battery}%` : null}</Row>
            <Row k="Recording" tone="k">{connected ? (state.recording ? 'on' : 'off') : null}</Row>
          </Fig>
          <Fig no="CHANNELS" ti="4">
            {CHANNELS.map(([k, v, tone]) => <Row key={k} k={k} tone={tone}>{v}</Row>)}
          </Fig>
        </div>
      </div>
    </div>
  );
}
