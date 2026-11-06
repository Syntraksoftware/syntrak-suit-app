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

  it('delete asks before sending', async () => {
    await act(async () => __setStore(connected({ files: { [ROOT]: [{ name: '20261106', type: 'dir' }] } })));
    render(<SdCard />);
    fireEvent.click(screen.getByText('20261106'));
    const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ cmd: 'delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'delete', path: `${ROOT}/20261106`, dir: true });
    ask.mockRestore();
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
    expect(screen.getByText('20261107')).toBeTruthy();
  });

  it('downloads show progress, a failed one can be retried, and the file row shows its state', async () => {
    const f11 = `${ROOT}/20261106/11.bvh`, f1 = `${ROOT}/20261106/1.bvh`;
    await act(async () => __setStore(connected({
      files: { [ROOT]: [{ name: '20261106', type: 'dir' }], [`${ROOT}/20261106`]: [{ name: '11.bvh', type: 'file' }, { name: '1.bvh', type: 'file' }] },
      downloads: { dir: '/Users/x/Desktop/bvhdownload', tasks: [
        { remote: f11, local: '/x/11.bvh', status: 'failed', received: 0, total: 0 },
        { remote: f1, local: '/x/1.bvh', status: 'downloading', received: 12595, total: 43993 },
      ] },
    })));
    const { container } = render(<SdCard />);
    expect(screen.getByText('Failed · the suit sent nothing')).toBeTruthy();
    expect(screen.getByText('12.3 KB of 43.0 KB · 29%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry 11.bvh' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'download', path: f11 });
    fireEvent.click(screen.getByText('Fri 6 Nov 2026'));            // folder shown as its date
    const rows = [...container.querySelectorAll('.trow.file')].map((r) => r.textContent);
    expect(rows[0]).toMatch(/^1\.bvh.*29%/);                        // natural order, inline progress
    expect(rows[1]).toMatch(/^11\.bvh.*failed/);
  });

  it('not connected: says so instead of a tree', async () => {
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: false } }));
    render(<SdCard />);
    expect(screen.getByText('Connect a suit first')).toBeTruthy();
  });
});
