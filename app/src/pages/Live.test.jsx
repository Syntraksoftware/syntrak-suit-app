import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import Live, { preRecord } from './Live.jsx';
import { __setStore, send } from '../useSuit.js';
import { initial } from '../store.js';

vi.mock('../useSuit.js', async (orig) => ({ ...(await orig()), send: vi.fn(() => true) }));

const sensorsMsg = (online) => ({
  type: 'sensors',
  link: { angle_hz: 20.0, imu_hz: 139, frame: 2516, frames_per_packet: 0.71 },
  sensors: Object.fromEntries([...Array(13)].map((_, i) => [String(i + 1), { online: online.includes(i + 1), rate: 20, still: true, status: 0x11, q: [1, 0, 0, 0] }])),
});
const connected = {
  ...initial(), up: true,
  state: { connected: true, device: { hw: 'HW_V0.1', fw: 'SW_V1.0_202608', name: 'Syntrak Ski Motion Cap Suit Gen1', battery: 100 }, recording: false, devices: [] },
  sensors: sensorsMsg([1, 8, 9, 10, 11, 12, 13]),
  pose: { cur: { bones: {}, angles: {} }, prev: { bones: {}, angles: {} }, tCur: 0, tPrev: 0 },
};

describe('Live', () => {
  it('not connected: says so and recording is off', async () => {
    render(<Live />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: false } }));
    expect(screen.getByText('Not connected')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Start recording/ }).disabled).toBe(true);
    // one composed empty state with a way forward, not panels of dots
    expect(screen.getByText('No suit connected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open Connect' })).toBeTruthy();
    expect(screen.queryByText('CAPTURE')).toBeNull();
  });

  it("today's suit: legs off, posture says why, lean still shown, capture health from the link", async () => {
    const { container } = render(<Live />);
    await act(async () => __setStore(connected));
    expect(screen.getByText('6 sensors offline')).toBeTruthy();
    expect(screen.getByText('Calibrate on the watch')).toBeTruthy();
    expect(screen.getByText('20.0 Hz')).toBeTruthy();
    const fig = (label) => container.querySelector(`[data-fig="${label}"] b`).textContent;
    expect(fig('knee')).toBe('· needs legs');
    expect(fig('hip')).toBe('· needs legs');
    expect(fig('lean')).toMatch(/^0°/);
    expect(screen.getByText('SW_V1.0_202608')).toBeTruthy();
    expect(screen.getByText('139')).toBeTruthy();
    expect(screen.getByText('0.71').className).toBe('warn');
    expect(screen.getByText('Below 1: packets repeat suit frames')).toBeTruthy();
  });

  it('recording: button flips to Stop and the stage shows a running clock', async () => {
    render(<Live />);
    await act(async () => __setStore({ ...connected, state: { ...connected.state, recording: true }, recSince: Date.now() }));
    expect(screen.getByRole('button', { name: /Stop recording/ })).toBeTruthy();
    expect(screen.getByText(/● REC 0:0\d/)).toBeTruthy();
  });

  it('recording with no start seen (reload, reconnect): plain REC, no invented time', async () => {
    const { container } = render(<Live />);
    await act(async () => __setStore({ ...connected, state: { ...connected.state, recording: true }, recSince: null }));
    expect(container.querySelector('.foot .rec').textContent).toBe('● REC');
  });

  it('holding R sends one record command, not one per key repeat', async () => {
    send.mockClear();
    render(<Live />);
    await act(async () => __setStore({ ...connected, sensors: sensorsMsg([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) }));
    fireEvent.keyDown(window, { key: 'r' });
    fireEvent.keyDown(window, { key: 'r', repeat: true });
    fireEvent.keyDown(window, { key: 'r', repeat: true });
    expect(send.mock.calls.filter(([m]) => m.cmd === 'record')).toHaveLength(1);
  });

  it('starting with sensors off asks first; Record anyway records, Cancel and Escape do not', async () => {
    send.mockClear();
    render(<Live />);
    await act(async () => __setStore(connected));
    fireEvent.click(screen.getByRole('button', { name: /Start recording/ }));
    expect(screen.getByText('6 sensors are off.')).toBeTruthy();
    expect(send).not.toHaveBeenCalledWith({ cmd: 'record', on: true });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.keyDown(window, { key: 'r' });
    expect(screen.getByText('6 sensors are off.')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('6 sensors are off.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Start recording/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Record anyway' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'record', on: true });
  });

  it('all 13 on and charged: R records straight away, but not while typing or when the tab is hidden', async () => {
    send.mockClear();
    const all = { ...connected, sensors: sensorsMsg([...Array(13)].map((_, i) => i + 1)) };
    const { rerender } = render(<Live />);
    await act(async () => __setStore(all));
    const box = document.createElement('input');
    document.body.appendChild(box);
    fireEvent.keyDown(box, { key: 'r' });
    expect(send).not.toHaveBeenCalled();
    rerender(<Live active={false} />);
    fireEvent.keyDown(window, { key: 'r' });
    expect(send).not.toHaveBeenCalled();
    rerender(<Live active />);
    fireEvent.keyDown(window, { key: 'r' });
    expect(send).toHaveBeenCalledWith({ cmd: 'record', on: true });
    box.remove();
  });

  it('pre-record check wording', () => {
    expect(preRecord(0, 80)).toBeNull();
    expect(preRecord(1, 80)).toBe('1 sensor is off.');
    expect(preRecord(4, 12)).toBe('4 sensors are off and the battery is at 12%.');
    expect(preRecord(0, 19)).toBe('The battery is at 19%.');
  });

  it('sync time sends its command; view switch reaches the stage', async () => {
    const { container } = render(<Live />);
    await act(async () => __setStore(connected));
    fireEvent.click(screen.getByRole('button', { name: 'Sync time' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'sync_time' });
    fireEvent.click(screen.getByRole('button', { name: 'Side' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skeleton' }));
    const stage = container.querySelector('.stage3d').__stage;
    expect(stage.view).toBe('side');
    expect(stage.show).toBe('bones');
  });

  it('the stage says whose algorithm drives it; hub-os before a T-pose shows Calibrate first', async () => {
    const { container } = render(<Live />);
    const leo = { bones: {}, angles: {}, source: 'leo' };
    await act(async () => __setStore({ ...connected, pose: { cur: leo, prev: leo, tCur: 0, tPrev: 0 } }));
    expect(container.querySelector('[data-source]').textContent).toBe('Leo’s engine');
    expect(screen.queryByText(/Calibrate first/)).toBeNull();
    const ours = { bones: {}, angles: {}, source: 'ours', calibrated: false };
    await act(async () => __setStore({ ...connected, pose: { cur: ours, prev: ours, tCur: 0, tPrev: 0 } }));
    expect(container.querySelector('[data-source]').textContent).toBe('Our solver');
    expect(screen.getByText(/Calibrate first/)).toBeTruthy();
    expect(container.querySelector('[data-fig="lean"] b').textContent).not.toMatch(/°/);   // no stance from an uncalibrated pose
    await act(async () => __setStore({ ...connected, pose: { cur: { ...ours, calibrated: true }, prev: ours, tCur: 0, tPrev: 0 } }));
    expect(screen.queryByText(/Calibrate first/)).toBeNull();
  });
});
