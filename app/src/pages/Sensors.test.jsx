import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import Sensors from './Sensors.jsx';
import { __setStore } from '../useSuit.js';
import { initial } from '../store.js';

vi.mock('../useSuit.js', async (orig) => ({ ...(await orig()), send: vi.fn(() => true) }));
vi.mock('../stage/suitFigure.js', () => ({ createSuitFigure: async () => ({ setStates() {}, dispose() {} }) }));

const sensorsMsg = {
  type: 'sensors',
  link: { angle_hz: 20.0, imu_hz: 139, frame: 2516, frames_per_packet: 0.71 },
  sensors: Object.fromEntries([...Array(13)].map((_, i) => [String(i + 1), { online: i + 1 === 10, rate: 19.6, still: false, status: 0x01, q: [Math.cos(Math.PI / 12), 0, 0, Math.sin(Math.PI / 12)] }])),
};
const on = {
  ...initial(), up: true, state: { connected: true }, sensors: sensorsMsg,
  pose: { cur: { bones: {}, angles: { 10: [18.14, -67.1, -91.5] } }, prev: { bones: {}, angles: {} }, tCur: 0, tPrev: 0 },
};

describe('Sensors', () => {
  it('the picked sensor shows Y / X / Z big, State, Status byte and a link to Graphs; no LINK panel', async () => {
    const { container } = render(<Sensors params={new URLSearchParams('s=10')} />);
    await act(async () => __setStore(on));
    expect(screen.queryByText('LINK')).toBeNull();
    expect(screen.queryByText('FRAMES / PACKET')).toBeNull();
    const big = [...container.querySelectorAll('.sens-side .bigfig')].map((b) => [b.dataset.ax, b.querySelector('.big').textContent]);
    expect(big).toEqual([['Y', '30.0°'], ['X', '0.0°'], ['Z', '0.0°']]);      // its own turn about the vertical, not the watch's joint angles
    const row = (k) => [...container.querySelectorAll('.kv')].find((r) => r.firstChild.textContent === k).lastChild.textContent;
    expect(row('State')).toBe('moving · 20/s');
    expect(row('Status byte')).toBe('0x01');
    expect(screen.getByText('Open in Graphs ›')).toBeTruthy();
  });

  it('a sensor that restarted says so, with the count and the time of the last one', async () => {
    const { container } = render(<Sensors params={new URLSearchParams('s=10')} />);
    const row = () => [...container.querySelectorAll('.kv')].find((r) => r.firstChild.textContent === 'Restarted').lastChild.textContent;
    await act(async () => __setStore(on));
    expect(row()).toBe('no');
    const again = { ...sensorsMsg.sensors[10], restarts: 3, restarted_at: new Date(2026, 11, 28, 14, 49, 2) / 1000 };
    await act(async () => __setStore({ ...on, sensors: { ...sensorsMsg, sensors: { ...sensorsMsg.sensors, 10: again } } }));
    expect(row()).toBe('3 times, last 14:49:02');
  });

  it('sensor to watch: a line and a rate per sensor, weak and off ones marked; without the packet it says so', async () => {
    const pods = (o) => Object.fromEntries([...Array(13)].map((_, i) => [i + 1, { hz: 59.9, raw: 0, ...o[i + 1] }]));
    const { container } = render(<Sensors params={new URLSearchParams('s=10')} />);
    await act(async () => __setStore(on));
    await act(async () => __setStore({ ...on, bleRate: [[1, pods({})]] }));
    expect(container.querySelector('.wlink').textContent).toContain('This watch firmware does not report 1.');
    expect(container.querySelector('.wlh').children[1].textContent).toBe('1 · Sensor → watch·');      // not known, so no "all good"
    await act(async () => __setStore({ ...on, podRate: [[1, pods({})], [2, pods({ 2: { hz: 41 }, 3: { hz: 0 }, 4: { hz: 20, raw: 104 } })]] }));
    const rows = [...container.querySelectorAll('.wl')], leg1 = (r) => r.querySelector('.lk');
    expect(rows.slice(0, 4).map((r) => [leg1(r).classList[1], leg1(r).textContent])).toEqual([['ok', '60 Hz'], ['warn', '41 Hz'], ['off', 'off'], ['ok', '20 Hz +104']]);
    expect(rows.length).toBe(13);
    expect(screen.getByText('2 weak or off')).toBeTruthy();
  });

  it('one table, a column per leg: the cable to the watch, then Bluetooth to here; each label names the leg that is broken', async () => {
    const pods = (o) => Object.fromEntries([...Array(13)].map((_, i) => [i + 1, { hz: 20, ...o[i + 1] }]));
    const { container } = render(<Sensors params={new URLSearchParams('s=10')} />);
    const head = (n) => container.querySelector('.wlh').children[n + 1].textContent, cell = (n, sid) => container.querySelectorAll('.wl')[sid - 1].querySelectorAll('.lk')[n];
    await act(async () => __setStore({ ...on, podRate: [[1, Object.fromEntries([...Array(13)].map((_, i) => [i + 1, { hz: i === 1 ? 0 : 60 }]))]], bleRate: [[1, pods({ 2: { hz: 0 }, 3: { hz: 0 }, 4: { hz: 9 } })]] }));
    expect(container.querySelectorAll('.wl').length).toBe(13);
    expect(head(0)).toBe('1 · Sensor → watch1 weak or off');
    expect(cell(0, 2).lastChild.textContent).toBe('off');
    expect([2, 3, 4, 5].map((i) => [cell(1, i).classList[1], cell(1, i).lastChild.textContent])).toEqual([['idle', 'no input'], ['off', 'off'], ['warn', '9 Hz'], ['ok', '20 Hz']]);
    expect(head(1)).toBe('2 · Watch → computer2 weak or off');          // the sensor the watch doesn't hear is not Bluetooth's fault
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: false } }));
    expect(container.querySelectorAll('.wl').length).toBe(0);
    expect(screen.getByText('The watch is not connected to this computer. Open Connect.')).toBeTruthy();
  });

  it('not connected: figures and rows read ·', async () => {
    const { container } = render(<Sensors params={new URLSearchParams('s=10')} />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: false } }));
    expect([...container.querySelectorAll('.sens-side .big')].map((b) => b.textContent)).toEqual(['·', '·', '·']);
    const row = (k) => [...container.querySelectorAll('.kv')].find((r) => r.firstChild.textContent === k).lastChild.textContent;
    expect(row('State')).toBe('·');
  });
});
