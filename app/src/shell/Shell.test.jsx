import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import App from '../App.jsx';
import { __setStore } from '../useSuit.js';
import { initial } from '../store.js';

describe('Shell', () => {
  beforeEach(() => { location.hash = '#/live'; });

  it('shows the rail in Telos order with Live on', () => {
    const { container } = render(<App />);
    const heads = [...container.querySelectorAll('.rail .rh')].map((e) => e.textContent);
    expect(heads).toEqual(['SUIT', 'RECORDINGS', 'APP']);
    const items = [...container.querySelectorAll('.rail .ri span')].map((e) => e.textContent);
    expect(items).toEqual(['Connect', 'Live', 'Calibrate', 'Sensors', 'Graphs', 'SD card', 'Log', 'Settings']);
    expect(container.querySelector('.rail .rsp').nextElementSibling.textContent).toMatch(/Settings/);
    expect(container.querySelector('.rail .ri.on').textContent).toMatch(/Live/);
    expect(container.querySelector('.top .crumb').textContent).toBe('Suit›Live');
  });

  it('clicking a rail item changes the route and crumb', async () => {
    const { container } = render(<App />);
    await act(async () => { fireEvent.click(screen.getByText('Graphs')); });
    expect(location.hash).toBe('#/graphs');
    await waitFor(() => expect(container.querySelector('.top .crumb').textContent).toBe('Suit›Graphs'));  // hashchange is async
  });
});

describe('topbar chip', () => {
  const chip = (c) => c.querySelector('.top .chip').textContent;
  it('says the backend is not running, then the suit state', async () => {
    location.hash = '#/live';
    const { container } = render(<App />);
    await act(async () => __setStore({ ...initial(), up: false }));
    expect(chip(container)).toBe('● Backend · not running');
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: false } }));
    expect(chip(container)).toBe('● Suit · not connected');
    await act(async () => __setStore({ ...initial(), up: true, state: { connected: true } }));
    expect(chip(container)).toBe('● Suit · connected');
    expect(container.querySelector('.top .chip .dot-on')).not.toBeNull();
  });
});
