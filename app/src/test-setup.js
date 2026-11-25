// jsdom has no canvas or WebGL: pages get a do-nothing 2D context, the 3D stage is faked per test.
HTMLCanvasElement.prototype.getContext = () => null;

// Vitest runs without globals, so Testing Library can't register its own cleanup.
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
afterEach(cleanup);

// No WebGL in jsdom: the 3D stage is a do-nothing fake that records what it was told.
import { vi } from 'vitest';
vi.mock('./stage/stage.js', () => ({
  createStage: (el) => {
    const calls = (el.__stage = { view: null, show: null });
    return { setView: (v) => { calls.view = v; }, setShow: (s) => { calls.show = s; }, dispose() {} };
  },
}));

// Tests never reach a real backend: the link dials a socket that never opens.
globalThis.WebSocket = class { close() {} send() {} };
vi.mock('./stage/liveFigure.js', () => ({
  createLiveFigure: (el) => {
    const calls = (el.__fig = { view: null });
    return { setView: (v) => { calls.view = v; }, setPerspective() {}, dispose() {} };
  },
}));
