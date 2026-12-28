import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import Solver from './Solver.jsx';
import { __setStore, send } from '../useSuit.js';
import { initial, reduce } from '../store.js';

vi.mock('../useSuit.js', async (orig) => ({ ...(await orig()), send: vi.fn(() => true) }));

const connected = { ...initial(), up: true, state: { connected: true, device: { fw: 'hub-os 0.3.0' }, recording: false, devices: [] } };
const cal = { capturing: null, by: null, phase: null, remaining_s: null, note: null, tpose: false, armsdown: false, squat: false, reference: null, tilt: {}, arms: {}, legs: {}, uncaptured: {} };
const live = (over = {}) => reduce(connected, { type: 'live_pose', joints: { Hips: [0, 0, 0] }, missing: [], bad: {}, cal, ...over });

describe('Our solver', () => {
  it('each foot draws ankle, heel, toe (raw2bvh a5c656b)', async () => {
    const { BONES } = await vi.importActual('../stage/liveFigure.js');
    for (const s of ['Left', 'Right']) {
      expect(BONES).toContainEqual([`Ankle_${s}`, `Heel_${s}`]);
      expect(BONES).toContainEqual([`Heel_${s}`, `Toe_${s}`]);
    }
  });

  it('all 13 sensors have a place for their axes, on joints that are drawn', async () => {
    const { BONES, POD_AT } = await vi.importActual('../stage/liveFigure.js');
    expect(Object.keys(POD_AT).length).toBe(13);
    for (const n of Object.values(POD_AT).flat()) expect(BONES.flat()).toContain(n);
  });

  it('no hub: an empty state with a way forward, no capture buttons', async () => {
    render(<Solver />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: false } }));
    expect(screen.getByText('No suit connected')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Capture T-pose' })).toBeNull();
  });

  it('front and side views on an orthographic figure', async () => {
    const { container } = render(<Solver />);
    await act(async () => __setStore(live()));
    const el = container.querySelector('.stage3d');
    expect(el.__fig.view).toBe('front');
    fireEvent.click(screen.getByRole('button', { name: 'Side' }));
    expect(el.__fig.view).toBe('side');
  });

  it('captures send the command; the instructions say what to do', async () => {
    send.mockClear();
    render(<Solver />);
    await act(async () => __setStore(live({ joints: {} })));
    expect(screen.getByText('Not calibrated')).toBeTruthy();
    expect(screen.getByText('Calibrate first: double-press the watch key, or use Capture T-pose')).toBeTruthy();
    expect(screen.getByText(/get into a T-pose, arms straight out, and hold still when told/)).toBeTruthy();
    expect(screen.getByText(/let your arms hang at your sides, and hold still when told/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Capture T-pose' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'live_capture', pose: 'tpose' });
    fireEvent.click(screen.getByRole('button', { name: 'Capture arms down' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'live_capture', pose: 'armsdown' });
    await act(async () => __setStore(live({ cal: { ...cal, capturing: 'tpose', by: 'app', phase: 'ready', remaining_s: 2.4 } })));
    expect(screen.getByRole('button', { name: 'Get into position… 3' }).disabled).toBe(true);
    await act(async () => __setStore(live({ cal: { ...cal, capturing: 'tpose', by: 'app', phase: 'hold', remaining_s: 1.2 } })));
    expect(screen.getByRole('button', { name: 'Hold still… 2' })).toBeTruthy();
    await act(async () => __setStore(live({ cal: { ...cal, by: 'watch', capturing: 'armsdown', phase: 'hold', remaining_s: 0.4,
      note: 'Watch step 1 (tpose) moved: not used' } })));
    expect(screen.getByRole('button', { name: 'Hold still… 1' })).toBeTruthy();
    expect(screen.getByText('Capturing from the watch’s calibration.')).toBeTruthy();
    expect(screen.getByText('Watch step 1 (tpose) moved: not used')).toBeTruthy();
  });

  it('squats: the third capture, a countdown while recording, leg quality beside the arms', async () => {
    send.mockClear();
    const { container } = render(<Solver />);
    await act(async () => __setStore(live()));
    expect(screen.getByText(/do 2–3 slow squats, feet flat, then stand/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Capture squats' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'live_capture', pose: 'squat' });
    await act(async () => __setStore(live({ cal: { ...cal, tpose: true, reference: 'tpose', capturing: 'squat', phase: 'hold', remaining_s: 5.2 } })));
    expect(screen.getByRole('button', { name: 'Squat… 6' }).disabled).toBe(true);
    expect(screen.queryByText(/Calibrate first/)).toBeNull();
    await act(async () => __setStore(live({ cal: { ...cal, tpose: true, squat: true, reference: 'tpose',
      arms: { 10: { g12_deg: 88.6, rejected: false, delta_deg: 4.2 } },
      legs: { 4: { phi_deg: -9.3, spread_deg: 6.5, frames: 215, rejected: false },
        3: { phi_deg: 27.3, spread_deg: 60.1, frames: 247, rejected: true },
        6: { phi_deg: 0, spread_deg: null, frames: 0, rejected: true } } } })));
    expect(screen.getByRole('button', { name: '✓ Capture squats again' })).toBeTruthy();
    expect(container.querySelector('[data-leg="4"] b').textContent).toBe('turn -9° ± 7°');
    expect(container.querySelector('[data-leg="3"] b').textContent).toBe('turn +27° ± 60° · rejected');
    expect(container.querySelector('[data-leg="6"] b').textContent).toBe('no squat seen · rejected');
    expect(container.querySelector('[data-arm="10"]')).toBeTruthy();
  });

  it('mount quality and missing pods', async () => {
    const { container } = render(<Solver />);
    await act(async () => __setStore(live({
      missing: [4, 13], bad: { 4: 'offline (all zero)' },
      cal: { ...cal, tpose: true, armsdown: true, reference: 'tpose', tilt: { 1: 2.1, 6: 11.6 },
        arms: { 10: { g12_deg: 88.6, rejected: false, delta_deg: 4.2 }, 11: { g12_deg: 31.0, rejected: true, delta_deg: null } } },
    })));
    expect(screen.getByText('Reference: your T-pose')).toBeTruthy();
    expect(container.querySelector('[data-arm="10"] b').textContent).toBe('g1–g2 89° · moved 4°');
    expect(container.querySelector('[data-arm="11"] b').textContent).toBe('g1–g2 31° · rejected');
    expect(screen.getByText('S6 L calf · 12°')).toBeTruthy();
    expect(container.querySelector('[data-missing]').textContent).toMatch(/S4 L thigh \(offline \(all zero\)\), S13 R forearm/);
    expect(screen.getByText('2 pods missing')).toBeTruthy();
  });
});
