// The stamp book: every eki stamp collected on this device, grouped by region and prefecture.
import { useMemo, useState } from 'react';
import type { Engine } from '../engine/game';
import { stamps } from '../stamps';
import Icon from './Icon';
import StampArt, { REGION_INK } from './Stamp';
import '../home.css';

export default function StampBook({ engine, onExit }: { engine: Engine; onExit: () => void }) {
  const d = engine.data;
  const all = useMemo(() => stamps(), []);
  const [openPref, setOpenPref] = useState<number | null>(null);
  const groups = useMemo(() => {
    const totals = new Map<number, number>();
    for (const id of d.playable) totals.set(d.stations[id].pref, (totals.get(d.stations[id].pref) ?? 0) + 1);
    const got = new Map<number, number[]>();
    for (const k of Object.keys(all)) {
      const s = d.stations[Number(k)];
      if (!s) continue;
      const list = got.get(s.pref) ?? [];
      list.push(s.id);
      got.set(s.pref, list);
    }
    return d.meta.regions.map((name, r) => {
      const prefs = d.meta.prefs.map((p, i) => ({ i, p })).filter(({ p }) => p.region === r).map(({ p, i }) => ({
        i, en: p.en, ja: p.ja, total: totals.get(i) ?? 0,
        ids: (got.get(i) ?? []).sort((a, b) => (all[a].d < all[b].d ? -1 : all[a].d > all[b].d ? 1 : a - b)),
      }));
      return { r, name, prefs, n: prefs.reduce((a, p) => a + p.ids.length, 0), total: prefs.reduce((a, p) => a + p.total, 0) };
    });
  }, [d, all]);
  const count = Object.keys(all).filter((k) => d.stations[Number(k)]).length;
  const found = Object.values(all).filter((s) => s.f).length;
  return (
    <div className="home hx stampbook">
      <div className="wrap">
        <header className="hx-top">
          <button className="btn sm ghost" onClick={onExit}><Icon name="back" size={16} />Home</button>
          <span className="sb-sum">{count.toLocaleString('en')} stamps{found ? ` · ${found} found` : ''}</span>
        </header>
        <section className="sb-hero">
          <h1>Stamp book</h1>
          <p>Japanese stations keep an ink stamp for travellers to collect. Here you collect one for every station you ride to, a <b>発見 found</b> stamp where you catch the hider, and a <b>潜伏 hid</b> stamp where you hide in multiplayer. They stay on this device.</p>
        </section>
        {count === 0 && <p className="sb-empty">No stamps yet. Play today’s hunt and ride somewhere to collect your first.</p>}
        {groups.map((g) => (
          <section key={g.r} className="sb-region" style={{ '--ink-c': REGION_INK[g.r] } as React.CSSProperties} aria-labelledby={`sb-r${g.r}`}>
            <div className="sb-rhead">
              <h2 id={`sb-r${g.r}`}>{g.name}</h2>
              <span className="sb-count">{g.n} / {g.total.toLocaleString('en')}</span>
            </div>
            <div className="sb-bar" aria-hidden="true"><i style={{ width: `${g.total ? Math.max(g.n ? 1.5 : 0, (g.n / g.total) * 100) : 0}%` }} /></div>
            <ul className="sb-prefs">
              {g.prefs.map((p) => (
                <li key={p.i} className={p.ids.length ? 'has' : ''}>
                  <div className="sb-pref">
                    <span>{p.en} <span className="jp muted">{p.ja}</span></span>
                    <span className="sb-count">{p.ids.length} / {p.total}</span>
                  </div>
                  {p.ids.length > 0 && (
                    <div className="sb-grid">
                      {(openPref === p.i ? p.ids : p.ids.slice(0, 12)).map((id) => (
                        <figure key={id} className="sb-stamp" title={`${d.stations[id].en} · first ${all[id].d}${all[id].f ? ` · found the hider ${all[id].f}` : ''}${all[id].h ? ` · hid ${all[id].h}` : ''}`}>
                          <StampArt d={d} s={d.stations[id]} stamp={all[id]} size={104} />
                        </figure>
                      ))}
                      {p.ids.length > 12 && <button className="btn ghost sm sb-more" aria-expanded={openPref === p.i} onClick={() => setOpenPref(openPref === p.i ? null : p.i)}>{openPref === p.i ? 'Show fewer' : `+${p.ids.length - 12} more`}</button>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
