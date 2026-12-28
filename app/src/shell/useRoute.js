import { useSyncExternalStore } from 'react';
import { parseHash } from './routes.js';

const subscribe = (fn) => { addEventListener('hashchange', fn); return () => removeEventListener('hashchange', fn); };
const read = () => location.hash;

export function useRoute() {
  return parseHash(useSyncExternalStore(subscribe, read));
}

export function go(key, query = '') {
  location.hash = `#/${key}${query ? `?${query}` : ''}`;
}
