import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import Log, { sessionLabel } from './Log.jsx';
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
    expect(err.querySelector('b').textContent).toBe("Couldn't connect to the suit");
    expect(err.querySelector('.orig').textContent).toBe("Couldn't connect: timeout");      // what search and export use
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

describe('Log scrolling', () => {
  // jsdom has no layout: give the panel a 200 px window onto 1000 px of lines
  const sized = (el) => {
    Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => 200 });
    return el;
  };
  const more = (n) => Array.from({ length: n }, (_, i) => ({ source: 'suit', line: `line ${i}` }));

  it('follows the newest line at the bottom, stays put once scrolled up, and Jump to latest goes back', async () => {
    const { container } = render(<Log />);
    const box = sized(container.querySelector('.logb'));
    await act(async () => __setStore({ ...initial(), up: true, log: more(50) }));
    expect(box.scrollTop).toBe(1000);
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull();
    box.scrollTop = 100;
    fireEvent.scroll(box);
    await act(async () => __setStore({ ...initial(), up: true, log: more(60) }));
    expect(box.scrollTop).toBe(100);                      // reading older lines: not yanked down
    fireEvent.click(screen.getByRole('button', { name: /Jump to latest/ }));
    expect(box.scrollTop).toBe(1000);
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull();
  });
});

describe('Log empty and session', () => {
  it('an empty log shows the empty card; the side is one SESSION panel with the debug switch in it', async () => {
    const { container } = render(<Log />);
    await act(async () => __setStore({ ...initial(), up: true }));
    expect(screen.getByText('Nothing logged yet')).toBeTruthy();
    expect(container.querySelector('.logb .blank')).toBeTruthy();
    expect(screen.queryByText('Nothing here yet')).toBeNull();
    const side = container.querySelector('.log-side');
    expect(side.querySelectorAll('.fig')).toHaveLength(1);
    expect(side.textContent).toMatch(/SESSION/);
    expect(side.textContent).toMatch(/Firmware messages/);
    expect(side.querySelector('input[type=checkbox]')).toBeTruthy();
    expect(side.querySelector('.hint').textContent).toMatch(/Off keeps the animation smooth/);
  });
});

describe('Log history', () => {
  const end = new Date(2026, 11, 22, 14, 20, 5).getTime(), name = '2026-12-22_130153.txt';
  const logSessions = { dir: '/logs', current: '2026-12-26_090000.txt', items: [{ name: '2026-12-26_090000.txt', end }, { name, end }] };

  it('labels a session by its day and hours', () => {
    expect(sessionLabel({ name, end })).toMatch(/22 Dec 2026 · 13:01 to 14:20$/);
  });

  it('opens a saved session: asks the backend, shows its lines and whole-session counts, and goes back to live', async () => {
    const { container } = render(<Log />);
    await act(async () => __setStore({ ...initial(), up: true, log: LOG, logSessions }));
    expect(send).toHaveBeenCalledWith({ cmd: 'log_list' });
    const menu = screen.getByRole('combobox', { name: 'Session' });
    fireEvent.change(menu, { target: { value: name } });
    expect(lines(container)).toEqual([]);                     // never the live lines under an old date
    fireEvent.change(screen.getByPlaceholderText('Search the log'), { target: { value: 'old' } });
    await vi.waitFor(() => expect(send).toHaveBeenLastCalledWith({ cmd: 'log_read', name, source: 'all', q: 'old' }));
    await act(async () => __setStore({ ...initial(), up: true, log: LOG, logSessions,
      logHistory: { name, lines: [{ source: 'suit', line: 'an old line', at: end, n: 1 }], cut: 0, total: 3100, errors: 7, firmware: 2 } }));
    expect(lines(container)).toEqual(['an old line']);
    expect(container.querySelector('.log-side').textContent).toMatch(/3100.*7 errors/);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('Search the log'), { target: { value: '' } });
    fireEvent.change(menu, { target: { value: '' } });
    expect(lines(container)).toHaveLength(4);
  });
});

describe('Log details', () => {
  it('a click opens what was going on, Enter closes it, and it stays with its line', async () => {
    const at = new Date(2026, 11, 26, 15, 50, 16).getTime();
    const lost = { source: 'suit', line: 'Lost the Bluetooth link to Syntrak_G1_1001', at, first: at, detail: {
      raw: 'BLE disconnected unexpectedly: AA', address: 'AA', suit: 'Syntrak_G1', fw: 'hub-os 936e486', linked_s: 2212, recording: false,
      pods: [7], data_age_s: 4.2, trace: 'Traceback: x' } };
    const first = { source: 'suit', line: 'Connected to the suit', at: at - 5000, first: at - 5000 };
    const { container } = render(<Log />);
    await act(async () => __setStore({ ...initial(), up: true, log: [first, lost] }));
    fireEvent.click(screen.getByText(lost.line).closest('.ll'));
    const text = container.querySelector('.ld').textContent;
    for (const t of ['2026-12-26 15:50:16.000', 'line above5 s', 'BLE disconnected unexpectedly: AA', 'hub-os 936e486', '36 min 52 s', '1 of 13: 7 R shin', '4.2 s before', 'Traceback: x']) expect(text).toContain(t);
    await act(async () => __setStore({ ...initial(), up: true, log: [lost, { source: 'suit', line: 'Scanning', at: at + 1000 }] }));   // the first line rolled off
    expect(container.querySelectorAll('.ld')).toHaveLength(1);
    expect(container.querySelector('.ld').previousSibling.textContent).toContain('Lost the Bluetooth');
    fireEvent.keyDown(screen.getByText(lost.line).closest('.ll'), { key: 'Enter' });
    expect(container.querySelector('.ld')).toBeNull();
  });

  it('a line from an older version says that no more was noted', async () => {
    render(<Log />);
    await act(async () => __setStore({ ...initial(), up: true, log: [{ source: 'suit', line: 'old', at: 1 }] }));
    fireEvent.click(screen.getByText('old'));
    expect(screen.getByText('No more was noted for this line.')).toBeTruthy();
  });
});
