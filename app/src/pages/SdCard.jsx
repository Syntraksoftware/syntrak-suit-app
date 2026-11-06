// SD card: the suit's recordings. Folders load when opened; a file's remark is fetched when it's
// selected; downloads run in the backend, so they keep going whatever page is open.
import { useEffect, useState } from 'react';
import { useSuit, send } from '../useSuit.js';
import { Fig, Tag, Row } from '../ui.jsx';

export const ROOT = '/sdcard/Syntrak_records';
const REMARK_MAX = 200;
const isDir = (item) => item.type === 'dir';

function Tree({ path, files, open, sel, onOpen, onSelect, depth = 0 }) {
  return (files[path] ?? []).map((item) => {
    const full = `${path}/${item.name}`, dir = isDir(item);
    return (
      <div key={full}>
        <div className={`trow${sel?.path === full ? ' sel' : ''}`} style={{ paddingLeft: 10 + depth * 18 }}
          onClick={() => (dir ? onOpen(full) : onSelect(full, false))}>
          <span className="tgl">{dir ? (open.has(full) ? '▾' : '▸') : ''}</span>
          <span>{item.name}</span>
          {dir && files[full] && <span className="k">{`${files[full].length} files`}</span>}
        </div>
        {dir && open.has(full) && <Tree path={full} files={files} open={open} sel={sel} onOpen={onOpen} onSelect={onSelect} depth={depth + 1} />}
      </div>
    );
  });
}

export default function SdCard() {
  const { state, files, remark, downloads } = useSuit((s) => s);
  const on = !!state?.connected;
  const [open, setOpen] = useState(new Set()), [sel, setSel] = useState(null), [note, setNote] = useState('');
  const [refreshing, setRefreshing] = useState(null);      // the root listing we're waiting to see replaced
  useEffect(() => { if (on) send({ cmd: 'list_dir', path: ROOT }); }, [on]);
  useEffect(() => { if (remark && remark.path === sel?.path) setNote(remark.text); }, [remark, sel]);
  useEffect(() => { if (refreshing && files[ROOT] !== refreshing) setRefreshing(null); }, [files, refreshing]);
  useEffect(() => {                                        // a lost reply mustn't leave the button stuck
    if (!refreshing) return undefined;
    const t = setTimeout(() => setRefreshing(null), 5000);
    return () => clearTimeout(t);
  }, [refreshing]);

  // Refresh: the root and every folder that's open, so a delete or a new recording shows everywhere
  const refresh = () => {
    setRefreshing(files[ROOT] ?? []);
    for (const path of [ROOT, ...open]) send({ cmd: 'list_dir', path });
  };

  const openDir = (path) => {
    const n = new Set(open);
    if (n.has(path)) n.delete(path); else { n.add(path); send({ cmd: 'list_dir', path }); }
    setOpen(n);
    setSel({ path, dir: true });
  };
  const selectFile = (path) => { setSel({ path, dir: false }); setNote(''); send({ cmd: 'select', path }); };
  const del = () => {
    if (sel && window.confirm(`Delete ${sel.path} from the suit? This can't be undone.`)) send({ cmd: 'delete', path: sel.path, dir: sel.dir });
  };
  const tasks = downloads?.tasks ?? [];
  return (
    <div className="page">
      <div className="sub">
        <Tag>{ROOT}</Tag>
        {refreshing && <Tag>Refreshing…</Tag>}
        <span className="grow" />
        <button type="button" disabled={!on || !!refreshing} onClick={refresh}>Refresh</button>
        <button type="button" className="danger" disabled={!on || !sel} onClick={del}>Delete</button>
        <button type="button" className="primary" disabled={!on || !sel || sel.dir} onClick={() => send({ cmd: 'download', path: sel.path })}>Download</button>
      </div>
      <div className="sd-ws pad">
        <Fig no="ON THE SUIT" ti={on && files[ROOT] ? `${files[ROOT].length} FOLDERS` : ''}>
          {!on ? <p className="hint">Connect a suit first</p>
            : !files[ROOT] ? <p className="hint">Reading the SD card…</p>
              : <div className="tree"><Tree path={ROOT} files={files} open={open} sel={sel} onOpen={openDir} onSelect={selectFile} /></div>}
        </Fig>
        <div className="sd-side">
          <Fig no={sel ? sel.path.split('/').pop().toUpperCase() : 'NOTHING SELECTED'} ti={sel?.dir ? 'FOLDER' : sel ? 'RECORDING' : ''}>
            {sel && !sel.dir ? (
              <>
                <div className="bl">{`REMARK · ${note.length} OF ${REMARK_MAX}`}</div>
                <textarea className="remark" maxLength={REMARK_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for this recording" />
                <button type="button" disabled={!on} onClick={() => send({ cmd: 'save_remark', path: sel.path, text: note })}>Save remark</button>
              </>
            ) : <p className="hint">{sel ? 'Open it to see its recordings' : 'Pick a recording to download or annotate it'}</p>}
          </Fig>
          <Fig no="DOWNLOADS" ti={tasks.length ? `${tasks.filter((t) => t.status === 'downloading').length} RUNNING` : ''}
            foot={downloads?.dir ? <span className="hint">{`Saved to ${downloads.dir}`}</span> : null}>
            {!tasks.length ? <p className="hint">Nothing downloaded yet</p> : tasks.map((t) => (
              <div key={t.remote} className="dl">
                <Row k={t.remote.split('/').slice(-2).join('/')} tone={t.status === 'failed' ? 'warn' : t.status === 'completed' ? 'ok' : undefined}>{t.status}</Row>
                <div className="prog"><i style={{ width: `${t.total ? (100 * t.received) / t.total : 0}%` }} /></div>
              </div>
            ))}
          </Fig>
        </div>
      </div>
    </div>
  );
}
