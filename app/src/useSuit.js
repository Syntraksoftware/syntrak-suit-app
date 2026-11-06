// One link and one store for the whole app. Pages re-render at most every 200 ms (5 Hz); the 3D stage
// reads the newest pose directly with getPose(), every frame, without re-rendering anything.
import { useSyncExternalStore } from 'react';
import { createLink } from './link.js';
import { reduce, initial } from './store.js';

const REFRESH_MS = 200;
let store = initial(), shown = store, link = null, pending = null;
const views = new Set();

function start() {
  if (link) return;
  link = createLink();
  link.subscribe((m) => {
    store = reduce(store, m);
    if (m.type === 'pose') {                      // poses at 20 Hz: let views catch up at 5 Hz
      if (!pending) pending = setTimeout(flush, REFRESH_MS);
    } else flush();
  });
}
function flush() {
  clearTimeout(pending); pending = null;
  shown = store;
  views.forEach((fn) => fn());
}

const subscribe = (fn) => { start(); views.add(fn); return () => views.delete(fn); };

export function useSuit(select = (s) => s) {
  return select(useSyncExternalStore(subscribe, () => shown));
}
export const getPose = () => store.pose;
export const send = (cmd) => (start(), link.send(cmd));

// tests: swap the store contents and notify views
export function __setStore(s) { store = s; flush(); }
