// One link and one store for the whole app. Pages re-render at most every 200 ms (5 Hz); the 3D stage
// reads the newest pose directly with getPose(), every frame, without re-rendering anything.
import { createContext, useContext, useRef, useSyncExternalStore } from 'react';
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
    if (m.type === 'pose' || m.type === 'live_pose') {   // poses at 20 Hz: let views catch up at 5 Hz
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

// Is this hook's page the one on screen? Kept-alive tabs that are hidden get false: their hooks keep
// returning the last snapshot, so React doesn't re-render them on every update; shown again, they catch up.
export const PageActive = createContext(true);

export function useSuit(select = (s) => s) {
  const active = useContext(PageActive), last = useRef(shown);
  if (active) last.current = shown;
  return select(useSyncExternalStore(subscribe, () => (active ? shown : last.current)));
}
export const getPose = () => store.pose;
export const getSensors = () => store.sensors;
export const getLivePose = () => store.livePose;
export const send = (cmd) => (start(), link.send(cmd));
/** App-side changes to the store (dismissing a toast), through the same reducer as backend messages. */
export function dispatch(m) { store = reduce(store, m); flush(); }

// tests: swap the store contents and notify views
export function __setStore(s) { store = s; flush(); }
