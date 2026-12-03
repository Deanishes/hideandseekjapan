// Multiplayer: one player hides at a station within reach of the start, everyone else seeks.
// 1v1: the two players swap each round. Group play: the seekers are one team, every action one of
// them takes is confirmed by the others (10 s, then it goes ahead), and the hider rotates.
// The hider's device is the referee: it alone knows the hiding spot, answers every question and
// publishes a masked copy of the game for the seeker.
import { CARD_INFO, HAND_LIMIT, cardValue, type CardKind } from './cards';
import {
  ask, availability, askContext, giveUp, letterQuestions, newVersusGame, playPower, playSplit, ride,
  tokyoStation, type Engine, type GameState, type PhotoKind,
} from './game';
import { buildQuestions } from './questions';
import { journeyTo, shortestTree } from './routing';

/** color: a hex from the palette in ui/Colors, for the player's dot on the map */
export interface Player { id: string; name: string; color?: string }
export interface RoundResult { round: number; hider: number; time: number; bonus: number; spot: number; found: boolean }

export type Phase = 'lobby' | 'pick' | 'seek' | 'roundEnd' | 'done';
export type MatchMode = 'duel' | 'group';

/** a seeker's choice waiting for the rest of the team */
export interface Proposal { id: string; by: string; act: Act; label: string; votes: Record<string, boolean> }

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
  /** 'duel' when missing (older rooms) */
  mode?: MatchMode;
  /** group play: how many times each player hides (rounds = each × players) */
  each?: number;
  /** older rooms: who hides first, chosen when the room was created */
  first?: FirstHider;
  /** waiting lobby: the host's choice of first hider (a player index, or random), seen by everyone */
  firstPick?: number | 'random';
  proposal?: Proposal | null;
  /** when the seekers' current turn started (the hider's clock, ms); they have TURN_SECONDS per move */
  turnAt?: number;
  /** ids of players the host removed; they can't join this room again */
  kicked?: string[];
  /** a short message for everyone (or one player) */
  note?: { id: string; text: string; to?: string } | null;
}

type SeekerMove =
  | { type: 'ask'; key: string }
  | { type: 'ride'; to: number }
  | { type: 'power'; index: number }
  | { type: 'split' }
  | { type: 'photo'; kind: PhotoKind }
  | { type: 'giveup' };

export type Act =
  | { id: string; from: string; type: 'join'; name: string; color?: string }
  /** waiting lobby: a player changes their name or colour */
  | { id: string; from: string; type: 'profile'; name?: string; color?: string }
  | ({ id: string; from: string; label?: string } & SeekerMove)
  | { id: string; from: string; type: 'vote'; pid: string; yes: boolean }
  /** text: older devices show it as a message; emo: one of HIDER_EMOTES, played as an animation */
  | { id: string; from: string; type: 'emote'; text: string; emo?: string }
  /** the host asks the device that writes the room (the hider) to remove a player */
  | { id: string; from: string; type: 'kick'; target: string }
  /** group play: a seeker pings a spot on the map for the team (key: the round's seed key) */
  | { id: string; from: string; type: 'ping'; key: string; lat: number; lon: number }
  /** group play: the station a seeker has picked (or null), shown on the teammates' maps */
  | { id: string; from: string; type: 'sel'; key: string; station: number | null }
  /** group play: a seeker's map notes for the team (the hider's device ignores them) */
  | { id: string; from: string; type: 'notes'; key: string; notes: { id: string; lat: number; lon: number; text: string; at: number; by?: string; deleted?: boolean }[] };

export const SEEKER_MOVES = ['ask', 'ride', 'power', 'split', 'photo', 'giveup'];
export const CONFIRM_SECONDS = 10;
export const MAX_GROUP = 8;

export const BASE_RADIUS = 210; // 3 h 30 from Tokyo
export const LATER_RADIUS = 270; // 4 h 30 from every hiding spot after the first find
export const GIVEUP_PENALTY = 60;
/** the seekers have this long (real time) for each move; running out adds TURN_PENALTY game minutes */
export const TURN_SECONDS = testTurnSeconds() ?? 300;
/** browser tests only: ?turn=N shortens the timer, and only on localhost (so nobody can use it to farm penalties) */
function testTurnSeconds(): number | null {
  if (typeof location === 'undefined' || !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return null;
  const v = Number(new URLSearchParams(location.search).get('turn'));
  return v >= 5 && v < 300 ? v : null;
}
export const TURN_PENALTY = 60;
export const EMOTES = ['Getting warmer?', 'Nice try', 'Tick tock', 'So close', 'Good luck', 'Well played'];
/** the hider's emote bar (next to the cards): each plays an animation and a sound on the seekers' screens */
export const HIDER_EMOTES: { id: string; label: string; glyph: string }[] = [
  { id: 'wave', label: 'Catch me!', glyph: '👋' },
  { id: 'tick', label: 'Tick tock', glyph: '⏰' },
  { id: 'cold', label: 'Brrr, cold!', glyph: '🥶' },
  { id: 'laugh', label: 'Ha ha!', glyph: '😂' },
];
/** seconds between two emotes from the hider */
export const EMOTE_COOLDOWN = 30;

export const radiusFor = (round: number) => (round <= 1 ? BASE_RADIUS : LATER_RADIUS);

export function roomCode(): string {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}

/** "Round 2 of 3 · turn 1 of 2": in each round every player hides once (a match turn is one hide) */
export function turnLabel(m: Match, turn: number): string {
  const n = Math.max(1, m.players.length);
  const of = Math.max(1, Math.ceil(m.rounds / n));
  return `Round ${Math.ceil(turn / n)} of ${of} · turn ${((turn - 1) % n) + 1} of ${n}`;
}

export type FirstHider = 'host' | 'guest' | 'random';

/** player index of the first hider: a fixed player, or a random one */
export function pickFirst(n: number, first: FirstHider | number | undefined, rand = Math.random): number {
  if (typeof first === 'number') return first >= 0 && first < n ? first : 0;
  if (first === 'guest') return Math.min(1, n - 1);
  if (first === 'random') return Math.floor(rand() * n) % n;
  return 0;
}

export function newMatch(e: Engine, code: string, host: Player, rounds: number, mode: MatchMode = 'duel', first: FirstHider = 'host'): Match {
  return {
    v: 1, code, rev: 1, by: host.id, phase: 'lobby', players: [host], rounds, round: 1, hider: 0,
    start: tokyoStation(e.data), radius: radiusFor(1), game: null, results: [], done: [],
    mode, each: mode === 'group' ? rounds : undefined, proposal: null, note: null, first,
  };
}

export const isGroup = (m: Match) => m.mode === 'group';

/** indices of everyone seeking this round */
export const seekersOf = (m: Match) => m.players.map((_, i) => i).filter((i) => i !== m.hider);

/** how the hider sees the seekers: one name, a couple of names, or "the seekers" */
export function seekerLabel(m: Match): string {
  const n = seekersOf(m).map((i) => m.players[i].name);
  return n.length === 1 ? n[0] : n.length <= 3 ? n.join(' & ') : 'The seekers';
}

/** who may publish the shared state right now */
export function writerOf(m: Match): string {
  return m.phase === 'lobby' ? m.players[0].id : m.players[m.hider]?.id;
}

/** the next player to hide */
export const seekerOf = (m: Match) => (m.hider + 1) % m.players.length;

export function bump(m: Match, by: string): Match {
  return { ...m, rev: m.rev + 1, by };
}

/** the seeker's copy: no hiding spot, no hider hand contents, no armed veto */
export function maskGame(g: GameState): GameState {
  return {
    ...g,
    hide: -1,
    // the private key names the hiding station
    seedKey: g.seedKey.split(':').slice(0, 2).join(':'),
    hand: g.hand.map(() => 'bonus15'),
    picks: g.picks?.map((p) => p.map(() => 'bonus15')),
    deck: [],
    discard: [],
    vetoArmed: false,
  };
}

/** everyone waits in the lobby (1v1 too) until the host presses Ready */
export function joinMatch(m: Match, p: Player): Match | null {
  const cap = isGroup(m) ? MAX_GROUP : 2;
  if (m.phase !== 'lobby' || m.players.length >= cap || m.players.some((x) => x.id === p.id) || m.kicked?.includes(p.id)) return null;
  return { ...m, players: [...m.players, p] };
}

/** waiting lobby: change a player's name or colour */
export function updatePlayer(m: Match, id: string, patch: { name?: string; color?: string }): Match | null {
  if (m.phase !== 'lobby') return null;
  const i = m.players.findIndex((p) => p.id === id);
  if (i < 0) return null;
  const name = patch.name?.trim().slice(0, 16);
  const players = m.players.map((p, k) => (k === i ? { ...p, ...(name ? { name } : {}), ...(patch.color ? { color: patch.color } : {}) } : p));
  return { ...m, players };
}

/** the host removes a player (someone who went quiet). The host can't be removed.
 *  - lobby: they just leave the list
 *  - one player left: back to the lobby, scores cleared, so others can join
 *  - the current hider: the round ends without a score and the next player hides from the same start
 *  - a seeker: the game goes on; their waiting proposal (if any) is dropped */
export function removePlayer(e: Engine, m: Match, id: string): Match | null {
  const k = m.players.findIndex((p) => p.id === id);
  if (k <= 0) return null;
  const who = m.players[k].name;
  const players = m.players.filter((_, i) => i !== k);
  const fix = (i: number) => (i > k ? i - 1 : i);
  const kicked = [...(m.kicked ?? []), id].slice(-20);
  const note = { id: `kick:${id}:${m.rev}`, text: `${who} was removed from the room.` };
  const proposal = m.proposal && m.proposal.by !== id
    ? { ...m.proposal, votes: Object.fromEntries(Object.entries(m.proposal.votes).filter(([v]) => v !== id)) }
    : null;
  const base: Match = { ...m, players, kicked, note, proposal };
  if (m.phase === 'lobby') {
    const fp = m.firstPick;
    return { ...base, firstPick: typeof fp === 'number' ? (fp === k ? 0 : fix(fp)) : fp };
  }
  if (players.length < 2) {
    return { ...base, phase: 'lobby', round: 1, hider: 0, start: tokyoStation(e.data), radius: radiusFor(1), game: null, results: [], done: [], proposal: null, firstPick: 0 };
  }
  const results = m.results.filter((r) => r.hider !== k).map((r) => ({ ...r, hider: fix(r.hider) }));
  const rounds = isGroup(m) ? Math.max(m.round, (m.each ?? 1) * players.length) : m.rounds;
  if (k === m.hider) {
    const hider = k % players.length;
    if (m.phase === 'pick' || m.phase === 'seek') return { ...base, results, rounds, hider, phase: 'pick', game: null, done: [], proposal: null };
    return { ...base, results, rounds, hider: m.phase === 'done' ? 0 : hider };
  }
  return { ...base, results, rounds, hider: fix(m.hider) };
}

/** the host's first-hider choice in the lobby (older rooms: the choice made when creating it) */
export function firstChoice(m: Match): number | 'random' {
  if (m.firstPick !== undefined) return m.firstPick === 'random' || m.firstPick < m.players.length ? m.firstPick : 0;
  if (m.first === 'random') return 'random';
  return m.first === 'guest' && m.players.length > 1 ? 1 : 0;
}

/** the host pressed Ready: the first hider starts choosing a spot */
export function startMatch(m: Match, first: number | 'random' = firstChoice(m), rand = Math.random): Match | null {
  if (m.phase !== 'lobby' || m.players.length < 2) return null;
  const rounds = isGroup(m) ? (m.each ?? 1) * m.players.length : m.rounds;
  return { ...m, phase: 'pick', hider: pickFirst(m.players.length, first, rand), round: 1, rounds, start: m.start, radius: radiusFor(1) };
}

/** the leader(s) on total hiding time; more than one means a draw */
export function leaders(m: Match): number[] {
  const t = totals(m);
  const best = Math.max(...t);
  return t.map((x, i) => (x === best ? i : -1)).filter((i) => i >= 0);
}

/** the hider picked a station: start the round */
export function startRound(e: Engine, m: Match, hide: number): { match: Match; priv: GameState } | null {
  const tree = shortestTree(e.net, m.start);
  if (hide === m.start || !(tree.time[hide] <= m.radius) || !e.data.stations[hide]?.play) return null;
  const priv = newVersusGame(e, m.start, hide, m.radius, `${m.code}:${m.round}:${hide}`);
  return { match: { ...m, phase: 'seek', game: maskGame(priv), done: [], turnAt: Date.now() }, priv };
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

/** the hider used to draw a card every game hour; cards now only come from questions.
 *  Kept so older callers still work: it changes nothing. */
export function hourlyDraws(g: GameState): GameState {
  return g;
}

/** a hand over the limit at the end of a round keeps only its most valuable cards */
export function keptHand(hand: CardKind[]): CardKind[] {
  const h = [...hand];
  while (h.length > HAND_LIMIT) {
    let worst = 0;
    for (let i = 1; i < h.length; i++) if (cardValue(h[i]) < cardValue(h[worst])) worst = i;
    h.splice(worst, 1);
  }
  return h;
}

export function bonusOf(g: GameState): number {
  return (g.qBonus ?? 0) + keptHand(g.hand).reduce((s, c) => s + (CARD_INFO[c].type === 'bonus' ? CARD_INFO[c].minutes ?? 0 : 0), 0);
}

/** the round is over: record the hider's time and hand the next hide to the other player */
export function finishRound(m: Match, g: GameState): Match {
  const found = g.status === 'found';
  const time = found ? g.time : g.time + GIVEUP_PENALTY;
  const bonus = bonusOf(g);
  const res: RoundResult = { round: m.round, hider: m.hider, time, bonus, spot: g.hide, found };
  const last = m.round >= m.rounds;
  return { ...m, phase: last ? 'done' : 'roundEnd', game: g, results: [...m.results, res], hider: seekerOf(m), proposal: null };
}

/** the next hider starts the next round from the last hiding spot */
export function nextRound(m: Match): Match {
  const last = m.results[m.results.length - 1];
  const round = m.round + 1;
  return { ...m, phase: 'pick', round, start: last.spot, radius: radiusFor(round), game: null, done: [], proposal: null };
}

export function totals(m: Match): number[] {
  const t = m.players.map(() => 0);
  for (const r of m.results) t[r.hider] += r.time + r.bonus;
  return t;
}
