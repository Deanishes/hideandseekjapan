import { cardsOffered,
  ASK_BONUS, CARD_INFO, DECK, HAND_LIMIT, POWER_CHOICE, REWARD_ONE, REWARD_TWO, RIDE_CURSES, SEEKER_DECK, SEEKER_HAND_LIMIT, SEEKER_INFO, cardValue,
  type CardKind, type SeekerKind,
} from './cards';
import { stDist, type GameData, type Station } from './data';
import { LINE_RIDE_USES, THERMO_USES, buildQuestions, categoryLocked, type AskContext, type Category, type Question } from './questions';
import { Rng, hashSeed } from './rng';
import { dailyPersona, personaPool, practicePersona, type PersonaId } from './persona';
import { journeyTo, shortestTree, type Journey, type Network, type Tree } from './routing';

export type GameMode = 'daily' | 'practice' | 'versus';
export type Difficulty = 'easy' | 'medium' | 'hard';

export type LogEntry =
  | { t: 'start'; at: number; time: number }
  | { t: 'ask'; key: string; cat: Category; text: string; answer: string; raw?: string; cost: number; removed: number; left: number; time: number; at: number }
  | { t: 'veto'; text: string; cost: number; time: number; at: number }
  | { t: 'ride'; from: number; to: number; minutes: number; extra: number; saved?: number; swept?: number; spotted?: number; legs: { line: number; from: number; to: number; minutes: number; wait: number }[]; time: number }
  | { t: 'curse'; card: CardKind; time: number; detail?: string }
  | { t: 'blocked'; card: CardKind; time: number }
  | { t: 'draw'; n: number; time: number }
  /** picked: chosen from a draw of POWER_CHOICE (used: played straight away, left: the one put back) */
  | { t: 'reward'; cards: SeekerKind[]; lost: number; time: number; unlock?: boolean; picked?: boolean; used?: boolean; left?: SeekerKind[] }
  | { t: 'photo'; kind: PhotoKind; photo: Photo | null; cost: number; time: number; at: number }
  | { t: 'power'; card: SeekerKind; detail?: string; removed?: number; time: number }
  | { t: 'endgame'; left: number; time: number }
  | { t: 'shift'; n: number; time: number }
  | { t: 'split'; text: string; removed: number; time: number }
  | { t: 'found'; at: number; time: number }
  | { t: 'giveup'; time: number }
  /** multiplayer: the seekers' turn timer ran out; minutes added to the hider's time */
  | { t: 'timeout'; minutes: number; time: number };

export type PhotoKind = 'area' | 'station' | 'statue' | 'mountain' | 'shrine' | 'castle' | 'bridge' | 'water' | 'food';
export interface Photo {
  url: string;
  /** author and licence: only shown once the round is over (it can give the place away) */
  credit: string;
  /** Commons page, only linked once the round is over */
  page: string;
  /** "closest …" photos: distance from the hiding spot */
  km?: number;
}
export const PHOTO_COST = 30;
export const PHOTO_KINDS: PhotoKind[] = ['station', 'area', 'statue', 'mountain', 'shrine', 'castle', 'bridge', 'water', 'food'];
export const PHOTO_INFO: Record<PhotoKind, { name: string; ask: string; text: string }> = {
  station: { name: 'View from your station', ask: 'Send me a photo of the view from your station.', text: 'A photo taken within a few hundred metres of the hiding station, looking around, not at the station itself.' },
  area: { name: 'Somewhere nearby', ask: 'Send me a photo from somewhere within 20 km of your station.', text: 'A random photo taken within about 20 km of the hiding spot.' },
  statue: { name: 'Closest statue', ask: 'Send me a photo of the statue or monument closest to your station.', text: 'The closest statue, sculpture or monument (within 15 km), and how far it is from the hiding spot.' },
  mountain: { name: 'Closest mountain', ask: 'Send me a photo of the mountain closest to your station.', text: 'The closest mountain, volcano or hill (within 40 km), and how far it is from the hiding spot.' },
  shrine: { name: 'Closest shrine or temple', ask: 'Send me a photo of the shrine or temple closest to your station.', text: 'The closest Shinto shrine or Buddhist temple (within 8 km), and how far it is from the hiding spot.' },
  castle: { name: 'Closest castle', ask: 'Send me a photo of the castle closest to your station.', text: 'The closest castle or castle ruin (within 80 km), and how far it is from the hiding spot.' },
  bridge: { name: 'Closest bridge', ask: 'Send me a photo of the bridge closest to your station.', text: 'The closest notable bridge (within 12 km), and how far it is from the hiding spot.' },
  water: { name: 'Largest body of water', ask: 'Send me a photo of the largest body of water near you.', text: 'The largest lake, reservoir, bay or lagoon within about 40 km, and how far it is from the hiding spot.' },
  food: { name: 'Popular local food', ask: 'Send me a photo of the food popular where you are.', text: 'A dish the hider’s prefecture is known for. It shows the area, not the distance.' },
};

export interface Effects {
  express: boolean;
  freeAsk: boolean;
  shield: boolean;
  /** Bullet Ticket: half the time on board on the next ride */
  bullet?: boolean;
}

export interface GameState {
  v: 2;
  mode: GameMode;
  difficulty: Difficulty;
  seedKey: string; // e.g. daily:2026-12-03
  start: number;
  hide: number;
  here: number;
  rideFrom: number | null;
  time: number;
  candidates: number[];
  asked: Record<string, number>; // key -> question index when asked
  qCount: number;
  log: LogEntry[];
  rng: number;
  deck: CardKind[];
  discard: CardKind[];
  hand: CardKind[];
  curse: CardKind | null; // pending ride curse (cancelled / signal)
  amnesia: { cat: Category; until: number } | null;
  vetoLock: Record<string, number>; // key -> qCount until which it is locked
  seekerDeck: SeekerKind[];
  seekerHand: SeekerKind[];
  effects: Effects;
  /** Final Approach: switched on once few stations are left, stays on */
  endgame: boolean;
  splitUsed: boolean;
  /** seeker powers switched on (fewer than POWER_UNLOCK stations left) */
  powersOn?: boolean;
  /** 1v1: the hider armed a veto for the seeker's next question */
  vetoArmed?: boolean;
  /** 1v1: game time at which the current seeker shift started */
  shiftStart?: number;
  shiftNo?: number;
  /** minutes added to the final time by questions asked (ASK_BONUS per card drawn) */
  qBonus?: number;
  /** multiplayer: cards drawn together, waiting for the hider to keep one */
  picks?: CardKind[][];
  /** Bridge Toll: the seeker's next question or photo costs double */
  toll?: boolean;
  /** Camera Shy: photos locked until qCount reaches this */
  photoLock?: number;
  /** powers drawn POWER_CHOICE at a time, waiting for the seeker to keep or use one */
  powerPicks?: { cards: SeekerKind[]; unlock?: boolean }[];
  /** the computer hider's personality (daily from PERSONA_EPOCH, and practice) */
  persona?: PersonaId;
  status: 'playing' | 'found' | 'gaveup';
}

/** powers can only be earned once fewer stations than this remain */
export const POWER_UNLOCK = 800;
/** Final Approach starts when this many stations or fewer remain */
export const ENDGAME_AT = 30;

const POOLS: Record<Difficulty, number> = { easy: 20000, medium: 2000, hard: 0 };

export function jstDateKey(d = new Date()): string {
  const j = new Date(d.getTime() + 9 * 3600 * 1000);
  return j.toISOString().slice(0, 10);
}

/** first daily hunt (#1); the archive lists every day from here to today */
export const DAILY_EPOCH = '2026-11-24';

export function dailyNumber(dateKey: string): number {
  const epoch = Date.parse(DAILY_EPOCH + 'T00:00:00Z');
  return Math.round((Date.parse(dateKey + 'T00:00:00Z') - epoch) / 86400000) + 1;
}

/** every day from the first daily to today, newest first */
export function archiveDates(today: string): string[] {
  const out: string[] = [];
  const d = new Date(today + 'T00:00:00Z');
  const first = Date.parse(DAILY_EPOCH + 'T00:00:00Z');
  while (d.getTime() >= first) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return out;
}

/** Tokyo Station: the start of 1v1 matches and of the early daily hunts */
export function tokyoStation(data: GameData): number {
  const t = data.playable.find((id) => data.stations[id].ja === '東京' && data.stations[id].modes.includes('shinkansen'));
  return t ?? data.playable[0];
}

/** the cities a daily hunt can start from: the main station of each, found by its Japanese name */
export const START_CITIES: { en: string; ja: string; station: string }[] = [
  { en: 'Tokyo', ja: '東京', station: '東京' },
  { en: 'Sendai', ja: '仙台', station: '仙台' },
  { en: 'Nagoya', ja: '名古屋', station: '名古屋' },
  { en: 'Osaka', ja: '大阪', station: '大阪' },
  { en: 'Kyoto', ja: '京都', station: '京都' },
  { en: 'Nara', ja: '奈良', station: '奈良' },
  { en: 'Hiroshima', ja: '広島', station: '広島' },
  { en: 'Fukuoka', ja: '福岡', station: '博多' },
  { en: 'Kanazawa', ja: '金沢', station: '金沢' },
  { en: 'Niigata', ja: '新潟', station: '新潟' },
  { en: 'Kagoshima', ja: '鹿児島', station: '鹿児島中央' },
];
/** from this day the daily start rotates through START_CITIES; earlier days start in Tokyo */
export const START_EPOCH = '2026-12-05';
/** earlier days moved off Tokyo by hand (no results had been recorded for them) */
const START_OVERRIDES: Record<string, string> = { '2026-11-26': 'Osaka', '2026-11-27': 'Sendai', '2026-11-28': 'Hiroshima' };

/** which START_CITIES entry a daily starts from: each block of 11 days visits every city once,
 * in a seeded order that never repeats a city across the join of two blocks */
export function dailyStartCity(dateKey: string): number {
  const byName = (en: string) => START_CITIES.findIndex((c) => c.en === en);
  if (START_OVERRIDES[dateKey]) return byName(START_OVERRIDES[dateKey]);
  if (dateKey < START_EPOCH) return 0;
  const n = START_CITIES.length;
  const day = Math.round((Date.parse(dateKey + 'T00:00:00Z') - Date.parse(START_EPOCH + 'T00:00:00Z')) / 86400000);
  const block = (b: number): number[] => {
    const order = new Rng(hashSeed('start:' + b)).shuffle(START_CITIES.map((_, i) => i));
    // the first day of the rotation is never Tokyo (the days before it all were)
    const prevLast = b === 0 ? 0 : block(b - 1).at(-1)!;
    if (order[0] === prevLast) [order[0], order[1]] = [order[1], order[0]];
    return order;
  };
  return block(Math.floor(day / n))[day % n];
}

/** the station a daily hunt starts from */
export function dailyStart(data: GameData, dateKey: string): number {
  const c = START_CITIES[dailyStartCity(dateKey)];
  if (c.en === 'Tokyo') return tokyoStation(data);
  const S = data.stations;
  // the busiest station of that name (Osaka: the JR station at Umeda)
  const ids = data.playable.filter((id) => S[id].ja === c.station).sort((a, b) => (S[b].pax ?? 0) - (S[a].pax ?? 0));
  return ids[0] ?? tokyoStation(data);
}

export function newGame(data: GameData, mode: GameMode, difficulty: Difficulty, seedKey: string): GameState {
  const rng = new Rng(hashSeed(seedKey));
  const S = data.stations;
  const hubs = data.playable.filter((id) => (S[id].pax ?? 0) >= 30000);
  const randomStart = rng.pick(hubs);
  const start = mode === 'daily' ? dailyStart(data, seedKey.replace('daily:', '')) : randomStart;
  const pool = data.playable.filter((id) => (S[id].pax ?? 0) >= POOLS[difficulty] && id !== start && stDist(S[id], S[start]) >= 30);
  // the computer hider's personality narrows the pool (dailies before PERSONA_EPOCH have none: same spot as before)
  const persona = mode === 'daily' ? dailyPersona(seedKey.replace('daily:', '')) : mode === 'practice' ? practicePersona(seedKey) : null;
  const hide = rng.pick(personaPool(pool, S, persona));
  // the Trickster carries an extra Veto and an extra Amnesia
  const deck = rng.shuffle<CardKind>(persona === 'trickster' ? [...DECK, 'veto', 'amnesia'] : [...DECK]);
  const seekerDeck = rng.shuffle([...SEEKER_DECK]);
  return {
    v: 2, mode, difficulty, seedKey, start, hide, here: start, rideFrom: null, time: 0,
    // you are standing at the start station: it is not the hiding spot
    candidates: data.playable.filter((id) => id !== start), asked: {}, qCount: 0,
    log: [{ t: 'start', at: start, time: 0 }],
    rng: rng.state, deck, discard: [], hand: [], curse: null, amnesia: null, vetoLock: {},
    seekerDeck, seekerHand: [], effects: { express: false, freeAsk: false, shield: false },
    endgame: false, splitUsed: false,
    ...(persona ? { persona } : {}),
    status: 'playing',
  };
}

/** 1v1 round: the hider chose a station reachable within `radius` minutes of `start` */
export function newVersusGame(e: Engine, start: number, hide: number, radius: number, seedKey: string): GameState {
  const g = newGame(e.data, 'versus', 'medium', seedKey);
  const tree = shortestTree(e.net, start);
  g.start = start;
  g.here = start;
  g.hide = hide;
  // the seeker knows the rule: the hider is within the radius of the start
  g.candidates = reachableWithin(e, start, radius, tree);
  g.log = [{ t: 'start', at: start, time: 0 }];
  g.vetoArmed = false;
  g.shiftStart = 0;
  g.shiftNo = 1;
  return g;
}

export function reachableWithin(e: Engine, start: number, minutes: number, tree?: Tree): number[] {
  const t = tree ?? shortestTree(e.net, start);
  return e.data.playable.filter((id) => id !== start && t.time[id] <= minutes);
}

/** 1v1: the seeker's shift is over; the hider draws one card */
export function endShift(g0: GameState): GameState {
  const g: GameState = structuredClone(g0);
  const rng = new Rng(g.rng);
  const out: LogEntry[] = [];
  drawCards(g, 1, rng, out);
  g.log.push({ t: 'shift', n: g.shiftNo ?? 1, time: g.time }, ...out);
  g.shiftNo = (g.shiftNo ?? 1) + 1;
  g.shiftStart = g.time;
  g.rng = rng.state;
  return g;
}

/** 1v1: the hider plays a card from their hand */
export function hiderPlay(g0: GameState, index: number, cat?: Category): { state: GameState; message: string; ok: boolean } {
  const card = g0.hand[index];
  if (!card) return { state: g0, message: '', ok: false };
  const info = CARD_INFO[card];
  const blocked = cardBlock(g0, card);
  if (blocked) return { state: g0, message: blocked, ok: false };
  if (card === 'amnesia' && !cat) return { state: g0, message: 'Choose a category to lock.', ok: false };
  const g: GameState = structuredClone(g0);
  g.hand.splice(index, 1);
  g.discard.push(card);
  if (card === 'veto') {
    g.vetoArmed = true;
    return { state: g, message: 'Veto armed: the seeker’s next question will be refused.', ok: true };
  }
  const out: LogEntry[] = [];
  const blockedByShield = applyCurse(g, card, out, cat);
  g.log.push(...out);
  if (blockedByShield) return { state: g, message: `The seeker’s Shield blocked your ${info.name}.`, ok: true };
  return { state: g, message: `${info.name} played.`, ok: true };
}

/** a curse hits the seeker (or the Shield); returns true when the Shield blocked it */
function applyCurse(g: GameState, card: CardKind, out: LogEntry[], cat?: Category): boolean {
  if (g.effects.shield) {
    g.effects.shield = false;
    out.push({ t: 'blocked', card, time: g.time });
    return true;
  }
  let detail: string | undefined;
  if (card === 'amnesia') {
    g.amnesia = { cat: cat!, until: g.qCount + 3 };
    detail = cat;
  } else if (card === 'toll') g.toll = true;
  else if (card === 'camera') g.photoLock = g.qCount + 3;
  else if (card === 'lost') g.time += CARD_INFO.lost.minutes!;
  else g.curse = card;
  out.push({ t: 'curse', card, time: g.time, ...(detail ? { detail } : {}) });
  return false;
}

/** Camera Shy: questions left before photos can be asked for again (0: not locked) */
export function photoLocked(g: GameState): number {
  return g.photoLock != null && g.qCount < g.photoLock ? g.photoLock - g.qCount : 0;
}

/** multiplayer: the hider throws a card away (used when their hand is over the limit) */
export function hiderDiscard(g0: GameState, index: number): GameState {
  if (!g0.hand[index]) return g0;
  const g: GameState = structuredClone(g0);
  g.discard.push(...g.hand.splice(index, 1));
  return g;
}

/** multiplayer: the hider keeps one card of the oldest waiting draw (or none, index -1); the rest are discarded */
export function hiderKeep(g0: GameState, index: number): GameState {
  const set = g0.picks?.[0];
  if (!set || (index !== -1 && !set[index])) return g0;
  const g: GameState = structuredClone(g0);
  const [first] = g.picks!.splice(0, 1);
  if (index >= 0) g.hand.push(first[index]);
  g.discard.push(...first.filter((_, i) => i !== index));
  return g;
}

/** why the hider can't play this card right now (null: playable) */
export function cardBlock(g: GameState, card: CardKind): string | null {
  if (CARD_INFO[card].type === 'bonus') return 'Counts automatically while the hider holds it.';
  if (RIDE_CURSES.includes(card) && g.curse) return `${CARD_INFO[g.curse].name} is already waiting for the seeker’s next ride.`;
  if (card === 'amnesia' && g.amnesia && g.qCount < g.amnesia.until) return 'Amnesia is already active.';
  if (card === 'veto' && g.vetoArmed) return 'A veto is already armed.';
  if (card === 'toll' && g.toll) return 'A Bridge Toll is already waiting.';
  if (card === 'camera' && photoLocked(g)) return 'Photos are already locked.';
  return null;
}

/** why the seeker can't use this power right now (null: usable) */
export function powerBlock(g: GameState, card: SeekerKind): string | null {
  if (g.endgame) return 'Powers are locked in the Final Approach.';
  if (card === 'express' && g.effects.express) return 'An Express Pass is already active.';
  if (card === 'freeAsk' && g.effects.freeAsk) return 'A Free Question is already waiting.';
  if (card === 'shield' && g.effects.shield) return 'A Shield is already up.';
  if (card === 'bullet' && g.effects.bullet) return 'A Bullet Ticket is already active.';
  if (card === 'cleanse' && !cursed(g)) return 'No curse to clear right now.';
  return null;
}

/** any curse active on the seeker right now */
export function cursed(g: GameState): boolean {
  return !!g.curse || !!(g.amnesia && g.qCount < g.amnesia.until) || !!g.toll || photoLocked(g) > 0;
}

/** upgrade a saved game from an older version */
export function migrate(g: GameState | (Omit<GameState, 'v'> & { v: number })): GameState {
  const x = g as GameState;
  if (!x.seekerDeck) x.seekerDeck = new Rng(hashSeed(x.seedKey + ':seeker')).shuffle([...SEEKER_DECK]);
  if (!x.seekerHand) x.seekerHand = [];
  if (!x.effects) x.effects = { express: false, freeAsk: false, shield: false };
  if (x.endgame === undefined) x.endgame = false;
  if (x.splitUsed === undefined) x.splitUsed = false;
  checkEndgame(x);
  x.v = 2;
  return x;
}

export interface Engine {
  data: GameData;
  net: Network;
}

export function askContext(e: Engine, g: GameState, reach: Tree | null): AskContext {
  const S = e.data.stations;
  return { data: e.data, here: S[g.here], rideFrom: g.rideFrom != null ? S[g.rideFrom] : null, reach, candidatesLeft: g.candidates.length };
}

export function availability(e: Engine, g: GameState, q: Question, ctx: AskContext): string | null {
  const cl = categoryLocked(q.cat, ctx);
  if (cl) return cl;
  if (g.amnesia && g.amnesia.cat === q.cat && g.qCount < g.amnesia.until) return `amnesia: ${g.amnesia.until - g.qCount} more`;
  if (g.vetoLock[q.key] !== undefined && g.qCount < g.vetoLock[q.key]) return `vetoed: again in ${g.vetoLock[q.key] - g.qCount}`;
  if (g.asked[q.key] !== undefined) return 'already asked';
  const asked = Object.keys(g.asked);
  if (q.cat === 'radar') {
    const r = q.key.split(':')[1];
    if (asked.some((k) => k.startsWith(`radar:${r}:`))) return 'already used';
  }
  if (q.cat === 'thermo' && thermoUsed(g) >= THERMO_USES) return `all ${THERMO_USES} used`;
  if (q.spot && lineRidesUsed(g) >= LINE_RIDE_USES) return `both line rides used`;
  return null;
}

/** line rides along a city line so far (2 per game) */
export function lineRidesUsed(g: GameState): number {
  return Object.keys(g.asked).filter((k) => k.startsWith('lineride:')).length;
}

export function thermoUsed(g: GameState): number {
  return Object.keys(g.asked).filter((k) => k.startsWith('thermo:')).length;
}

/** each kind of photo can be asked for once (a failed lookup does not count) */
export function photoUsed(g: GameState, kind: PhotoKind): boolean {
  return g.log.some((l) => l.t === 'photo' && l.kind === kind && l.photo);
}

/** the hider sends a photo; null means none could be found (free, can be tried again) */
export function askPhoto(g0: GameState, kind: PhotoKind, photo: Photo | null): GameState {
  const g: GameState = structuredClone(g0);
  if (g.status !== 'playing' || photoUsed(g, kind) || photoLocked(g)) return g;
  const rng = new Rng(g.rng);
  const cost = photo ? photoCost(g) : 0;
  if (photo) {
    g.effects.freeAsk = false;
    g.toll = false;
    g.qCount += 1;
  }
  g.time += cost;
  g.log.push({ t: 'photo', kind, photo, cost, time: g.time, at: g.here });
  if (photo) {
    const extra: LogEntry[] = [];
    g.qBonus = (g.qBonus ?? 0) + ASK_BONUS;
    drawCards(g, cardsOffered(1), rng, extra);
    g.log.push(...extra);
  }
  g.rng = rng.state;
  return g;
}

/** what a question would split the remaining stations into (no hider information) */
export function preview(e: Engine, g: GameState, q: Question): { yes: Set<number>; no: number } {
  const S = e.data.stations;
  const yes = new Set<number>();
  for (const id of g.candidates) if (q.answer(S[id]) === 'y') yes.add(id);
  return { yes, no: g.candidates.length - yes.size };
}

export function questionCost(g: GameState, q: Question): number {
  return g.effects.freeAsk ? 0 : q.cost * (g.toll ? 2 : 1);
}

export function photoCost(g: GameState): number {
  return g.effects.freeAsk ? 0 : PHOTO_COST * (g.toll ? 2 : 1);
}

/** switch Final Approach on when few enough stations remain */
function checkEndgame(g: GameState) {
  // powers switch on below POWER_UNLOCK stations, with one free power to start
  if (!g.powersOn && g.status === 'playing' && g.candidates.length < POWER_UNLOCK) {
    g.powersOn = true;
    if (g.candidates.length > ENDGAME_AT) offerPowers(g, new Rng(hashSeed(g.seedKey + ':unlock')), true);
  }
  if (!g.endgame && g.status === 'playing' && g.candidates.length <= ENDGAME_AT) {
    g.endgame = true;
    // powers are locked from here: draws still waiting go back
    for (const p of g.powerPicks ?? []) g.seekerDeck.unshift(...p.cards);
    g.powerPicks = [];
    g.log.push({ t: 'endgame', left: g.candidates.length, time: g.time });
  }
}

function drawCards(g: GameState, n: number, rng: Rng, out: LogEntry[]) {
  const drawn: CardKind[] = [];
  for (let i = 0; i < n; i++) {
    if (!g.deck.length) {
      g.deck = rng.shuffle(g.discard);
      g.discard = [];
      if (!g.deck.length) break;
    }
    drawn.push(g.deck.pop()!);
  }
  if (!drawn.length) return;
  out.push({ t: 'draw', n: drawn.length, time: g.time });
  // a human (multiplayer) hider keeps one card of each draw: a single card goes straight to the hand
  if (g.mode === 'versus') {
    if (drawn.length === 1) g.hand.push(drawn[0]);
    else (g.picks ??= []).push(drawn);
    return;
  }
  // the computer hider keeps one card too: a curse it can play right now, else the most valuable card
  const playable = (c: CardKind) => CARD_INFO[c].type === 'curse' && !cardBlock(g, c);
  // (the Trickster first makes sure it holds a Veto)
  let pick = g.persona === 'trickster' && !g.hand.includes('veto') ? drawn.indexOf('veto') : -1;
  if (pick < 0) pick = drawn.findIndex(playable);
  if (pick < 0) {
    pick = 0;
    for (let i = 1; i < drawn.length; i++) if (cardValue(drawn[i]) > cardValue(drawn[pick])) pick = i;
  }
  const c = drawn[pick];
  g.discard.push(...drawn.filter((_, i) => i !== pick));
  if (playable(c)) {
    const cat = c === 'amnesia' ? rng.pick<Category>(['radar', 'matching', 'measuring', 'transit']) : undefined;
    applyCurse(g, c, out, cat);
    g.discard.push(c);
    return;
  }
  if (CARD_INFO[c].type === 'curse') {
    g.discard.push(c);
    return;
  }
  g.hand.push(c);
  while (g.hand.length > HAND_LIMIT) {
    let worst = 0;
    for (let i = 1; i < g.hand.length; i++) if (cardValue(g.hand[i]) < cardValue(g.hand[worst])) worst = i;
    g.discard.push(g.hand.splice(worst, 1)[0]);
  }
}

/** a power reward: POWER_CHOICE cards are drawn and wait for the seeker to keep or use one (pickPower) */
function offerPowers(g: GameState, rng: Rng, unlock?: boolean) {
  const cards: SeekerKind[] = [];
  for (let i = 0; i < POWER_CHOICE; i++) {
    if (!g.seekerDeck.length) g.seekerDeck = rng.shuffle([...SEEKER_DECK]);
    cards.push(g.seekerDeck.pop()!);
  }
  (g.powerPicks ??= []).push(unlock ? { cards, unlock } : { cards });
}

/** the seeker chooses from the oldest waiting draw: keep a card (which < 0: neither), or use it straight away.
 * The other card goes back under the deck. */
export function pickPower(e: Engine, g0: GameState, which: number, use: boolean): PowerResult {
  const set = g0.powerPicks?.[0];
  if (!set || g0.status !== 'playing' || (which >= 0 && !set.cards[which])) return { state: g0, message: '' };
  const card = which >= 0 ? set.cards[which] : null;
  if (card && use && powerBlock(g0, card)) return { state: g0, message: '' };
  if (card && !use && g0.seekerHand.length >= SEEKER_HAND_LIMIT) return { state: g0, message: '' };
  let g: GameState = structuredClone(g0);
  g.powerPicks!.shift();
  const left = set.cards.filter((_, i) => i !== which);
  g.seekerDeck.unshift(...left);
  g.log.push({ t: 'reward', cards: card ? [card] : [], lost: 0, time: g.time, picked: true, left, ...(set.unlock ? { unlock: true } : {}), ...(card && use ? { used: true } : {}) });
  if (!card) return { state: g, message: 'No power taken.' };
  if (!use) {
    g.seekerHand.push(card);
    return { state: g, message: `${SEEKER_INFO[card].name} kept for later.` };
  }
  g.seekerHand.push(card);
  const r = playPower(e, g, g.seekerHand.length - 1);
  g = r.state;
  return { state: g, message: r.message };
}

function earnPowers(g: GameState, n: number, rng: Rng): number {
  for (let i = 0; i < n; i++) offerPowers(g, rng);
  return n;
}

export interface AskResult {
  state: GameState;
  vetoed: boolean;
  answer?: string;
  removed?: number;
  /** power draws earned (each waits in powerPicks for the seeker to choose) */
  rewards: number;
  rewardLost: number;
  /** hider cards played as a result of this question (for first-time explanations) */
  hiderPlays: CardKind[];
}

export function ask(e: Engine, g0: GameState, q: Question): AskResult {
  const g: GameState = structuredClone(g0);
  const S = e.data.stations;
  const rng = new Rng(g.rng);
  const hideAns = q.answer(S[g.hide]);
  // a line ride that passes the hider's platform: the seeker spots them, so only that station is left
  const spotted = !!q.spot && hideAns === 'y';
  const keep = spotted ? [g.hide] : g.candidates.filter((id) => q.answer(S[id]) === hideAns);
  const before = g.candidates.length;
  const removed = before - keep.length;
  const cost = questionCost(g, q);
  g.effects.freeAsk = false;
  g.toll = false;
  g.qCount += 1;
  // hider's veto: used when the answer would cut deep, or would nearly end the hunt
  const vi = g.mode === 'versus' ? -1 : g.hand.indexOf('veto');
  // the Trickster vetoes much earlier
  const trick = g.persona === 'trickster';
  const autoVeto = vi >= 0 && removed > 0 && (keep.length <= (trick ? 8 : 3) || removed / before >= (trick ? 0.5 : 0.7));
  if (autoVeto || (g.mode === 'versus' && g.vetoArmed)) {
    if (autoVeto) {
      g.hand.splice(vi, 1);
      g.discard.push('veto');
    }
    g.vetoArmed = false;
    const vcost = Math.ceil(cost / 2);
    g.time += vcost;
    g.vetoLock[q.key] = g.qCount + 3;
    g.log.push({ t: 'veto', text: q.ask, cost: vcost, time: g.time, at: g.here });
    g.rng = rng.state;
    return { state: g, vetoed: true, rewards: 0, rewardLost: 0, hiderPlays: ['veto'] };
  }
  g.time += cost;
  g.asked[q.key] = g.qCount;
  g.candidates = keep;
  const said = spotted ? `Someone familiar on the platform at ${S[g.hide].en}` : q.say(hideAns);
  g.log.push({ t: 'ask', key: q.key, cat: q.cat, text: q.ask, answer: said, raw: hideAns, cost, removed, left: keep.length, time: g.time, at: g.here });
  const extra: LogEntry[] = [];
  // a good question earns the seeker powers
  const share = before ? removed / before : 0;
  const earn = before >= POWER_UNLOCK || g.endgame || keep.length <= ENDGAME_AT ? 0 : share >= REWARD_TWO ? 2 : share >= REWARD_ONE ? 1 : 0;
  const rewards = earnPowers(g, earn, rng);
  g.qBonus = (g.qBonus ?? 0) + ASK_BONUS * q.draws;
  drawCards(g, cardsOffered(q.draws), rng, extra);
  g.log.push(...extra);
  checkEndgame(g);
  g.rng = rng.state;
  const hiderPlays = extra.filter((l) => l.t === 'curse').map((l) => (l as Extract<LogEntry, { t: 'curse' }>).card);
  return { state: g, vetoed: false, answer: hideAns, removed, rewards, rewardLost: 0, hiderPlays };
}

export function ridePenalty(g: GameState, j: Journey): number {
  if (g.curse === 'cancelled') return 45;
  if (g.curse === 'signal' && !g.effects.express) return Math.round(j.waitMinutes);
  if (g.curse === 'slow') return Math.round(j.minutes * 0.5);
  if (g.curse === 'missed') return 15 * Math.max(1, j.legs.filter((l) => l.line >= 0).length);
  return 0;
}

export function rideMinutes(g: GameState, j: Journey): { total: number; saved: number; extra: number } {
  const onBoard = Math.max(0, j.minutes - j.waitMinutes);
  const saved = (g.effects.express ? Math.round(j.waitMinutes) : 0) + (g.effects.bullet ? Math.round(onBoard / 2) : 0);
  const extra = ridePenalty(g, j);
  return { total: Math.max(1, j.minutes - saved + extra), saved, extra };
}

export function ride(e: Engine, g0: GameState, j: Journey): GameState {
  const g: GameState = structuredClone(g0);
  const { total, saved, extra } = rideMinutes(g, j);
  const { swept, spotted } = windowSweep(g, j);
  g.curse = null;
  g.effects.express = false;
  g.effects.bullet = false;
  g.time += total;
  g.log.push({
    t: 'ride', from: g.here, to: j.to, minutes: Math.round(j.minutes), extra, saved,
    ...(g.endgame ? { swept: swept.size, spotted: spotted ?? undefined } : {}),
    legs: j.legs.map((l) => ({ line: l.line, from: l.from, to: l.to, minutes: Math.round(l.minutes), wait: Math.round(l.wait) })),
    time: g.time,
  });
  g.rideFrom = g.here;
  g.here = j.to;
  if (j.to === g.hide) {
    g.status = 'found';
    g.log.push({ t: 'found', at: j.to, time: g.time });
  } else {
    // you looked around the platform: not here; in Final Approach also everything seen from the window
    g.candidates = g.candidates.filter((c) => c !== j.to && !(g.endgame && swept.has(c)));
    checkEndgame(g);
  }
  return g;
}

/** Final Approach, watch from the window: possible stations the train stops at on the way */
export function windowSweep(g: GameState, j: Journey): { swept: Set<number>; spotted: number | null } {
  const swept = new Set<number>();
  let spotted: number | null = null;
  if (!g.endgame) return { swept, spotted };
  const cand = new Set(g.candidates);
  for (const id of j.path.slice(1, -1)) {
    if (!cand.has(id)) continue;
    if (id === g.hide) spotted = id; // you cannot rule it out: someone familiar is on that platform
    else swept.add(id);
  }
  return { swept, spotted };
}

// ---------------------------------------------------------------- Final Approach: split and first letters
export interface SplitPlan {
  axis: 'ns' | 'ew';
  /** stations in the north / west half */
  first: Set<number>;
  labels: [string, string];
  line: [number, number][];
}

/** cut the remaining stations in two halves along their longer extent */
export function splitPlan(e: Engine, g: GameState): SplitPlan {
  const S = e.data.stations;
  const ids = g.candidates;
  const lats = ids.map((i) => S[i].lat), lons = ids.map((i) => S[i].lon);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const k = Math.cos((midLat * Math.PI) / 180);
  const ns = Math.max(...lats) - Math.min(...lats) >= (Math.max(...lons) - Math.min(...lons)) * k;
  const key = (i: number) => (ns ? -S[i].lat : S[i].lon); // north first / west first
  const sorted = [...ids].sort((a, b) => key(a) - key(b));
  const first = new Set(sorted.slice(0, Math.ceil(sorted.length / 2)));
  const a = sorted[Math.ceil(sorted.length / 2) - 1], b = sorted[Math.ceil(sorted.length / 2)] ?? a;
  const pad = 3;
  let line: [number, number][];
  if (ns) {
    const cut = (S[a].lat + S[b].lat) / 2;
    line = [[Math.min(...lons) - pad, cut], [Math.max(...lons) + pad, cut]];
  } else {
    const cut = (S[a].lon + S[b].lon) / 2;
    line = [[cut, Math.min(...lats) - pad], [cut, Math.max(...lats) + pad]];
  }
  return { axis: ns ? 'ns' : 'ew', first, labels: ns ? ['north', 'south'] : ['west', 'east'], line };
}

/** the one free Split: the hider says which half of the remaining stations they are in */
export function playSplit(e: Engine, g0: GameState): PowerResult {
  if (g0.splitUsed || !g0.endgame || g0.candidates.length < 2) return { state: g0, message: '' };
  const g: GameState = structuredClone(g0);
  const plan = splitPlan(e, g);
  const inFirst = plan.first.has(g.hide);
  const before = g.candidates.length;
  g.candidates = g.candidates.filter((c) => plan.first.has(c) === inFirst);
  const half = plan.labels[inFirst ? 0 : 1];
  const removed = before - g.candidates.length;
  g.splitUsed = true;
  g.log.push({ t: 'split', text: `The hider is in the ${half} half`, removed, time: g.time });
  return { state: g, message: `Split: the hider is in the ${half} half. ${removed} stations ruled out.` };
}

/** Final Approach questions: does the station's English name start with a letter? */
export function letterQuestions(e: Engine, g: GameState): Question[] {
  const S = e.data.stations;
  const first = (s: Station) => (s.en.trim()[0] ?? '?').toUpperCase();
  const letters = [...new Set(g.candidates.map((i) => first(S[i])))].sort();
  return letters.map((L) => ({
    key: `letter:${L}`, cat: 'endgame' as Category, group: L,
    ask: `Does your station's English name start with “${L}”?`, cost: 10, draws: 1,
    answer: (s: Station) => (first(s) === L ? 'y' : 'n'),
    say: (a: string) => (a === 'y' ? `Yes, it starts with ${L}` : `No, not ${L}`),
  }));
}

const DIRS = ['north', 'east', 'south', 'west'] as const;

export function bearingSector(from: Station, to: Station): number {
  const y = to.lat - from.lat;
  const x = (to.lon - from.lon) * Math.cos((from.lat * Math.PI) / 180);
  const deg = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360; // 0 = north, 90 = east
  return Math.floor(((deg + 45) % 360) / 90);
}

export interface PowerResult {
  state: GameState;
  message: string;
}

export function playPower(e: Engine, g0: GameState, index: number): PowerResult {
  const g: GameState = structuredClone(g0);
  const S = e.data.stations;
  const rng = new Rng(g.rng);
  const card = g.seekerHand[index];
  // Final Approach: powers are locked
  if (!card || powerBlock(g0, card)) return { state: g0, message: '' };
  g.seekerHand.splice(index, 1);
  let message = '';
  let removed: number | undefined;
  let detail: string | undefined;
  switch (card) {
    case 'express':
      g.effects.express = true;
      message = 'Express Pass ready: no waiting on your next ride.';
      break;
    case 'freeAsk':
      g.effects.freeAsk = true;
      message = 'Your next question is free.';
      break;
    case 'shield':
      g.effects.shield = true;
      message = 'Shield up: the next curse will be blocked.';
      break;
    case 'cleanse': {
      const had = cursed(g);
      g.curse = null;
      g.amnesia = null;
      g.toll = false;
      g.photoLock = undefined;
      message = had ? 'Curses cleared.' : 'No curse was active; nothing to clear.';
      break;
    }
    case 'refund':
    case 'golden': {
      const r = Math.min(card === 'golden' ? 45 : 15, g.time);
      g.time -= r;
      detail = `−${r} min`;
      message = `${r} minutes refunded.`;
      break;
    }
    case 'bullet':
      g.effects.bullet = true;
      message = 'Bullet Ticket ready: half the time on board on your next ride.';
      break;
    case 'lookout':
    case 'announce':
    case 'insider': {
      const here = S[g.here];
      const regionOf = (s: Station) => e.data.meta.prefs[s.pref]?.region ?? -1;
      const test = card === 'lookout' ? (s: Station) => stDist(s, here) <= 25
        : card === 'announce' ? (s: Station) => (s.pax ?? 0) > 10000
          : (s: Station) => regionOf(s) === regionOf(S[g.hide]);
      const yes = test(S[g.hide]);
      const before = g.candidates.length;
      g.candidates = g.candidates.filter((c) => test(S[c]) === yes);
      removed = before - g.candidates.length;
      detail = card === 'lookout' ? (yes ? 'within 25 km' : 'farther than 25 km')
        : card === 'announce' ? (yes ? 'a busy station (over 10,000 a day)' : 'a quiet station (10,000 a day or fewer)')
          : `in ${e.data.meta.regions[regionOf(S[g.hide])] ?? 'that region'}`;
      message = `The hider is ${detail}. ${removed.toLocaleString('en')} stations ruled out.`;
      break;
    }
    case 'scout': {
      const pool = g.candidates.filter((c) => c !== g.hide);
      const n = Math.max(1, Math.floor(g.candidates.length * 0.2));
      const out = new Set(rng.shuffle(pool).slice(0, Math.min(n, pool.length)));
      g.candidates = g.candidates.filter((c) => !out.has(c));
      removed = out.size;
      message = `Your scout rules out ${out.size.toLocaleString('en')} stations.`;
      break;
    }
    case 'compass': {
      const here = S[g.here];
      const sec = bearingSector(here, S[g.hide]);
      const before = g.candidates.length;
      g.candidates = g.candidates.filter((c) => bearingSector(here, S[c]) === sec);
      removed = before - g.candidates.length;
      detail = DIRS[sec];
      message = `The compass points ${DIRS[sec]}. ${removed.toLocaleString('en')} stations ruled out.`;
      break;
    }
  }
  g.log.push({ t: 'power', card, detail, removed, time: g.time });
  checkEndgame(g);
  g.rng = rng.state;
  return { state: g, message };
}

export function giveUp(g0: GameState): GameState {
  const g: GameState = structuredClone(g0);
  g.status = 'gaveup';
  g.log.push({ t: 'giveup', time: g.time });
  return g;
}

/** browser tests only: ?turn=N shortens the turn timers, and only on localhost (so nobody can use it to farm penalties) */
export function testTurnSeconds(): number | null {
  if (typeof location === 'undefined' || !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return null;
  const v = Number(new URLSearchParams(location.search).get('turn'));
  return v >= 5 && v < 300 ? v : null;
}
/** single player: real seconds for each move; running out adds SOLO_TURN_PENALTY game minutes and starts a new turn */
export const SOLO_TURN_SECONDS = testTurnSeconds() ?? 180;
export const SOLO_TURN_PENALTY = 60;

/** the seekers (or the solo player) let the turn timer run out: the penalty goes on the game time (the hider's score) */
export function turnTimeout(g0: GameState, minutes: number): GameState {
  if (g0.status !== 'playing') return g0;
  const g: GameState = structuredClone(g0);
  g.time += minutes;
  g.log.push({ t: 'timeout', minutes, time: g.time });
  return g;
}

/** minutes added at the end: the question bonus plus Added Time Bonus cards the hider still holds */
export function bonusMinutes(g: GameState): number {
  return (g.qBonus ?? 0) + cardBonus(g);
}

export function cardBonus(g: GameState): number {
  return g.hand.reduce((a, c) => a + (CARD_INFO[c].type === 'bonus' ? CARD_INFO[c].minutes ?? 0 : 0), 0);
}

export function finalTime(g: GameState): number {
  return g.time + bonusMinutes(g);
}

// ---------------------------------------------------------------- single-player medals
export type Medal = 'conductor' | 'gold' | 'silver' | 'bronze';
/** the perfect time: the fastest train journey from the start to the hiding spot, as if you knew where it was */
export function perfectTime(e: Engine, g: GameState): number {
  return Math.round(shortestTree(e.net, g.start).time[g.hide]);
}
/** medal limits as multiples of the perfect time (only when found): 25% more time than the first limits
 * (×1.75, ×2.5, ×4), so Conductor up to ×2.1875, Gold up to ×3.125, Silver up to ×5, Bronze beyond that */
export const MEDAL_LIMITS = { conductor: 1.75 * 1.25, gold: 2.5 * 1.25, silver: 4 * 1.25 };
export const MEDALS: Medal[] = ['conductor', 'gold', 'silver', 'bronze'];
export function medalFor(final: number, perfect: number): Medal {
  if (final <= perfect * MEDAL_LIMITS.conductor) return 'conductor';
  if (final <= perfect * MEDAL_LIMITS.gold) return 'gold';
  if (final <= perfect * MEDAL_LIMITS.silver) return 'silver';
  return 'bronze';
}
export const MEDAL_NAME: Record<Medal, string> = { conductor: 'Conductor', gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };

export { buildQuestions, shortestTree, journeyTo };
