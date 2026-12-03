// Online 1v1: one player hides at a station within reach of the start, the other seeks. Then they swap.
// The hider's device is the referee: it alone knows the hiding spot, answers every question and
// publishes a masked copy of the game for the seeker.
import { CARD_INFO } from './cards';
import {
  ask, availability, askContext, endShift, giveUp, letterQuestions, newVersusGame, playPower, playSplit, ride,
  tokyoStation, type Engine, type GameState, type PhotoKind,
} from './game';
import { buildQuestions } from './questions';
import { journeyTo, shortestTree } from './routing';

export interface Player { id: string; name: string }
export interface RoundResult { round: number; hider: number; time: number; bonus: number; spot: number; found: boolean }

export type Phase = 'lobby' | 'pick' | 'seek' | 'roundEnd' | 'done';

export interface Match {
  v: 1;
  code: string;
  rev: number;
  by: string;
  phase: Phase;
  players: Player[];
  rounds: number;
  /** current round, 1-based */
  round: number;
  /** index of the player hiding this round (in roundEnd: the one who hides next) */
  hider: number;
  start: number;
  /** minutes of train travel from the start the hider may go */
  radius: number;
  /** masked for the seeker while the round runs; revealed at the end of the round */
  game: GameState | null;
  results: RoundResult[];
  /** ids of seeker actions already applied */
  done: string[];
}

export type Act =
  | { id: string; from: string; type: 'join'; name: string }
  | { id: string; from: string; type: 'ask'; key: string }
  | { id: string; from: string; type: 'ride'; to: number }
  | { id: string; from: string; type: 'power'; index: number }
  | { id: string; from: string; type: 'split' }
  | { id: string; from: string; type: 'photo'; kind: PhotoKind }
  | { id: string; from: string; type: 'giveup' }
  | { id: string; from: string; type: 'emote'; text: string };

export const BASE_RADIUS = 210; // 3 h 30
export const RADIUS_STEP = 30; // +30 min every round
export const GIVEUP_PENALTY = 60;
export const EMOTES = ['Getting warmer?', 'Nice try', 'Tick tock', 'So close', 'Good luck', 'Well played'];

export const radiusFor = (round: number) => BASE_RADIUS + RADIUS_STEP * (round - 1);

export function roomCode(): string {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}

export function newMatch(e: Engine, code: string, host: Player, rounds: number): Match {
  return {
    v: 1, code, rev: 1, by: host.id, phase: 'lobby', players: [host], rounds, round: 1, hider: 0,
    start: tokyoStation(e.data), radius: radiusFor(1), game: null, results: [], done: [],
  };
}

/** who may publish the shared state right now */
export function writerOf(m: Match): string {
  return m.phase === 'lobby' ? m.players[0].id : m.players[m.hider]?.id;
}

export const seekerOf = (m: Match) => (m.hider === 0 ? 1 : 0);

export function bump(m: Match, by: string): Match {
  return { ...m, rev: m.rev + 1, by };
}

/** the seeker's copy: no hiding spot, no hider hand contents, no armed veto */
export function maskGame(g: GameState): GameState {
  return {
    ...g,
    hide: -1,
    hand: g.hand.map(() => 'bonus5'),
    deck: [],
    discard: [],
    vetoArmed: false,
  };
}

export function joinMatch(m: Match, p: Player): Match | null {
  if (m.phase !== 'lobby' || m.players.length >= 2 || m.players.some((x) => x.id === p.id)) return null;
  return { ...m, players: [...m.players, p], phase: 'pick', hider: 0, round: 1, start: m.start, radius: radiusFor(1) };
}

/** the hider picked a station: start the round */
export function startRound(e: Engine, m: Match, hide: number): { match: Match; priv: GameState } | null {
  const tree = shortestTree(e.net, m.start);
  if (hide === m.start || !(tree.time[hide] <= m.radius) || !e.data.stations[hide]?.play) return null;
  const priv = newVersusGame(e, m.start, hide, m.radius, `${m.code}:${m.round}:${hide}`);
  return { match: { ...m, phase: 'seek', game: maskGame(priv), done: [] }, priv };
}

/** hider device: apply one seeker action to the private game */
export function applyAct(e: Engine, g: GameState, a: Act): GameState | null {
  if (g.status !== 'playing') return null;
  let n: GameState | null = null;
  if (a.type === 'ask') {
    const tree = shortestTree(e.net, g.here);
    const ctx = askContext(e, g, tree);
    const q = [...buildQuestions(ctx), ...(g.endgame ? letterQuestions(e, g) : [])].find((x) => x.key === a.key);
    if (!q || availability(e, g, q, ctx)) return null;
    n = ask(e, g, q).state;
  } else if (a.type === 'ride') {
    if (a.to === g.here) return null;
    const j = journeyTo(e.net, shortestTree(e.net, g.here), a.to);
    if (!j) return null;
    n = ride(e, g, j);
  } else if (a.type === 'power') {
    const r = playPower(e, g, a.index);
    n = r.message ? r.state : null;
  } else if (a.type === 'split') {
    const r = playSplit(e, g);
    n = r.message ? r.state : null;
  } else if (a.type === 'giveup') {
    n = giveUp(g);
  }
  if (!n) return null;
  return hourlyDraws(n);
}

/** every full hour of seeking, the hider draws a card */
export function hourlyDraws(g: GameState): GameState {
  let n = g;
  while (n.status === 'playing' && Math.floor(n.time / 60) >= (n.shiftNo ?? 1)) n = endShift(n);
  return n;
}

export function bonusOf(g: GameState): number {
  return g.hand.reduce((s, c) => s + (CARD_INFO[c].type === 'bonus' ? CARD_INFO[c].minutes ?? 0 : 0), 0);
}

/** the round is over: record the hider's time and hand the next hide to the other player */
export function finishRound(m: Match, g: GameState): Match {
  const found = g.status === 'found';
  const time = found ? g.time : g.time + GIVEUP_PENALTY;
  const bonus = bonusOf(g);
  const res: RoundResult = { round: m.round, hider: m.hider, time, bonus, spot: g.hide, found };
  const last = m.round >= m.rounds;
  return { ...m, phase: last ? 'done' : 'roundEnd', game: g, results: [...m.results, res], hider: seekerOf(m) };
}

/** the next hider starts the next round from the last hiding spot */
export function nextRound(m: Match): Match {
  const last = m.results[m.results.length - 1];
  const round = m.round + 1;
  return { ...m, phase: 'pick', round, start: last.spot, radius: radiusFor(round), game: null, done: [] };
}

export function totals(m: Match): number[] {
  const t = m.players.map(() => 0);
  for (const r of m.results) t[r.hider] += r.time + r.bonus;
  return t;
}
