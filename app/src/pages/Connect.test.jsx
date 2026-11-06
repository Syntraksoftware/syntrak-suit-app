import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import Connect from './Connect.jsx';
import { __setStore, send } from '../useSuit.js';
import { initial } from '../store.js';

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
});
