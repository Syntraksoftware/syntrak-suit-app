import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import Settings from './Settings.jsx';
import pkg from '../../package.json';
import { __setStore, send } from '../useSuit.js';
import { initial } from '../store.js';

vi.mock('../useSuit.js', async (orig) => ({ ...(await orig()), send: vi.fn(() => true) }));

describe('Settings', () => {
  it('no empty sub-bar; with no suit About says Not connected and shows the app version', async () => {
    const { container } = render(<Settings />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: false } }));
    expect(container.querySelector('.sub')).toBeNull();
    const row = (k) => [...container.querySelectorAll('.kv')].find((r) => r.firstChild.textContent === k).lastChild;
    expect(row('Suit').textContent).toBe('Not connected');
    expect(row('Suit').className).toBe('k');
    expect(row('Hardware').textContent).toBe('Not connected');
    expect(row('App').textContent).toBe(pkg.version);
    expect(row('Saving to').textContent).toBe('·');
  });

  it('shows the current download folder, and the button reads Change', async () => {
    const { container } = render(<Settings />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: true, device: { name: 'Syntrak Suit', hw: 'HW_V0.1' } }, downloads: { dir: '/Users/x/bvh', tasks: [] } }));
    const row = (k) => [...container.querySelectorAll('.kv')].find((r) => r.firstChild.textContent === k).lastChild.textContent;
    expect(row('Saving to')).toBe('/Users/x/bvh');
    expect(row('Suit')).toBe('Syntrak Suit');
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'set_download_dir', path: '/Users/x/bvh' });
  });

  it('angle display is stored for Graphs and Sensors; the download folder goes to the backend', async () => {
    render(<Settings />);
    await act(async () => __setStore({ ...initial(), up: true, downloads: { dir: '/Users/x/Desktop/bvhdownload', tasks: [] } }));
    fireEvent.click(screen.getByRole('button', { name: 'Raw (suit)' }));
    expect(localStorage.getItem('suit.angles')).toBe('raw');
    fireEvent.change(screen.getByDisplayValue('/Users/x/Desktop/bvhdownload'), { target: { value: '~/Desktop/runs' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));   // was "Use this folder": relabelled by the approved design
    expect(send).toHaveBeenCalledWith({ cmd: 'set_download_dir', path: '~/Desktop/runs' });
  });

  it('our solver: where it runs from, what is wrong, and the folder goes to the backend', async () => {
    render(<Settings />);
    await act(async () => __setStore({ ...initial(), up: true, solves: { folder: '', takes: '/x/bvhdownload-takes', problem: 'The solver is not set up', recs: [] } }));
    expect(screen.getByText('Not set up')).toBeTruthy();
    expect(screen.getByText('/x/bvhdownload-takes')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('The solver is not set up');
    fireEvent.change(screen.getByPlaceholderText('The syntrak-motion folder on this Mac'), { target: { value: '~/motion' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use this solver' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'set_solver_dir', path: '~/motion' });
  });

  it('lists the keyboard shortcuts the app actually listens for', async () => {
    render(<Settings />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: false } }));
    for (const [k, what] of [['1 – 8', 'Open a tab, in rail order'], ['R', 'Start or stop recording, on Live'], ['Esc', 'Cancel the check before recording']]) {
      expect(screen.getByText(what)).toBeTruthy();
      expect(screen.getByText(k).tagName).toBe('KBD');
    }
  });
});
