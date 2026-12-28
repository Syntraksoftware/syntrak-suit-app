import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import Connect from './Connect.jsx';
import { __setStore, send } from '../useSuit.js';
import { go } from '../shell/useRoute.js';
import { ROOT } from './SdCard.jsx';
import { initial } from '../store.js';

vi.mock('../shell/useRoute.js', async (orig) => ({ ...(await orig()), go: vi.fn() }));
vi.mock('../useSuit.js', async (orig) => ({ ...(await orig()), send: vi.fn(() => true) }));

const SUIT = { address: '57F7BFCA-3AE8-99FF-CEF1-331CEB71BDC5', name: 'Syntrak Ski Motion Cap Suit Gen1' };
const st = (over) => ({ ...initial(), up: true, state: { scanning: false, devices: [], connected: false, address: null, device: null, recording: false, ...over } });

describe('Connect', () => {
  it('double-clicking a found suit connects to it', async () => {
    render(<Connect />);
    await act(async () => __setStore(st({ devices: [SUIT] })));
    fireEvent.doubleClick(screen.getByText(SUIT.name));
    expect(send).toHaveBeenCalledWith({ cmd: 'connect', address: SUIT.address });
  });

  it('Connect does nothing until you pick a suit', async () => {
    render(<Connect />);
    await act(async () => __setStore(st({ devices: [SUIT] })));
    send.mockClear();
    const btn = screen.getByRole('button', { name: 'Connect' });
    expect(btn.disabled).toBe(true);                               // found a suit, but none picked yet
    expect(screen.getByText('Pick a suit first')).toBeTruthy();
    fireEvent.click(btn);
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(SUIT.name));                  // pick it
    expect(screen.getByRole('button', { name: 'Connect' }).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'connect', address: SUIT.address });
  });

  it('while scanning the button says so and is disabled', async () => {
    render(<Connect />);
    await act(async () => __setStore(st({ scanning: true })));
    const b = screen.getByRole('button', { name: 'Scanning…' });
    expect(b.disabled).toBe(true);
  });

  it('scan and disconnect send their commands; the suit card shows what the suit sent', async () => {
    render(<Connect />);
    await act(async () => __setStore(st({})));
    fireEvent.click(screen.getByRole('button', { name: 'Scan again' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'scan' });
    await act(async () => __setStore(st({ devices: [SUIT], connected: true, address: SUIT.address,
      device: { hw: 'HW_V0.1', fw: 'SW_V1.0_202608', name: SUIT.name, battery: 100 } })));
    expect(screen.getByText('HW_V0.1')).toBeTruthy();
    expect(screen.getByText('not used yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'disconnect' });
  });

  const ON = { devices: [SUIT], connected: true, address: SUIT.address, device: { hw: 'HW_V0.1', fw: 'SW_V1.0', name: SUIT.name, battery: 54 } };
  const stOn = (files = {}, extra = {}) => ({ ...st(ON), files, ...extra });

  it('connected: one card with the figures, and Go to Live navigates', async () => {
    render(<Connect />);
    await act(async () => __setStore(stOn()));
    expect(screen.getByText('CONNECTED')).toBeTruthy();
    expect(screen.getByText('BATTERY')).toBeTruthy();
    expect(screen.queryByText('NEARBY SUITS')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Go to Live ›' }));
    expect(go).toHaveBeenCalledWith('live');
    fireEvent.click(screen.getByRole('button', { name: 'Calibrate' }));
    expect(go).toHaveBeenCalledWith('calibrate');
  });

  it('connected: the steps, channels and Mac note sit inside <details>', async () => {
    render(<Connect />);
    await act(async () => __setStore(stOn()));
    const d = document.querySelector('details');
    expect(d.textContent).toContain('Slower link on Mac');
    expect(d.textContent).toContain('not used yet');
    expect(d.querySelector('summary').textContent).toContain('channels');
  });

  it('connected: the SD panel lists folders newest first and opens the SD tab', async () => {
    render(<Connect />);
    const dir = (name) => ({ name, type: 'dir' });
    await act(async () => __setStore(stOn({ [ROOT]: [dir('20260104'), dir('20260106'), dir('20990101')], [`${ROOT}/20260106`]: [{ name: 'a' }, { name: 'b' }] })));
    const rows = [...document.querySelectorAll('.conn-sd .trow')].map((r) => r.textContent);
    expect(rows[0]).toContain('6 Jan 2026'); expect(rows[0]).toContain('2 recordings');
    expect(rows[1]).toContain('4 Jan 2026');
    expect(rows[2]).toContain("clock wasn't synced");
    fireEvent.click(screen.getByText('Open SD card ›'));
    expect(go).toHaveBeenCalledWith('sd');
  });

  it('connected: asks for the SD root once while it is missing', async () => {
    render(<Connect />);
    send.mockClear();
    await act(async () => __setStore(stOn()));
    await act(async () => __setStore(stOn({}, { remark: 'x' })));
    expect(screen.getByText('Reading the SD card…')).toBeTruthy();
    expect(send.mock.calls.filter(([m]) => m.cmd === 'list_dir')).toEqual([[{ cmd: 'list_dir', path: ROOT }]]);
  });

  it('connected: Sensors lists every strap with its state, and waits honestly before the first snapshot', async () => {
    const on = { ...st({ connected: true, address: SUIT.address, device: { hw: 'HW', fw: 'FW', name: SUIT.name, battery: 90 } }), files: { [ROOT]: [] } };
    const { container } = render(<Connect />);
    await act(async () => __setStore(on));
    expect(screen.getByText("Waiting for the suit's sensor data…")).toBeTruthy();
    const sensors = { link: { angle_hz: 20 }, sensors: Object.fromEntries([...Array(13)].map((_, i) => [String(i + 1), { online: i !== 5, rate: i === 7 ? 2 : 20 }])) };
    await act(async () => __setStore({ ...on, sensors }));
    expect(container.querySelectorAll('.sgrid .srow')).toHaveLength(13);
    expect(container.querySelector('[data-sid="6"]').textContent).toBe('S6 L shinoff');
    expect(container.querySelector('[data-sid="8"]').textContent).toBe('S8 L shoulderslow');
    expect(container.querySelector('[data-sid="1"]').textContent).toBe('S1 Waistsending');
    expect(screen.getByText('12 OF 13 SENDING')).toBeTruthy();
    sensors.sensors[8] = { online: true, rate: 2, restarts: 3, restarted_at: new Date(2026, 11, 28, 14, 49, 2) / 1000 };
    await act(async () => __setStore({ ...on, sensors: { ...sensors } }));
    expect(container.querySelector('[data-sid="8"]').textContent).toBe('S8 L shoulderslow · restarted 3 times, last 14:49:02');
    fireEvent.click(screen.getByRole('button', { name: 'Open Sensors ›' }));
    expect(go).toHaveBeenCalledWith('sensors');
  });
});
