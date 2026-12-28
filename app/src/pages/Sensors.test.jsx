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
  sensors: Object.fromEntries([...Array(13)].map((_, i) => [String(i + 1), { online: i + 1 === 10, rate: 19.6, still: false, status: 0x01, q: [1, 0, 0, 0] }])),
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
    expect(big).toEqual([['Y', '18.1°'], ['X', '-67.1°'], ['Z', '-91.5°']]);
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
    expect(screen.getByText('This watch firmware does not report it.')).toBeTruthy();
    await act(async () => __setStore({ ...on, podRate: [[1, pods({})], [2, pods({ 2: { hz: 41 }, 3: { hz: 0 }, 4: { hz: 20, raw: 104 } })]] }));
    const rows = [...container.querySelectorAll('.wl')];
    expect(rows.slice(0, 4).map((r) => [r.classList[1], r.lastChild.textContent])).toEqual([['ok', '60 Hz'], ['warn', '41 Hz'], ['off', 'off'], ['ok', '20 Hz +104']]);
    expect(rows.length).toBe(13);
    expect(screen.getByText('2 WEAK OR OFF')).toBeTruthy();
  });

  it('not connected: figures and rows read ·', async () => {
    const { container } = render(<Sensors params={new URLSearchParams('s=10')} />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: false } }));
    expect([...container.querySelectorAll('.sens-side .big')].map((b) => b.textContent)).toEqual(['·', '·', '·']);
    const row = (k) => [...container.querySelectorAll('.kv')].find((r) => r.firstChild.textContent === k).lastChild.textContent;
    expect(row('State')).toBe('·');
  });
});
