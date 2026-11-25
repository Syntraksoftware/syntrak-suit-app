import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import Calibrate from './Calibrate.jsx';
import { frameSize } from '../stage/poses.js';
import { __setStore, send } from '../useSuit.js';
import { initial } from '../store.js';

vi.mock('../useSuit.js', async (orig) => ({ ...(await orig()), send: vi.fn(() => true) }));
vi.mock('../stage/poses.js', async (orig) => ({ ...(await orig()), skierCopy: async () => null }));

const sensors = (on) => ({ type: 'sensors', link: {}, sensors: Object.fromEntries([...Array(13)].map((_, i) => [String(i + 1), { online: on.includes(i + 1), rate: 20 }])) });

describe('Calibrate', () => {
  it('is instructions only: the watch does the calibrating', async () => {
    const { container } = render(<Calibrate />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: true }, sensors: sensors([1, 8, 9, 10, 11, 12, 13]) }));
    const steps = [...container.querySelectorAll('.stp b')].map((e) => e.textContent);
    expect(steps).toEqual(['Put on all 13 sensors', 'Start calibration on the watch', 'T-pose', 'Arms forward', 'Check with a squat']);
    expect(screen.getByText('7 of 13 sending')).toBeTruthy();
    expect(container.textContent).not.toMatch(/not calibrated|calibrated ✓|Calibrated$/i);
    expect(screen.queryByRole('button', { name: /start calibration/i })).toBeNull();
  });

  it('step 1 is done only when all 13 are sending', async () => {
    const { container } = render(<Calibrate />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: true }, sensors: sensors([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) }));
    expect(container.querySelector('.stp').className).toMatch(/done/);
    expect(container.querySelectorAll('.stp')[1].className).toMatch(/now/);
  });

  const all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
  const step1 = async (on) => {
    const { container } = render(<Calibrate />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: true }, sensors: sensors(on) }));
    return container.querySelector('.stp p').textContent;
  };

  it('step 1 names the sensors that are off', async () => {
    expect(await step1(all.filter((n) => n !== 6))).toBe('S6 L shin is off. Switch it on.');
  });
  it('step 1 warns about nothing before the first sensors message', async () => {
    const { container } = render(<Calibrate />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: true }, sensors: null }));
    expect(container.querySelector('.stp p').textContent).not.toMatch(/off/);
  });
  it('step 1 names two off together', async () => {
    expect(await step1(all.filter((n) => n !== 4 && n !== 6))).toBe('S4 L thigh and S6 L shin are off.');
  });
  it('step 1 counts four or more off', async () => {
    expect(await step1(all.filter((n) => n > 7))).toBe('7 sensors are off: S1, S2, S3, S4, S5, S6, S7.');
    expect(await step1(all.filter((n) => n < 4 || n > 7))).toBe('4 sensors are off: S4, S5, S6, S7.');
  });
  it('has no sensors column', async () => {
    const { container } = render(<Calibrate />);
    expect(container.textContent).not.toMatch(/SENDING$|S1 Waist/);
    expect(container.querySelectorAll('.srow').length).toBe(0);
  });
  it('frames a tall card by its width and a wide one by its height', () => {
    const tall = frameSize(400, 600, [1.85, 1.95]), wide = frameSize(900, 300, [1.85, 1.95]);
    expect(tall.W).toBeCloseTo(1.85); expect(tall.H).toBeCloseTo(2.775);
    expect(wide.H).toBeCloseTo(1.95); expect(wide.W).toBeCloseTo(5.85);
  });
  it('keeps the looser default view for other pages', () => {
    const d = frameSize(900, 300);
    expect(d.H).toBeCloseTo(2.05); expect(frameSize(400, 600).H).toBeCloseTo(2.925);
  });
});

// hub-os: the hub runs the steps and reports them in CAL_STATUS (backend 'cal' messages)
const hubos = { connected: true, recording: false, device: { fw: 'hub-os 0.3.0' } };
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
const none = [{ result: null, pod: null }, { result: null, pod: null }, { result: null, pod: null }];
const calMsg = (o) => ({ type: 'cal', step: 1, ms_left: 6200, online: ALL, moving: [], squats: 0, results: none, ...o });

describe('Calibrate on hub-os', () => {
  const show = async (o) => {
    const r = render(<Calibrate />);
    await act(async () => __setStore({ ...initial(), up: true, state: hubos, sensors: sensors(ALL), ...o }));
    return r;
  };
  const stepText = (c) => [...c.querySelectorAll('.stp p')].map((e) => e.textContent);

  it('replaces the watch flow and starts from the app', async () => {
    send.mockClear();
    const { container } = await show();
    expect(container.textContent).not.toMatch(/on the watch/i);
    expect(screen.getByText('Ready')).toBeTruthy();
    expect([...container.querySelectorAll('.stp b')].map((e) => e.textContent)).toEqual(['Arms out', 'Arms down', 'Squat 3 times']);
    screen.getByRole('button', { name: 'Start' }).click();
    expect(send).toHaveBeenCalledWith({ cmd: 'cal_start' });
  });

  it('follows a calibration started on the hub: step, countdown, moving and unheard pods, Cancel', async () => {
    send.mockClear();
    const { container } = await show({ cal: calMsg({ online: ALL.filter((n) => n !== 13), moving: [11] }) });
    expect(screen.getByText('Calibrating')).toBeTruthy();
    expect(screen.getByText('STEP 1 OF 3')).toBeTruthy();
    expect(stepText(container)[0]).toBe('7 s left · R upper arm moving');
    expect(screen.getByText('R forearm').className).toMatch(/bad/);
    expect(screen.getByText('R upper arm').className).toMatch(/warn/);
    expect(screen.getByText('Not heard: R forearm · Moving: R upper arm')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Redo/ })).toBeNull();
    screen.getByRole('button', { name: 'Cancel' }).click();
    expect(send).toHaveBeenCalledWith({ cmd: 'cal_cancel' });
  });

  it('counts squats on step 3', async () => {
    const { container } = await show({ cal: calMsg({ step: 3, ms_left: 12000, squats: 2 }) });
    expect(stepText(container)[2]).toBe('2 of 3 squats · 12 s left');
  });

  it('shows each step\'s result with the named pod, and redoes one step', async () => {
    send.mockClear();
    const results = [{ result: 'good', pod: null }, { result: 'moved', pod: 11 }, { result: 'no_squat', pod: null }];
    const { container } = await show({ cal: calMsg({ step: 0, ms_left: 0, results }) });
    expect(screen.getByText('Calibrated')).toBeTruthy();
    expect(stepText(container)).toEqual(['Good', 'R upper arm moved', 'No squat seen']);
    screen.getByRole('button', { name: 'Redo step 2' }).click();
    expect(send).toHaveBeenCalledWith({ cmd: 'cal_redo', step: 2 });
  });

  it('can\'t start while recording', async () => {
    await show({ state: { ...hubos, recording: true } });
    expect(screen.getByText('Recording')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start' }).disabled).toBe(true);
  });
});
