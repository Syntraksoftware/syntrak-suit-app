// jsdom has no canvas or WebGL: pages get a do-nothing 2D context, the 3D stage is faked per test.
HTMLCanvasElement.prototype.getContext = () => null;

// Vitest runs without globals, so Testing Library can't register its own cleanup.
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
afterEach(cleanup);

// Tests never reach a real backend: the link dials a socket that never opens.
globalThis.WebSocket = class { close() {} send() {} };
