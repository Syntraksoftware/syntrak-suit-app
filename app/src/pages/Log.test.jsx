import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import Log from './Log.jsx';
import Settings from './Settings.jsx';
import { __setStore, send } from '../useSuit.js';
import { initial, LOG_MAX } from '../store.js';

vi.mock('../useSuit.js', async (orig) => ({ ...(await orig()), send: vi.fn(() => true) }));

const LOG = [
  { source: 'suit', line: 'Device connect success' },
  { source: 'warn', line: "Update conn params failed: 'BleakClientCoreBluetooth' object has no attribute" },
  { source: 'files', line: '[FileList Reply] payload len:702' },
  { source: 'firmware', line: '[FW] boot ok' },
];
const lines = (c) => [...c.querySelectorAll('.ll .lm')].map((e) => e.textContent);

describe('Log', () => {
  it('Clear still works once the log is full (old lines roll off the front)', async () => {
    const full = Array.from({ length: LOG_MAX }, (_, i) => ({ source: 'suit', line: `old ${i}` }));
    const { container } = render(<Log />);
    await act(async () => __setStore({ ...initial(), up: true, log: full }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(lines(container)).toEqual([]);
    const next = [...full.slice(1), { source: 'suit', line: 'new line' }];   // still 2000 long
    await act(async () => __setStore({ ...initial(), up: true, log: next }));
    expect(lines(container)).toEqual(['new line']);
  });

  it('each line shows the time it arrived; All hides debug detail, Debug shows it', async () => {
    const at = new Date(2026, 10, 6, 14, 3, 9).getTime();
    const { container } = render(<Log />);
    await act(async () => __setStore({ ...initial(), up: true, log: [
      { source: 'suit', line: 'Device connect success', at },
      { source: 'debug', line: 'Char UUID: c0b0…2011', at },
    ] }));
    expect(lines(container)).toEqual(['Device connect success']);
    expect(container.querySelector('.ll .tm').textContent).toBe('14:03:09');
    fireEvent.click(screen.getByRole('button', { name: 'Debug' }));
    expect(lines(container)).toEqual(['Char UUID: c0b0…2011']);
  });

  it('errors stand out in red with ERROR, and a repeated line shows ×n', async () => {
    const { container } = render(<Log />);
    await act(async () => __setStore({ ...initial(), up: true, log: [
      { source: 'warn', line: "Couldn't connect: timeout", n: 5 },
      { source: 'suit', line: 'Connected to the suit' },
    ] }));
    const [err, ok] = container.querySelectorAll('.ll');
    expect(err.classList.contains('err')).toBe(true);
    expect(err.querySelector('.lt').textContent).toBe('ERROR');
    expect(err.querySelector('.rep').textContent).toBe('×5');
    expect(ok.classList.contains('err')).toBe(false);
    expect(ok.querySelector('.rep')).toBeNull();
  });

  it('filters by source and searches', async () => {
    const { container } = render(<Log />);
    await act(async () => __setStore({ ...initial(), up: true, log: LOG }));
    expect(lines(container)).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'Errors' }));
    expect(lines(container)).toEqual([LOG[1].line]);
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.change(screen.getByPlaceholderText('Search the log'), { target: { value: 'payload' } });
    expect(lines(container)).toEqual([LOG[2].line]);
    expect(screen.getByText('1 error')).toBeTruthy();
  });

  it('each source tag gets its own colour class, never a page class', async () => {
    const { container } = render(<Log />);
    await act(async () => __setStore({ ...initial(), up: true, log: LOG }));
    const tags = [...container.querySelectorAll('.lt')].map((e) => e.className);
    expect(tags).toEqual(['lt src-suit', 'lt src-warn', 'lt src-files', 'lt src-firmware']);
  });

  it('the debug switch tells the backend', async () => {
    render(<Log />);
    await act(async () => __setStore({ ...initial(), up: true }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Write angle_log.txt/ }));
    expect(send).toHaveBeenCalledWith({ cmd: 'debug_log', on: true });
  });
});

describe('Settings', () => {
  it('angle display is stored for Graphs and Sensors; the download folder goes to the backend', async () => {
    render(<Settings />);
    await act(async () => __setStore({ ...initial(), up: true, downloads: { dir: '/Users/x/Desktop/bvhdownload', tasks: [] } }));
    fireEvent.click(screen.getByRole('button', { name: 'Raw (suit)' }));
    expect(localStorage.getItem('suit.angles')).toBe('raw');
    const field = screen.getByDisplayValue('/Users/x/Desktop/bvhdownload');
    fireEvent.change(field, { target: { value: '~/Desktop/runs' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use this folder' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'set_download_dir', path: '~/Desktop/runs' });
  });
});
