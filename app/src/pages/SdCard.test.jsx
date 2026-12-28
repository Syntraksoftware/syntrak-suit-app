import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import SdCard, { ROOT } from './SdCard.jsx';
import { __setStore, send } from '../useSuit.js';
import { initial, reduce } from '../store.js';

vi.mock('../useSuit.js', async (orig) => ({ ...(await orig()), send: vi.fn(() => true) }));

const D = `${ROOT}/20261106`;
const rec = (name, over = {}) => ({ name, type: 'rec', files: [`${name}.bvh`, `${name}.raw`], size: null, saved: false, ...over });
const FILES = { [ROOT]: [{ name: '20261106', type: 'dir' }], [D]: [rec('141203'), rec('143329'), rec('150000', { saved: true })] };
const HUB = { fw: 'hub-os 44afd53' }, LEO = { fw: 'V1.2.3' };
const connected = (over = {}, state = {}) => ({ ...initial(), up: true, state: { connected: true, device: HUB, ...state }, ...over });
const show = async (store) => { await act(async () => __setStore(store)); const r = render(<SdCard />); return r; };
const openDay = () => fireEvent.click(screen.getByText('Fri 6 Nov 2026'));
const asked = (cmd) => send.mock.calls.map(([m]) => m).filter((m) => m.cmd === cmd);

describe('SD card', () => {
  beforeEach(() => send.mockClear());

  it('opening the page lists the root, a folder when it is opened', async () => {
    await show(connected({ files: { [ROOT]: FILES[ROOT] } }));
    expect(asked('list_dir')).toEqual([{ cmd: 'list_dir', path: ROOT }]);
    openDay();
    expect(asked('list_dir')[1]).toEqual({ cmd: 'list_dir', path: D });
  });

  it('one row per recording, newest first; Save takes the whole recording, Save all only what is not here', async () => {
    const { container } = await show(connected({ files: FILES }));
    openDay();
    const rows = [...container.querySelectorAll('.trow.rec')].map((r) => r.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatch(/^15:00:00.*✓ saved$/);
    expect(screen.getByText('3 recordings')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save 14:33:29' }));
    expect(asked('save')).toEqual([{ cmd: 'save', path: `${D}/143329` }]);
    expect(screen.getByText('NOTHING SELECTED')).toBeTruthy();           // Save does not also pick the row
    send.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Save all 2' }));
    expect(asked('save').map((m) => m.path)).toEqual([`${D}/143329`, `${D}/141203`]);
  });

  it('a save shows how far and how long; pause, resume, and its row says the same', async () => {
    const { container } = await show(connected({ files: FILES, downloads: { dir: '/Users/x/Desktop/bvhdownload', usb: false, tasks: [
      { remote: `${D}/141203`, via: 'bluetooth', status: 'failed', received: 0, total: 0 },
      { remote: `${D}/143329`, via: 'bluetooth', status: 'downloading', received: 12595, total: 43993, done: 0.62, file: 4, files: 5, left_s: 40 },
    ] } }));
    openDay();
    const card = (name) => [...container.querySelectorAll('.dl')].find((d) => d.querySelector('b').textContent === name);
    expect(card('14:33:29').querySelector('.pct').textContent).toBe('62%');        // of the recording, not of the file
    expect(card('14:33:29').textContent).toMatch('12.3 KB of 43.0 KB · file 4 of 5 · 40 s left');
    fireEvent.click(screen.getByRole('button', { name: 'Pause 14:33:29' }));
    expect(asked('pause_download')).toEqual([{ cmd: 'pause_download', path: `${D}/143329` }]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Resume 14:12:03' })[0]);
    expect(asked('save')).toEqual([{ cmd: 'save', path: `${D}/141203` }]);
    expect([...container.querySelectorAll('.trow.rec')].map((r) => r.textContent)[1]).toMatch(/62%$/);
    expect(screen.queryByRole('button', { name: /Save all/ })).toBeNull();      // one is left, and it has its own button
  });

  it('a saved recording can be shown in Finder', async () => {
    await show(connected({ files: FILES }));
    openDay();
    fireEvent.click(screen.getByText('15:00:00'));
    fireEvent.click(screen.getByRole('button', { name: 'Show in Finder' }));
    expect(asked('reveal')).toEqual([{ cmd: 'reveal', path: `${D}/150000` }]);
  });

  it('hub-os refuses Delete and Save remark, so they are not offered; its note is shown as text', async () => {
    const { container } = await show(connected({ files: FILES }));
    openDay();
    fireEvent.click(screen.getByText('14:33:29'));
    expect(asked('select')).toEqual([{ cmd: 'select', path: `${D}/143329.bvh` }]);
    await act(async () => __setStore(connected({ files: FILES, remark: { path: `${D}/143329.bvh`, text: 'Dropped frames: 0' } })));
    expect(container.querySelector('.des').textContent).toBe('Dropped frames: 0');
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save remark' })).toBeNull();
  });

  it("Leo's firmware: delete asks in the page first, then deletes every file of the recording", async () => {
    await show(connected({ files: FILES }, { device: LEO }));
    openDay();
    fireEvent.click(screen.getByText('14:33:29'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(asked('delete')).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete it' }));
    expect(asked('delete').map((m) => m.path)).toEqual([`${D}/143329.bvh`, `${D}/143329.raw`]);
  });

  it('Refresh re-reads the root and every open folder, and says so until the root answers', async () => {
    await show(connected({ files: FILES }));
    openDay();
    send.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(asked('list_dir')).toEqual([{ cmd: 'list_dir', path: ROOT, retry: true }, { cmd: 'list_dir', path: D, retry: true }]);
    expect(screen.getByText('Refreshing…')).toBeTruthy();
    await act(async () => __setStore(connected({ files: { ...FILES, [ROOT]: [...FILES[ROOT], { name: '20261107', type: 'dir' }] } })));
    expect(screen.queryByText('Refreshing…')).toBeNull();
    expect(screen.getByText('Sat 7 Nov 2026')).toBeTruthy();
  });

  it('while recording nothing can be read or saved; the list is asked for again once it stops', async () => {
    vi.useFakeTimers();
    try {
      await show(connected({ files: FILES }, { recording: true }));
      openDay();
      send.mockClear();
      expect(screen.getByText('Recording: files can be read once you stop.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Save 14:33:29' }).disabled).toBe(true);
      await act(async () => __setStore(connected({ files: FILES })));
      expect(asked('list_dir')).toEqual([]);                             // the suit is still closing its files
      await act(async () => vi.advanceTimersByTime(1500));
      expect(asked('list_dir').map((m) => m.path)).toEqual([ROOT, D]);
    } finally { vi.useRealTimers(); }
  });

  it('on the USB cable it works without Bluetooth, and a state message does not empty the list', async () => {
    const store = { ...initial(), up: true, state: { connected: false }, files: FILES, downloads: { dir: '/x', usb: true, tasks: [] } };
    await show(reduce(store, { type: 'state', connected: false, scanning: true }));
    expect(screen.getByText('USB cable')).toBeTruthy();
    openDay();
    expect(screen.getByRole('button', { name: 'Save 14:33:29' }).disabled).toBe(false);
  });

  it('not connected: one empty card with a way to Connect; saves already begun stay in view', async () => {
    const off = { ...initial(), up: true, state: { connected: false } };
    const { container } = await show(off);
    expect(screen.getByRole('button', { name: 'Open Connect' })).toBeTruthy();
    expect(container.querySelector('.sd-side')).toBeNull();
    await act(async () => __setStore({ ...off, downloads: { dir: '/x', usb: false, tasks: [{ remote: `${D}/143329`, via: 'bluetooth', status: 'paused', received: 12595, total: 43993, done: 0.29 }] } }));
    expect(container.querySelector('.dl .pct').textContent).toBe('29%');
    expect(screen.getByRole('button', { name: 'Resume 14:33:29' }).disabled).toBe(true);
    expect(screen.getByText('Saved to /x')).toBeTruthy();
  });
});
