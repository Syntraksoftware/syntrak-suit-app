import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import SdCard from './SdCard.jsx';
import { __setStore, send } from '../useSuit.js';
import { initial, reduce } from '../store.js';

vi.mock('../useSuit.js', async (orig) => ({ ...(await orig()), send: vi.fn(() => true) }));

const row = (rec, status, over = {}) => ({ rec, status, light: null, why: [], solution: null, error: null, file: false, ...over });
const msg = (recs, over = {}) => ({ type: 'solves', folder: '/x/motion', takes: '/x/bvhdownload-takes', problem: null, recs, ...over });
const off = { ...initial(), up: true, state: { connected: false } };         // the saved recordings are here without the suit
const show = async (m) => { await act(async () => __setStore(reduce(off, m))); return render(<SdCard />); };
const card = (c, name) => [...c.querySelectorAll('.dl')].find((d) => d.querySelector('b').textContent === name);

describe('Our solver on the SD card page', () => {
  beforeEach(() => send.mockClear());

  it('each saved recording says how its solve stands, which solution, and why its light is not green', async () => {
    const { container } = await show(msg([
      row('20261228/150000', 'queued'), row('20261228/144549', 'solving'),
      row('20261228/143628', 'solved', { light: 'yellow', why: ['pod 4 restarted', 'pod 5 silent'], solution: 'vqf-still', file: true }),
      row('20261228/135804', 'solved', { light: 'green', solution: 'pod', file: true }),
      row('20261228/135700', 'failed', { error: 'ValueError: no', file: true }), row('20261226/164927', 'unsolved'),
    ]));
    expect(screen.getByText('2 TO GO')).toBeTruthy();
    expect(card(container, '15:00:00').textContent).toMatch('Waiting to be solved');
    expect(card(container, '14:45:49').textContent).toMatch('Solving…');
    expect(card(container, '14:45:49').querySelector('button')).toBeNull();
    expect(card(container, '14:36:28').textContent).toMatch('Solved from the raw data · vqf-still');
    expect(card(container, '14:36:28').querySelector('.tag.warn').textContent).toBe('yellow');
    expect(card(container, '14:36:28').textContent).toMatch('Why yellow: 2 reasonspod 4 restartedpod 5 silent');
    expect(card(container, '13:58:04').textContent).toMatch("Solved from the pods' own angles, no raw data · pod");
    expect(card(container, '13:57:00').textContent).toMatch('Not solved · ValueError: no');
    expect(card(container, '16:49:27').textContent).toMatch('Not solved yet');
    expect(screen.getByText(/Solved files go to \/x\/bvhdownload-takes/)).toBeTruthy();
  });

  it('shows the solved file, and solves again', async () => {
    await show(msg([row('20261228/143628', 'solved', { light: 'green', solution: 'vqf-still', file: true }), row('20261226/164927', 'unsolved')]));
    fireEvent.click(screen.getByRole('button', { name: 'Show solved 14:36:28' }));
    fireEvent.click(screen.getByRole('button', { name: 'Solve again 14:36:28' }));
    fireEvent.click(screen.getByRole('button', { name: 'Solve 16:49:27' }));
    expect(send.mock.calls.map(([m]) => m)).toEqual([{ cmd: 'reveal_solved', path: '20261228/143628' },
      { cmd: 'solve', path: '20261228/143628' }, { cmd: 'solve', path: '20261226/164927' }]);
    expect(screen.queryByRole('button', { name: 'Show solved 16:49:27' })).toBeNull();
  });

  it('not set up: says so, leads to Settings, and Solve waits', async () => {
    await show(msg([row('20261228/143628', 'unsolved')], { folder: '', problem: 'The solver is not set up.' }));
    expect(screen.getByRole('alert').textContent).toMatch('The solver is not set up.');
    expect(screen.getByRole('button', { name: 'Solve 14:36:28' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }));
    expect(window.location.hash).toBe('#/settings');
  });

  it('a toast when a solve ends, none for what was solved before the app opened', () => {
    const said = (s) => s.notices.map((n) => [n.tone, n.text]);
    const solving = reduce(off, msg([row('d/1', 'solving'), row('d/2', 'solved', { light: 'green' })]));
    expect(said(solving)).toEqual([]);
    const s = reduce(solving, msg([row('d/1', 'solved', { light: 'yellow' }), row('d/2', 'solving')]));
    expect(said(reduce(s, msg([row('d/1', 'solved', { light: 'yellow' }), row('d/2', 'failed', { error: 'no .raw' })])))).toEqual([
      ['ok', 'Solved 1: yellow light'], ['bad', "Couldn't solve 2: no .raw"]]);
  });
});
