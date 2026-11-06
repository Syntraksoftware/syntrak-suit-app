import { describe, it, expect, vi } from 'vitest';
import { createLink } from './link.js';

class FakeWS {
  static made = [];
  constructor(url) { this.url = url; this.sent = []; FakeWS.made.push(this); }
  send(t) { this.sent.push(t); }
  close() { this.onclose?.(); }
}

describe('link', () => {
  it('reconnects after a failure and delivers messages', () => {
    vi.useFakeTimers();
    FakeWS.made = [];
    const got = [];
    const link = createLink({ WebSocketImpl: FakeWS, retryMs: 1000 });
    link.subscribe((m) => got.push(m));
    FakeWS.made[0].onerror?.(); FakeWS.made[0].onclose();          // backend not running
    expect(got).toContainEqual({ type: 'link', up: false });
    expect(link.send({ cmd: 'scan' })).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(FakeWS.made.length).toBe(2);
    FakeWS.made[1].onopen();
    expect(got).toContainEqual({ type: 'link', up: true });
    FakeWS.made[1].onmessage({ data: '{"type":"state","connected":false}' });
    expect(got.at(-1).type).toBe('state');
    expect(link.send({ cmd: 'scan' })).toBe(true);
    expect(FakeWS.made[1].sent).toEqual(['{"cmd":"scan"}']);
    link.close();
    vi.useRealTimers();
  });
});
