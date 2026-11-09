// SD card: the suit's recordings. Folders load when opened; a file's remark is fetched when it's
// selected; downloads run in the backend, so they keep going whatever page is open.
import { useEffect, useState } from 'react';
import { useSuit, send } from '../useSuit.js';
import { go } from '../shell/useRoute.js';
import { Fig, Tag, Empty } from '../ui.jsx';
import { folderInfo, sortFolders, sortFiles, taskText, taskFor } from '../sdfiles.js';

export const ROOT = '/sdcard/Syntrak_records';
const REMARK_MAX = 200;
const isDir = (item) => item.type === 'dir';

const STATE = { downloading: (t) => (t.total ? `${Math.round((100 * t.received) / t.total)}%` : '…'), completed: () => '✓ saved', failed: () => 'failed', pending: () => 'queued', paused: () => 'paused' };

function Tree({ path, files, open, sel, tasks, onOpen, onSelect, depth = 0 }) {
  const items = files[path] ?? [];
  const list = [...sortFolders(items.filter(isDir)), ...sortFiles(items.filter((i) => !isDir(i)))];
  return list.map((item) => {
    const full = `${path}/${item.name}`, dir = isDir(item);
    if (dir) {
      const { label, future } = folderInfo(item.name), n = files[full]?.length;
      return (
        <div key={full}>
          <div className={`trow dir${sel?.path === full ? ' sel' : ''}`} style={{ paddingLeft: 10 + depth * 18 }} onClick={() => onOpen(full)}>
            <span className="tgl">{open.has(full) ? '▾' : '▸'}</span>
            <span className="tname">{label}</span>
            {label !== item.name && <span className="traw">{item.name}</span>}
            {future && <span className="tag warn">clock wasn't synced</span>}
            <span className="k">{n == null ? '' : `${n} recording${n === 1 ? '' : 's'}`}</span>
          </div>
          {open.has(full) && <Tree path={full} files={files} open={open} sel={sel} tasks={tasks} onOpen={onOpen} onSelect={onSelect} depth={depth + 1} />}
        </div>
      );
    }
    const t = taskFor(tasks, full);
    return (
      <div key={full} className={`trow file${sel?.path === full ? ' sel' : ''}`} style={{ paddingLeft: 28 + depth * 18 }} onClick={() => onSelect(full)}>
        <span className="tname">{item.name}</span>
        {t && <span className={`tstate ${t.status}`}>{(STATE[t.status] ?? (() => t.status))(t)}</span>}
      </div>
    );
  });
}

export default function SdCard() {
  const { state, files, remark, downloads } = useSuit((s) => s);
  const on = !!state?.connected;
  const [open, setOpen] = useState(new Set()), [sel, setSel] = useState(null), [note, setNote] = useState('');
  const [refreshing, setRefreshing] = useState(null);      // the root listing we're waiting to see replaced
  const [updated, setUpdated] = useState(null), [asking, setAsking] = useState(false);   // asking: confirm a delete
  useEffect(() => { if (on) send({ cmd: 'list_dir', path: ROOT }); }, [on]);
  useEffect(() => { if (remark && remark.path === sel?.path) setNote(remark.text); }, [remark, sel]);
  useEffect(() => {
    if (refreshing && files[ROOT] !== refreshing) { setRefreshing(null); setUpdated(new Date().toTimeString().slice(0, 8)); }
  }, [files, refreshing]);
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
  // Tauri's window has no window.confirm (it answers "no" at once), so the question is asked in the page
  const del = () => {
    send({ cmd: 'delete', path: sel.path, dir: sel.dir });
    setAsking(false);
    setSel(null);
    refresh();                                              // show it gone
  };
  const tasks = downloads?.tasks ?? [];
  // one row per file, newest download first (a retry adds a new task for the same file)
  const shown = [...new Set(tasks.map((t) => t.remote))].reverse().map((r) => taskFor(tasks, r));
  return (
    <div className="page">
      <div className="sub">
        <Tag>{ROOT}</Tag>
        {refreshing ? <Tag>Refreshing…</Tag> : updated && <Tag>{`Updated ${updated}`}</Tag>}
        <span className="grow" />
        {asking && sel ? (
          <span className="ask">
            <b>{`Delete ${sel.path.split('/').pop()} from the suit?`}</b><span className="hint">This can't be undone.</span>
            <button type="button" onClick={() => setAsking(false)}>Cancel</button>
            <button type="button" className="primary danger-fill" onClick={del}>Delete it</button>
          </span>
        ) : (
          <>
            <button type="button" disabled={!on || !!refreshing} onClick={refresh}>Refresh</button>
            <button type="button" className="danger" disabled={!on || !sel} onClick={() => setAsking(true)}>Delete</button>
          </>
        )}
        <button type="button" className="primary" disabled={!on || !sel || sel.dir || ['downloading', 'pending'].includes(taskFor(tasks, sel.path)?.status)} onClick={() => send({ cmd: 'download', path: sel.path })}>Download</button>
      </div>
      <div className={`sd-ws pad${on || shown.length ? '' : ' solo'}`}>
        {!on ? (
          <div className="sd-empty">
            <Empty glyph="▤" title="The SD card is on the suit"
              action={<button type="button" className="primary" onClick={() => go('connect')}>Open Connect</button>}>
              Connect the suit to see its recordings and download them. Downloads you've started carry on.
            </Empty>
          </div>
        ) : (
          <Fig no="ON THE SUIT" ti={files[ROOT] ? `${files[ROOT].length} FOLDERS` : ''}>
            {!files[ROOT] ? <p className="hint">Reading the SD card…</p>
              : <div className="tree"><Tree path={ROOT} files={files} open={open} sel={sel} tasks={tasks} onOpen={openDir} onSelect={selectFile} /></div>}
          </Fig>
        )}
        {(on || shown.length > 0) && <div className="sd-side">
          {on && <Fig no={sel ? sel.path.split('/').pop().toUpperCase() : 'NOTHING SELECTED'} ti={sel?.dir ? 'FOLDER' : sel ? 'RECORDING' : ''}>
            {sel && !sel.dir ? (
              <>
                <div className="bl">{`REMARK · ${note.length} OF ${REMARK_MAX}`}</div>
                <textarea className="remark" maxLength={REMARK_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for this recording" />
                <button type="button" disabled={!on} onClick={() => send({ cmd: 'save_remark', path: sel.path, text: note })}>Save remark</button>
              </>
            ) : <p className="hint">{sel ? 'Open it to see its recordings' : 'Pick a recording to download or annotate it'}</p>}
          </Fig>}
          <Fig no="DOWNLOADS" ti={tasks.length ? `${tasks.filter((t) => t.status === 'downloading').length} RUNNING` : ''}
            foot={downloads?.dir ? <span className="hint">{`Saved to ${downloads.dir}`}</span> : null}>
            {!shown.length ? <p className="hint">Nothing downloaded yet</p> : shown.map((t) => {
              const name = t.remote.split('/').pop();
              const pct = t.status === 'completed' ? 100 : t.total ? Math.round((100 * t.received) / t.total) : null;
              const act = t.status === 'downloading' ? ['Pause', 'pause_download'] : ['paused', 'failed'].includes(t.status) ? ['Resume', 'resume_download'] : null;
              return (
                <div key={t.remote} className={`dl ${t.status}`}>
                  <div className="dlh">
                    <span className="pct">{pct == null ? '·' : `${pct}%`}</span>
                    <div className="dlw"><b>{name}</b><span className="k">{t.remote.split('/').slice(-2, -1)[0]}</span><div className="dlt">{taskText(t)}</div></div>
                    {act && (
                      <button type="button" className="sm" aria-label={`${act[0]} ${name}`} disabled={!on} onClick={() => send({ cmd: act[1], path: t.remote })}>{act[0]}</button>
                    )}
                  </div>
                </div>
              );
            })}
          </Fig>
        </div>}
      </div>
    </div>
  );
}
