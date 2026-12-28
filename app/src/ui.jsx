// Building blocks in Telos's own classes (ui.css .fig/.fh/.fb/.ff) plus the sub-bar pieces (suit.css).
export function Fig({ no, ti, foot, className = '', children, ...rest }) {
  return (
    <section className={`fig ${className}`} {...rest}>
      <div className="fh"><span className="no">{no}</span>{ti && <span className="ti">{ti}</span>}</div>
      <div className="fb">{children}</div>
      {foot && <div className="ff">{foot}</div>}
    </section>
  );
}

export const Tag = ({ tone, children }) => <span className={`tag${tone ? ` ${tone}` : ''}`}>{children}</span>;

export function Seg({ options, value, onChange }) {
  return (
    <span className="seg2">
      {options.map(([v, label]) => (
        <button type="button" key={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </span>
  );
}

/** A figure: small-caps label over a large number. value null → "·" (never a made-up number). */
export function Big({ label, value, unit, tone, ...rest }) {
  return (
    <div className="bigfig" {...rest}>
      <div className="bl">{label}</div>
      <div className={`big${tone ? ` ${tone}` : ''}${value == null ? ' k' : ''}`}>{value ?? "·"}{unit && value != null && <small>{unit}</small>}</div>
    </div>
  );
}

export const Row = ({ k, children, tone, ...rest }) => (
  <div className="kv" {...rest}><span>{k}</span><b className={tone}>{children ?? '·'}</b></div>
);

export const LOW_BATTERY = 20;
/** The volts beside the percent: they can be checked with a multimeter, the percent is read off a typical curve. */
export const BatteryVolts = ({ dev }) => {
  const low = dev?.battery != null && dev.battery < LOW_BATTERY;
  return <Row k="Battery voltage" tone={low ? 'bad' : undefined}>{dev?.battery_v ? `${dev.battery_v.toFixed(2)} V${low ? ', charge now' : ''}` : null}</Row>;
};

/** The page has nothing to show yet: one line on why, one way forward. */
export const Empty = ({ glyph, title, children, action }) => (
  <div className="blank"><span className="ic">{glyph}</span><b>{title}</b><small>{children}</small>{action}</div>
);

/** Sensor ids that reported recently, from the backend's sensors message. */
export const onlineSet = (sensors) => new Set(Object.entries(sensors?.sensors ?? {}).filter(([, s]) => s.online).map(([k]) => Number(k)));
