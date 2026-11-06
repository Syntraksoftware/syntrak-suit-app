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

  it('not connected: says so instead of a tree', async () => {
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: false } }));
    render(<SdCard />);
    expect(screen.getByText('Connect a suit first')).toBeTruthy();
  });
});
