import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import Calibrate from './Calibrate.jsx';
import { __setStore } from '../useSuit.js';
import { initial } from '../store.js';

vi.mock('../stage/poses.js', async (orig) => ({ ...(await orig()), skierCopy: async () => null }));

const sensors = (on) => ({ type: 'sensors', link: {}, sensors: Object.fromEntries([...Array(13)].map((_, i) => [String(i + 1), { online: on.includes(i + 1), rate: 20 }])) });

describe('Calibrate', () => {
  it('is instructions only: the watch does the calibrating', async () => {
    const { container } = render(<Calibrate />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: true }, sensors: sensors([1, 8, 9, 10, 11, 12, 13]) }));
    const steps = [...container.querySelectorAll('.stp b')].map((e) => e.textContent);
    expect(steps).toEqual(['Put on all 13 sensors', 'Start calibration on the watch', 'T-pose', 'Arms forward', 'Check with a squat']);
    expect(screen.getByText('7 of 13 sending')).toBeTruthy();
    expect(container.textContent).not.toMatch(/not calibrated|calibrated ✓|Calibrated$/i);
    expect(screen.queryByRole('button', { name: /start calibration/i })).toBeNull();
  });

  it('step 1 is done only when all 13 are sending', async () => {
    const { container } = render(<Calibrate />);
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: true }, sensors: sensors([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) }));
    expect(container.querySelector('.stp').className).toMatch(/done/);
    expect(container.querySelectorAll('.stp')[1].className).toMatch(/now/);
  });
});
