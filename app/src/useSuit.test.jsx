import { describe, it, expect } from 'vitest';
import { render, act } from '@testing-library/react';
import { useSuit, __setStore, PageActive } from './useSuit.js';
import { initial } from './store.js';

function Counter({ counts, id }) {
  const log = useSuit((s) => s.log);
  counts[id] = (counts[id] ?? 0) + 1;
  return <span data-id={id}>{log.length}</span>;
}

describe('useSuit on a hidden tab', () => {
  it('a hidden page does not re-render on new data; it catches up when shown', async () => {
    const counts = {};
    const view = (active) => (
      <PageActive.Provider value={active}><Counter counts={counts} id="p" /></PageActive.Provider>
    );
    const { container, rerender } = render(view(false));
    const before = counts.p;
    await act(async () => __setStore({ ...initial(), log: [{ source: 'suit', line: 'a' }] }));
    await act(async () => __setStore({ ...initial(), log: [{ source: 'suit', line: 'a' }, { source: 'suit', line: 'b' }] }));
    expect(counts.p).toBe(before);                                   // no work while hidden
    rerender(view(true));
    expect(container.querySelector('[data-id="p"]').textContent).toBe('2');   // fresh as soon as it's shown
  });
});
