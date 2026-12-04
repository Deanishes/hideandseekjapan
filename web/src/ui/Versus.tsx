import { useEffect, useMemo, useRef, useState } from 'react';
import { track } from '../analytics';
import { ASK_BONUS, CARD_INFO, HAND_LIMIT, SEEKER_INFO, type CardKind } from '../engine/cards';
import { fmtTime, stDist, fmtKm } from '../engine/data';
import { fetchPhoto } from '../engine/photo';
import { PHOTO_INFO, turnTimeout, askContext, askPhoto, cardBonus, cardBlock, photoLocked, hiderDiscard, hiderKeep, hiderPlay, letterQuestions, reachableWithin, type Engine, type GameState } from '../engine/game';
import { buildQuestions } from '../engine/questions';
import type { Category } from '../engine/questions';
import { journeyTo, shortestTree } from '../engine/routing';
import {
  CONFIRM_SECONDS, TURN_SECONDS, TURN_PENALTY, EMOTES, EMOTE_COOLDOWN, HIDER_EMOTES, removePlayer, radiusFor, turnLabel, GIVEUP_PENALTY, MAX_GROUP, SEEKER_MOVES, applyAct, hourlyDraws, bonusOf, finishRound, firstChoice, isGroup, joinMatch, leaders, maskGame,
  newMatch, nextRound, roomCode, seekerLabel, seekersOf, startMatch, startRound, totals, updatePlayer, writerOf, type Act, type Match, type MatchMode, type Player,
} from '../engine/versus';
import { Room } from '../net';
import Game, { HIDER_ICON, HereSign, Log, chimeFor, TurnClock, type SeekerAction } from './Game';
import Icon from './Icon';
import { useActivity } from './Activity';
import MapView, { type RideAnim } from './MapView';
import { clearRoomNotes, useMapNotes } from './Notes';
import { useCardPops } from './CardPop';
import { SoundToggle, playArrive, playEmote, playTrain } from './sound';
import { useSettings, type PlayersPanel } from './Settings';
import { PING_MS, type TeamPing } from './MapView';
import { useTutorial } from './Tutorial';
import Countdown from './Countdown';
import { ColorPicker, Dot, colorOf, freeColor } from './Colors';

/** seconds before the next hider's round starts on its own */
const AUTO_NEXT_SECONDS = 8;
import type { MapNote } from './MapView';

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

/** a few words on what a seeker wants to do, for the team's confirmation */
function describe(e: Engine, g: GameState, a: SeekerAction): string {
  const S = e.data.stations;
  if (a.type === 'ask') {
    const tree = shortestTree(e.net, g.here);
    const ctx = askContext(e, g, tree);
    const q = [...buildQuestions(ctx), ...(g.endgame ? letterQuestions(e, g) : [])].find((x) => x.key === a.key);
    if (q?.spot) return `${q.group} and back, watching from the window (${fmtTime(q.cost)})`;
    return q ? `Ask: “${q.ask}” (${fmtTime(q.cost)})` : 'Ask a question';
  }
  if (a.type === 'ride') {
    const t = shortestTree(e.net, g.here).time[a.to];
    return `Ride to ${S[a.to].en}${isFinite(t) ? ` (${fmtTime(t)})` : ''}`;
  }
  if (a.type === 'power') return `Use ${SEEKER_INFO[g.seekerHand[a.index]]?.name ?? 'a power'}`;
  if (a.type === 'pickPower') {
    const k = g.powerPicks?.[0]?.cards[a.which];
    return k ? `${a.use ? 'Use' : 'Keep'} ${SEEKER_INFO[k].name}` : 'Take neither power';
  }
  if (a.type === 'split') return 'Use the free Split';
  if (a.type === 'photo') return `Ask for a photo: ${PHOTO_INFO[a.kind].name}`;
  return 'Give up this round';
}

const AMNESIA_CATS: [Category, string][] = [['radar', 'Radar'], ['matching', 'Same as mine?'], ['measuring', 'Closer than me?'], ['transit', 'Transit'], ['city', 'City']];

export default function Versus({ engine: E, onExit, initialCode }: { engine: Engine; onExit: () => void; initialCode: string | null }) {
  const [self, setSelf] = useState<Player>(me);
  const [code, setCode] = useState<string | null>(initialCode);
  const [match, setMatch] = useState<Match | null>(() => (initialCode ? lsGet<Match>(`hsj:vs:${initialCode}`) : null));
  const [priv, setPriv] = useState<GameState | null>(null);
  const [conn, setConn] = useState<[number, number]>([0, 0]);
  const [pending, setPending] = useState<Act | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** the hider's latest emote, shown as an animation on the seekers' screens */
  const [emoFx, setEmoFx] = useState<{ emo: string; name: string; key: number } | null>(null);
  const [hostRounds, setHostRounds] = useState<number | null>(null);
  const [hostMode, setHostMode] = useState<MatchMode>('duel');
  /** my vote on the team's current proposal (resent until the hider has it) */
  const [vote, setVote] = useState<{ pid: string; yes: boolean } | null>(null);
  /** group play: teammates' pings (each fades after PING_MS) and the station each teammate has picked */
  const [teamPings, setTeamPings] = useState<TeamPing[]>([]);
  const [teamSels, setTeamSels] = useState<Record<string, { key: string; station: number | null }>>({});
  /** the latest map notes another seeker sent this round */
  const [teamNotes, setTeamNotes] = useState<{ key: string; notes: MapNote[]; n: number } | null>(null);
  /** when this device first saw each proposal, for its countdown */
  const seenAt = useRef<Record<string, number>>({});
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
  const opponent = !match || myIdx < 0 ? 'Opponent' : match.hider === myIdx ? seekerLabel(match) : match.players[match.hider]?.name ?? 'The hider';
  const proposal = match?.phase === 'seek' ? match.proposal ?? null : null;
  if (proposal && !seenAt.current[proposal.id]) seenAt.current[proposal.id] = Date.now();
  const left = proposal ? Math.max(0, CONFIRM_SECONDS - Math.floor((Date.now() - seenAt.current[proposal.id]) / 1000)) : 0;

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
    publish(newMatch(E, code, { ...self, color: colorOf(self.color) }, hostRounds, hostMode));
  }, [conn[0], hostRounds, code]);  // eslint-disable-line react-hooks/exhaustive-deps

  // guest: keep asking to join until the host lists us
  useEffect(() => {
    if (!code || hostRounds || conn[0] === 0 || !self.name.trim()) return;
    const m = match;
    if (m && m.players.some((p) => p.id === self.id)) return;
    const send = () => room.current?.sendAct({ id: uid(), from: self.id, type: 'join', name: self.name.trim(), color: colorOf(self.color) });
    send();
    const t = setInterval(send, 3000);
    return () => clearInterval(t);
  }, [code, conn[0], match?.players.length, hostRounds, self.name]);  // eslint-disable-line react-hooks/exhaustive-deps

  // lobby guest: send a new colour until the host's list shows it; a colour taken meanwhile is dropped
  useEffect(() => {
    if (!code || !match || match.phase !== 'lobby' || myIdx <= 0) return;
    const mine = colorOf(match.players[myIdx].color);
    const want = colorOf(self.color);
    if (mine === want) return;
    if (match.players.some((p, i) => i !== myIdx && colorOf(p.color) === want)) {
      const p = { ...self, color: mine };
      setSelf(p);
      lsSet('hsj:me', p);
      return;
    }
    const send = () => room.current?.sendAct({ id: uid(), from: self.id, type: 'profile', color: want });
    send();
    const t = setInterval(send, 2500);
    return () => clearInterval(t);
  }, [code, match, myIdx, self.color]);  // eslint-disable-line react-hooks/exhaustive-deps

  // seeker: resend a pending action until the hider has applied it
  useEffect(() => {
    if (!pending) return;
    if (match?.done.includes(pending.id) || match?.phase !== 'seek') { setPending(null); return; }
    const t = setInterval(() => room.current?.sendAct(pending), 2500);
    return () => clearInterval(t);
  }, [pending, match]);

  // a seeker's vote: resend until the hider has counted it or the proposal is gone
  useEffect(() => {
    if (!vote) return;
    const p = match?.proposal;
    if (!p || p.id !== vote.pid || self.id in p.votes) { if (!p || p.id !== vote.pid) setVote(null); return; }
    const send = () => room.current?.sendAct({ id: uid(), from: self.id, type: 'vote', pid: vote.pid, yes: vote.yes });
    send();
    const t = setInterval(send, 2000);
    return () => clearInterval(t);
  }, [vote, match?.proposal]);  // eslint-disable-line react-hooks/exhaustive-deps

  // messages the hider's device posts for everyone, or for one player
  useEffect(() => {
    const n = match?.note;
    if (n && (!n.to || n.to === self.id) && n.id !== lastNote.current) { lastNote.current = n.id; setNotice(n.text); }
  }, [match?.note?.id]);  // eslint-disable-line react-hooks/exhaustive-deps
  const lastNote = useRef<string | null>(match?.note?.id ?? null);

  // multiplayer: notes belong to one round; once it is over they are wiped on every device
  useEffect(() => {
    if (code && match && match.phase !== 'seek') { clearRoomNotes(code); setTeamNotes(null); setTeamPings([]); setTeamSels({}); }
  }, [code, match?.phase, match?.round]);  // eslint-disable-line react-hooks/exhaustive-deps

  // multiplayer: the next round starts on its own for the next hider after a short countdown
  const [autoLeft, setAutoLeft] = useState<number | null>(null);
  const nextIsMe = match?.phase === 'roundEnd' && match.hider === myIdx;
  useEffect(() => {
    if (!nextIsMe || !match) { setAutoLeft(null); return; }
    const round = match.round;
    let left = AUTO_NEXT_SECONDS;
    setAutoLeft(left);
    const t = setInterval(() => {
      left -= 1;
      setAutoLeft(left);
      if (left <= 0) {
        clearInterval(t);
        const m = mRef.current;
        if (m && m.phase === 'roundEnd' && m.round === round) publish(nextRound(m));
      }
    }, 1000);
    return () => clearInterval(t);
  }, [nextIsMe, match?.round]);  // eslint-disable-line react-hooks/exhaustive-deps

  // hider's device: a team proposal goes ahead after the countdown unless someone said no
  useEffect(() => {
    const p = match?.proposal;
    if (!p || !isWriter || match?.phase !== 'seek') return;
    const t = setTimeout(() => {
      const m = mRef.current;
      if (m?.proposal?.id === p.id) execute(m, p.act, true);
    }, CONFIRM_SECONDS * 1000 + 500);
    return () => clearTimeout(t);
  }, [match?.proposal?.id, isWriter]);  // eslint-disable-line react-hooks/exhaustive-deps

  /** hider's device: carry out a seeker move (after the team agreed, in group play) */
  function execute(m: Match, a: Act, clear: boolean) {
    const p = pRef.current;
    const base: Match = clear ? { ...m, proposal: null } : m;
    if (!p) return;
    if (a.type === 'photo') {
      // look the photo up on this (the hider's) device, then answer
      if (photoJobs.current.has(a.id)) return;
      photoJobs.current.add(a.id);
      publish({ ...base, turnAt: Date.now() });
      fetchPhoto(a.kind, E.data.stations[p.hide], p.seedKey).then((ph) => {
        const m2 = mRef.current, p2 = pRef.current;
        if (!m2 || !p2 || m2.phase !== 'seek' || m2.done.includes(a.id)) return;
        const n = hourlyDraws(askPhoto(p2, a.kind, ph));
        publish({ ...m2, game: maskGame(n), done: [...m2.done, a.id].slice(-80) }, n);
      });
      return;
    }
    const n = applyAct(E, p, a);
    const done = [...base.done, a.id].slice(-80);
    if (!n) { publish({ ...base, done }); return; }
    if (n.status !== 'playing') publish({ ...finishRound(base, n), done }, n);
    else publish({ ...base, game: maskGame(n), done, turnAt: Date.now() }, n);
  }

  // the hider's device keeps the seekers' turn timer: out of time adds TURN_PENALTY minutes and
  // starts a new turn. It waits while the team is voting on a move.
  useEffect(() => {
    if (!code) return;
    const t = setInterval(() => {
      const m = mRef.current, p = pRef.current;
      if (!m || !p || m.phase !== 'seek' || writerOf(m) !== self.id || p.status !== 'playing' || m.proposal) return;
      if (!m.turnAt) { publish({ ...m, turnAt: Date.now() }); return; }  // a round from before the timer
      if (Date.now() - m.turnAt < TURN_SECONDS * 1000) return;
      const n = turnTimeout(p, TURN_PENALTY);
      publish({ ...m, game: maskGame(n), turnAt: Date.now() }, n);
    }, 1000);
    return () => clearInterval(t);
  }, [code]);  // eslint-disable-line react-hooks/exhaustive-deps

  // seconds left in the seekers' turn. The hider's clock may differ from this one, so a start time
  // that looks wrong here counts from when this device first saw it.
  const turnSeen = useRef<{ at: number; local: number } | null>(null);
  if (match?.turnAt && turnSeen.current?.at !== match.turnAt) {
    const el = Date.now() - match.turnAt;
    turnSeen.current = { at: match.turnAt, local: el >= -2000 && el <= TURN_SECONDS * 1000 ? match.turnAt : Date.now() };
  }
  const turn = match?.phase === 'seek' && match.turnAt && turnSeen.current
    ? { left: Math.max(0, TURN_SECONDS - Math.floor((Date.now() - turnSeen.current.local) / 1000)), paused: !!match.proposal }
    : null;

  function handleAct(a: Act) {
    const m = mRef.current;
    if (!m || a.from === self.id) return;
    if (a.type === 'notes') {
      // only seekers keep the team's notes; the hider's device never shows them
      if (m.players[m.hider]?.id === self.id || m.phase !== 'seek') return;
      setTeamNotes((t) => ({ key: a.key, notes: a.notes, n: (t?.n ?? 0) + 1 }));
      return;
    }
    if (a.type === 'ping' || a.type === 'sel') {
      // seekers only, like notes
      if (m.players[m.hider]?.id === self.id || m.phase !== 'seek') return;
      const p = m.players.find((x) => x.id === a.from);
      if (!p) return;
      if (a.type === 'ping') addPing({ id: a.id, key: a.key, lat: a.lat, lon: a.lon, color: colorOf(p.color), name: p.name });
      else setTeamSels((t) => ({ ...t, [a.from]: { key: a.key, station: a.station } }));
      return;
    }
    if (a.type === 'emote') {
      const who = m.players.find((p) => p.id === a.from)?.name ?? 'Opponent';
      if (a.emo && HIDER_EMOTES.some((x) => x.id === a.emo)) {
        setEmoFx({ emo: a.emo, name: who, key: Date.now() });
        playEmote(a.emo);
      } else setNotice(`${who}: “${a.text}”`);
      return;
    }
    if (writerOf(m) !== self.id) return;
    if (a.type === 'kick') {
      // only the host may remove players
      if (a.from !== m.players[0]?.id) return;
      const n = removePlayer(E, m, a.target);
      if (n) publish(n);
      return;
    }
    if (a.type === 'join') {
      // colours are unique in a room: a colour someone already has becomes the first free one
      const taken = m.players.map((p) => colorOf(p.color));
      const want = colorOf(a.color);
      const j = joinMatch(m, { id: a.from, name: a.name, color: taken.includes(want) ? freeColor(taken) : want });
      if (j) { publish(j); setNotice(`${a.name} joined the lobby.`); }
      return;
    }
    if (a.type === 'profile') {
      const color = a.color ? colorOf(a.color) : undefined;
      if (color && m.players.some((p) => p.id !== a.from && colorOf(p.color) === color)) return;
      const n = updatePlayer(m, a.from, { name: a.name, color });
      if (n && JSON.stringify(n.players) !== JSON.stringify(m.players)) publish(n);
      return;
    }
    if (m.phase !== 'seek' || m.done.includes(a.id)) return;
    const seekers = seekersOf(m).map((i) => m.players[i].id);
    if (!pRef.current || !seekers.includes(a.from)) return;
    const name = (id: string) => m.players.find((x) => x.id === id)?.name ?? 'A seeker';
    if (a.type === 'vote') {
      const pr = m.proposal;
      if (!pr || pr.id !== a.pid || a.from in pr.votes) return;
      const votes = { ...pr.votes, [a.from]: a.yes };
      if (!a.yes) {
        publish({ ...m, proposal: null, done: [...m.done, pr.id].slice(-80), note: { id: uid(), text: `${name(a.from)} said no to: ${pr.label}` } });
      } else if (seekers.every((id) => votes[id])) {
        execute({ ...m, proposal: { ...pr, votes } }, pr.act, true);
      } else {
        publish({ ...m, proposal: { ...pr, votes } });
      }
      return;
    }
    if (!SEEKER_MOVES.includes(a.type)) return;
    // group play with more than one seeker: the rest of the team confirms first
    if (isGroup(m) && seekers.length > 1) {
      if (m.proposal) {
        if (m.proposal.id !== a.id) publish({ ...m, done: [...m.done, a.id].slice(-80), note: { id: uid(), to: a.from, text: 'Your team already has a choice waiting. Vote on that one first.' } });
        return;
      }
      const label = ('label' in a && a.label) || 'A move';
      publish({ ...m, proposal: { id: a.id, by: a.from, act: a, label, votes: { [a.from]: true } } });
      return;
    }
    execute(m, a, false);
  }

  const sendSeeker = (s: SeekerAction) => {
    if (!match) return;
    const label = match.game ? describe(E, match.game, s) : '';
    const a = { ...s, id: uid(), from: self.id, label } as Act;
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

  /** a ping on the map, gone after PING_MS */
  function addPing(p: TeamPing) {
    setTeamPings((l) => [...l.filter((x) => x.id !== p.id), p].slice(-12));
    setTimeout(() => setTeamPings((l) => l.filter((x) => x.id !== p.id)), PING_MS);
  }

  /** the hider's emote bar: an animation and a sound on the seekers' screens */
  const emoteHider = (emo: string) => {
    const x = HIDER_EMOTES.find((h) => h.id === emo);
    if (!x) return;
    room.current?.sendAct({ id: uid(), from: self.id, type: 'emote', text: `${x.glyph} ${x.label}`, emo });
    setNotice(`You sent ${x.glyph} ${x.label}`);
  };

  /** the host removes a player. The device that writes the room does it; if that is the quiet
   *  player themselves (the hider), the host takes over and writes it directly */
  const kick = (id: string) => {
    const m = mRef.current;
    if (!m || m.players[0]?.id !== self.id) return;
    const w = writerOf(m);
    if (w === self.id || w === id) {
      const n = removePlayer(E, m, id);
      if (n) publish(n);
    } else {
      room.current?.sendAct({ id: uid(), from: self.id, type: 'kick', target: id });
      setNotice(`Removing ${m.players.find((p) => p.id === id)?.name ?? 'the player'}…`);
    }
  };
  const roleOf = (m: Match, i: number) => {
    const r: string[] = [];
    if (i === 0) r.push('host');
    if (m.phase === 'pick' || m.phase === 'seek') r.push(i === m.hider ? 'hiding' : 'seeking');
    else if (m.phase === 'roundEnd' && i === m.hider) r.push('hides next');
    return r.join(' · ') || 'player';
  };
  const panel: PlayersPanel | undefined = match && myIdx >= 0 ? {
    list: match.players.map((p, i) => ({ id: p.id, name: p.name, color: p.color, you: p.id === self.id, role: roleOf(match, i) })),
    canKick: myIdx === 0, host: match.players[0].name, onKick: kick,
  } : undefined;
  const settings = useSettings(panel, 'header');

  // ------------------------------------------------------------------ screens
  if (!code) {
    return <Setup self={self} onSelf={(p) => { setSelf(p); lsSet('hsj:me', p); }} onCreate={(rounds, mode) => {
      track('room-create', { mode, rounds });
      const c = roomCode();
      setHostRounds(rounds);
      setHostMode(mode);
      setMatch(null);
      setCode(c);
      setRoomParam(c);
    }} onJoin={(c) => {
      track('room-join');
      setMatch(lsGet<Match>(`hsj:vs:${c}`));
      setCode(c);
      setRoomParam(c);
    }} onExit={onExit} />;
  }

  const status = <ConnStatus conn={conn} />;
  const wait = Math.floor((Date.now() - since) / 1000);

  const amHost = !!hostRounds || (!!match && myIdx === 0);
  const share = () => {
    const url = `${location.origin}${location.pathname}?room=${code}`;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      navigator.share({ title: 'Daily Ticket: Hide and Seek in Japan', text: `Join my Hide and Seek room ${code}`, url }).catch(() => {});
    } else {
      navigator.clipboard?.writeText(url).then(() => setNotice('Link copied')).catch(() => setNotice(url));
    }
  };
  const lobbyGroup = match ? isGroup(match) : hostMode === 'group';

  if (match && myIdx < 0 && match.kicked?.includes(self.id)) {
    return (
      <Handoff kicker={`Room ${code}`} title={<>You were <em>removed</em></>} footer={status}>
        <p>The host removed you from this room. You can open a new room, or ask them for a new code.</p>
        <div className="row"><button className="btn primary" onClick={() => { setRoomParam(null); onExit(); }}>Home</button></div>
      </Handoff>
    );
  }

  if (!match || match.phase === 'lobby' || myIdx < 0) {
    return (
      <Lobby
        code={code} match={match} self={self} myIdx={myIdx} amHost={amHost} group={lobbyGroup} conn={conn} heard={heard} wait={wait} status={status} notice={notice}
        onShare={share} onLeave={leave}
        onName={(name, color) => { const p = { ...self, name, color }; setSelf(p); lsSet('hsj:me', p); }}
        onColor={(color) => {
          const p = { ...self, color };
          setSelf(p);
          lsSet('hsj:me', p);
          if (match && amHost) { const n = updatePlayer(match, self.id, { color }); if (n) publish(n); }
        }}
        onFirst={(f) => match && publish({ ...match, firstPick: f })}
        onReady={() => {
          if (!match) return;
          const n = startMatch(match);
          if (n) { publish(n); setNotice(n.hider === myIdx ? 'You hide first.' : `${n.players[n.hider].name} hides first.`); }
        }}
      />
    );
  }

  const hiderName = match.players[match.hider].name;
  const amHider = match.hider === myIdx;
  const startSt = E.data.stations[match.start];

  if (match.phase === 'pick') {
    if (amHider) return <HiderPick e={E} match={match} onPick={(id) => { const r = startRound(E, match, id); if (r) publish(r.match, r.priv); }} onExit={leave} status={status} />;
    return (
      <Handoff kicker={`${turnLabel(match, match.round)} · you seek${isGroup(match) && seekersOf(match).length > 1 ? ' as a team' : ''}`} title={<><em>{hiderName}</em> is hiding</>} footer={status}>
        <p>They are choosing a station within <b>{fmtTime(match.radius)}</b> by train of <b>{startSt.en}</b>. You start there as soon as they are hidden.</p>
        {isGroup(match) && seekersOf(match).length > 1 && <p>You seek together with <b>{seekersOf(match).filter((i) => i !== myIdx).map((i) => match.players[i].name).join(', ')}</b>. When anyone on the team asks, rides or plays a card, the others get {CONFIRM_SECONDS} seconds to confirm or say no.</p>}
        <Scores match={match} />
        <div className="row"><button className="btn ghost" onClick={leave}>Leave room</button>{settings.button}</div>
        {notice && <p className="small">{notice}</p>}
        {settings.ui}
      </Handoff>
    );
  }

  if (match.phase === 'seek' && match.game) {
    if (amHider) {
      return (
        <HiderView
          e={E} match={match} priv={priv} opponent={opponent} notice={notice} status={status} onExit={leave} onEmote={emoteHider} players={panel} turn={turn}
          onPlay={(i, cat) => {
            if (!priv) return;
            const r = hiderPlay(priv, i, cat);
            setNotice(r.message);
            if (r.ok) publish({ ...match, game: maskGame(r.state) }, r.state);
          }}
          onDiscard={(i) => {
            if (!priv) return;
            const n = hiderDiscard(priv, i);
            publish({ ...match, game: maskGame(n) }, n);
          }}
          onKeep={(i) => {
            if (!priv) return;
            const n = hiderKeep(priv, i);
            publish({ ...match, game: maskGame(n) }, n);
          }}
          proposal={proposal ? { label: proposal.label, by: match.players.find((p) => p.id === proposal.by)?.name ?? 'A seeker', left } : null}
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
          remote={{
            state: match.game, send: sendSeeker, color: colorOf(self.color), pending: !!pending || !!proposal, opponent, emotes: EMOTES, onEmote: emote, players: panel, turn,
            pendingText: proposal ? (proposal.by === self.id ? `Waiting for your team to confirm · ${left}s` : 'Your team is deciding…') : undefined,
            notes: isGroup(match) && seekersOf(match).length > 1 ? {
              by: self.name.trim() || 'A seeker',
              incoming: teamNotes && teamNotes.key === match.game.seedKey ? { notes: teamNotes.notes, n: teamNotes.n } : null,
              send: (notes) => room.current?.sendAct({ id: uid(), from: self.id, type: 'notes', key: match.game!.seedKey, notes }),
            } : undefined,
            team: isGroup(match) && seekersOf(match).length > 1 ? {
              pings: teamPings.filter((p) => p.key === match.game!.seedKey),
              sels: Object.entries(teamSels)
                .filter(([by, s]) => by !== self.id && s.key === match.game!.seedKey && s.station != null && seekersOf(match).some((i) => match.players[i].id === by))
                .map(([by, s]) => { const p = match.players.find((x) => x.id === by)!; return { by, station: s.station!, color: colorOf(p.color), name: p.name }; }),
              ping: (lat, lon) => {
                const a = { id: uid(), from: self.id, type: 'ping' as const, key: match.game!.seedKey, lat, lon };
                room.current?.sendAct(a);
                addPing({ id: a.id, key: a.key, lat, lon, color: colorOf(self.color), name: 'You' });
              },
              select: (station) => room.current?.sendAct({ id: uid(), from: self.id, type: 'sel', key: match.game!.seedKey, station }),
            } : undefined,
          }}
        />
        {proposal && proposal.by !== self.id && (
          <div className="confirm-wrap" role="dialog" aria-modal="true" aria-labelledby="cf-t">
            <div className="confirm glass">
              <div className="micro">{match.players.find((p) => p.id === proposal.by)?.name ?? 'A teammate'} wants to</div>
              <h3 id="cf-t">{proposal.label}</h3>
              {self.id in proposal.votes || vote?.pid === proposal.id ? (
                <p className="small muted">{(vote?.yes ?? proposal.votes[self.id]) ? 'You confirmed.' : 'You said no.'} Goes ahead in {left}s unless someone says no.</p>
              ) : (
                <>
                  <p className="small muted">Confirm this choice? It goes ahead automatically in <b>{left}s</b>.</p>
                  <div className="cf-bar" aria-hidden="true"><i style={{ width: `${(left / CONFIRM_SECONDS) * 100}%` }} /></div>
                  <div className="row">
                    <button className="btn primary" autoFocus onClick={() => setVote({ pid: proposal.id, yes: true })}><Icon name="check" size={18} />Yes</button>
                    <button className="btn ghost" onClick={() => setVote({ pid: proposal.id, yes: false })}><Icon name="close" size={18} />No</button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
        {notice && <div className="toast good" style={{ top: 'auto', bottom: 'calc(var(--dock-h) + 16px)' }}>{notice}</div>}
        {emoFx && <EmoteFx key={emoFx.key} emo={emoFx.emo} name={emoFx.name} onDone={() => setEmoFx(null)} />}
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
      <Handoff kicker={`${turnLabel(match, last.round)} · ${last.found ? 'found' : 'seeker gave up'}`} title={<>{lastHider} hid for <em>{fmtTime(last.time + last.bonus)}</em></>} footer={status}>
        <p>The hiding spot was <b>{spot.en}</b> ({spot.ja}).{last.bonus ? ` Includes a ${last.bonus} min time bonus from questions and cards.` : ''}{!last.found ? ` Includes the ${GIVEUP_PENALTY} min give-up penalty.` : ''}</p>
        <Scores match={match} />
        <p>Next: <b>{nextHider}</b> hides within <b>{fmtTime(radiusFor(match.round + 1))}</b> of {spot.en}{isGroup(match) ? '; everyone else seeks as a team' : ''}.</p>
        <div className="row">
          {amHider ? <button className="btn primary" onClick={() => publish(nextRound(match))}><Icon name="hide" size={18} />Choose my hiding spot{autoLeft != null && autoLeft > 0 ? ` · starts in ${autoLeft}s` : ''}</button> : <span className="small">{nextHider}’s round starts in a few seconds…</span>}
          <button className="btn ghost" onClick={leave}>Leave</button>
          {settings.button}
        </div>
        {notice && <p className="small">{notice}</p>}
        {settings.ui}
      </Handoff>
    );
  }

  // done
  void t;
  const top = leaders(match);
  const winner = top.length === 1 ? top[0] : null;
  return (
    <Handoff kicker="Match over" title={winner == null ? <>It’s a <em>draw</em></> : <><em>{match.players[winner].name}</em> wins</>} footer={status}>
      <p>The longest total hiding time wins.</p>
      <Scores match={match} />
      <ul className="rounds">
        {match.results.map((r) => (
          <li key={r.round}><span>{turnLabel(match, r.round)} · {match.players[r.hider].name} at {E.data.stations[r.spot].en}</span><span>{fmtTime(r.time + r.bonus)}</span></li>
        ))}
      </ul>
      <div className="row">
        {isWriter && (
          <button className="btn primary" onClick={() => {
            const m = newMatch(E, match.code, match.players[0], match.rounds, match.mode ?? 'duel', match.first);
            publish({ ...m, rev: match.rev, players: match.players, phase: 'pick', round: 1, hider: match.hider, results: [] });
          }}>Rematch</button>
        )}
        <button className="btn ghost" onClick={leave}>Home</button>
      </div>
    </Handoff>
  );
}

// ------------------------------------------------------------------ pieces
/** the waiting lobby: everyone lands here (an invite link too), picks a colour, and the host presses Ready */
function Lobby({ code, match, self, myIdx, amHost, group, conn, heard, wait, status, notice, onShare, onLeave, onName, onColor, onFirst, onReady }: {
  code: string; match: Match | null; self: Player; myIdx: number; amHost: boolean; group: boolean; conn: [number, number]; heard: number; wait: number;
  status: React.ReactNode; notice: string | null; onShare: () => void; onLeave: () => void; onName: (name: string, color: string) => void;
  onColor: (hex: string) => void; onFirst: (f: number | 'random') => void; onReady: () => void;
}) {
  const [name, setName] = useState(self.name);
  const cap = match && isGroup(match) ? MAX_GROUP : 2;
  const joined = !!match && myIdx >= 0;
  const playing = !!match && match.phase !== 'lobby';
  const full = !!match && !joined && (match.players.length >= cap || playing);
  const named = self.name.trim().length > 0;
  const players = match?.players ?? [];
  const others = players.filter((p) => p.id !== self.id).map((p) => colorOf(p.color));
  const first = match ? firstChoice(match) : 0;
  const rounds = match ? (isGroup(match) ? match.each ?? 1 : Math.max(1, Math.round(match.rounds / 2))) : 0;
  const host = players[0]?.name || 'the host';
  const [pick, setPick] = useState(() => (others.includes(colorOf(self.color)) ? freeColor(others) : colorOf(self.color)));
  const kicker = `Room ${code} · ${group ? 'Group play' : '1v1'}${rounds ? ` · ${rounds} ${rounds === 1 ? 'round' : 'rounds'}` : ''}`;

  if (full) {
    return (
      <Handoff kicker={kicker} title={<>This room is <em>{playing ? 'already playing' : 'full'}</em></>} footer={status}>
        <div className="row"><button className="btn primary" onClick={onLeave}>Back</button></div>
      </Handoff>
    );
  }
  return (
    <Handoff kicker={kicker} title={<>Waiting <em>Lobby</em></>} footer={status}>
      <div className="lobby-code">
        <div><span className="micro">Room code</span><b>{code}</b></div>
        <button className="btn primary" onClick={onShare}><Icon name="copy" size={16} />Share invite link</button>
      </div>
      {conn[0] === 0 && wait > 8 && (
        <div className="hint"><b>Can’t reach the relays from this network,</b> so the room can’t be seen. Try switching between Wi-Fi and mobile data.</div>
      )}

      <div className="lobby-sec">
        <div className="micro">Players · {players.length} of {cap}</div>
        <ul className="rounds lobby-players">
          {players.map((p, i) => (
            <li key={p.id}><span><Dot color={p.color} />{p.name}{p.id === self.id ? ' (you)' : ''}</span><span>{i === 0 ? 'Host' : 'Joined'}</span></li>
          ))}
          {players.length < 2 && <li className="muted"><span>Waiting for {group ? 'players' : 'your opponent'}… share the code or the link.</span></li>}
          {!match && <li className="muted"><span>Connecting to the room…</span></li>}
        </ul>
      </div>

      {joined || amHost ? (
        <div className="field">
          <label id="lcol">Your colour on the map</label>
          <ColorPicker id="lcol" value={self.color} taken={others} onChange={onColor} />
        </div>
      ) : !named ? (
        <>
          <div className="field">
            <label htmlFor="gn">Your name</label>
            <input id="gn" value={name} maxLength={16} autoFocus onChange={(ev) => setName(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Enter' && name.trim()) onName(name.trim(), pick); }} />
          </div>
          <div className="field">
            <label id="gcol">Your colour on the map</label>
            <ColorPicker id="gcol" value={pick} taken={others} onChange={setPick} />
          </div>
          <div className="row"><button className="btn primary" disabled={!name.trim()} onClick={() => onName(name.trim(), pick)}>Join the lobby</button></div>
        </>
      ) : (
        <>
          <p>Asking {host} to let you in…</p>
          {wait > 8 && (
            <div className="hint">
              {conn[0] === 0 ? <><b>Can’t reach the relays from this network.</b> Try switching between Wi-Fi and mobile data.</>
                : heard ? <><b>The room is there</b> but {host} hasn’t let you in yet. Their screen may be paused: ask them to open the game again.</>
                  : <><b>No sign of the host yet ({wait}s).</b> Check the code is <b>{code}</b>, and ask them to bring the game back on screen (phones pause it when you switch apps). They should see “Online”.</>}
            </div>
          )}
        </>
      )}

      {match && players.length >= 2 && (
        <div className="field">
          <label id="first-l">Who hides first{amHost ? '' : ` · ${host} decides`}</label>
          <div className="seg wrap" role="radiogroup" aria-labelledby="first-l">
            {players.map((p, i) => (
              <button key={p.id} role="radio" aria-checked={first === i} disabled={!amHost} className={first === i ? 'on' : ''} onClick={() => onFirst(i)}><Dot color={p.color} />{p.id === self.id ? 'Me' : p.name}</button>
            ))}
            <button role="radio" aria-checked={first === 'random'} disabled={!amHost} className={first === 'random' ? 'on' : ''} onClick={() => onFirst('random')}><Icon name="shuffle" size={16} />Random</button>
          </div>
        </div>
      )}

      <div className="row">
        {amHost && match && (
          <button className="btn primary" disabled={players.length < 2} onClick={onReady}>
            <Icon name="check" size={18} />{players.length < 2 ? 'Waiting for players…' : `Ready · start with ${players.length}`}
          </button>
        )}
        {!amHost && joined && <span className="small">Keep this page open. The game starts when {host} presses Ready.</span>}
        <button className="btn ghost" onClick={onLeave}>{amHost ? 'Cancel' : 'Leave'}</button>
      </div>
      {amHost && <p className="small muted">Keep this page open: if you switch apps to share the link, come back here so your phone reconnects.</p>}
      {notice && <p className="small">{notice}</p>}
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
  const top = leaders(match);
  const lead = top.length === 1 ? top[0] : -1;
  return (
    <div className="score" style={{ gridTemplateColumns: `repeat(${Math.min(match.players.length, 4)}, minmax(0, 1fr))` }}>
      {match.players.map((p, i) => (
        <div key={p.id} className={lead === i ? 'lead' : ''}>
          <span><Dot color={p.color} />{p.name}{match.phase !== 'done' && match.hider === i && match.phase !== 'roundEnd' ? ' · hiding' : ''}</span>
          <b>{fmtTime(t[i])}</b>
        </div>
      ))}
    </div>
  );
}

function Setup({ self, onSelf, onCreate, onJoin, onExit }: { self: Player; onSelf: (p: Player) => void; onCreate: (rounds: number, mode: MatchMode) => void; onJoin: (code: string) => void; onExit: () => void }) {
  const [mode, setMode] = useState<MatchMode>('duel');
  const [each, setEach] = useState(1);
  const [join, setJoin] = useState('');
  const named = self.name.trim().length > 0;
  return (
    <div className="vs">
      <div className="wrap">
        <header className="topbar">
          <div className="brand">Daily Ticket: Hide and Seek in Japan</div>
          <button className="btn sm ghost" onClick={onExit}><Icon name="back" size={16} />Home</button>
        </header>
        <h1>Multiplayer game</h1>
        <p className="lede">Each player on their own device. One player hides, everyone else seeks, and you take turns hiding from the spot that was just found.</p>
        <div className="vs-grid">
          <div className="vs-card">
            <div className="field">
              <label htmlFor="nm">Your name</label>
              <input id="nm" value={self.name} maxLength={16} placeholder="e.g. Dean" onChange={(ev) => onSelf({ ...self, name: ev.target.value })} />
            </div>
            <h2>Create a room</h2>
            <div className="field">
              <label>Game type</label>
              <div className="seg" role="radiogroup" aria-label="Game type">
                <button role="radio" aria-checked={mode === 'duel'} className={mode === 'duel' ? 'on' : ''} onClick={() => setMode('duel')}><Icon name="users" size={16} />1v1</button>
                <button role="radio" aria-checked={mode === 'group'} className={mode === 'group' ? 'on' : ''} onClick={() => setMode('group')}><Icon name="users" size={16} />Group play</button>
              </div>
            </div>
            <div className="field">
              <label id="rds">Rounds (in each round, every player hides once)</label>
              <div className="seg" role="radiogroup" aria-labelledby="rds">
                {[1, 2, 3].map((n) => <button key={n} role="radio" aria-checked={each === n} className={each === n ? 'on' : ''} onClick={() => setEach(n)}>{n} {n === 1 ? 'Round' : 'Rounds'}</button>)}
              </div>
            </div>
            <p className="small muted" style={{ margin: '0 0 12px' }}>Next comes the waiting lobby: everyone picks a colour there, you choose who hides first, and you press Ready when everyone is in.</p>
            <button className="btn primary block" disabled={!named} onClick={() => onCreate(mode === 'duel' ? each * 2 : each, mode)}>Create room</button>
            <h2 style={{ marginTop: 28 }}>Join a room</h2>
            <div className="field">
              <label htmlFor="code">Room code</label>
              <input id="code" value={join} maxLength={5} placeholder="ABCDE" style={{ textTransform: 'uppercase', letterSpacing: '0.12em' }} onChange={(ev) => setJoin(ev.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
            </div>
            <button className="btn ghost block" disabled={!named || join.length !== 5} onClick={() => onJoin(join)}>Join room</button>
            {!named && <p className="small muted" style={{ marginBottom: 0 }}>Enter your name first.</p>}
          </div>
          <div className="vs-card">
            <h2>{mode === 'duel' ? 'How 1v1 works' : 'How group play works'}</h2>
            <ul className="rules">
              {mode === 'group' && <li><span className="ic"><Icon name="users" size={16} /></span><span><b>Teams</b>Up to {MAX_GROUP} players. Each round one player hides and everyone else seeks as one team. When a seeker asks, rides or plays a card, the rest of the team sees “Confirm this choice?” with {CONFIRM_SECONDS} seconds to say yes or no. No answer means yes.</span></li>}
              <li><span className="ic"><Icon name="hide" size={16} /></span><span><b>Hide</b>Round 1 starts at Tokyo Station. The hider picks any station within 3 h 30 by train; after that, each new hider has 4 h 30 from the last hiding spot. The {mode === 'duel' ? 'seeker knows' : 'seekers know'} that radius, nothing more.</span></li>
              <li><span className="ic"><Icon name="search" size={16} /></span><span><b>Seek</b>The seeker asks questions and rides trains, exactly like the daily hunt. The hider’s device answers automatically and truthfully.</span></li>
              <li><span className="ic"><Icon name="eye" size={16} /></span><span><b>Watch</b>The hider sees the seeker live: where they are, how far away by train, what they have ruled out.</span></li>
              <li><span className="ic"><Icon name="curse" size={16} /></span><span><b>Fight back</b>After every question the hider picks one of 2 or 3 cards (or none); questions are the only way to get cards. Cards can be played any time: Cancelled train, Signal failure, Amnesia on a category of the hider’s choice, or an armed Veto. The hand holds {HAND_LIMIT} cards; over that, the hider uses or discards one.</span></li>
              <li><span className="ic"><Icon name="clock" size={16} /></span><span><b>Turn timer</b>The seekers have {TURN_SECONDS / 60} minutes for each move (a question, a ride, a card). If the timer runs out, the hider gets +{TURN_PENALTY / 60} h and a new turn starts.</span></li>
              <li><span className="ic"><Icon name="ride" size={16} /></span><span><b>{mode === 'duel' ? 'Swap' : 'Take turns'}</b>Once found, {mode === 'duel' ? 'the seeker hides next' : 'the next player in the group hides'}, starting from the spot just found, with 4 h 30 of travel to hide.</span></li>
              <li><span className="ic"><Icon name="flag" size={16} /></span><span><b>Win</b>Each hider’s time adds up: the game time the seekers took to find them, plus the Added Time Bonus of 5 min for every card a question drew. Longest total wins. Giving up as seeker costs a 60 min penalty.</span></li>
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
    <div className="game" style={{ '--you': colorOf(match.players[match.hider]?.color) } as React.CSSProperties}>
      <MapView youColor={colorOf(match.players[match.hider]?.color)} data={e.data} candidates={reachSet} here={match.start} selected={sel} reveal={null} route={journey?.path ?? null} circles={[]} onSelect={(id) => reachSet.has(id) && setSel(id)} focus={focus} preview={null} />
      <header className="hud glass">
        <button className="iconbtn" onClick={onExit} aria-label="Leave room"><Icon name="back" /></button>
        <div className="stat"><b>{fmtTime(match.radius)}</b><span>Your reach</span></div>
        <div className="sep" />
        <div className="stat"><b>{reach.length.toLocaleString('en')}</b><span>Stations</span></div>
        <div className="spacer" />
        <span className="role-pill"><Icon name="hide" size={14} /><span className="lbl">Round {Math.ceil(match.round / Math.max(1, match.players.length))} · you hide</span></span>
      </header>
      <HereSign s={start} e={e} label="Start" />
      {sel != null && journey && (
        <section className="focus glass">
          <div className="head">
            <div className="grow">
              <div className="kicker"><Icon name="hide" size={14} />Hide here?</div>
              <div className="qtext" style={{ marginBottom: 4 }}>{S[sel].en} <span className="jp muted">{S[sel].ja}</span></div>
              <p className="small muted" style={{ margin: '0 0 12px' }}>{fmtTime(journey.minutes)} by train from {start.en} · {fmtKm(stDist(start, S[sel]))} away · {e.data.meta.prefs[S[sel].pref]?.en}. {seekerLabel(match)} {seekersOf(match).length > 1 ? 'start' : 'starts'} at {start.en} and {seekersOf(match).length > 1 ? 'know' : 'knows'} your reach.</p>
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

function HiderView({ e, match, priv, opponent, notice, status, onExit, onPlay, onDiscard, onKeep, onEmote, proposal, players, turn }: {
  e: Engine; match: Match; priv: GameState | null; opponent: string; notice: string | null; status: React.ReactNode;
  onExit: () => void; onPlay: (index: number, cat?: Category) => void; onDiscard: (index: number) => void; onKeep: (index: number) => void; onEmote: (t: string) => void;
  proposal: { label: string; by: string; left: number } | null;
  players?: PlayersPanel;
  turn?: { left: number; paused: boolean } | null;
}) {
  const S = e.data.stations;
  const settings = useSettings(players);
  const g = priv ?? match.game!;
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
  const stopTrain = useRef<() => void>(() => {});
  useEffect(() => () => stopTrain.current(), []);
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
        const ms = Math.max(600, ((l.minutes + (l.extra ?? 0) - (l.saved ?? 0)) / 60) * 2000);
        setAnim({ path, ms, key: g.log.length });
        stopTrain.current();
        stopTrain.current = playTrain(ms);
        const chime = chimeFor(e, l.to, l.legs);
        setTimeout(() => playArrive(chime), ms);
      }
      else if (l.t === 'photo' && l.photo) setToast(`${opponent} asked for a photo: ${PHOTO_INFO[l.kind].name}. Sent.`);
      else if (l.t === 'power') setToast(`${opponent} used ${SEEKER_INFO[l.card].name}`);
      else if (l.t === 'shift') setToast('Another game hour: you drew a card.');
      else if (l.t === 'timeout') setToast(`${opponent} ran out of time: +${l.minutes % 60 ? fmtTime(l.minutes) : `${l.minutes / 60} h`} to your time`);
      else if (l.t === 'endgame') setToast(`${opponent} is on the Final Approach: ${l.left} stations left`);
    }
  }, [g.log.length]);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  const notes = useMapNotes(e, 'hider:' + g.seedKey);
  const pops = useCardPops(g.log, g.seedKey, { seeker: opponent, hider: 'You' });
  const tut = useTutorial('hider');
  const activity = useActivity('Activity', `${g.log.filter((l) => l.t === 'ask').length} questions · ${g.log.filter((l) => l.t === 'ride').length} rides · hidden for ${fmtTime(g.time)}`, () => (
    <>
      <div className="row act-tools">
        <SoundToggle />
      </div>
      {priv && <p className="small muted" style={{ margin: '0 0 8px' }}>Time bonus so far: +{bonusOf(priv)} min ({priv.qBonus ?? 0} from questions, {cardBonus(priv)} from cards in hand).</p>}
      <Log g={g} e={e} large />
    </>
  ));
  const [intro, setIntro] = useState(() => g.log.length <= 1);
  // the seekers' dot takes the colour of the first seeker; your hiding spot is ringed in yours
  const seekColor = colorOf(match.players[seekersOf(match)[0]]?.color);
  const hideColor = colorOf(match.players[match.hider]?.color);
  const shown = notice ?? toast ?? (proposal ? `${proposal.by} wants to ${proposal.label.charAt(0).toLowerCase() + proposal.label.slice(1)} · the team decides in ${proposal.left}s` : null);
  const over = priv ? priv.hand.length - HAND_LIMIT : 0;
  const pick = priv?.picks?.[0] ?? null;
  const [overCat, setOverCat] = useState<number | null>(null);
  const card = sel != null ? g.hand[sel] : undefined;
  const ci = card ? CARD_INFO[card as CardKind] : null;
  const amnesiaOn = g.amnesia && g.qCount < g.amnesia.until;

  return (
    <div className="game">
      <MapView youColor={seekColor} spotColor={hideColor} data={e.data} candidates={cand} here={g.here} selected={null} reveal={null} spot={priv?.hide ?? null} trail={trail} route={null} circles={[]} onSelect={() => {}} focus={focus} preview={null} anim={anim} {...notes.mapProps} />
      {notes.ui}
      <header className="hud glass">
        <button className="iconbtn" onClick={onExit} aria-label="Leave room"><Icon name="back" /></button>
        <div className="stat"><b>{fmtTime(g.time)}{priv && <small className="hud-bonus"> (+{bonusOf(priv)} Added Bonus)</small>}</b><span>Hidden for</span></div>
        {turn && <><div className="sep" /><TurnClock turn={turn} label="Their turn" /></>}
        <div className="sep" />
        <div className="stat"><b>{isFinite(heat) ? fmtTime(heat) : '—'}</b><span>Seeker away</span></div>
        <div className="sep" />
        <div className="stat"><b>{g.candidates.length.toLocaleString('en')}</b><span>They suspect</span></div>
        <div className="spacer" />
        <div className="chips">
          {g.curse && <span className="fx bad" title={CARD_INFO[g.curse].text}><Icon name={HIDER_ICON[g.curse]} size={14} /><span className="lbl">{CARD_INFO[g.curse].name}</span></span>}
          {amnesiaOn && <span className="fx bad"><Icon name="amnesia" size={14} /><span className="lbl">Amnesia</span></span>}
          {g.toll && <span className="fx bad"><Icon name="bridge" size={14} /><span className="lbl">Toll</span></span>}
          {photoLocked(g) > 0 && <span className="fx bad"><Icon name="camera" size={14} /><span className="lbl">Camera shy</span></span>}
          {g.vetoArmed && <span className="fx bad"><Icon name="veto" size={14} /><span className="lbl">Veto armed</span></span>}
          {g.effects.shield && <span className="fx good" title="The seeker's Shield blocks your next curse"><Icon name="shield" size={14} /><span className="lbl">Their shield</span></span>}
        </div>
        <span className="role-pill"><Icon name="hide" size={14} /><span className="lbl">Hiding</span></span>
      </header>
      {priv && <HereSign s={S[priv.hide]} e={e} label="Your hiding spot" />}
      <div className="map-side">
        <div className="legend glass">
        <span><i style={{ background: seekColor, boxShadow: '0 0 0 2px #0c0a08' }} />{opponent}</span>
        <span><i style={{ background: 'var(--ink)', boxShadow: `0 0 0 2px ${hideColor}` }} />You</span>
        <span><i style={{ background: 'var(--ink)' }} />They suspect</span>
        <span><i style={{ background: '#d3d3d3' }} />Ruled out</span>
      </div>
        {notes.button}
        {tut.button}
        {activity.button}
        {settings.button}
      </div>
      {shown && <div className="toast" role="status">{shown}</div>}

      {card && ci && (
        <section className="focus glass">
          <div className="head">
            <div className="grow">
              <div className="kicker"><Icon name={HIDER_ICON[card as CardKind]} size={14} />{ci.type === 'bonus' ? 'Time bonus' : ci.type === 'curse' ? 'Curse' : 'Action'}</div>
              <div className="qtext" style={{ marginBottom: 4 }}>{ci.name}</div>
              <p className="small muted" style={{ margin: '0 0 12px' }}>
                {card === 'veto' ? 'Arm it now: the seeker’s next question is refused, the seeker pays half its cost, and that question is locked for 3 questions.' : ci.text}
              </p>
              {cardBlock(g, card as CardKind) && <div className="warn" style={{ marginBottom: 12 }}>Can’t play it now: {cardBlock(g, card as CardKind)}</div>}
            </div>
            <button className="x" onClick={() => setSel(null)} aria-label="Close"><Icon name="close" size={18} /></button>
          </div>
          {card === 'amnesia' && (
            <div className="cats" style={{ padding: '0 0 12px', flexWrap: 'wrap' }}>
              {AMNESIA_CATS.map(([c, l]) => <button key={c} className={'cat' + (cat === c ? ' on' : '')} onClick={() => setCat(c)}>{l}</button>)}
            </div>
          )}
          {ci.type !== 'bonus' && (
            <button className="btn primary" disabled={!!cardBlock(g, card as CardKind)} onClick={() => { onPlay(sel!, card === 'amnesia' ? cat : undefined); setSel(null); }}>
              <Icon name={HIDER_ICON[card as CardKind]} size={18} />{card === 'veto' ? 'Arm veto' : `Play ${ci.name}`}{card === 'amnesia' ? ` on ${AMNESIA_CATS.find((x) => x[0] === cat)?.[1]}` : ''}
            </button>
          )}
        </section>
      )}

      {!intro && tut.ui}
      {!intro && pops.ui}
      {activity.ui}
      {settings.ui}
      {intro && <Countdown from={S[match.start].en} fromJa={S[match.start].ja} onDone={() => setIntro(false)} />}
      {pick && !pops.open && !intro && (
        <div className="confirm-wrap" role="dialog" aria-modal="true" aria-labelledby="pk-t">
          <div className="confirm glass wide">
            <div className="micro">{pick.length} cards drawn{priv!.picks!.length > 1 ? ` · ${priv!.picks!.length - 1} more draw${priv!.picks!.length > 2 ? 's' : ''} waiting` : ''}</div>
            <h3 id="pk-t">Pick a card to keep</h3>
            <p className="small muted">{opponent}’s question drew {pick.length} cards. Keep one for the hand ({priv!.hand.length} of {HAND_LIMIT} held), or keep none. The rest go to the discard pile.</p>
            <ul className="hand-pick">
              {pick.map((c, i) => {
                const info = CARD_INFO[c];
                return (
                  <li key={i}>
                    <span className="hp-name"><Icon name={HIDER_ICON[c]} size={18} /><span><b>{info.name}</b><span className="small muted">{info.type === 'bonus' ? `Adds ${info.minutes} min to the hider’s time` : info.text}</span></span></span>
                    <span className="hp-act"><button className="btn sm primary" onClick={() => onKeep(i)}>Keep</button></span>
                  </li>
                );
              })}
            </ul>
            <div className="row"><button className="btn ghost" onClick={() => onKeep(-1)}><Icon name="close" size={16} />Don’t keep any of these</button></div>
          </div>
        </div>
      )}

      {!pick && !pops.open && !intro && over > 0 && priv && (
        <div className="confirm-wrap" role="dialog" aria-modal="true" aria-labelledby="hf-t">
          <div className="confirm glass wide">
            <div className="micro">Hand full · {priv.hand.length} of {HAND_LIMIT}</div>
            <h3 id="hf-t">Which will you use or discard?</h3>
            <p className="small muted">The hand holds {HAND_LIMIT} cards. Use or discard {over === 1 ? 'one' : over} to carry on.</p>
            <ul className="hand-pick">
              {priv.hand.map((c, i) => {
                const info = CARD_INFO[c];
                return (
                  <li key={i}>
                    <span className="hp-name"><Icon name={HIDER_ICON[c]} size={18} /><span><b>{info.name}</b><span className="small muted">{info.type === 'bonus' ? `Adds ${info.minutes} min to the hider’s time` : cardBlock(priv, c) ? `${info.text} Can’t play now: ${cardBlock(priv, c)}` : info.text}</span></span></span>
                    <span className="hp-act">
                      {info.type !== 'bonus' && !cardBlock(priv, c) && (c === 'amnesia' && overCat === i ? (
                        <span className="cats">{AMNESIA_CATS.map(([k, l]) => <button key={k} className="cat" onClick={() => { onPlay(i, k); setOverCat(null); }}>{l}</button>)}</span>
                      ) : (
                        <button className="btn sm primary" onClick={() => (c === 'amnesia' ? setOverCat(i) : onPlay(i))}>Use</button>
                      ))}
                      <button className="btn sm ghost" onClick={() => onDiscard(i)}>Discard</button>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      <nav className="dock glass" aria-label="Hider actions">
        <div className="dock-top">
          <div className="tabs">
            <span className="tab on"><Icon name="cards" size={18} />Cards{g.hand.length > 0 && <span className="badge">{g.hand.length}</span>}</span>
          </div>
          <EmoteBar onEmote={onEmote} />
          <div className="dock-hint">After each question, pick one of 2 or 3 cards. Play curses whenever you like. Everything {opponent} has done is under Activity.</div>
          {status}
        </div>
        <div className="dock-body">
            <div className="strip">
              {g.hand.length === 0 && <div className="empty">No cards yet. After each question {opponent} asks, you pick one of 2 or 3.</div>}
              {g.hand.map((c, i) => {
                const info = CARD_INFO[c];
                return (
                  <button key={i} className={'tile hcard ' + info.type + (cardBlock(g, c) ? ' dim off' : '')} aria-pressed={sel === i} title={cardBlock(g, c) ?? undefined} onClick={() => setSel(sel === i ? null : i)}>
                    <span className="row" style={{ gap: 8 }}><Icon name={HIDER_ICON[c]} size={20} /><span className="t-title">{info.name}</span></span>
                    <span className="why" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{info.type === 'bonus' ? `Adds ${info.minutes} min to the hider’s time` : info.text}</span>
                  </button>
                );
              })}
              {priv && (
                <div className="tile tbonus" role="status" aria-label={`Added time bonus: ${bonusOf(priv)} minutes`}>
                  <span className="row" style={{ gap: 8 }}><Icon name="bonus" size={20} /><span className="t-title">Added Time Bonus</span></span>
                  <span className="tb-val">+{bonusOf(priv)} min</span>
                  <span className="why" title={`${ASK_BONUS} to ${ASK_BONUS * 3} min for every question asked`}>Added when the hider is found</span>
                </div>
              )}
            </div>
        </div>
      </nav>
    </div>
  );
}

/** the hider's emote bar next to the cards: one emote every EMOTE_COOLDOWN seconds */
function EmoteBar({ onEmote }: { onEmote: (id: string) => void }) {
  const [until, setUntil] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!until) return;
    const t = setInterval(() => { tick((x) => x + 1); if (Date.now() >= until) { setUntil(0); clearInterval(t); } }, 1000);
    return () => clearInterval(t);
  }, [until]);
  const left = until ? Math.max(0, Math.ceil((until - Date.now()) / 1000)) : 0;
  return (
    <div className="emote-bar" role="group" aria-label={left ? `Emotes: next in ${left} seconds` : 'Emotes for the seekers'}>
      {HIDER_EMOTES.map((x) => (
        <button key={x.id} className="emote-btn" disabled={left > 0} title={left ? `Next emote in ${left}s` : x.label} aria-label={x.label}
          onClick={() => { onEmote(x.id); setUntil(Date.now() + EMOTE_COOLDOWN * 1000); }}>
          <span aria-hidden="true">{x.glyph}</span>
        </button>
      ))}
      {left > 0 && <span className="emote-cd" aria-hidden="true">{left}s</span>}
    </div>
  );
}

/** the hider's emote on a seeker's screen: a big animated emoji with its words, gone after a few seconds */
function EmoteFx({ emo, name, onDone }: { emo: string; name: string; onDone: () => void }) {
  const x = HIDER_EMOTES.find((h) => h.id === emo);
  useEffect(() => { const t = setTimeout(onDone, 3200); return () => clearTimeout(t); }, []);  // eslint-disable-line react-hooks/exhaustive-deps
  if (!x) return null;
  return (
    <div className={'emote-fx emo-' + x.id} role="status">
      <span className="emote-glyph" aria-hidden="true">{x.glyph}</span>
      <span className="emote-say"><b>{name}</b> {x.label}</span>
    </div>
  );
}

