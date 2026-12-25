import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import App from '../App.jsx';
import { __setStore } from '../useSuit.js';
import { initial } from '../store.js';

vi.mock('../stage/poses.js', async (orig) => ({ ...(await orig()), skierCopy: async () => null }));

describe('Shell', () => {
  beforeEach(() => { location.hash = '#/live'; });

  it('shows the rail in Telos order with Live on', () => {
    const { container } = render(<App />);
    const heads = [...container.querySelectorAll('.rail .rh')].map((e) => e.textContent);
    expect(heads).toEqual(['SUIT', 'RECORDINGS', 'APP']);
    const items = [...container.querySelectorAll('.rail .ri span')].map((e) => e.textContent);
    expect(items).toEqual(['Connect', 'Live', 'Sensors', 'Graphs', 'Our solver', 'SD card', 'Log', 'Settings']);   // no Calibrate: that is on Live
    expect(container.querySelector('.rail .rsp').nextElementSibling.textContent).toMatch(/Settings/);
    expect(container.querySelector('.rail .ri.on').textContent).toMatch(/Live/);
    expect(container.querySelector('.top .crumb').textContent).toBe('Suit›Live');
  });

  it('clicking a rail item changes the route and crumb', async () => {
    const { container } = render(<App />);
    await act(async () => { fireEvent.click(screen.getByText('Graphs')); });
    expect(location.hash).toBe('#/graphs');
    await waitFor(() => expect(container.querySelector('.top .crumb').textContent).toBe('Suit›Graphs'));  // hashchange is async
  });
});

describe('Calibrate page', () => {
  it('is only there for the firmware that calibrates on the watch; otherwise it leads to Live', async () => {
    const { container } = render(<App />);
    const st = (fw) => ({ ...initial(), up: true, state: { connected: true, device: { fw } } });
    const has = () => [...container.querySelectorAll('.rail .ri span')].some((e) => e.textContent === 'Calibrate');
    await act(async () => __setStore(st('SW_V1.0_202608')));
    expect(has()).toBe(true);
    await act(async () => { __setStore(st('hub-os 0.3')); location.hash = '#/calibrate'; dispatchEvent(new HashChangeEvent('hashchange')); });
    expect(has()).toBe(false);
    await waitFor(() => expect(location.hash).toBe('#/live'));
  });
});

describe('switching tabs', () => {
  it('keeps a visited page alive: the Live stage is not rebuilt when you come back', async () => {
    location.hash = '#/live';
    const { container } = render(<App />);
    const stage = container.querySelector('.stage3d');
    expect(stage.__stage).toBeTruthy();
    await act(async () => { location.hash = '#/graphs'; dispatchEvent(new HashChangeEvent('hashchange')); });
    expect(container.querySelector('.stage3d')).toBe(stage);                 // still mounted, just hidden
    expect(stage.closest('.pagewrap').hidden).toBe(true);
    await act(async () => { location.hash = '#/live'; dispatchEvent(new HashChangeEvent('hashchange')); });
    expect(container.querySelector('.stage3d')).toBe(stage);
    expect(stage.closest('.pagewrap').hidden).toBe(false);
  });

  it('a page not visited yet is not built', () => {
    location.hash = '#/live';
    const { container } = render(<App />);
    expect(container.querySelectorAll('.pagewrap')).toHaveLength(1);
  });
});

describe('topbar chip', () => {
  const chip = (c) => c.querySelector('.top .chip').textContent;
  it('says the backend is not running, then the suit state', async () => {
    location.hash = '#/live';
    const { container } = render(<App />);
    await act(async () => __setStore({ ...initial(), up: false }));
    expect(chip(container)).toBe('● Backend · not running');
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: false } }));
    expect(chip(container)).toBe('● Suit · not connected');
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: true } }));
    expect(chip(container)).toBe('● Suit · connected');
    expect(container.querySelector('.top .chip .dot-on')).not.toBeNull();
    const hubos = { connected: true, recording: false, device: { fw: 'hub-os 0.3.0' } };   // hub-os: its stage, as on its screen
    await act(async () => __setStore({ ...initial(), up: true, state: hubos }));
    expect(chip(container)).toBe('● Suit · Ready');
    await act(async () => __setStore({ ...initial(), up: true, state: hubos, cal: { step: 1 } }));
    expect(chip(container)).toBe('● Suit · Calibrating');
  });
});

describe('rail status', () => {
  it('shows the live signal on the item and in its label; opening Log clears the error badge', async () => {
    location.hash = '#/live';
    const { container } = render(<App />);
    const sensors = { link: { angle_hz: 19.6 }, sensors: { 1: { online: true } } };
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: true }, sensors, errors: 2 }));
    const item = (name) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
    expect(item('Live').getAttribute('aria-label')).toBe('Live, 20 Hz');
    expect(item('Log').getAttribute('aria-label')).toBe('Log, 2 errors');
    expect(item('Live').querySelector('b.pulse')).not.toBeNull();
    await act(async () => { location.hash = '#/log'; dispatchEvent(new HashChangeEvent('hashchange')); });
    await waitFor(() => expect(item('Log').getAttribute('aria-label')).toBe('Log'));
  });
});
