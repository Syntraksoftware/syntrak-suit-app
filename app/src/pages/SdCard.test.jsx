import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import SdCard, { ROOT } from './SdCard.jsx';
import { __setStore, send } from '../useSuit.js';
import { initial } from '../store.js';

vi.mock('../useSuit.js', async (orig) => ({ ...(await orig()), send: vi.fn(() => true) }));

const connected = (over = {}) => ({ ...initial(), up: true, state: { connected: true }, ...over });

describe('SD card', () => {
  beforeEach(() => send.mockClear());

  it('opening the page while connected lists the root', async () => {
    await act(async () => __setStore(connected()));
    render(<SdCard />);
    expect(send).toHaveBeenCalledWith({ cmd: 'list_dir', path: ROOT });
  });

  it('clicking a folder lists it; selecting a file asks for its remark', async () => {
    await act(async () => __setStore(connected({ files: { [ROOT]: [{ name: '20261106', type: 'dir' }] } })));
    render(<SdCard />);
    fireEvent.click(screen.getByText('20261106'));
    expect(send).toHaveBeenCalledWith({ cmd: 'list_dir', path: `${ROOT}/20261106` });
    await act(async () => __setStore(connected({ files: { [ROOT]: [{ name: '20261106', type: 'dir' }], [`${ROOT}/20261106`]: [{ name: '1.bvh', type: 'file' }] } })));
    fireEvent.click(screen.getByText('1.bvh'));
    expect(send).toHaveBeenCalledWith({ cmd: 'select', path: `${ROOT}/20261106/1.bvh` });
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'download', path: `${ROOT}/20261106/1.bvh` });
  });

  it('delete asks in the page (Tauri has no window.confirm) before sending', async () => {
    await act(async () => __setStore(connected({ files: { [ROOT]: [{ name: '20261106', type: 'dir' }] } })));
    render(<SdCard />);
    fireEvent.click(screen.getByText('20261106'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ cmd: 'delete' }));
    expect(screen.getByText('Delete 20261106 from the suit?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Delete 20261106 from the suit?')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete it' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'delete', path: `${ROOT}/20261106`, dir: true });
    expect(send).toHaveBeenCalledWith({ cmd: 'list_dir', path: ROOT });     // and the list is re-read
  });

  it('Refresh re-reads the root and every open folder, and says so until the root answers', async () => {
    const tree = { [ROOT]: [{ name: '20261106', type: 'dir' }], [`${ROOT}/20261106`]: [{ name: '1.bvh', type: 'file' }] };
    await act(async () => __setStore(connected({ files: tree })));
    render(<SdCard />);
    fireEvent.click(screen.getByText('20261106'));               // open a folder
    send.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'list_dir', path: ROOT });
    expect(send).toHaveBeenCalledWith({ cmd: 'list_dir', path: `${ROOT}/20261106` });
    expect(screen.getByText('Refreshing…')).toBeTruthy();
    await act(async () => __setStore(connected({ files: { ...tree, [ROOT]: [{ name: '20261106', type: 'dir' }, { name: '20261107', type: 'dir' }] } })));
    expect(screen.queryByText('Refreshing…')).toBeNull();
    expect(screen.getByText(/^Updated \d\d:\d\d:\d\d$/)).toBeTruthy();
    expect(screen.getByText('20261107')).toBeTruthy();
  });

  it('downloads show numbers, pause a running one, resume a failed or paused one; the file row shows its state', async () => {
    const f11 = `${ROOT}/20261106/11.bvh`, f1 = `${ROOT}/20261106/1.bvh`;
    await act(async () => __setStore(connected({
      files: { [ROOT]: [{ name: '20261106', type: 'dir' }], [`${ROOT}/20261106`]: [{ name: '11.bvh', type: 'file' }, { name: '1.bvh', type: 'file' }] },
      downloads: { dir: '/Users/x/Desktop/bvhdownload', tasks: [
        { remote: f11, local: '/x/11.bvh', status: 'failed', received: 0, total: 0 },
        { remote: f1, local: '/x/1.bvh', status: 'downloading', received: 12595, total: 43993 },
      ] },
    })));
    const { container } = render(<SdCard />);
    const card = (name) => [...container.querySelectorAll('.dl')].find((d) => d.querySelector('b').textContent === name);
    expect(card('1.bvh').querySelector('.pct').textContent).toBe('29%');
    expect(card('1.bvh').textContent).toMatch('12.3 KB of 43.0 KB');
    expect(card('1.bvh').querySelector('.prog')).toBeNull();          // numbers, not a bar
    expect(card('11.bvh').textContent).toMatch('Failed · the suit sent nothing');
    fireEvent.click(screen.getByRole('button', { name: 'Pause 1.bvh' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'pause_download', path: f1 });
    fireEvent.click(screen.getByRole('button', { name: 'Resume 11.bvh' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'resume_download', path: f11 });
    fireEvent.click(screen.getByText('Fri 6 Nov 2026'));
    fireEvent.click(screen.getAllByText('1.bvh').find((e) => e.closest('.trow')));
    expect(screen.getByRole('button', { name: 'Download' }).disabled).toBe(true);   // already downloading: a second would corrupt it
    const rows = [...container.querySelectorAll('.trow.file')].map((r) => r.textContent);
    expect(rows[0]).toMatch(/^1\.bvh.*29%/);
    expect(rows[1]).toMatch(/^11\.bvh.*failed/);
  });

  it('not connected: one empty card with a way to Connect, no tree, no selection panel', async () => {
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: false } }));
    const { container } = render(<SdCard />);
    expect(screen.getByText('The SD card is on the suit')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open Connect' })).toBeTruthy();
    expect(screen.queryByText('ON THE SUIT')).toBeNull();
    expect(screen.queryByText('NOTHING SELECTED')).toBeNull();
    expect(container.querySelector('.sd-side')).toBeNull();
  });

  it('not connected with downloads: the empty card and the Downloads panel, progress rows unchanged', async () => {
    const f1 = `${ROOT}/20261106/1.bvh`;
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: false }, downloads: { dir: '/x', tasks: [
      { remote: f1, local: '/x/1.bvh', status: 'paused', received: 12595, total: 43993 },
    ] } }));
    const { container } = render(<SdCard />);
    expect(screen.getByText('The SD card is on the suit')).toBeTruthy();
    expect(screen.queryByText('NOTHING SELECTED')).toBeNull();
    const d = container.querySelector('.dl');
    expect(d.querySelector('.pct').textContent).toBe('29%');
    expect(d.querySelector('b').textContent).toBe('1.bvh');
    expect(d.querySelector('.dlt')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Resume 1.bvh' }).disabled).toBe(true);   // as before: needs the suit
    expect(screen.getByText('Saved to /x')).toBeTruthy();
  });
});
