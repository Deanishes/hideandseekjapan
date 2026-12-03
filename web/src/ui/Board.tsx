// "Today's board" on the daily end screen: opt-in, best-effort, read from the public relays.
import { useEffect, useRef, useState } from 'react';
import { DailyBoard, NAME_MAX, beatPercent, localPlayer, markPosted, postedDates, saveLocalPlayer, type BoardEntry, type BoardStatus } from '../board';
import { fmtTime } from '../engine/data';
import { ColorPicker, Dot, colorOf } from './Colors';
import Icon from './Icon';

interface Mine { final: number; asks: number; rides: number }

export default function TodaysBoard({ date, perfect, mine, isToday, startOpen = false }: { date: string; perfect: number; mine: Mine | null; isToday: boolean; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [entries, setEntries] = useState<BoardEntry[]>([]);
  const [st, setSt] = useState<BoardStatus>({ connected: 0, total: 0, loading: true });
  const [me, setMe] = useState(localPlayer);
  const [posted, setPosted] = useState(() => !!postedDates()[date]);
  const board = useRef<DailyBoard | null>(null);
  useEffect(() => {
    if (!open) return;
    const b = new DailyBoard(date, perfect, (e, s) => { setEntries(e); setSt(s); });
    board.current = b;
    return () => { b.close(); board.current = null; };
  }, [open, date, perfect]);
  const title = isToday ? 'Today’s board' : 'Board for this day';
  if (!open) {
    return (
      <div className="lb lb-closed">
        <button className="btn" onClick={() => setOpen(true)}><Icon name="users" size={18} />{title}</button>
        <span className="small muted">See how others did{mine ? ', and post your time if you like' : ''}.</span>
      </div>
    );
  }
  const post = () => {
    if (!mine || !board.current) return;
    const p = { ...me, name: me.name.trim().slice(0, NAME_MAX), color: colorOf(me.color) };
    saveLocalPlayer(p);
    board.current.post({ id: p.id, name: p.name, color: p.color, final: mine.final, asks: mine.asks, rides: mine.rides, at: Date.now() });
    markPosted(date);
    setPosted(true);
  };
  const pct = mine ? beatPercent(entries, me.id, mine.final) : null;
  const top = entries.slice(0, 10);
  const myRank = entries.findIndex((e) => e.id === me.id);
  return (
    <section className="lb" aria-labelledby="lb-title">
      <div className="lb-head">
        <h4 id="lb-title">{title}</h4>
        <span className="small muted" role="status">{st.connected ? `${st.connected} of ${st.total} relays` : 'Connecting…'}</span>
      </div>
      <p className="lb-note">Best effort: this board lives on free public relays, with no server behind it. Entries can be missing, late or made up; times faster than the fastest train are thrown out.</p>
      {mine && !posted && (
        <div className="lb-form">
          <label className="small" htmlFor="lb-name">Post my time ({fmtTime(mine.final)}) as</label>
          <div className="row">
            <input id="lb-name" className="lb-input" maxLength={NAME_MAX} placeholder="Your name" value={me.name} onChange={(ev) => setMe({ ...me, name: ev.target.value })} />
            <button className="btn primary" disabled={!st.connected} onClick={post}><Icon name="share" size={18} />Post</button>
          </div>
          <ColorPicker id="lb-col" value={me.color} onChange={(c) => setMe({ ...me, color: c })} />
        </div>
      )}
      {mine && posted && <p className="small lb-posted"><Icon name="check" size={14} /> Your time is on the board.</p>}
      {mine && pct != null && <p className="lb-pct">You beat <b>{pct}%</b> of {isToday ? 'today’s' : 'this day’s'} players on the board.</p>}
      {st.loading && !entries.length ? <p className="small muted">Reading the board…</p> : !entries.length ? <p className="small muted">Nobody has posted yet{mine ? ': be the first.' : '.'}</p> : (
        <ol className="lb-list">
          {top.map((e, i) => <Row key={e.id} e={e} rank={i + 1} me={e.id === me.id} />)}
          {myRank >= 10 && <Row e={entries[myRank]} rank={myRank + 1} me />}
        </ol>
      )}
      {entries.length > 0 && <p className="small muted">{entries.length} player{entries.length === 1 ? '' : 's'} on the board.</p>}
    </section>
  );
}

function Row({ e, rank, me }: { e: BoardEntry; rank: number; me: boolean }) {
  return (
    <li className={me ? 'me' : ''}>
      <span className="lb-rank">{rank}</span>
      <Dot color={e.color} />
      <span className="lb-name">{e.name}{me ? ' (you)' : ''}</span>
      <i className={'medal-dot ' + e.medal} aria-label={e.medal} />
      <span className="lb-time">{fmtTime(e.final)}</span>
    </li>
  );
}
