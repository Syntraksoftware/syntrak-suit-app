import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import Live from './Live.jsx';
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
  });

  it("today's suit: legs off, posture says why, lean still shown", async () => {
    const { container } = render(<Live />);
    await act(async () => __setStore(connected));
    expect(screen.getByText('6 sensors offline')).toBeTruthy();
    expect(screen.getByText('Calibrate on the watch')).toBeTruthy();
    expect(screen.getByText('20.0 Hz')).toBeTruthy();
    expect(screen.getByText('Knees and hip height need S4–S7 (legs)')).toBeTruthy();
    const fig = (label) => container.querySelector(`[data-fig="${label}"] .big`).textContent;
    expect(fig('kneeL')).toMatch(/^·/);
    expect(fig('lean')).toMatch(/^0/);
    expect(screen.getByText('SW_V1.0_202608')).toBeTruthy();
  });

  it('record and sync time send their commands; view switch reaches the stage', async () => {
    const { container } = render(<Live />);
    await act(async () => __setStore(connected));
    fireEvent.click(screen.getByRole('button', { name: /Start recording/ }));
    expect(send).toHaveBeenCalledWith({ cmd: 'record', on: true });
    fireEvent.click(screen.getByRole('button', { name: 'Sync time' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'sync_time' });
    fireEvent.click(screen.getByRole('button', { name: 'Side' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skeleton' }));
    const stage = container.querySelector('.stage3d').__stage;
    expect(stage.view).toBe('side');
    expect(stage.show).toBe('bones');
  });
});
