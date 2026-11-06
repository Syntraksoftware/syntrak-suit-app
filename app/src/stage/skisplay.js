// Copied from Telos src/skisplay.js @ fd96a87; keep in sync by hand.
// How far apart a pair of skis may point. The suit's foot sensors drift apart in heading,
// so a capture can aim the skis across each other when they ran side by side on snow.
export const MAX_SPLAY = 12; // deg. ponytail: fixed, hides a real snowplough; tune against AD's runs, or scale it by a drift estimate
const RAD = Math.PI / 180;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Headings as [x, z] unit vectors; past the limit each turns in equally, keeping their middle.
export function limitSplay(l, r, max = MAX_SPLAY) {
  const a = Math.atan2(l[0], l[1]), d = wrap(Math.atan2(r[0], r[1]) - a), limit = max * RAD;
  if (Math.abs(d) <= limit) return [l, r];
  const mid = a + d / 2, half = Math.sign(d) * limit / 2, at = (h) => [Math.sin(h), Math.cos(h)];
  return [at(mid - half), at(mid + half)];
}
