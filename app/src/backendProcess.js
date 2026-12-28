// Start the Python backend with the app. In the Tauri window: if nothing answers on the backend port,
// run the repo's `python -m backend` (the only command the shell capability allows) and stop it when the
// window closes. In a plain browser (npm run dev) there's no way to spawn, so it only probes.
import { BACKEND_URL } from './link.js';

/** 'running' (was already up) | 'started' (we started it and it answered) | 'failed'. */
export async function ensureBackend({ probe, spawn, everyMs = 500, waitMs = 30000 }) {
  if (await probe()) return 'running';
  if (!spawn) return 'failed';
  await spawn();
  for (let waited = 0; waited < waitMs; waited += everyMs) {
    await new Promise((r) => setTimeout(r, everyMs));
    if (await probe()) return 'started';
  }
  return 'failed';
}

/** A WebSocket that opens within `ms` means the backend is up. */
export function probeBackend(ms = 800) {
  return new Promise((resolve) => {
    let ws;
    const done = (ok) => { clearTimeout(t); try { ws?.close(); } catch { /* already closed */ } resolve(ok); };
    const t = setTimeout(() => done(false), ms);
    try { ws = new WebSocket(BACKEND_URL); } catch { done(false); return; }
    ws.onopen = () => done(true);
    ws.onerror = () => done(false);
  });
}

/** In Tauri, dev only (the packaged app's Rust side starts its own copy: src-tauri/src/lib.rs): spawn the backend from the repo root (__REPO_ROOT__, set by vite.config.js) and kill it on close. */
export async function tauriSpawn() {
  if (import.meta.env.PROD) return;
  const { Command } = await import('@tauri-apps/plugin-shell');
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const child = await Command.create('backend', ['-c', 'exec .venv/bin/python -m backend'], { cwd: __REPO_ROOT__ }).spawn();
  getCurrentWindow().onCloseRequested(async () => { await child.kill(); });
}

export const inTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
