// The WebSocket to the backend (python -m backend). Reconnects on its own; tells subscribers when it
// goes up or down with {type:'link', up}. Each backend message gets _t, its receive time in seconds.
export const BACKEND_URL = 'ws://127.0.0.1:8765';

export function createLink({ url = BACKEND_URL, WebSocketImpl = globalThis.WebSocket, retryMs = 1000 } = {}) {
  const subs = new Set();
  let ws = null, open = false, closed = false, timer = null;
  const emit = (m) => subs.forEach((fn) => fn(m));

  function dial() {
    ws = new WebSocketImpl(url);
    ws.onopen = () => { open = true; emit({ type: 'link', up: true }); };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }       // one bad message never stops the stream
      m._t = performance.now() / 1000; m._at = Date.now();
      emit(m);
    };
    ws.onclose = () => {
      const was = open;
      open = false;
      if (was || !timer) emit({ type: 'link', up: false });
      if (!closed) timer = setTimeout(() => { timer = null; dial(); }, retryMs);
    };
  }
  dial();

  return {
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    send(cmd) {
      if (!open) return false;
      ws.send(JSON.stringify(cmd));
      return true;
    },
    close() { closed = true; clearTimeout(timer); ws?.close(); },
  };
}
