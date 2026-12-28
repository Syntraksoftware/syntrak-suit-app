import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import Graphs from './Graphs.jsx';
import { __setStore } from '../useSuit.js';
import { initial } from '../store.js';

const sensors = (online) => ({
  type: 'sensors', link: {},
  sensors: Object.fromEntries([...Array(13)].map((_, i) => [String(i + 1), { online: online.includes(i + 1), rate: 20 }])),
});
const connected = { ...initial(), up: true, state: { connected: true, recording: false, devices: [] }, sensors: sensors([1, 8, 9]) };
const cards = (c) => [...c.querySelectorAll('.gridg .fig .no')].map((e) => e.textContent);

describe('Graphs', () => {
  it('one control row: 13 number-only chips in the sub-bar, no separate chip row', async () => {
    const { container } = render(<Graphs />);
    await act(async () => __setStore(connected));
    expect(container.querySelector('.chips')).toBeNull();
    const chips = [...container.querySelectorAll('.sub .chip2')];
    expect(chips.map((c) => c.textContent)).toEqual(Array.from({ length: 13 }, (_, i) => `S${i + 1}`));
    expect(chips[8].getAttribute('title')).toBe('S9 R shoulder');
    expect(chips[8].getAttribute('aria-label')).toBe('S9 R shoulder');
    expect(chips[1].className).toContain('off');          // S2 offline: dashed
    expect(chips[0].className).not.toContain('off');
  });

  it('a chip toggles its card; the group switch sets the chosen set', async () => {
    const { container } = render(<Graphs />);
    await act(async () => __setStore(connected));
    expect(cards(container)).toHaveLength(6);              // arms by default
    fireEvent.click(screen.getByRole('button', { name: 'S1 Waist' }));
    expect(cards(container)).toHaveLength(7);
    fireEvent.click(screen.getByRole('button', { name: 'S8 L shoulder' }));
    expect(cards(container)).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Legs' }));
    expect(cards(container)).toHaveLength(6);
    expect(cards(container)[0]).toContain('S2');
    fireEvent.click(screen.getByRole('button', { name: 'Trunk' }));
    expect(cards(container)).toEqual(['S1 · WAIST']);
  });
});
