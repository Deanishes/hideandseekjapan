import { useEffect, useRef, useState } from 'react';
import { playDepart, playTick } from './sound';

const SECONDS = 5;

/** Fuji, a castle, a torii, a pagoda and Tokyo Tower in line, and a shinkansen gliding in to stop at the platform.
 * The countdown shows it full size; the end of a hunt shows it small behind the result. */
export function RailScene({ className }: { className: string }) {
  return (
  <svg className={className} viewBox="0 0 800 150" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <g className="cd-sky" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <circle className="cd-sun" cx="455" cy="46" r="22" />
      {/* Fuji with its snow line */}
      <path d="M300 112 L410 30 Q418 24 426 30 L540 112" />
      <path d="M383 50 L396 58 L406 50 L418 60 L430 50 L441 58 L453 50" />
      {/* castle keep */}
      <path d="M70 112 V92 H120 V112 M62 92 L95 80 L128 92 M76 80 H114 V70 H76 Z M70 70 L95 60 L120 70 M85 60 H105 V52 H85 Z M80 52 L95 45 L110 52" />
      {/* torii */}
      <path d="M196 74 Q228 66 260 74 M202 84 H254 M210 76 V112 M246 76 V112 M228 74 V84" />
      {/* pagoda */}
      <path d="M630 112 V100 M670 112 V100 M616 100 H684 L650 90 Z M624 90 H676 L650 80 Z M630 80 H670 L650 70 Z M636 70 H664 L650 60 Z M650 60 V46" />
      {/* Tokyo tower */}
      <path d="M735 112 L748 40 L761 112 M738 96 H758 M742 72 H754 M748 40 V28" />
    </g>
    {/* platform, rails and catenary */}
    <g className="cd-rail">
      <path d="M0 128 H800" />
      <path className="cd-sleepers" d="M0 134 H800" />
      <path className="cd-poles" d="M0 107 H800" />
      <path className="cd-wire" d="M0 86 H800" />
    </g>
    {/* the train: two cars and a long nose, gliding in and braking at the platform */}
    <g className="cd-train">
      <g className="cd-trail">
        <path d="M-120 104 H-30 M-180 116 H-40 M-90 92 H-20" />
      </g>
      <path className="cd-car" d="M-246 100 H-6 V126 H-246 Z" />
      <path className="cd-car" d="M0 100 H176 C214 100 244 110 262 122 V126 H0 Z" />
      <path className="cd-win" d="M-236 108 H-16 M10 108 H170" />
      <path className="cd-stripe" d="M-246 119 H-6 M0 119 H252" />
      <path className="cd-pan" d="M-156 100 L-144 87 M-132 100 L-144 87 M-152 86 H-136" />
    </g>
  </svg>
  );
}

/** one split-flap character: the old face folds away over the top, the new one drops into the bottom */
function Flap({ value, prev }: { value: string; prev: string }) {
  return (
    <span className="cd-flap" aria-hidden="true">
      <span className="cd-half top"><b>{value}</b></span>
      <span className="cd-half bot"><b>{prev}</b></span>
      <span className="cd-half bot rm"><b>{value}</b></span>
      {value !== prev && (
        <>
          <span key={'a' + value} className="cd-half top fold"><b>{prev}</b></span>
          <span key={'b' + value} className="cd-half bot drop"><b>{value}</b></span>
        </>
      )}
    </span>
  );
}

/** "Game starts in 5": a departure-board countdown while a shinkansen pulls into the platform */
export default function Countdown({ from, fromJa, onDone }: { from: string; fromJa?: string; onDone: () => void }) {
  const [c, setC] = useState({ n: SECONDS, prev: SECONDS });
  const n = c.n;
  const [leaving, setLeaving] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const t = setInterval(() => setC((x) => (x.n > 0 ? { n: x.n - 1, prev: x.n } : x)), 1000);
    return () => clearInterval(t);
  }, []);
  // a tick for every number, the departure bell at 出発
  useEffect(() => { if (n > 0) playTick(n === 1); else playDepart(); }, [n]);
  useEffect(() => {
    if (n > 0) return;
    const a = setTimeout(() => setLeaving(true), 700);
    const b = setTimeout(() => done.current(), 1150);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [n <= 0]);  // eslint-disable-line react-hooks/exhaustive-deps

  const skip = () => { setLeaving(true); setTimeout(() => done.current(), 300); };
  useEffect(() => {
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape' || ev.key === 'Enter' || ev.key === ' ') skip(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);  // eslint-disable-line react-hooks/exhaustive-deps


  return (
    <div className={'cd' + (leaving ? ' out' : '')} role="dialog" aria-modal="true" aria-labelledby="cd-h">
      <button className="cd-skip" onClick={skip}>Skip</button>
      <div className="cd-board">
        <h2 id="cd-h">{n > 0 ? 'Game starts in' : 'Departing now'}</h2>
        {n > 0 ? (
          <Flap key={n} value={String(n)} prev={String(c.prev)} />
        ) : (
          <span className="cd-go" lang="ja" aria-hidden="true">出発</span>
        )}
        <span className="sr" aria-live="assertive">{n > 0 ? `${n}` : 'Go'}</span>
        <div className="cd-pips" aria-hidden="true">{Array.from({ length: SECONDS }, (_, i) => <i key={i} className={i < SECONDS - n ? 'on' : ''} />)}</div>
      </div>

      <RailScene className="cd-scene" />

      <p className="cd-from">Departing from <span className="cd-st">{from}</span>{fromJa && <span lang="ja" className="cd-ja"> {fromJa}</span>}</p>
    </div>
  );
}
