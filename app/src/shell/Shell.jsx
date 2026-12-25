// The frame, in Telos's own classes (ui.css): rail · topbar · place.
import { ROUTES, crumb } from './routes.js';
import { go } from './useRoute.js';
import { useSuit } from '../useSuit.js';
import { railStatus } from './railStatus.js';
import { onWatch } from '../hubos.js';

function Item({ r, on, st }) {
  const n = ROUTES.indexOf(r) + 1;   // its number key (App.jsx tabKey)
  const { tone, pulse, badge, glyph } = st;
  return (
    <button type="button" className={`ri${on ? ' on' : ''}`} title={`${r.label} · press ${n}`} aria-label={badge ? `${r.label}, ${badge}` : r.label}
      data-tone={tone ?? undefined} onClick={() => go(r.key)}>
      <b className={pulse ? 'pulse' : undefined} aria-hidden="true">{glyph}</b><span>{r.label}</span>
      {badge && <i className="v" aria-hidden="true">{badge}</i>}
    </button>
  );
}

export default function Shell({ route, chip, children }) {
  const s = useSuit((x) => x), rail = railStatus(s);   // re-renders at the store's 5 Hz, enough for the REC clock
  const top = ROUTES.filter((r) => !r.bottom && (r.key !== 'calibrate' || onWatch(s))), bottom = ROUTES.filter((r) => r.bottom);
  const [group, label] = crumb(route);
  let lastGroup = null;
  return (
    <div className="app">
      <nav className="rail">
        <span className="rlogo"><img src="/brand/syntrak-horizontal.png" alt="Syntrak" /></span>
        {top.map((r) => {
          const head = r.group !== lastGroup ? <div className="rh" key={`h-${r.group}`}>{r.group}</div> : null;
          lastGroup = r.group;
          return [head, <Item key={r.key} r={r} on={r.key === route} st={rail[r.key]} />];
        })}
        <div className="rsp" />
        {bottom.map((r) => <Item key={r.key} r={r} on={r.key === route} st={rail[r.key]} />)}
      </nav>
      <header className="top">
        <span className="crumb">{group}<span className="crs">›</span><b>{label}</b></span>
        <span className="grow" />
        {chip}
      </header>
      <main className="place">{children}</main>
    </div>
  );
}
