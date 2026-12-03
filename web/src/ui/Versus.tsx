import { useEffect, useMemo, useRef, useState } from 'react';
import { CARD_INFO, SEEKER_INFO, type CardKind } from '../engine/cards';
import { fmtTime, stDist, fmtKm } from '../engine/data';
import { fetchPhoto } from '../engine/photo';
import { PHOTO_INFO, askPhoto, hiderPlay, reachableWithin, type Engine, type GameState } from '../engine/game';
import type { Category } from '../engine/questions';
import { journeyTo, shortestTree } from '../engine/routing';
import {
  EMOTES, GIVEUP_PENALTY, applyAct, hourlyDraws, bonusOf, finishRound, joinMatch, maskGame, newMatch, nextRound, roomCode, seekerOf, startRound,
  totals, writerOf, type Act, type Match, type Player,
} from '../engine/versus';
import { Room } from '../net';
import Game, { HIDER_ICON, HereSign, Log, type SeekerAction } from './Game';
import Icon from './Icon';
import MapView, { type RideAnim } from './MapView';

// ------------------------------------------------------------------ local persistence (guarded)
function lsGet<T>(k: string): T | null {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : null; } catch { return null; }
}
function lsSet(k: string, v: unknown) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ }
}
function me(): Player {
  const p = lsGet<Player>('hsj:me');
  if (p?.id) return p;
  const n: Player = { id: 'p_' + Math.random().toString(36).slice(2, 10), name: '' };
  lsSet('hsj:me', n);
  return n;
}
const privKey = (code: string, round: number) => `hsj:vs:${code}:priv:${round}`;
const uid = () => Math.random().toString(36).slice(2, 12);
function setRoomParam(code: string | null) {
  try {
    const u = new URL(location.href);
    if (code) u.searchParams.set('room', code);
    else u.searchParams.delete('room');
    history.replaceState(null, '', u.pathname + u.search);
  } catch { /* ignore */ }
}

const AMNESIA_CATS: [Category, string][] = [['radar', 'Radar'], ['matching', 'Same as mine?'], ['measuring', 'Closer than me?'], ['transit', 'Transit']];

export default function Versus({ engine: E, onExit, initialCode }: { engine: Engine; onExit: () => void; initialCode: string | null }) {
  const [self, setSelf] = useState<Player>(me);
  const [code, setCode] = useState<string | null>(initialCode);
  const [match, setMatch] = useState<Match | null>(() => (initialCode ? lsGet<Match>(`hsj:vs:${initialCode}`) : null));
  const [priv, setPriv] = useState<GameState | null>(null);
  const [conn, setConn] = useState<[number, number]>([0, 0]);
  const [pending, setPending] = useState<Act | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [hostRounds, setHostRounds] = useState<number | null>(null);
  /** when we last received the room state from the other device (ms), and when we started waiting */
  const [heard, setHeard] = useState(0);
  const [since, setSince] = useState(() => Date.now());
  const [, tick] = useState(0);
  const room = useRef<Room<Match, Act> | null>(null);
  const photoJobs = useRef(new Set<string>());
  const mRef = useRef(match);
  const pRef = useRef(priv);
  mRef.current = match;
  pRef.current = priv;

  const myIdx = match ? match.players.findIndex((p) => p.id === self.id) : -1;
  const isWriter = !!match && writerOf(match) === self.id;
  const opponent = match && myIdx >= 0 ? match.players[myIdx === 0 ? 1 : 0]?.name ?? 'Opponent' : 'Opponent';

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  // load the hider's private game for the current round
  useEffect(() => {
    if (!match || !code) return;
    const p = lsGet<GameState>(privKey(code, match.round));
    setPriv(p && match.players[match.hider]?.id === self.id ? p : null);
  }, [code, match?.round, match?.hider]);  // eslint-disable-line react-hooks/exhaustive-deps

  const publish = (m: Match, p?: GameState | null) => {
    const n: Match = { ...m, rev: Math.max(m.rev, mRef.current?.rev ?? 0) + 1, by: self.id };
    if (p !== undefined && p && code) { lsSet(privKey(code, n.round), p); setPriv(p); pRef.current = p; }
    mRef.current = n;
    setMatch(n);
    if (code) lsSet(`hsj:vs:${code}`, n);
    room.current?.publishState(n);
  };

  // ------------------------------------------------------------------ room connection
  useEffect(() => {
    if (!code) return;
    const r = new Room<Match, Act>(code, {
      onState: (s) => {
        if (s.by !== self.id) setHeard(Date.now());
        if (mRef.current && s.rev <= mRef.current.rev) return;
        mRef.current = s;
        setMatch(s);
        lsSet(`hsj:vs:${code}`, s);
      },
      onAct: (a) => handleAct(a),
      onStatus: (c, t) => setConn([c, t]),
      onConnect: () => {
        // a relay (re)connected: the writer puts the latest state back on it straight away
        const m = mRef.current;
        if (m && writerOf(m) === self.id) room.current?.publishState(m);
      },
    });
    room.current = r;
    setSince(Date.now());
    // phones pause background tabs (for example while you share the invite link); their
    // connections die without notice, so reconnect as soon as the page is visible again
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > 2000) r.restart();
      hiddenAt = 0;
    };
    const onOnline = () => r.restart();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pageshow', onVis);
    window.addEventListener('online', onOnline);
    // the writer republishes now and then, in case a relay lost the retained state
    const beat = setInterval(() => {
      const m = mRef.current;
      if (m && writerOf(m) === self.id) r.publishState(m);
    }, 10000);
    const clock = setInterval(() => tick((x) => x + 1), 1000);
    return () => {
      clearInterval(beat); clearInterval(clock); r.close(); room.current = null;
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pageshow', onVis);
      window.removeEventListener('online', onOnline);
    };
  }, [code]);  // eslint-disable-line react-hooks/exhaustive-deps

  // host: once connected, publish the lobby if we created it
  useEffect(() => {
    if (!code || conn[0] === 0 || !hostRounds || mRef.current) return;
    publish(newMatch(E, code, self, hostRounds));
  }, [conn[0], hostRounds, code]);  // eslint-disable-line react-hooks/exhaustive-deps

  // guest: keep asking to join until the host lists us
  useEffect(() => {
    if (!code || hostRounds || conn[0] === 0 || !self.name.trim()) return;
    const m = match;
    if (m && m.players.some((p) => p.id === self.id)) return;
    const send = () => room.current?.sendAct({ id: uid(), from: self.id, type: 'join', name: self.name.trim() });
    send();
    const t = setInterval(send, 3000);
    return () => clearInterval(t);
  }, [code, conn[0], match?.players.length, hostRounds, self.name]);  // eslint-disable-line react-hooks/exhaustive-deps

  // seeker: resend a pending action until the hider has applied it
  useEffect(() => {
    if (!pending) return;
    if (match?.done.includes(pending.id) || match?.phase !== 'seek') { setPending(null); return; }
    const t = setInterval(() => room.current?.sendAct(pending), 2500);
    return () => clearInterval(t);
  }, [pending, match]);

  function handleAct(a: Act) {
    const m = mRef.current;
    if (!m || a.from === self.id) return;
    if (a.type === 'emote') {
      setNotice(`${m.players.find((p) => p.id === a.from)?.name ?? 'Opponent'}: “${a.text}”`);
      return;
    }
    if (writerOf(m) !== self.id) return;
    if (a.type === 'join') {
      const j = joinMatch(m, { id: a.from, name: a.name });
      if (j) { publish(j); setNotice(`${a.name} joined. You hide first.`); }
      return;
    }
    if (m.phase !== 'seek' || m.done.includes(a.id)) return;
    const seeker = m.players[seekerOf(m)];
    const p = pRef.current;
    if (!p || a.from !== seeker.id) return;
    if (a.type === 'photo') {
      // look the photo up on this (the hider's) device, then answer
      if (photoJobs.current.has(a.id)) return;
      photoJobs.current.add(a.id);
      fetchPhoto(a.kind, E.data.stations[p.hide], p.seedKey).then((ph) => {
        const m2 = mRef.current, p2 = pRef.current;
        if (!m2 || !p2 || m2.phase !== 'seek' || m2.done.includes(a.id)) return;
        const n = hourlyDraws(askPhoto(p2, a.kind, ph));
        publish({ ...m2, game: maskGame(n), done: [...m2.done, a.id].slice(-80) }, n);
      });
      return;
    }
    const n = applyAct(E, p, a);
    const done = [...m.done, a.id].slice(-80);
    if (!n) { publish({ ...m, done }); return; }
    if (n.status !== 'playing') {
      publish({ ...finishRound(m, n), done }, n);
    } else {
      publish({ ...m, game: maskGame(n), done }, n);
    }
  }

  const sendSeeker = (s: SeekerAction) => {
    if (!match) return;
    const a = { ...s, id: uid(), from: self.id } as Act;
    setPending(a);
    room.current?.sendAct(a);
  };
  const emote = (text: string) => {
    room.current?.sendAct({ id: uid(), from: self.id, type: 'emote', text });
    setNotice(`You: “${text}”`);
  };

  const leave = () => {
    if (match && match.phase !== 'done' && !confirm('Leave this room? You can come back with the same code.')) return;
    setRoomParam(null);
    onExit();
  };

  // ------------------------------------------------------------------ screens
  if (!code) {
    return <Setup self={self} onSelf={(p) => { setSelf(p); lsSet('hsj:me', p); }} onCreate={(rounds) => {
      const c = roomCode();
      setHostRounds(rounds);
      setMatch(null);
      setCode(c);
      setRoomParam(c);
    }} onJoin={(c) => {
      setMatch(lsGet<Match>(`hsj:vs:${c}`));
      setCode(c);
      setRoomParam(c);
    }} onExit={onExit} />;
  }

  const status = <ConnStatus conn={conn} />;
  const wait = Math.floor((Date.now() - since) / 1000);

  // arrived through an invite link without a name yet
  if (!self.name.trim() && !hostRounds && !(match && myIdx >= 0)) {
    return <NameGate code={code} onName={(name) => { const p = { ...self, name }; setSelf(p); lsSet('hsj:me', p); }} onExit={leave} />;
  }

  if (!match || match.phase === 'lobby' || myIdx < 0) {
    const full = match && match.players.length >= 2 && myIdx < 0;
    return (
      <Handoff kicker={`Room ${code}`} title={full ? <>This room is <em>full</em></> : hostRounds || (match && myIdx === 0) ? <>Waiting for your <em>opponent</em></> : <>Joining room <em>{code}</em></>} footer={status}>
        {!full && (hostRounds || (match && myIdx === 0)) ? (
          <>
            <p>Share the code or the link. The game starts as soon as they join. Keep this page open: if you switch apps, come back here so your phone reconnects.</p>
            {conn[0] === 0 && wait > 8 && (
              <div className="hint"><b>Can’t reach the relays from this network,</b> so your friend can’t see the room. Try switching between Wi-Fi and mobile data.</div>
            )}
            <div className="score" style={{ gridTemplateColumns: '1fr' }}><div><span>Room code</span><b style={{ fontSize: 44, letterSpacing: '0.12em' }}>{code}</b></div></div>
            <div className="row">
              <button className="btn primary" onClick={() => {
                const url = `${location.origin}${location.pathname}?room=${code}`;
                if (navigator.share && matchMedia('(pointer: coarse)').matches) {
                  navigator.share({ title: 'Daily Ticket: Hide and Seek in Japan', text: `Join my 1v1 room ${code}`, url }).catch(() => {});
                } else {
                  navigator.clipboard?.writeText(url).then(() => setNotice('Link copied')).catch(() => setNotice(url));
                }
              }}><Icon name="copy" size={16} />Share invite link</button>
              <button className="btn ghost" onClick={leave}>Cancel</button>
            </div>
          </>
        ) : full ? (
          <div className="row"><button className="btn primary" onClick={leave}>Back</button></div>
        ) : (
          <>
            <p>Connecting to the room and asking the host to let you in…</p>
            {wait > 8 && (
              <div className="hint">
                {conn[0] === 0 ? (
                  <><b>Can’t reach the relays from this network.</b> Try switching between Wi-Fi and mobile data.</>
                ) : heard ? (
                  <><b>The host’s room is there</b> but they haven’t let you in yet. Their screen may be paused: ask them to open the game again.</>
                ) : (
                  <><b>No sign of the host yet ({wait}s).</b> Check the code is <b>{code}</b>, and ask them to bring the game back on screen (phones pause it when you switch apps). They should see “Online”.</>
                )}
              </div>
            )}
            <div className="row"><button className="btn ghost" onClick={leave}>Cancel</button></div>
          </>
        )}
        {notice && <p className="small">{notice}</p>}
      </Handoff>
    );
  }

  const hiderName = match.players[match.hider].name;
  const amHider = match.hider === myIdx;
  const startSt = E.data.stations[match.start];

  if (match.phase === 'pick') {
    if (amHider) return <HiderPick e={E} match={match} onPick={(id) => { const r = startRound(E, match, id); if (r) publish(r.match, r.priv); }} onExit={leave} status={status} />;
    return (
      <Handoff kicker={`Round ${match.round} of ${match.rounds} · you seek`} title={<><em>{hiderName}</em> is hiding</>} footer={status}>
        <p>They are choosing a station within <b>{fmtTime(match.radius)}</b> by train of <b>{startSt.en}</b>. You start there as soon as they are hidden.</p>
        <Scores match={match} />
        <div className="row"><button className="btn ghost" onClick={leave}>Leave room</button></div>
        {notice && <p className="small">{notice}</p>}
      </Handoff>
    );
  }

  if (match.phase === 'seek' && match.game) {
    if (amHider) {
      return (
        <HiderView
          e={E} match={match} priv={priv} opponent={opponent} notice={notice} status={status} onExit={leave} onEmote={emote}
          onPlay={(i, cat) => {
            if (!priv) return;
            const r = hiderPlay(priv, i, cat);
            setNotice(r.message);
            if (r.ok) publish({ ...match, game: maskGame(r.state) }, r.state);
          }}
        />
      );
    }
    return (
      <>
        <Game
          key={match.game.seedKey}
          engine={E}
          initial={match.game}
          slot={null}
          onExit={leave}
          remote={{ state: match.game, send: sendSeeker, pending: !!pending, opponent, emotes: EMOTES, onEmote: emote }}
        />
        {notice && <div className="toast good" style={{ top: 'auto', bottom: 'calc(var(--dock-h) + 16px)' }}>{notice}</div>}
      </>
    );
  }

  // round end / match end
  const last = match.results[match.results.length - 1];
  const t = totals(match);
  const lastHider = last ? match.players[last.hider].name : '';
  const spot = last ? E.data.stations[last.spot] : null;
  if (match.phase === 'roundEnd' && last && spot) {
    const nextHider = match.players[match.hider].name;
    return (
      <Handoff kicker={`Round ${last.round} of ${match.rounds} · ${last.found ? 'found' : 'seeker gave up'}`} title={<>{lastHider} hid for <em>{fmtTime(last.time + last.bonus)}</em></>} footer={status}>
        <p>The hiding spot was <b>{spot.en}</b> ({spot.ja}).{last.bonus ? ` Includes ${last.bonus} min of time bonus cards.` : ''}{!last.found ? ` Includes the ${GIVEUP_PENALTY} min give-up penalty.` : ''}</p>
        <Scores match={match} />
        <p>Next: <b>{nextHider}</b> hides within <b>{fmtTime(match.radius + 30)}</b> of {spot.en}.</p>
        <div className="row">
          {amHider ? <button className="btn primary" onClick={() => publish(nextRound(match))}><Icon name="hide" size={18} />Choose my hiding spot</button> : <span className="small">Waiting for {nextHider} to start the round…</span>}
          <button className="btn ghost" onClick={leave}>Leave</button>
        </div>
      </Handoff>
    );
  }

  // done
  const winner = t[0] === t[1] ? null : t[0] > t[1] ? 0 : 1;
  return (
    <Handoff kicker="Match over" title={winner == null ? <>It’s a <em>draw</em></> : <><em>{match.players[winner].name}</em> wins</>} footer={status}>
      <p>The longest total hiding time wins.</p>
      <Scores match={match} />
      <ul className="rounds">
        {match.results.map((r) => (
          <li key={r.round}><span>Round {r.round} · {match.players[r.hider].name} at {E.data.stations[r.spot].en}</span><span>{fmtTime(r.time + r.bonus)}</span></li>
        ))}
      </ul>
      <div className="row">
        {isWriter && (
          <button className="btn primary" onClick={() => {
            const m = newMatch(E, match.code, match.players[0], match.rounds);
            publish({ ...m, rev: match.rev, players: match.players, phase: 'pick', round: 1, hider: match.hider, results: [] });
          }}>Rematch</button>
        )}
        <button className="btn ghost" onClick={leave}>Home</button>
      </div>
    </Handoff>
  );
}

// ------------------------------------------------------------------ pieces
function NameGate({ code, onName, onExit }: { code: string; onName: (n: string) => void; onExit: () => void }) {
  const [n, setN] = useState('');
  return (
    <Handoff kicker={`Room ${code}`} title={<>You’re invited to <em>1v1</em></>}>
      <p>Enter your name to join. One of you hides, the other seeks, then you swap.</p>
      <div className="field">
        <label htmlFor="gn" style={{ color: '#a9a8a6' }}>Your name</label>
        <input id="gn" value={n} maxLength={16} autoFocus onChange={(ev) => setN(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Enter' && n.trim()) onName(n.trim()); }} />
      </div>
      <div className="row">
        <button className="btn primary" disabled={!n.trim()} onClick={() => onName(n.trim())}>Join room</button>
        <button className="btn ghost" onClick={onExit}>Cancel</button>
      </div>
    </Handoff>
  );
}

function ConnStatus({ conn }: { conn: [number, number] }) {
  return (
    <span className="micro" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <Icon name="wifi" size={14} />
      {conn[0] ? `Online · ${conn[0]}/${conn[1]} relays` : conn[1] ? `Connecting to ${conn[1]} relays…` : 'Connecting…'}
    </span>
  );
}

function Handoff({ kicker, title, children, footer }: { kicker: string; title: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="handoff">
      <div className="handoff-inner">
        <div className="micro">{kicker}</div>
        <h2>{title}</h2>
        {children}
        {footer && <div style={{ marginTop: 24 }}>{footer}</div>}
      </div>
    </div>
  );
}

function Scores({ match }: { match: Match }) {
  const t = totals(match);
  const lead = t[0] === t[1] ? -1 : t[0] > t[1] ? 0 : 1;
  return (
    <div className="score">
      {match.players.map((p, i) => (
        <div key={p.id} className={lead === i ? 'lead' : ''}>
          <span>{p.name}{match.phase !== 'done' && match.hider === i && match.phase !== 'roundEnd' ? ' · hiding' : ''}</span>
          <b>{fmtTime(t[i])}</b>
        </div>
      ))}
    </div>
  );
}

function Setup({ self, onSelf, onCreate, onJoin, onExit }: { self: Player; onSelf: (p: Player) => void; onCreate: (rounds: number) => void; onJoin: (code: string) => void; onExit: () => void }) {
  const [rounds, setRounds] = useState(2);
  const [join, setJoin] = useState('');
  const named = self.name.trim().length > 0;
  return (
    <div className="vs">
      <div className="wrap">
        <header className="topbar">
          <div className="brand">Daily Ticket: Hide and Seek in Japan</div>
          <button className="btn sm ghost" onClick={onExit}><Icon name="back" size={16} />Home</button>
        </header>
        <h1>1v1 online</h1>
        <p className="lede">Each player on their own device. One hides, the other seeks, then you swap.</p>
        <div className="vs-grid">
          <div className="vs-card">
            <div className="field">
              <label htmlFor="nm">Your name</label>
              <input id="nm" value={self.name} maxLength={16} placeholder="e.g. Dean" onChange={(ev) => onSelf({ ...self, name: ev.target.value })} />
            </div>
            <h2>Create a room</h2>
            <div className="field">
              <label>Rounds (each player hides this many / 2 times)</label>
              <div className="seg">
                {[2, 4, 6].map((n) => <button key={n} className={rounds === n ? 'on' : ''} onClick={() => setRounds(n)}>{n} rounds</button>)}
              </div>
            </div>
            <button className="btn primary block" disabled={!named} onClick={() => onCreate(rounds)}>Create room</button>
            <h2 style={{ marginTop: 28 }}>Join a room</h2>
            <div className="field">
              <label htmlFor="code">Room code</label>
              <input id="code" value={join} maxLength={5} placeholder="ABCDE" style={{ textTransform: 'uppercase', letterSpacing: '0.12em' }} onChange={(ev) => setJoin(ev.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
            </div>
            <button className="btn ghost block" disabled={!named || join.length !== 5} onClick={() => onJoin(join)}>Join room</button>
            {!named && <p className="small muted" style={{ marginBottom: 0 }}>Enter your name first.</p>}
          </div>
          <div className="vs-card">
            <h2>How 1v1 works</h2>
            <ul className="rules">
              <li><span className="ic"><Icon name="hide" size={16} /></span><span><b>Hide</b>Round 1 starts at Tokyo Station. The hider picks any station within 3 h 30 by train. The seeker knows that radius, nothing more.</span></li>
              <li><span className="ic"><Icon name="search" size={16} /></span><span><b>Seek</b>The seeker asks questions and rides trains, exactly like the daily hunt. The hider’s device answers automatically and truthfully.</span></li>
              <li><span className="ic"><Icon name="eye" size={16} /></span><span><b>Watch</b>The hider sees the seeker live: where they are, how far away by train, what they have ruled out.</span></li>
              <li><span className="ic"><Icon name="curse" size={16} /></span><span><b>Fight back</b>The hider draws cards from every question and every game hour, and decides when to play them: Cancelled train, Signal failure, Amnesia on a category of their choice, or an armed Veto.</span></li>
              <li><span className="ic"><Icon name="ride" size={16} /></span><span><b>Swap</b>Once found, the seeker hides next, starting from the spot they just found, with 30 min more reach each round (4 h, 4 h 30…).</span></li>
              <li><span className="ic"><Icon name="flag" size={16} /></span><span><b>Win</b>Your hiding time (game time to find you, plus time bonus cards you still hold) adds up. Longest total wins. Giving up as seeker costs a 60 min penalty.</span></li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

function HiderPick({ e, match, onPick, onExit, status }: { e: Engine; match: Match; onPick: (id: number) => void; onExit: () => void; status: React.ReactNode }) {
  const S = e.data.stations;
  const tree = useMemo(() => shortestTree(e.net, match.start), [e, match.start]);
  const reach = useMemo(() => reachableWithin(e, match.start, match.radius, tree), [e, match.start, match.radius, tree]);
  const reachSet = useMemo(() => new Set(reach), [reach]);
  const [sel, setSel] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState<{ lat: number; lon: number; zoom?: number } | null>(null);
  const start = S[match.start];
  const journey = useMemo(() => (sel != null ? journeyTo(e.net, tree, sel) : null), [e, tree, sel]);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q ? reach.filter((id) => S[id].en.toLowerCase().includes(q) || S[id].ja.includes(query.trim())) : [...reach].sort((a, b) => tree.time[b] - tree.time[a]);
    return base.slice(0, 20);
  }, [query, reach, S, tree]);
  return (
    <div className="game">
      <MapView data={e.data} candidates={reachSet} here={match.start} selected={sel} reveal={null} route={journey?.path ?? null} circles={[]} onSelect={(id) => reachSet.has(id) && setSel(id)} focus={focus} preview={null} />
      <header className="hud glass">
        <button className="iconbtn" onClick={onExit} aria-label="Leave room"><Icon name="back" /></button>
        <div className="stat"><b>{fmtTime(match.radius)}</b><span>Your reach</span></div>
        <div className="sep" />
        <div className="stat"><b>{reach.length.toLocaleString('en')}</b><span>Stations</span></div>
        <div className="spacer" />
        <span className="role-pill"><Icon name="hide" size={14} /><span className="lbl">Round {match.round} · you hide</span></span>
      </header>
      <HereSign s={start} e={e} label="Start" />
      {sel != null && journey && (
        <section className="focus glass">
          <div className="head">
            <div className="grow">
              <div className="kicker"><Icon name="hide" size={14} />Hide here?</div>
              <div className="qtext" style={{ marginBottom: 4 }}>{S[sel].en} <span className="jp muted">{S[sel].ja}</span></div>
              <p className="small muted" style={{ margin: '0 0 12px' }}>{fmtTime(journey.minutes)} by train from {start.en} · {fmtKm(stDist(start, S[sel]))} away · {e.data.meta.prefs[S[sel].pref]?.en}. {match.players[seekerOf(match)].name} starts at {start.en} and knows your reach.</p>
            </div>
            <button className="x" onClick={() => setSel(null)} aria-label="Close"><Icon name="close" size={18} /></button>
          </div>
          <button className="btn primary" onClick={() => onPick(sel)}><Icon name="hide" size={18} />Hide at {S[sel].en}</button>
        </section>
      )}
      <nav className="dock glass" aria-label="Choose a hiding spot">
        <div className="dock-top">
          <div className="micro" style={{ flex: 1 }}>Tap a black station on the map, or search · farthest first</div>
          {status}
        </div>
        <div className="dock-body">
          <div className="searchwrap">
            <Icon name="search" size={18} />
            <input className="search" aria-label="Find a station" placeholder="Find a station within your reach…" value={query} onChange={(ev) => setQuery(ev.target.value)} />
          </div>
          <div className="strip">
            {list.length === 0 && <div className="empty">No station within reach matches “{query}”.</div>}
            {list.map((id) => (
              <button key={id} className="tile dest" aria-pressed={sel === id} onClick={() => { setSel(id); setFocus({ lat: S[id].lat, lon: S[id].lon, zoom: 10 }); }}>
                <span>
                  <span className="t-title"><span className="dot" />{S[id].en}</span>
                  <span className="ja">{S[id].ja} · {e.data.meta.prefs[S[id].pref]?.en}</span>
                </span>
                <span className="t-meta"><span>from start</span><span className="cost">{fmtTime(tree.time[id])}</span></span>
              </button>
            ))}
          </div>
        </div>
      </nav>
    </div>
  );
}

function HiderView({ e, match, priv, opponent, notice, status, onExit, onPlay, onEmote }: {
  e: Engine; match: Match; priv: GameState | null; opponent: string; notice: string | null; status: React.ReactNode;
  onExit: () => void; onPlay: (index: number, cat?: Category) => void; onEmote: (t: string) => void;
}) {
  const S = e.data.stations;
  const g = priv ?? match.game!;
  const [tab, setTab] = useState<'cards' | 'activity'>('cards');
  const [sel, setSel] = useState<number | null>(null);
  const [cat, setCat] = useState<Category>('radar');
  const [toast, setToast] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ lat: number; lon: number; zoom?: number } | null>(null);
  const [anim, setAnim] = useState<RideAnim | null>(null);
  const cand = useMemo(() => new Set(g.candidates), [g.candidates]);
  const tree = useMemo(() => shortestTree(e.net, g.here), [e, g.here]);
  const heat = priv ? tree.time[priv.hide] : NaN;
  const trail = useMemo(() => [g.start, ...g.log.filter((l) => l.t === 'ride').map((l) => (l as { to: number }).to)], [g]);
  const prevLen = useRef(g.log.length);
  useEffect(() => {
    const fresh = g.log.slice(prevLen.current);
    prevLen.current = g.log.length;
    for (const l of fresh) {
      if (l.t === 'ask') setToast(`${opponent} asked: “${l.text}” · ${l.answer}`);
      else if (l.t === 'veto') setToast(`Your veto blocked: “${l.text}”`);
      else if (l.t === 'ride') {
        setToast(`${opponent} rode to ${S[l.to].en}`);
        setFocus({ lat: S[l.to].lat, lon: S[l.to].lon });
        const path = journeyTo(e.net, shortestTree(e.net, l.from), l.to)?.path ?? [l.from, l.to];
        setAnim({ path, ms: Math.max(600, ((l.minutes + (l.extra ?? 0) - (l.saved ?? 0)) / 60) * 2000), key: g.log.length });
      }
      else if (l.t === 'photo' && l.photo) setToast(`${opponent} asked for a photo: ${PHOTO_INFO[l.kind].name}. Sent.`);
      else if (l.t === 'power') setToast(`${opponent} used ${SEEKER_INFO[l.card].name}`);
      else if (l.t === 'shift') setToast('Another game hour: you drew a card.');
      else if (l.t === 'endgame') setToast(`${opponent} is on the Final Approach: ${l.left} stations left`);
    }
  }, [g.log.length]);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  const shown = notice ?? toast;
  const card = sel != null ? g.hand[sel] : undefined;
  const ci = card ? CARD_INFO[card as CardKind] : null;
  const amnesiaOn = g.amnesia && g.qCount < g.amnesia.until;

  return (
    <div className="game">
      <MapView data={e.data} candidates={cand} here={g.here} selected={null} reveal={null} spot={priv?.hide ?? null} trail={trail} route={null} circles={[]} onSelect={() => {}} focus={focus} preview={null} anim={anim} />
      <header className="hud glass">
        <button className="iconbtn" onClick={onExit} aria-label="Leave room"><Icon name="back" /></button>
        <div className="stat"><b>{fmtTime(g.time)}</b><span>Hidden for</span></div>
        <div className="sep" />
        <div className="stat"><b>{isFinite(heat) ? fmtTime(heat) : '—'}</b><span>Seeker away</span></div>
        <div className="sep" />
        <div className="stat"><b>{g.candidates.length.toLocaleString('en')}</b><span>They suspect</span></div>
        <div className="spacer" />
        <div className="chips">
          {g.curse && <span className="fx bad" title={CARD_INFO[g.curse].text}><Icon name={HIDER_ICON[g.curse]} size={14} /><span className="lbl">{CARD_INFO[g.curse].name}</span></span>}
          {amnesiaOn && <span className="fx bad"><Icon name="amnesia" size={14} /><span className="lbl">Amnesia</span></span>}
          {g.vetoArmed && <span className="fx bad"><Icon name="veto" size={14} /><span className="lbl">Veto armed</span></span>}
          {g.effects.shield && <span className="fx good" title="The seeker's Shield blocks your next curse"><Icon name="shield" size={14} /><span className="lbl">Their shield</span></span>}
        </div>
        <span className="role-pill"><Icon name="hide" size={14} /><span className="lbl">Hiding</span></span>
      </header>
      {priv && <HereSign s={S[priv.hide]} e={e} label="Your hiding spot" />}
      <div className="legend glass">
        <span><i style={{ background: '#e4f222', boxShadow: '0 0 0 2px #0c0a08' }} />{opponent}</span>
        <span><i style={{ background: '#0c0a08', boxShadow: '0 0 0 2px #e4f222' }} />You</span>
        <span><i style={{ background: '#0c0a08' }} />They suspect</span>
        <span><i style={{ background: '#d3d3d3' }} />Ruled out</span>
      </div>
      {shown && <div className="toast" role="status">{shown}</div>}

      {card && ci && (
        <section className="focus glass">
          <div className="head">
            <div className="grow">
              <div className="kicker"><Icon name={HIDER_ICON[card as CardKind]} size={14} />{ci.type === 'bonus' ? 'Time bonus' : ci.type === 'curse' ? 'Curse' : 'Action'}</div>
              <div className="qtext" style={{ marginBottom: 4 }}>{ci.name}</div>
              <p className="small muted" style={{ margin: '0 0 12px' }}>
                {card === 'veto' ? 'Arm it now: the next question the seeker asks is refused, they pay half the cost, and that question is locked for 3 questions.' : ci.text}
                {ci.type === 'bonus' ? ' Keep it: it adds to your hiding time when you are found.' : ''}
              </p>
            </div>
            <button className="x" onClick={() => setSel(null)} aria-label="Close"><Icon name="close" size={18} /></button>
          </div>
          {card === 'amnesia' && (
            <div className="cats" style={{ padding: '0 0 12px', flexWrap: 'wrap' }}>
              {AMNESIA_CATS.map(([c, l]) => <button key={c} className={'cat' + (cat === c ? ' on' : '')} onClick={() => setCat(c)}>{l}</button>)}
            </div>
          )}
          {ci.type !== 'bonus' && (
            <button className="btn primary" onClick={() => { onPlay(sel!, card === 'amnesia' ? cat : undefined); setSel(null); }}>
              <Icon name={HIDER_ICON[card as CardKind]} size={18} />{card === 'veto' ? 'Arm veto' : `Play ${ci.name}`}{card === 'amnesia' ? ` on ${AMNESIA_CATS.find((x) => x[0] === cat)?.[1]}` : ''}
            </button>
          )}
        </section>
      )}

      <nav className="dock glass" aria-label="Hider actions">
        <div className="dock-top">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'cards'} className={'tab' + (tab === 'cards' ? ' on' : '')} onClick={() => setTab('cards')}><Icon name="cards" size={18} />Cards{g.hand.length > 0 && <span className="badge">{g.hand.length}</span>}</button>
            <button role="tab" aria-selected={tab === 'activity'} className={'tab' + (tab === 'activity' ? ' on' : '')} onClick={() => setTab('activity')}><Icon name="log" size={18} />Activity</button>
          </div>
          <div className="dock-hint">{tab === 'cards' ? 'You draw cards from each question and every game hour. Play curses whenever you like.' : `Everything ${opponent} has done so far.`}</div>
          {status}
        </div>
        <div className="dock-body">
          {tab === 'cards' && (
            <div className="strip">
              {g.hand.length === 0 && <div className="empty">No cards yet. You draw them when {opponent} asks questions, and one every game hour.</div>}
              {g.hand.map((c, i) => {
                const info = CARD_INFO[c];
                return (
                  <button key={i} className={'tile hcard ' + info.type} aria-pressed={sel === i} onClick={() => setSel(sel === i ? null : i)}>
                    <span className="row" style={{ gap: 8 }}><Icon name={HIDER_ICON[c]} size={20} /><span className="t-title">{info.name}</span></span>
                    <span className="why" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{info.type === 'bonus' ? `+${info.minutes} min to your hiding time` : info.text}</span>
                  </button>
                );
              })}
            </div>
          )}
          {tab === 'activity' && (
            <div className="logscroll">
              <div className="row" style={{ marginBottom: 8, gap: 6 }}>
                {EMOTES.map((t) => <button key={t} className="btn sm" onClick={() => onEmote(t)}>{t}</button>)}
              </div>
              {priv && <p className="small muted" style={{ margin: '0 0 8px' }}>Time bonus in hand: {bonusOf(priv)} min.</p>}
              <Log g={g} e={e} />
            </div>
          )}
        </div>
      </nav>
    </div>
  );
}
