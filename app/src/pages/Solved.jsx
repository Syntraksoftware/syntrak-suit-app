// The recordings saved on this Mac and how our solver did on each (backend/files/solver.py). Needs no suit: they are here.
import { send } from '../useSuit.js';
import { go } from '../shell/useRoute.js';
import { Fig, Tag } from '../ui.jsx';
import { recLabel, solveText } from '../sdfiles.js';

const TONE = { green: 'ok', yellow: 'warn', red: 'bad' };

export default function Solved({ solves }) {
  const { recs, problem, takes } = solves, busy = recs.filter((r) => ['solving', 'queued'].includes(r.status)).length;
  return (
    <Fig no="OUR SOLVER" ti={busy ? `${busy} TO GO` : ''}
      foot={<span className="hint">{`Solved files go to ${takes}. The watch's own .bvh stays as it was saved. A recording saved later can improve the others of its day: solve those again.`}</span>}>
      {problem && <div role="alert"><p className="hint">{problem}</p><button type="button" className="sm" onClick={() => go('settings')}>Open Settings</button></div>}
      {!recs.length ? <p className="hint">A recording is solved once it is saved</p> : recs.map((r) => {
        const [day, stem] = r.rec.split('/'), name = recLabel(stem);
        return (
          <div key={r.rec} className={`dl ${r.status}`}>
            <div className="dlh">
              <div className="dlw"><b>{name}</b><span className="k">{day}</span><div className="dlt">{solveText(r)}</div></div>
              {r.light && <Tag tone={TONE[r.light]}>{r.light}</Tag>}
            </div>
            {r.why.length > 0 && <details className="hint"><summary>{`Why ${r.light}: ${r.why.length} reason${r.why.length === 1 ? '' : 's'}`}</summary><ul>{r.why.map((w) => <li key={w}>{w}</li>)}</ul></details>}
            {!['solving', 'queued'].includes(r.status) && (
              <div className="acts">
                {r.file && <button type="button" className="sm" aria-label={`Show solved ${name}`} onClick={() => send({ cmd: 'reveal_solved', path: r.rec })}>Show solved file</button>}
                <button type="button" className="sm" disabled={!!problem} aria-label={`${r.status === 'unsolved' ? 'Solve' : 'Solve again'} ${name}`}
                  onClick={() => send({ cmd: 'solve', path: r.rec })}>{r.status === 'unsolved' ? 'Solve' : 'Solve again'}</button>
              </div>
            )}
          </div>
        );
      })}
    </Fig>
  );
}
