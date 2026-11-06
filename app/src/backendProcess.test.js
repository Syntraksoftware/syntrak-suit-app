import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ensureBackend } from './backendProcess.js';

describe('ensureBackend', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('already running: no spawn', async () => {
    const spawn = vi.fn();
    expect(await ensureBackend({ probe: async () => true, spawn })).toBe('running');
    expect(spawn).not.toHaveBeenCalled();
  });

  it('not running: spawns it and waits until it answers', async () => {
    let up = false;
    const spawn = vi.fn(async () => { setTimeout(() => { up = true; }, 1200); });
    const done = ensureBackend({ probe: async () => up, spawn, everyMs: 500, waitMs: 10000 });
    await vi.advanceTimersByTimeAsync(2000);
    expect(await done).toBe('started');
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it('never answers: gives up after the wait', async () => {
    const done = ensureBackend({ probe: async () => false, spawn: async () => {}, everyMs: 500, waitMs: 3000 });
    await vi.advanceTimersByTimeAsync(3500);
    expect(await done).toBe('failed');
  });

  it('no way to spawn (a plain browser): just reports', async () => {
    expect(await ensureBackend({ probe: async () => false, spawn: null })).toBe('failed');
  });
});
