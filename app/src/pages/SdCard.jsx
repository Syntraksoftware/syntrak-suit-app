// SD card: the suit's recordings, one row each, saved whole (every file and the calibration it used) with one press.
// Over the USB cable when the watch is on one, else Bluetooth: the backend picks. Saves run there, so they keep going
// whatever page is open.
import { useEffect, useRef, useState } from 'react';
import { useSuit, send } from '../useSuit.js';
import { go } from '../shell/useRoute.js';
import Solved from './Solved.jsx';
import { isHubOs } from '../hubos.js';
import { Fig, Tag, Row, Empty } from '../ui.jsx';
import { folderInfo, sortFolders, sortRecs, recLabel, isSaved, fmtBytes, taskText, taskFor } from '../sdfiles.js';

export const ROOT = '/sdcard/Syntrak_records';
const REMARK_MAX = 200;
const CLOSING_MS = 1500;       // after a stop the suit is still closing its files
const isDir = (item) => item.type === 'dir';
const save = (path) => send({ cmd: 'save', path });
const pctOf = (t) => (t.total ? Math.round((100 * t.received) / t.total) : null);

/** The right end of a recording's row: what to do next, or how far it is. */
function State({ item, path, t, can }) {
  const label = recLabel(item.name);
  if (isSaved(item, t)) return <span className="tstate completed">✓ saved</span>;
  if (t && ['downloading', 'pending'].includes(t.status)) return <span className="tstate downloading">{t.status === 'pending' ? 'queued' : t.total ? `${pctOf(t)}%` : '…'}</span>;
  return (
    <>
      {t && <span className={`tstate ${t.status}`}>{t.status}</span>}
      <button type="button" className={`sm${t ? '' : ' right'}`} disabled={!can} aria-label={`${t ? 'Resume' : 'Save'} ${label}`}
        onClick={(e) => { e.stopPropagation(); save(path); }}>{t ? 'Resume' : 'Save'}</button>
    </>
  );
}

function Folder({ item, files, open, sel, tasks, can, onOpen, onSelect }) {
  const path = `${ROOT}/${item.name}`, { label, future } = folderInfo(item.name), isOpen = open.has(path);
  const recs = files[path] && sortRecs(files[path].filter((i) => !isDir(i)));
  const left = (recs ?? []).filter((r) => { const t = taskFor(tasks, `${path}/${r.name}`); return !isSaved(r, t) && !['downloading', 'pending'].includes(t?.status); });
  return (
    <div>
      <div className="trow dir" onClick={() => onOpen(path)}>
        <span className="tgl">{isOpen ? '▾' : '▸'}</span>
        <span className="tname">{label === 'CAL' ? 'Calibrations' : label}</span>
        {future && <span className="tag warn">clock wasn't synced</span>}
        <span className="k">{recs ? `${recs.length} recording${recs.length === 1 ? '' : 's'}` : ''}</span>
        {isOpen && left.length > 1 && <button type="button" className="sm" disabled={!can}
          onClick={(e) => { e.stopPropagation(); left.forEach((r) => save(`${path}/${r.name}`)); }}>{`Save all ${left.length}`}</button>}
      </div>
      {isOpen && (recs ?? []).map((r) => {
        const full = `${path}/${r.name}`;
        return (
          <div key={full} className={`trow rec${sel?.path === full ? ' sel' : ''}`} onClick={() => onSelect(full, r)}>
            <span className="tname">{recLabel(r.name)}</span>
            <span className="traw">{r.size == null ? r.files.map((f) => f.split('.').pop()).join(' · ') : fmtBytes(r.size)}</span>
            <State item={r} path={full} t={taskFor(tasks, full)} can={can} />
          </div>
        );
      })}
    </div>
  );
}

export default function SdCard() {
  const s = useSuit((x) => x), { state, files, remark, downloads, solves } = s;
  const linked = !!state?.connected, usb = !!downloads?.usb, on = linked || usb, rec = !!state?.recording, hub = isHubOs(s);
  const [open, setOpen] = useState(new Set()), [sel, setSel] = useState(null), [note, setNote] = useState('');
  const [refreshing, setRefreshing] = useState(null);      // the root listing we're waiting to see replaced
  const [updated, setUpdated] = useState(null), [asking, setAsking] = useState(false);   // asking: confirm a delete
  const list = (retry) => { for (const path of [ROOT, ...open]) send({ cmd: 'list_dir', path, ...(retry && { retry }) }); };
  const wasRec = useRef(false);
  useEffect(() => {                                        // the suit lists nothing while it records: ask once it has stopped
    const stopped = wasRec.current;
    wasRec.current = rec;
    if (!on || rec) return undefined;
    if (!stopped) { list(); return undefined; }
    const t = setTimeout(list, CLOSING_MS);
    return () => clearTimeout(t);
  }, [on, usb, rec]);
  useEffect(() => { if (remark && remark.path === sel?.ask) setNote(remark.text); }, [remark, sel]);
  useEffect(() => {
    if (refreshing && files[ROOT] !== refreshing) { setRefreshing(null); setUpdated(new Date().toTimeString().slice(0, 8)); }
  }, [files, refreshing]);
  useEffect(() => {                                        // a lost reply mustn't leave the button stuck
    if (!refreshing) return undefined;
    const t = setTimeout(() => setRefreshing(null), 5000);
    return () => clearTimeout(t);
  }, [refreshing]);

  // Refresh: the root and every folder that's open, so a delete or a new recording shows everywhere
  const refresh = () => { setRefreshing(files[ROOT] ?? []); list(true); };
  const openDir = (path) => {
    const n = new Set(open);
    if (n.has(path)) n.delete(path); else { n.add(path); send({ cmd: 'list_dir', path }); }
    setOpen(n);
  };
  const select = (path, item) => {
    const dir = path.slice(0, path.lastIndexOf('/')), name = item.files.find((f) => f.endsWith('.bvh')) ?? item.files[0];
    setSel({ path, item, ask: `${dir}/${name}` }); setNote(''); setAsking(false);
    if (linked) send({ cmd: 'select', path: `${dir}/${name}` });
  };
  // Tauri's window has no window.confirm (it answers "no" at once), so the question is asked in the page
  const del = () => {
    const dir = sel.path.slice(0, sel.path.lastIndexOf('/'));
    sel.item.files.forEach((f) => send({ cmd: 'delete', path: `${dir}/${f}`, dir: false }));
    setAsking(false);
    setSel(null);
    refresh();                                              // show it gone
  };
  const tasks = downloads?.tasks ?? [], shown = [...tasks].reverse();
  const side = on || shown.length > 0 || solves?.recs.length > 0;
  const task = sel && taskFor(tasks, sel.path), saved = sel && isSaved(sel.item, task);
  return (
    <div className="page">
      <div className="sub">
        {on && <Tag tone={usb ? 'ok' : undefined}>{usb ? 'USB cable' : 'Bluetooth'}</Tag>}
        {on && !usb && <span className="hint">A USB cable from the watch to this Mac works too</span>}
        {refreshing ? <Tag>Refreshing…</Tag> : updated && <Tag>{`Updated ${updated}`}</Tag>}
        <span className="grow" />
        <button type="button" disabled={!on || rec || !!refreshing} onClick={refresh}>Refresh</button>
      </div>
      <div className={`sd-ws pad${side ? '' : ' solo'}`}>
        {!on ? (
          <div className="sd-empty">
            <Empty glyph="▤" title="The SD card is on the suit"
              action={<button type="button" className="primary" onClick={() => go('connect')}>Open Connect</button>}>
              Connect over Bluetooth, or plug the watch into the Mac, to see its recordings and save them.
            </Empty>
          </div>
        ) : (
          <Fig no="ON THE SUIT" ti={files[ROOT] ? `${files[ROOT].filter(isDir).length} FOLDERS` : ''}>
            {rec && <p className="hint">Recording: files can be read once you stop.</p>}
            {!files[ROOT] ? !rec && <p className="hint">Reading the SD card…</p>
              : <div className="tree">{sortFolders(files[ROOT].filter(isDir)).map((f) => (
                <Folder key={f.name} item={f} files={files} open={open} sel={sel} tasks={tasks} can={!rec} onOpen={openDir} onSelect={select} />
              ))}</div>}
          </Fig>
        )}
        {side && <div className="sd-side">
          {on && <Fig no={sel ? recLabel(sel.item.name) : 'NOTHING SELECTED'} ti={sel ? 'RECORDING' : ''}>
            {!sel ? <p className="hint">Pick a recording to see what is in it</p> : (
              <>
                <Row k="Files">{sel.item.files.map((f) => f.split('.').pop()).join(' · ')}</Row>
                <Row k="On this Mac" tone={saved ? 'ok' : 'k'}>{saved ? 'saved' : 'not yet'}</Row>
                {hub ? note && <pre className="des">{note}</pre> : linked && (
                  <>
                    <div className="bl">{`REMARK · ${note.length} OF ${REMARK_MAX}`}</div>
                    <textarea className="remark" maxLength={REMARK_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for this recording" />
                  </>
                )}
                {asking ? (
                  <div className="ask" role="alert">
                    <b>Delete it from the suit?</b>
                    <button type="button" onClick={() => setAsking(false)}>Cancel</button>
                    <button type="button" className="primary danger-fill" onClick={del}>Delete it</button>
                  </div>
                ) : (
                  <div className="acts">
                    {saved && <button type="button" onClick={() => send({ cmd: 'reveal', path: sel.path })}>Show in Finder</button>}
                    {linked && !hub && <button type="button" onClick={() => send({ cmd: 'save_remark', path: sel.ask, text: note })}>Save remark</button>}
                    {linked && !hub && <button type="button" className="danger" onClick={() => setAsking(true)}>Delete</button>}
                  </div>
                )}
              </>
            )}
          </Fig>}
          <Fig no="SAVING" ti={tasks.length ? `${tasks.filter((t) => ['downloading', 'pending'].includes(t.status)).length} TO GO` : ''}
            foot={downloads?.dir ? <span className="hint">{`Saved to ${downloads.dir}`}</span> : null}>
            {!shown.length ? <p className="hint">Nothing saved since the app opened</p> : shown.map((t) => {
              const name = recLabel(t.remote.split('/').pop()), pct = t.status === 'completed' ? 100 : pctOf(t);
              const act = t.status === 'downloading' && t.via === 'bluetooth' ? ['Pause', 'pause_download']
                : ['paused', 'failed'].includes(t.status) ? ['Resume', 'save'] : t.status === 'completed' ? ['Show', 'reveal'] : null;
              return (
                <div key={t.remote} className={`dl ${t.status}`}>
                  <div className="dlh">
                    <span className="pct">{pct == null ? '·' : `${pct}%`}</span>
                    <div className="dlw"><b>{name}</b><span className="k">{t.remote.split('/').slice(-2, -1)[0]}</span><div className="dlt">{taskText(t)}</div></div>
                    {act && (
                      <button type="button" className="sm" aria-label={`${act[0]} ${name}`} disabled={act[1] !== 'reveal' && (!on || rec)} onClick={() => send({ cmd: act[1], path: t.remote })}>{act[0]}</button>
                    )}
                  </div>
                </div>
              );
            })}
          </Fig>
          {solves && <Solved solves={solves} />}
        </div>}
      </div>
    </div>
  );
}
