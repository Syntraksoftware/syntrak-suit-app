import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { reduce, initial } from './store.js';
import { LostBanner, Toasts, tabKey } from './App.jsx';
import { __setStore, send } from './useSuit.js';

vi.mock('./useSuit.js', async (orig) => ({ ...(await orig()), send: vi.fn(() => true) }));

const dl = (...statuses) => ({ type: 'downloads', dir: '/d', tasks: statuses.map((status, i) => ({ remote: `/sd/20261106/${i + 1}.bvh`, status })) });

describe('notices in the store', () => {
  it('backend notices queue up, newest three kept, dismiss drops one', () => {
    let s = initial();
    for (const t of ['a', 'b', 'c', 'd']) s = reduce(s, { type: 'notice', tone: 'ok', text: t });
    expect(s.notices.map((n) => n.text)).toEqual(['b', 'c', 'd']);
    s = reduce(s, { type: 'dismiss', id: s.notices[0].id });
    expect(s.notices.map((n) => n.text)).toEqual(['c', 'd']);
  });

  it('a download that finishes or fails is news; downloads already done when the app opened are not', () => {
    let s = reduce(initial(), dl('completed'));
    expect(s.notices).toEqual([]);
    s = reduce(s, dl('completed', 'downloading'));
    expect(s.notices).toEqual([]);
    s = reduce(s, dl('completed', 'completed', 'failed'));
    expect(s.notices.map((n) => [n.tone, n.text])).toEqual([['ok', 'Saved 2.bvh'], ['bad', 'Download failed: 3.bvh']]);
  });
});

describe('lost suit banner', () => {
  const lost = (o) => ({ ...initial(), up: true, state: { connected: false, lost: { address: 'AA', name: 'Syntrak_G1_1001', recording: false, attempt: 2, tries: 10, gave_up: false, ...o } } });

  it('reconnecting: says which attempt, Stop trying stops', async () => {
    render(<LostBanner />);
    await act(async () => __setStore(lost({})));
    expect(screen.getByText('Lost the Bluetooth link to Syntrak_G1_1001.')).toBeTruthy();
    expect(screen.getByText(/attempt 2 of 10/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop trying' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'stop_reconnect' });
  });

  it('while recording it is red and says to check the SD card; after giving up, Try again', async () => {
    const { container } = render(<LostBanner />);
    await act(async () => __setStore(lost({ recording: true, gave_up: true })));
    expect(container.querySelector('.lost.bad')).toBeTruthy();
    expect(screen.getByText(/check the SD card/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(send).toHaveBeenCalledWith({ cmd: 'reconnect' });
  });

  it('nothing lost, no banner', async () => {
    const { container } = render(<LostBanner />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: true, lost: null } }));
    expect(container.querySelector('.lost')).toBeNull();
  });
});

describe('toasts', () => {
  it('show, then go by themselves', async () => {
    vi.useFakeTimers();
    render(<Toasts />);
    await act(async () => __setStore(reduce(initial(), { type: 'notice', tone: 'ok', text: 'Clock sent to the suit' })));
    expect(screen.getByText('Clock sent to the suit')).toBeTruthy();
    await act(async () => vi.advanceTimersByTime(4000));
    expect(screen.queryByText('Clock sent to the suit')).toBeNull();
    vi.useRealTimers();
  });
});

describe('number keys', () => {
  const key = (k, extra = {}) => tabKey({ key: k, target: { tagName: 'BODY' }, ...extra });
  it('1–9 follow the rail; not with ⌘ or while typing', () => {
    expect(key('1')).toBe('connect');
    expect(key('2')).toBe('live');
    expect(key('9')).toBe('settings');
    expect(key('0')).toBeNull();
    expect(key('2', { metaKey: true })).toBeNull();
    expect(tabKey({ key: '2', target: { tagName: 'INPUT' } })).toBeNull();
  });
});
