// The daily board on the end card and the home page: best-effort, read from the public relays. A finished first
// attempt is posted by itself as "Unknown"; giving a name re-posts it under that name.
import { useEffect, useRef, useState } from 'react';
import { track } from '../analytics';
import { DailyBoard, NAME_MAX, beatPercent, localPlayer, markPosted, postedDates, saveLocalPlayer, type BoardEntry, type BoardStatus } from '../board';
import { fmtTime } from '../engine/data';
import { medalFor } from '../engine/game';
import { Dot, colorOf } from './Colors';
import Icon from './Icon';

export interface Mine { final: number; asks: number; rides: number }

/** the name shown on the board when the player has not given one */
export const UNKNOWN = 'Unknown';
const ordinal = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');

/** one day's board: reads the relays and, for a found first attempt, puts it on the board straight away
 * (as "Unknown" until the player gives a name; a new name re-posts, and the latest post wins) */
export function useDailyBoard(date: string, perfect: number, mine: Mine | null, enabled = true) {
  const [entries, setEntries] = useState<BoardEntry[]>([]);
  const [st, setSt] = useState<BoardStatus>({ connected: 0, total: 0, loading: true });
  const [me, setMe] = useState(localPlayer);
  const [posted, setPosted] = useState(() => !!postedDates()[date]);
  const board = useRef<DailyBoard | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const b = new DailyBoard(date, perfect, (e, s) => { setEntries(e); setSt(s); });
    board.current = b;
    return () => { b.close(); board.current = null; };
  }, [enabled, date, perfect]);
  const publish = (name: string, auto: boolean) => {
    if (!mine || !board.current) return;
    const p = { ...me, name: name.trim().slice(0, NAME_MAX), color: colorOf(me.color) };
    saveLocalPlayer(p);
    setMe(p);
    board.current.post({ id: p.id, name: p.name || UNKNOWN, color: p.color, final: mine.final, asks: mine.asks, rides: mine.rides, at: Date.now() });
    markPosted(date);
    setPosted(true);
    track('board-post', { medal: medalFor(mine.final, perfect), auto, named: !!p.name });
  };
  // a finished first attempt goes on the board by itself (the relays get it as soon as they connect)
  const auto = enabled && !!mine && !posted;
  useEffect(() => { if (auto) publish(me.name, true); }, [auto]); // eslint-disable-line react-hooks/exhaustive-deps
  const rank = entries.findIndex((e) => e.id === me.id) + 1;
  return { entries, st, me, posted, rank, rename: (n: string) => publish(n, false) };
}

/** "Your name on the board": the entry starts as Unknown; saving a name re-posts it */
function NameField({ name, onSave }: { name: string; onSave: (n: string) => void }) {
  const [draft, setDraft] = useState(name);
  const [saved, setSaved] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(t.current), []);
  const clean = draft.trim().slice(0, NAME_MAX);
  const save = () => { onSave(clean); setDraft(clean); setSaved(true); clearTimeout(t.current); t.current = setTimeout(() => setSaved(false), 2000); };
  return (
    <form className="lb-name-form" onSubmit={(ev) => { ev.preventDefault(); if (clean !== name) save(); }}>
      <label className="small" htmlFor="lb-name">Your name on the board</label>
      <div className="row">
        <input id="lb-name" className="lb-input" maxLength={NAME_MAX} placeholder={UNKNOWN} autoComplete="nickname" value={draft} onChange={(ev) => { setDraft(ev.target.value); setSaved(false); }} />
        <button className="btn" type="submit" disabled={clean === name}>{saved ? <><Icon name="check" size={16} />Saved</> : 'Save'}</button>
      </div>
    </form>
  );
}

function List({ entries, meId, top }: { entries: BoardEntry[]; meId: string; top: number }) {
  const myRank = entries.findIndex((e) => e.id === meId);
  return (
    <ol className="lb-list">
      {entries.slice(0, top).map((e, i) => <Row key={e.id} e={e} rank={i + 1} me={e.id === meId} />)}
      {myRank >= top && <Row e={entries[myRank]} rank={myRank + 1} me />}
    </ol>
  );
}

/** the board on the end card: one line with your place, your name, and the list folded away */
export function EndBoard({ date, perfect, mine, isToday, streakDays }: { date: string; perfect: number; mine: Mine | null; isToday: boolean; streakDays: number }) {
  const b = useDailyBoard(date, perfect, mine);
  const [open, setOpen] = useState(false);
  const day = isToday ? 'today’s' : 'this day’s';
  const n = b.entries.length;
  const summary = mine && b.rank ? <><b>{ordinal(b.rank)}</b> of {n} on {day} board</>
    : b.st.loading && !n ? 'Reading the board…'
    : n ? `${n} player${n === 1 ? '' : 's'} on ${day} board` : `Nobody on ${day} board yet`;
  return (
    <section className="eb" aria-label="Board for this day">
      <div className="eb-row">
        <button className="eb-sum" aria-expanded={open} aria-controls="eb-list" onClick={() => setOpen(!open)} disabled={!n}>
          <span>{summary}</span>{n > 0 && <Icon name="chevron" size={16} className={open ? 'flip' : ''} />}
        </button>
        {streakDays > 0 && <span className="muted">{streakDays}-day streak</span>}
      </div>
      {open && n > 0 && <div id="eb-list"><List entries={b.entries} meId={b.me.id} top={8} /></div>}
      {mine && b.posted && <NameField name={b.me.name} onSave={b.rename} />}
    </section>
  );
}

export default function TodaysBoard({ date, perfect, mine, isToday, startOpen = false }: { date: string; perfect: number; mine: Mine | null; isToday: boolean; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const b = useDailyBoard(date, perfect, mine, open);
  const title = isToday ? 'Today’s board' : 'Board for this day';
  if (!open) {
    return (
      <div className="lb lb-closed">
        <button className="btn" onClick={() => setOpen(true)}><Icon name="users" size={18} />{title}</button>
        <span className="small muted">See how others did.</span>
      </div>
    );
  }
  const { entries, st } = b;
  const pct = mine ? beatPercent(entries, b.me.id, mine.final) : null;
  return (
    <section className="lb" aria-labelledby="lb-title">
      <div className="lb-head">
        <h4 id="lb-title">{title}</h4>
        {!st.connected && <span className="small muted" role="status">Connecting…</span>}
      </div>
      {mine && b.posted && <NameField name={b.me.name} onSave={b.rename} />}
      {mine && pct != null && <p className="lb-pct">You beat <b>{pct}%</b> of {isToday ? 'today’s' : 'this day’s'} players on the board.</p>}
      {st.loading && !entries.length ? <p className="small muted">Reading the board…</p> : !entries.length ? <p className="small muted">Nobody has posted yet.</p> : <List entries={entries} meId={b.me.id} top={10} />}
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
