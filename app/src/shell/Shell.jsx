// The frame, in Telos's own classes (ui.css): rail · topbar · place.
import { ROUTES, crumb } from './routes.js';
import { go } from './useRoute.js';

function Item({ r, on }) {
  const n = ROUTES.indexOf(r) + 1;   // its number key (App.jsx tabKey)
  return (
    <button type="button" className={`ri${on ? ' on' : ''}`} title={`${r.label} · press ${n}`} onClick={() => go(r.key)}>
      <b>{r.glyph}</b><span>{r.label}</span>
    </button>
  );
}

export default function Shell({ route, chip, children }) {
  const top = ROUTES.filter((r) => !r.bottom), bottom = ROUTES.filter((r) => r.bottom);
  const [group, label] = crumb(route);
  let lastGroup = null;
  return (
    <div className="app">
      <nav className="rail">
        <span className="rlogo"><img src="/brand/syntrak-horizontal.png" alt="Syntrak" /></span>
        {top.map((r) => {
          const head = r.group !== lastGroup ? <div className="rh" key={`h-${r.group}`}>{r.group}</div> : null;
          lastGroup = r.group;
          return [head, <Item key={r.key} r={r} on={r.key === route} />];
        })}
        <div className="rsp" />
        {bottom.map((r) => <Item key={r.key} r={r} on={r.key === route} />)}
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
