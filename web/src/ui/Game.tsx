import { useEffect, useMemo, useRef, useState } from 'react';
import { track } from '../analytics';
import { CARD_INFO, SEEKER_INFO, cardsOffered, type CardKind, type SeekerKind } from '../engine/cards';
import { fmtKm, fmtTime, stDist, type Station } from '../engine/data';
import { START_CITIES, dailyStartCity, MEDALS, MEDAL_LIMITS, MEDAL_NAME, SOLO_TURN_PENALTY, SOLO_TURN_SECONDS, jstDateKey, turnTimeout, medalFor, perfectTime, type Medal,
  ask, askContext, askPhoto, availability, bonusMinutes, cardBonus, photoCost, photoLocked, pickPower, powerBlock, dailyNumber, finalTime, giveUp, letterQuestions, photoUsed, playPower, playSplit, preview, questionCost,
  lineRidesUsed, ride, rideMinutes, splitPlan, thermoUsed, windowSweep, ENDGAME_AT, PHOTO_COST, PHOTO_INFO, PHOTO_KINDS, POWER_UNLOCK,
  type Engine, type GameState, type LogEntry, type Photo, type PhotoKind,
} from '../engine/game';
import { fetchPhoto } from '../engine/photo';
import { CATEGORIES, LINE_RIDE_USES, THERMO_USES, buildQuestions, categoryLocked, type Category, type Question } from '../engine/questions';
import { cityName, cityOf } from '../engine/city';
import { journeyTo, shortestTree } from '../engine/routing';
import { clearGame, dailyResults, saveDaily, saveGame, streak } from '../storage';
import { PERSONAS } from '../engine/persona';
import { EndBoard } from './Board';
import { copyImage, downloadImage, shareInfo, shareText } from './share';
import { stationPhoto } from '../engine/photo';
import Icon from './Icon';
import { useActivity } from './Activity';
import { useCardPops } from './CardPop';
import PowerPick from './PowerPick';
import { SoundToggle, playAnswer, playArrive, playFinal, playFound, playGiveUp, playReward, playTick, playTimeout, playTrain } from './sound';
import { useTutorial } from './Tutorial';
import { myColor } from './Colors';
import { useSettings, type PlayersPanel } from './Settings';
import type { TeamPing, TeamSel } from './MapView';
import Countdown from './Countdown';
import MapView, { type Circle, type Preview, type RideAnim } from './MapView';
import { useMapNotes, type NoteShare } from './Notes';

/** an action the seeker takes; in 1v1 it is sent to the hider's device, which applies it */
export type SeekerAction =
  | { type: 'ask'; key: string }
  | { type: 'ride'; to: number }
  | { type: 'power'; index: number }
  | { type: 'pickPower'; which: number; use: boolean }
  | { type: 'split' }
  | { type: 'photo'; kind: PhotoKind }
  | { type: 'giveup' };

export interface Remote {
  /** latest (masked) game state from the hider's device */
  state: GameState;
  send: (a: SeekerAction) => void;
  pending: boolean;
  /** what to show while an action is pending (group play: the team is confirming) */
  pendingText?: string;
  opponent: string;
  /** extra HUD/log content from the 1v1 screen */
  emotes?: string[];
  onEmote?: (text: string) => void;
  /** who is in the room, for Settings (the host can remove players) */
  players?: PlayersPanel;
  /** group play: map notes shared with the other seekers */
  notes?: NoteShare;
  /** multiplayer: seconds left in the seekers' turn (paused while the team votes) */
  turn?: { left: number; paused: boolean } | null;
  /** group play: pings on the map, and the station each teammate has picked */
  team?: {
    pings: TeamPing[];
    sels: TeamSel[];
    ping: (lat: number, lon: number) => void;
    select: (station: number | null) => void;
  };
  /** the colour this player chose for their dot */
  color?: string;
}

interface Props {
  engine: Engine;
  initial: GameState;
  slot: string | null;
  onExit: () => void;
  onNewPractice?: () => void;
  remote?: Remote;
}

function powerMessage(l: Extract<LogEntry, { t: 'power' }>): string {
  switch (l.card) {
    case 'express': return 'Express Pass ready: no waiting on your next ride.';
    case 'freeAsk': return 'Your next question is free.';
    case 'shield': return 'Shield up: the next curse will be blocked.';
    case 'cleanse': return 'Curses cleared.';
    case 'refund': return 'Time refunded.';
    case 'scout': return `Your scout rules out ${(l.removed ?? 0).toLocaleString('en')} stations.`;
    case 'compass': return `The compass points ${l.detail}. ${(l.removed ?? 0).toLocaleString('en')} stations ruled out.`;
    case 'golden': return `${l.detail ?? ''} on your game time.`;
    case 'bullet': return 'Bullet Ticket ready: half the time on board on your next ride.';
    case 'lookout': case 'announce': case 'insider': return `The hider is ${l.detail}. ${(l.removed ?? 0).toLocaleString('en')} stations ruled out.`;
  }
}

type Tab = 'ask' | 'ride' | 'powers' | 'final';
type FinalSub = 'window' | 'letters' | 'split';
type Explain = { kind: 'hider'; card: CardKind; blocked?: boolean } | { kind: 'power'; card: SeekerKind };
/** what else a question set off: curses the hider played (or the Shield blocked) because of it */
interface After { card: CardKind; blocked?: boolean; detail?: string }
interface Answer { title: string; a: string; cls: 'yes' | 'no' | 'veto' | 'photo'; sub: string; rewards: number; lost: number; photo?: Photo; after?: After[] }

const CAT_LABEL: Record<string, string> = { radar: 'Radar', matching: 'Same as mine?', measuring: 'Closer than me?', transit: 'Transit', city: 'City', thermo: 'Thermometer' };
/** a curse in the seeker's own terms: what it does to them now */
export function curseEffect(card: CardKind, detail?: string): string {
  switch (card) {
    case 'cancelled': return 'your next ride takes 45 min longer.';
    case 'signal': return 'waiting times on your next ride are doubled.';
    case 'slow': return 'your next ride takes 50% longer.';
    case 'missed': return 'your next ride costs +15 min for each train you board.';
    case 'toll': return 'your next question or photo costs double.';
    case 'camera': return 'photos are locked for your next 3 questions.';
    case 'lost': return '+20 min on your time, straight away.';
    case 'amnesia': return `${detail ? CAT_LABEL[detail] ?? detail : 'one category of'} questions are locked for your next 3 questions.`;
    default: return CARD_INFO[card].text;
  }
}
/** an effect on the seeker in the top bar; tapping it says what it does (on phones only the icon shows) */
function Fx({ bad, icon, label, explain, onTap }: { bad?: boolean; icon: string; label: string; explain: string; onTap: (t: { text: string; good?: boolean }) => void }) {
  return (
    <button type="button" className={'fx ' + (bad ? 'bad' : 'good')} title={explain} aria-label={explain} onClick={() => onTap({ text: explain, good: !bad })}>
      <Icon name={icon} size={14} /><span className="lbl">{label}</span>
    </button>
  );
}

/** a log batch that has an answer in it: its curses are shown in the answer card, not as pop-ups */
const answered = (batch: LogEntry[]) => batch.some((x) => x.t === 'ask' || x.t === 'photo' || x.t === 'veto');

/** the chime for arriving at a station: its region's melody, played the way of the line you came in on */
export function chimeFor(e: Engine, to: number, legs?: { line: number }[]): { region: number; line: number } {
  const s = e.data.stations[to];
  const last = [...(legs ?? [])].reverse().find((l) => l.line >= 0);
  return { region: e.data.meta.prefs[s.pref]?.region ?? 2, line: last?.line ?? s.lines[0] ?? 0 };
}

/** each question category has its own quiet tint (see .cat-* in styles.css) */
export const CAT_TINT: Record<Category, string> = { radar: 'radar', thermo: 'thermo', matching: 'match', measuring: 'measure', transit: 'transit', photo: 'photo', city: 'city', name: 'name', endgame: 'final' };
const CAT_ICON: Record<Category, string> = { radar: 'radar', thermo: 'thermo', matching: 'match', measuring: 'measure', transit: 'train', photo: 'camera', city: 'city', name: 'kanji', endgame: 'target' };
const PHOTO_ICON: Record<PhotoKind, string> = { area: 'image', station: 'eye', statue: 'statue', mountain: 'mountain', shrine: 'torii', castle: 'castle', bridge: 'bridge', water: 'wave', food: 'lantern' };
export const HIDER_ICON: Record<CardKind, string> = { bonus15: 'bonus', bonus30: 'bonus', bonus60: 'bonus', bonus5: 'bonus', bonus10: 'bonus', bonus20: 'bonus', cancelled: 'cancelled', signal: 'signal', amnesia: 'amnesia', veto: 'veto', slow: 'train', missed: 'shuffle', toll: 'bridge', camera: 'camera', lost: 'ticket' };

// "seen" flags for first-time explanations; storage may be unavailable
function seen(k: string): boolean {
  try { return localStorage.getItem('hsj:seen:' + k) === '1'; } catch { return false; }
}
function markSeen(k: string) {
  try { localStorage.setItem('hsj:seen:' + k, '1'); } catch { /* ignore */ }
}

function primaryMode(s: Station, e: Engine): string {
  const modes = s.lines.map((l) => e.data.lines[l]?.mode);
  for (const m of ['shinkansen', 'jr', 'subway', 'rail', 'tram', 'monorail']) if (modes.includes(m as never)) return m;
  return 'rail';
}

export function HereSign({ s, e, label = 'You are here' }: { s: Station; e: Engine; label?: string }) {
  const pref = e.data.meta.prefs[s.pref]?.en ?? '';
  const lineNames = s.lines.map((l) => e.data.lines[l]?.en).filter(Boolean);
  return (
    <div className="here-sign" aria-label={`You are at ${s.en}`}>
      <div className="top">
        <div className="ja">{s.ja}</div>
        <div className="en">{s.en}</div>
      </div>
      <div className={'bar ' + primaryMode(s, e)} />
      <div className="foot">
        <span>{label} · {pref}</span>
        <span>{lineNames.slice(0, 2).join(' · ')}{lineNames.length > 2 ? ` +${lineNames.length - 2}` : ''}</span>
      </div>
    </div>
  );
}

/** map geometry for what a question is asking about */
function targetOf(e: Engine, q: Question, yes: Set<number>): Preview {
  const S = e.data.stations;
  const [kind, a, b] = q.key.split(':');
  const pv: Preview = { yes };
  if (kind === 'radar') {
    const h = S[Number(b)];
    pv.circle = { lat: h.lat, lon: h.lon, km: Number(a), inside: true };
    pv.points = [{ lat: h.lat, lon: h.lon }];
  } else if (kind === 'thermo') {
    const A = S[Number(a)], H = S[Number(b)];
    const k = Math.cos((((A.lat + H.lat) / 2) * Math.PI) / 180);
    const mx = (A.lon + H.lon) / 2, my = (A.lat + H.lat) / 2;
    const dx = (H.lon - A.lon) * k, dy = H.lat - A.lat;
    const n = Math.hypot(dx, dy) || 1;
    const px = -dy / n, py = dx / n;
    pv.line = [[mx - (px * 20) / k, my - py * 20], [mx + (px * 20) / k, my + py * 20]];
    pv.points = [{ lat: A.lat, lon: A.lon }, { lat: H.lat, lon: H.lon }];
  } else if (kind === 'city' && a !== 'in' && e.data.city?.poi[a]) {
    // name the facilities of that kind around you; your nearest is marked
    const list = e.data.city.poi[a];
    const mine = list[Number(b)];
    if (mine) {
      const near = list.map((p, i) => ({ p, i, d: Math.hypot(p[2] - mine[2], (p[3] - mine[3]) * 0.82) })).filter((x) => x.d < 0.05).sort((x, y) => x.d - y.d).slice(0, 10);
      pv.labels = near.map(({ p, i }) => ({ lat: p[2], lon: p[3], text: p[0], mine: i === Number(b) }));
    }
  } else if (a === 'air' && (kind === 'meas' || kind === 'match')) {
    // name the major airports on the map; yours is marked
    const h = S[Number(b)];
    pv.labels = e.data.meta.airports.map((ap, i) => ({ lat: ap.lat, lon: ap.lon, text: ap.en.replace(/ \((Tokyo|Osaka) Intl\)| Intl| Airport/g, '') + ' Airport', mine: i === h.air[0] }));
  } else if (a === 'city' && (kind === 'meas' || kind === 'match')) {
    const h = S[Number(b)];
    pv.labels = e.data.meta.cities.map((c, i) => ({ lat: S[c.node].lat, lon: S[c.node].lon, text: c.en, mine: i === h.city[0] }));
  } else if (kind === 'match' && (a === 'pref' || a === 'region')) {
    const h = S[Number(b)];
    const P = e.data.meta.prefs;
    pv.prefs = a === 'pref' ? [h.pref] : P.map((_, i) => i).filter((i) => P[i].region === P[h.pref].region);
  }
  return pv;
}

/** where to point the camera for a pinned question */
function cameraFor(e: Engine, q: Question, here: Station): { lat: number; lon: number; zoom?: number } | null {
  const S = e.data.stations;
  const [kind, a, b] = q.key.split(':');
  if (kind === 'radar') return { lat: here.lat, lon: here.lon, zoom: Math.max(3.8, Math.min(11, 10.6 - Math.log2(Number(a) / 2.5))) };
  if (kind === 'city') return { lat: here.lat, lon: here.lon, zoom: a === 'in' ? 9.6 : 12.4 };
  if (kind === 'lineride') return { lat: here.lat, lon: here.lon, zoom: 10.6 };
  if (kind === 'thermo') {
    const A = S[Number(a)], H = S[Number(b)];
    return { lat: (A.lat + H.lat) / 2, lon: (A.lon + H.lon) / 2, zoom: Math.max(4, Math.min(10, 9.5 - Math.log2(Math.max(1, stDist(A, H)) / 10))) };
  }
  if (kind === 'match' && a === 'pref') return { lat: here.lat, lon: here.lon, zoom: 6.6 };
  if (a === 'air' || a === 'city') return { lat: here.lat, lon: here.lon, zoom: 5.6 };
  if (kind === 'match' && a === 'region') return { lat: here.lat, lon: here.lon, zoom: 5.4 };
  return null;
}

export default function Game({ engine: E, initial, slot, onExit, onNewPractice, remote }: Props) {
  const [g, setG] = useState<GameState>(initial);
  useEffect(() => { if (remote) setG(remote.state); }, [remote?.state]);  // eslint-disable-line react-hooks/exhaustive-deps
  const busy = !!remote?.pending;
  const [tab, setTab] = useState<Tab>('ask');
  const [cat, setCat] = useState<Category>('radar');
  const [selKey, setSelKey] = useState<string | null>(null); // pinned (toggled) question
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [dest, setDest] = useState<number | null>(null);
  // the ride card's journey legs: folded on phones until asked for
  const [legsOpen, setLegsOpen] = useState(false);
  useEffect(() => setLegsOpen(false), [dest]);
  const [query, setQuery] = useState('');
  const [powerSel, setPowerSel] = useState<number | null>(null);
  const [toast, setToast] = useState<{ text: string; good?: boolean } | null>(null);
  // the power picker waits until the answer card is closed, or until "Pick your power" is pressed
  const [pickNow, setPickNow] = useState(false);
  useEffect(() => { if (!g.powerPicks?.length) setPickNow(false); }, [g.powerPicks?.length]);
  const [focus, setFocus] = useState<{ lat: number; lon: number; zoom?: number } | null>(null);
  const [showEnd, setShowEnd] = useState(initial.status !== 'playing');
  const [explain, setExplain] = useState<Explain[]>([]);
  const [finalSub, setFinalSub] = useState<FinalSub>('window');
  const [splitSel, setSplitSel] = useState(false);
  const [finalIntro, setFinalIntro] = useState(false);
  // a fresh game opens with the departure-board countdown; tutorial and pop-ups wait for it
  const [intro, setIntro] = useState(() => initial.status === 'playing' && initial.log.length <= 1);
  const [spotted, setSpotted] = useState<number | null>(null);
  const [photoSel, setPhotoSel] = useState<PhotoKind | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [anim, setAnim] = useState<RideAnim | null>(null);
  const [clue, setClue] = useState(false);
  const S = E.data.stations;
  const here = S[g.here];
  const ended = g.status !== 'playing';

  useEffect(() => { if (slot) saveGame(slot, g); }, [g, slot]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);


  const tree = useMemo(() => shortestTree(E.net, g.here), [E, g.here]);
  const ctx = useMemo(() => askContext(E, g, tree), [E, g, tree]);
  const questions = useMemo(() => buildQuestions(ctx), [ctx]);
  const letters = useMemo(() => (g.endgame ? letterQuestions(E, g) : []), [E, g]);
  const qByKey = useMemo(() => new Map([...questions, ...letters].map((q) => [q.key, q])), [questions, letters]);
  const candSet = useMemo(() => new Set(g.candidates), [g.candidates]);
  const journey = useMemo(() => (dest != null && dest !== g.here ? journeyTo(E.net, tree, dest) : null), [E, tree, dest, g.here]);
  const circles: Circle[] = useMemo(() => {
    const out: Circle[] = [];
    for (const l of g.log) {
      if (l.t === 'ask' && l.cat === 'radar') {
        const [, r, at] = l.key.split(':');
        const s = S[Number(at)];
        out.push({ lat: s.lat, lon: s.lon, km: Number(r), inside: l.answer.startsWith('Yes') });
      }
    }
    return out;
  }, [g.log, S]);

  const selQ = selKey ? qByKey.get(selKey) ?? null : null;
  const qTab = tab === 'ask' || tab === 'final';
  const shownQ = qTab ? (hoverKey ? qByKey.get(hoverKey) ?? null : selQ) : null;
  const split = useMemo(() => (shownQ && !ended ? preview(E, g, shownQ) : null), [shownQ, E, g, ended]);
  const plan = useMemo(() => (g.endgame && !g.splitUsed && !ended && g.candidates.length > 1 ? splitPlan(E, g) : null), [E, g, ended]);
  const pv = useMemo((): Preview | null => {
    if (tab === 'final' && splitSel && plan) return { yes: plan.first, line: plan.line };
    return shownQ && split ? targetOf(E, shownQ, split.yes) : null;
  }, [shownQ, split, E, tab, splitSel, plan]);
  // Final Approach: how many possible stations each ride would sweep from the window
  const sweeps = useMemo(() => {
    if (!g.endgame || ended) return [] as { id: number; n: number }[];
    return g.candidates.filter((c) => c !== g.here && isFinite(tree.time[c])).map((id) => {
      const j = journeyTo(E.net, tree, id);
      const w = j ? windowSweep(g, j) : null;
      return { id, n: w ? w.swept.size + (w.spotted != null ? 1 : 0) : 0 };
    }).sort((a, b) => b.n - a.n || tree.time[a.id] - tree.time[b.id]);
  }, [g, E, tree, ended]);

  const tut = useTutorial('seeker');
  const youColor = useMemo(() => remote?.color ?? myColor(), [remote?.color]);
  // every power, curse, block or veto pops up as a card in the middle of the screen
  const pops = useCardPops(g.log, g.seedKey, { seeker: remote?.notes ? 'Your team' : 'You', hider: remote ? remote.opponent : 'The hider' }, (l) => (l.t === 'power' ? powerMessage(l) : undefined),
    // the answer card shows these itself: a veto is the answer, and curses set off by a question sit under it
    (l, batch) => l.t === 'veto' || ((l.t === 'curse' || l.t === 'blocked') && answered(batch)));

  // ---------------------------------------------------------------- first-time explanations
  const queueExplain = (items: Explain[]) => {
    const fresh = items.filter((x) => !seen(`${x.kind}:${x.card}`));
    const uniq = fresh.filter((x, i) => fresh.findIndex((y) => y.kind === x.kind && y.card === x.card) === i);
    if (uniq.length) setExplain((q) => [...q, ...uniq]);
  };
  const closeExplain = () => {
    const x = explain[0];
    if (x) markSeen(`${x.kind}:${x.card}`);
    setExplain((q) => q.slice(1));
  };

  // ---------------------------------------------------------------- actions
  const clearFocusCards = () => { setSelKey(null); setAnswer(null); setDest(null); setPowerSel(null); setSplitSel(false); setPhotoSel(null); };

  const toggleQuestion = (q: Question) => {
    if (selKey === q.key) { setSelKey(null); return; }
    clearFocusCards();
    setSelKey(q.key);
    const cam = cameraFor(E, q, here);
    if (cam) setFocus(cam);
  };

  // ---------------------------------------------------------------- reactions: everything the UI shows after an
  // action is read from the new log entries, so it works the same for local play and for 1v1 (state from the network)
  const prev = useRef<GameState>(initial);
  const stopTrain = useRef<() => void>(() => {});
  const ridingUntil = useRef(0);
  useEffect(() => () => stopTrain.current(), []);
  useEffect(() => {
    const p = prev.current;
    prev.current = g;
    if (p === g || p.seedKey !== g.seedKey || g.log.length <= p.log.length) return;
    const fresh = g.log.slice(p.log.length);
    const explainItems: Explain[] = [];
    let toastMsg: { text: string; good?: boolean } | null = null;
    // the ride's own sounds (train, then a chime or the fanfare) take care of a find
    const rode = fresh.some((f) => f.t === 'ride');
    for (const l of fresh) {
      if (l.t === 'ask') {
        playAnswer(l.raw === 'y' ? 'yes' : 'no');
        setAnswer({
          title: l.text, a: l.answer, cls: l.raw === 'y' ? 'yes' : 'no',
          sub: l.removed ? `${l.removed.toLocaleString('en')} stations ruled out · ${l.left.toLocaleString('en')} still possible` : 'No station ruled out',
          rewards: 0, lost: 0,
        });
      } else if (l.t === 'veto') {
        playAnswer('veto');
        setAnswer({ title: l.text, a: 'Vetoed', cls: 'veto', sub: `The hider refuses to answer. You pay ${l.cost} min and can ask this again after 3 questions.`, rewards: 0, lost: 0 });
      } else if (l.t === 'photo') {
        if (l.photo) {
          playAnswer('photo');
          setAnswer({
            title: PHOTO_INFO[l.kind].ask, a: PHOTO_INFO[l.kind].name, cls: 'photo', photo: l.photo,
            sub: l.photo.km != null ? `This is ${l.photo.km < 1 ? `${Math.round(l.photo.km * 1000)} m` : `${l.photo.km} km`} from the hiding spot.` : 'No station ruled out: look for clues.',
            rewards: 0, lost: 0,
          });
        } else {
          toastMsg = { text: `No photo for “${PHOTO_INFO[l.kind].name}” near this spot. No time charged; try another.` };
        }
      } else if ((l.t === 'curse' || l.t === 'blocked') && answered(fresh)) {
        // shown under the answer it came from
        const item: After = { card: l.card, blocked: l.t === 'blocked', detail: l.t === 'curse' ? l.detail : undefined };
        setAnswer((a) => (a ? { ...a, after: [...(a.after ?? []), item] } : a));
      } else if (l.t === 'reward' && l.picked) {
        // a power chosen from a draw of two: used straight away (its card pops up) or kept
        if (l.cards.length && !l.used) toastMsg = { text: `${SEEKER_INFO[l.cards[0]].name} kept: find it in Powers.`, good: true };
        setAnswer((a) => (a ? { ...a, rewards: 0 } : a));
      } else if (l.t === 'timeout') {
        playTimeout();
        if (!remote) track('turn-timeout', { mode: g.mode });
        const h = l.minutes % 60 ? fmtTime(l.minutes) : `${l.minutes / 60} h`;
        toastMsg = { text: remote ? `Turn timer ran out: +${h} to ${remote.opponent}’s time.` : `Turn timer ran out: +${h} on your time. A new turn starts.` };
      } else if (l.t === 'shift' && remote) {
        toastMsg = { text: `Another hour gone: ${remote.opponent} draws a card.` };
      } else if (l.t === 'ride') {
        setDest(null);
        setQuery('');
        // play the journey: 1 hour of travel = 1 second of animation
        const path = journeyTo(E.net, shortestTree(E.net, l.from), l.to)?.path ?? [l.from, l.to];
        const la = path.map((i) => S[i].lat), lo = path.map((i) => S[i].lon);
        const span = Math.max(Math.max(...lo) - Math.min(...lo), (Math.max(...la) - Math.min(...la)) * 1.4, 0.05);
        setFocus({ lat: (Math.min(...la) + Math.max(...la)) / 2, lon: (Math.min(...lo) + Math.max(...lo)) / 2, zoom: Math.max(4, Math.min(12, Math.log2(360 / span) - 1)) });
        const ms = Math.max(600, ((l.minutes + (l.extra ?? 0) - (l.saved ?? 0)) / 60) * 2000);
        setAnim({ path, ms, key: g.log.length });
        stopTrain.current();
        stopTrain.current = playTrain(ms);
        ridingUntil.current = Date.now() + ms;
        const chime = chimeFor(E, l.to, l.legs);
        const found = fresh.some((f) => f.t === 'found');
        setTimeout(() => (found ? playFound() : playArrive(chime)), ms);
        if (g.status === 'playing') {
          const bits = [`${S[l.to].en}: nobody here`];
          if (l.extra && p.curse) bits.push(`+${fmtTime(l.extra)} from ${CARD_INFO[p.curse].name}`);
          if (l.swept) bits.push(`${l.swept} more ruled out from the window`);
          toastMsg = { text: bits.join(' · '), good: !!l.swept };
          if (!p.endgame) setTab('ask');
          // the "someone familiar" moment only exists in Final Approach
          if (p.endgame && l.spotted != null) setSpotted(l.spotted);
        }
      } else if (l.t === 'power') {
        setPowerSel(null);
      } else if (l.t === 'split') {
        setSplitSel(false);
        setFinalSub('window');
        toastMsg = { text: `Split: ${l.text}. ${l.removed} stations ruled out.`, good: true };
      } else if (l.t === 'endgame' && g.status === 'playing') {
        setTimeout(playFinal, rode ? 1200 : 0);
        setFinalIntro(true);
        setTab('final');
      } else if (l.t === 'found' || l.t === 'giveup') {
        if (l.t === 'giveup') playGiveUp();
        else if (!rode) playFound();
        finish(g);
      }
    }
    // new power draws to pick from (a good question, or the unlock)
    const newPicks = (g.powerPicks?.length ?? 0) - (p.powerPicks?.length ?? 0);
    if (newPicks > 0 && g.status === 'playing') {
      setTimeout(playReward, 350);
      const unlock = g.powerPicks!.at(-1)!.unlock;
      if (unlock) toastMsg = { text: `Powers unlocked below ${POWER_UNLOCK} stations: pick your first one!`, good: true };
      else setAnswer((a) => (a ? { ...a, rewards: newPicks } : a));
    }
    if (toastMsg) setToast(toastMsg);
    if (explainItems.length) queueExplain(explainItems);
    if (g.seekerHand.length === 0 && tab === 'powers') setTab('ask');
  }, [g]);  // eslint-disable-line react-hooks/exhaustive-deps

  /** run an action locally, or send it to the hider's device in 1v1 */
  const act = (a: SeekerAction, local: () => GameState) => {
    if (busy) return;
    if (remote) remote.send(a);
    else setG(local());
  };

  const doAsk = (q: Question) => {
    setSelKey(null);
    setHoverKey(null);
    act({ type: 'ask', key: q.key }, () => ask(E, g, q).state);
  };

  const doPhoto = (kind: PhotoKind) => {
    if (busy || photoBusy) return;
    setPhotoSel(null);
    if (remote) { remote.send({ type: 'photo', kind }); return; }
    setPhotoBusy(true);
    fetchPhoto(kind, S[g.hide], g.seedKey)
      .then((ph) => setG((cur) => askPhoto(cur, kind, ph)))
      .finally(() => setPhotoBusy(false));
  };

  const finish = (ng: GameState) => {
    if (ng.mode !== 'versus') {
      const found = ng.status === 'found';
      const first = ng.mode === 'daily' && !dailyResults()[ng.seedKey.replace('daily:', '')];
      track(ng.mode === 'daily' ? 'daily-end' : 'practice-end', {
        result: found ? 'found' : 'gave up', medal: found ? medalFor(finalTime(ng), perfectTime(E, ng)) : 'none',
        hours: Math.round(finalTime(ng) / 6) / 10, asks: ng.log.filter((l) => l.t === 'ask' || l.t === 'veto').length, rides: ng.log.filter((l) => l.t === 'ride').length,
        ...(ng.mode === 'daily' ? { first } : { difficulty: ng.difficulty }),
      });
    }
    if (ng.mode === 'daily') {
      saveDaily({
        dateKey: ng.seedKey.replace('daily:', ''), final: finalTime(ng), found: ng.status === 'found',
        asks: ng.log.filter((l) => l.t === 'ask' || l.t === 'veto').length, rides: ng.log.filter((l) => l.t === 'ride').length,
        station: S[ng.hide].en,
        ...(ng.status === 'found' ? { medal: medalFor(finalTime(ng), perfectTime(E, ng)), perfect: perfectTime(E, ng) } : {}),
      });
    }
    if (!remote) setShowEnd(true);
  };

  const doRide = () => {
    if (!journey) return;
    act({ type: 'ride', to: journey.to }, () => ride(E, g, journey));
  };

  const doPower = (i: number) => act({ type: 'power', index: i }, () => playPower(E, g, i).state);
  const doPick = (which: number, use: boolean) => act({ type: 'pickPower', which, use }, () => pickPower(E, g, which, use).state);

  // frame the stations still possible
  const fitCandidates = () => {
    if (!g.candidates.length) return;
    const la = g.candidates.map((i) => S[i].lat), lo = g.candidates.map((i) => S[i].lon);
    const [a, b, c, d] = [Math.min(...la), Math.max(...la), Math.min(...lo), Math.max(...lo)];
    const span = Math.max(d - c, (b - a) * 1.4, 0.04);
    setFocus({ lat: (a + b) / 2, lon: (c + d) / 2, zoom: Math.max(4, Math.min(12, Math.log2(360 / span) - 0.9)) });
  };

  const doSplit = () => act({ type: 'split' }, () => playSplit(E, g).state);

  // giving up asks first, in a pop-up of its own
  const [askGiveUp, setAskGiveUp] = useState(false);
  // leaving a practice run part-way: ask first, then it is gone (practice has no Resume)
  const [askExit, setAskExit] = useState(false);
  const back = () => (g.mode === 'practice' && g.status === 'playing' ? setAskExit(true) : onExit());
  const leavePractice = () => { clearGame('practice'); onExit(); };
  const doGiveUp = () => { activity.close(); setAskGiveUp(true); };
  const confirmGiveUp = () => { setAskGiveUp(false); act({ type: 'giveup' }, () => giveUp(g)); };

  const select = (id: number) => {
    if (ended) return;
    clearFocusCards();
    setDest(id);
    if (tab !== 'final') setTab('ride');
  };

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') clearFocusCards(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---------------------------------------------------------------- ride search
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [...g.candidates].filter((c) => c !== g.here).sort((a, b) => tree.time[a] - tree.time[b]).slice(0, 12);
    const qj = query.trim();
    const rank = (id: number) => {
      const s = S[id];
      const en = s.en.toLowerCase();
      if (en === q || s.ja === qj) return 0;
      if (en.startsWith(q) || s.ja.startsWith(qj)) return 1;
      if (en.includes(q) || s.ja.includes(qj)) return 2;
      return -1;
    };
    return E.data.playable.filter((id) => rank(id) >= 0)
      .sort((a, b) => rank(a) - rank(b) || Number(candSet.has(b)) - Number(candSet.has(a)) || tree.time[a] - tree.time[b])
      .slice(0, 16);
  }, [query, g.candidates, tree, E, S, candSet, g.here]);

  const bonus = bonusMinutes(g);
  const amnesiaOn = g.amnesia && g.qCount < g.amnesia.until;
  const catInfo = CATEGORIES.find((c) => c.id === cat)!;
  const hint =
    tab === 'ask' ? (cat === 'thermo' ? `${catInfo.hint} ${Math.max(0, THERMO_USES - thermoUsed(g))} of ${THERMO_USES} left.` : catInfo.hint)
      : tab === 'ride' ? 'Tap a station on the map or pick one below.'
        : tab === 'powers' ? (g.endgame ? 'Final Approach: powers are locked for the rest of the game.' : g.candidates.length >= POWER_UNLOCK ? `Powers unlock below ${POWER_UNLOCK} stations left.` : 'Earned by questions that rule out 25% or more of the stations left.')
          : finalSub === 'window' ? 'Rides rule out every possible station your train stops at.' : finalSub === 'letters' ? 'First letter of the station’s English name. 10 min each.' : 'One free use: which half of the map is the hider in?';

  const mapPreview = pv;
  const notes = useMapNotes(E, g.seedKey, remote?.notes);
  const settings = useSettings(remote?.players);
  // once the game is over: the whole way travelled, along the tracks of every ride
  const travelled = useMemo(() => (ended ? g.log.flatMap((l) => (l.t === 'ride' ? journeyTo(E.net, shortestTree(E.net, l.from), l.to)?.path ?? [l.from, l.to] : [])) : null), [ended, g.log.length]);  // eslint-disable-line react-hooks/exhaustive-deps
  // group play: the next tap on the map pings the team; the station you pick shows on their maps
  const team = remote?.team;
  const [pinging, setPinging] = useState(false);
  const lastPing = useRef(0);
  useEffect(() => { team?.select(dest ?? null); }, [dest]);  // eslint-disable-line react-hooks/exhaustive-deps
  const pingProps = team && pinging ? {
    placing: true,
    onPlace: (lat: number, lon: number) => {
      setPinging(false);
      if (Date.now() - lastPing.current < 1500) return;  // one ping at a time
      lastPing.current = Date.now();
      team.ping(lat, lon);
    },
  } : {};
  // ---------------------------------------------------------------- single player: the turn timer
  // SOLO_TURN_SECONDS of real time per move; running out adds SOLO_TURN_PENALTY minutes and starts a new turn.
  // It waits while something covers the map (pop-ups, settings, the countdown, a ride on its way) or the page is hidden,
  // and it is saved, so a reload carries on where it was.
  const turnKey = slot ? `hsj:turn:${slot}` : null;
  const [turnLeft, setTurnLeft] = useState<number>(() => {
    try {
      const t = turnKey ? JSON.parse(localStorage.getItem(turnKey) ?? 'null') : null;
      if (t && t.seed === initial.seedKey && t.len === initial.log.length && t.left > 0 && t.left <= SOLO_TURN_SECONDS) return t.left;
    } catch { /* new turn */ }
    return SOLO_TURN_SECONDS;
  });
  const turnLen = useRef(g.log.length);
  if (turnLen.current !== g.log.length) { turnLen.current = g.log.length; if (turnLeft !== SOLO_TURN_SECONDS) setTurnLeft(SOLO_TURN_SECONDS); }
  const soloTimer = !remote && !ended;
  // a power draw waiting: pick one (after any card pop-ups and explanations)
  const pickOpen = !!g.powerPicks?.length && (pickNow || !answer) && g.status === 'playing' && !g.endgame && !showEnd && !intro && !pops.open && explain.length === 0 && !finalIntro && !askGiveUp && !askExit;
  const turnPaused = pickOpen || askGiveUp || askExit || intro || showEnd || explain.length > 0 || finalIntro || pops.open || spotted != null || settings.open || photoBusy || tut.open;
  const leftRef = useRef(turnLeft);
  leftRef.current = turnLeft;
  const pausedRef = useRef(turnPaused);
  pausedRef.current = turnPaused;
  useEffect(() => {
    if (!soloTimer) return;
    const t = setInterval(() => {
      if (pausedRef.current || document.visibilityState === 'hidden' || Date.now() < ridingUntil.current) return;
      const n = leftRef.current - 1;
      if (n > 0) {
        if (n <= 10) playTick(n <= 3);
        setTurnLeft(n);
      } else {
        setTurnLeft(SOLO_TURN_SECONDS);
        setG((cur) => (cur.status === 'playing' ? turnTimeout(cur, SOLO_TURN_PENALTY) : cur));
      }
    }, 1000);
    return () => clearInterval(t);
  }, [soloTimer]);
  useEffect(() => {
    if (!turnKey || !soloTimer) return;
    try { localStorage.setItem(turnKey, JSON.stringify({ seed: g.seedKey, len: g.log.length, left: turnLeft })); } catch { /* ignore */ }
  }, [turnLeft, g.log.length]);  // eslint-disable-line react-hooks/exhaustive-deps
  const soloTurn = soloTimer ? { left: turnLeft, paused: false } : null;

  const activity = useActivity('Activity', `${g.log.filter((l) => l.t === 'ask').length} questions · ${g.log.filter((l) => l.t === 'ride').length} rides · ${fmtTime(g.time)}`, () => (
    <>
      <div className="row act-tools">
        {!ended && <button className="btn ghost sm" onClick={doGiveUp}><Icon name="flag" size={16} />Give up</button>}
        {ended && !showEnd && !remote && <button className="btn sm" onClick={() => { activity.close(); setShowEnd(true); }}>Show result</button>}
        <SoundToggle />
      </div>
      {remote?.onEmote && (
        <div className="row act-tools">
          {(remote.emotes ?? []).map((t) => <button key={t} className="btn sm" onClick={() => remote.onEmote!(t)}>{t}</button>)}
        </div>
      )}
      <Log g={g} e={E} large />
    </>
  ));

  return (
    <div className={'game' + (g.endgame && !ended ? ' endgame' : '')} style={{ '--you': youColor } as React.CSSProperties}>
      <MapView
        youColor={youColor}
        data={E.data} candidates={candSet} here={g.here} selected={dest} reveal={ended ? g.hide : null}
        route={journey?.path ?? null} circles={circles} onSelect={select} focus={focus} preview={mapPreview} anim={anim} {...notes.mapProps} {...pingProps}
        pings={team?.pings} teamSel={team?.sels} travelled={travelled}
      />
      {notes.ui}
      {pinging && <div className="note-hint" role="status">Tap the map to ping your team</div>}

      <header className="hud glass">
        <button className="iconbtn" onClick={back} aria-label="Back to start"><Icon name="back" /></button>
        <div className="stat"><b>{fmtTime(g.time)}<small className="hud-bonus"> (+{remote ? g.qBonus ?? 0 : bonusMinutes(g)} Added Bonus)</small></b><span>Game time</span></div>
        <div className="sep" />
        <div className="stat"><b className="red">{g.candidates.length.toLocaleString('en')}</b><span>Possible</span></div>
        {remote?.turn && <><div className="sep" /><TurnClock turn={remote.turn} label="Your turn" /></>}
        {soloTurn && <><div className="sep" /><TurnClock turn={soloTurn} label="Your turn" /></>}
        <div className="spacer" />
        {remote && <span className="role-pill" title={`You are seeking ${remote.opponent}`}><Icon name="search" size={14} /><span className="lbl">Seeking {remote.opponent}</span></span>}
        <div className="chips">
          {g.persona && !remote && (
            <button className={'fx persona' + (clue ? ' on' : '')} aria-expanded={clue} onClick={() => setClue(!clue)} title={`Today’s hider: ${PERSONAS[g.persona].name}`}>
              <Icon name={PERSONAS[g.persona].icon} size={14} /><span className="lbl">{PERSONAS[g.persona].name.replace('The ', '')}</span>
            </button>
          )}
          {g.endgame && !ended && <span className="fx final"><Icon name="target" size={14} /><span className="lbl">Final<span className="lbl-x"> approach</span></span></span>}
          {g.curse && <Fx bad icon={HIDER_ICON[g.curse]} label={CARD_INFO[g.curse].name} explain={`${CARD_INFO[g.curse].name}: ${curseEffect(g.curse)}`} onTap={setToast} />}
          {amnesiaOn && <Fx bad icon="amnesia" label="Amnesia" explain={`Amnesia: ${curseEffect('amnesia', g.amnesia!.cat)} (${g.amnesia!.until - g.qCount} left)`} onTap={setToast} />}
          {g.effects.express && <Fx icon="zap" label="Express" explain={`Express Pass: no waiting on your next ride.`} onTap={setToast} />}
          {g.effects.freeAsk && <Fx icon="ticket" label="Free ask" explain="Free Question: your next question costs no time." onTap={setToast} />}
          {g.toll && <Fx bad icon="bridge" label="Toll" explain={`Bridge Toll: ${curseEffect('toll')}`} onTap={setToast} />}
          {photoLocked(g) > 0 && <Fx bad icon="camera" label="Camera shy" explain={`Camera Shy: photos are locked for ${photoLocked(g)} more question${photoLocked(g) > 1 ? 's' : ''}.`} onTap={setToast} />}
          {g.effects.shield && <Fx icon="shield" label="Shield" explain="Shield: blocks the next curse the hider plays on you." onTap={setToast} />}
          {g.effects.bullet && <Fx icon="shinkansen" label="Bullet" explain="Bullet Ticket: half the time on board on your next ride." onTap={setToast} />}
          <span className="hiderhand" title={`The hider holds ${g.hand.length} card(s)`}>
            {Array.from({ length: g.hand.length }).map((_, i) => <i key={i} />)}
            <span>{g.hand.length ? 'hider' : ''}</span>
          </span>
        </div>
      </header>

      <HereSign s={here} e={E} />
      {clue && g.persona && (
        <div className="persona-clue glass" role="note">
          <div className="kicker"><Icon name={PERSONAS[g.persona].icon} size={14} />The hider · {PERSONAS[g.persona].name}</div>
          <p>{PERSONAS[g.persona].clue}</p>
          <button className="x" onClick={() => setClue(false)} aria-label="Close"><Icon name="close" size={16} /></button>
        </div>
      )}
      <div className="map-side">
        <div className="legend glass">
        <span><i style={{ background: 'var(--ink)' }} />Still possible</span>
        <span><i style={{ background: 'var(--smoke)' }} />Ruled out</span>
        <span><i style={{ background: '#e4f222', boxShadow: '0 0 0 1px var(--ink)' }} />Targeted</span>
        <span><i style={{ background: youColor, boxShadow: '0 0 0 2px var(--ink)' }} />You</span>
        {travelled && travelled.length > 1 && <span><i style={{ background: youColor, borderRadius: 2, height: 4, boxShadow: '0 0 0 1.5px var(--ink)' }} />Your route</span>}
      </div>
        {notes.button}
        {team && (
          <button className={'note-btn ping-btn glass' + (pinging ? ' on' : '')} aria-label="Ping" aria-pressed={pinging} onClick={() => setPinging(!pinging)} title="Drop a ping on the map for your team">
            <Icon name="ping" size={18} /><span className="lbl">Ping</span>
          </button>
        )}
        {tut.button}
        {activity.button}
        {settings.button}
        {!ended && (
          <button className="note-btn giveup-btn glass" aria-label="Give up" aria-haspopup="dialog" onClick={doGiveUp} title={remote ? 'Give up this round' : 'Give up and see where they were hiding'}>
            <Icon name="flag" size={18} /><span className="lbl">Give up</span>
          </button>
        )}
      </div>
      {askExit && !ended && <ConfirmDialog id="ex" icon="home" title="Exit practice?" text="Are you sure you want to exit the practice session? This run won’t be saved." stay="Keep playing" leave="Exit" onCancel={() => setAskExit(false)} onConfirm={leavePractice} />}
      {askGiveUp && !ended && <GiveUpDialog remote={remote?.opponent} daily={g.mode === 'daily' && !dailyResults()[g.seedKey.replace('daily:', '')]} onCancel={() => setAskGiveUp(false)} onConfirm={confirmGiveUp} />}
      {busy && <div className="toast" role="status">{remote?.pendingText ?? `Waiting for ${remote?.opponent}’s answer…`}</div>}
      {photoBusy && <div className="toast" role="status">The hider is taking a picture…</div>}
      {!busy && !photoBusy && toast && <div className={'toast' + (toast.good ? ' good' : '')} role="status">{toast.text}</div>}

      {/* ------------------------------------------------ focus cards (above the dock) */}
      {qTab && answer && (
        <section className="focus glass" aria-live="polite">
          <div className="head">
            <div className="grow">
              <div className="kicker"><Icon name="ask" size={14} />{remote ? `${remote.opponent} answers` : 'The hider answers'}</div>
              <div className="small muted" style={{ marginTop: 4 }}>“{answer.title}”</div>
              <div className={'answer-a ' + answer.cls}>{answer.a}</div>
              {answer.photo && <PhotoView p={answer.photo} reveal={ended} />}
              <div className="small muted">{answer.sub}</div>
            </div>
            <button className="x" onClick={() => setAnswer(null)} aria-label="Close"><Icon name="close" size={18} /></button>
          </div>
          {!!answer.after?.length && (
            <div className="after">
              <div className="after-k">Then…</div>
              <ul>
                {answer.after.map((x, i) => (
                  <li key={i} className={x.blocked ? 'blocked' : 'curse'}>
                    <span className="after-ic"><Icon name={x.blocked ? 'shield' : HIDER_ICON[x.card]} size={18} /></span>
                    <span>{x.blocked
                      ? <>Your <b>Shield</b> blocked the hider’s <b>{CARD_INFO[x.card].name}</b>. No effect.</>
                      : <>{remote ? remote.opponent : 'The hider'} played <b>{CARD_INFO[x.card].name}</b>: {curseEffect(x.card, x.detail)}</>}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {answer.rewards > 0 && !!g.powerPicks?.length && (
            <div className="reward">
              <Icon name="cards" size={22} />
              <span className="grow"><b>Great question!</b> You earned {answer.rewards > 1 ? `${answer.rewards} powers` : 'a power'}.</span>
              <button className="btn primary sm-btn" onClick={() => setPickNow(true)}>Pick your power</button>
            </div>
          )}
        </section>
      )}

      {qTab && !answer && selQ && (
        <section className="focus glass">
          <div className="head">
            <div className="grow">
              <div className={'kicker tint-' + CAT_TINT[selQ.cat]}><Icon name={CAT_ICON[selQ.cat]} size={14} />{CATEGORIES.find((c) => c.id === selQ.cat)?.label ?? 'First letter'} · targets highlighted</div>
              <div className="qtext">“{selQ.ask}”</div>
            </div>
            <button className="x" onClick={() => setSelKey(null)} aria-label="Close"><Icon name="close" size={18} /></button>
          </div>
          {split && (selQ.spot ? (
            <div className="split">
              <div className="yes"><b>{split.yes.size.toLocaleString('en')}</b><span>possible on the line</span></div>
              <div><b>{split.no.toLocaleString('en')}</b><span>left if nobody is seen</span></div>
            </div>
          ) : (
            <div className="split">
              <div className="yes"><b>{split.yes.size.toLocaleString('en')}</b><span>left if Yes</span></div>
              <div><b>{split.no.toLocaleString('en')}</b><span>left if No</span></div>
            </div>
          ))}
          {selQ.spot && <p className="small muted" style={{ margin: '0 0 10px', lineHeight: 1.5 }}>You end up back where you started. If the hider is at one of these stations, you spot them on the platform and only that station is left. {Math.max(0, LINE_RIDE_USES - lineRidesUsed(g))} of {LINE_RIDE_USES} line rides left.</p>}
          {(() => {
            const why = ended ? 'game over' : availability(E, g, selQ, ctx);
            const cost = questionCost(g, selQ);
            return (
              <>
                {why && <div className="warn">Not available: {why}.</div>}
                <div className="row">
                  <button className="btn primary" disabled={!!why} onClick={() => doAsk(selQ)}>
                    <Icon name={selQ.spot ? 'eye' : 'ask'} size={18} />{selQ.spot ? 'Ride along' : 'Ask'}{cost ? ` · +${cost} min` : ' · free'}
                  </button>
                  <span className="small muted">Adds a {selQ.draws * 5} min time bonus at the end. The hider picks one of {cardsOffered(selQ.draws)} cards.</span>
                </div>
              </>
            );
          })()}
        </section>
      )}

      {tab === 'ask' && !answer && photoSel && (
        <section className="focus glass">
          <div className="head">
            <div className="grow">
              <div className="kicker tint-photo"><Icon name="camera" size={14} />Take a picture · once per game</div>
              <div className="qtext">“{PHOTO_INFO[photoSel].ask}”</div>
              <p className="small muted" style={{ margin: '0 0 12px', lineHeight: 1.5 }}>{PHOTO_INFO[photoSel].text} Photos come from Wikimedia Commons; place names and captions are hidden.</p>
            </div>
            <button className="x" onClick={() => setPhotoSel(null)} aria-label="Close"><Icon name="close" size={18} /></button>
          </div>
          {photoUsed(g, photoSel) && <div className="warn">Not available: already used.</div>}
          {g.toll && !g.effects.freeAsk && <div className="warn">Bridge Toll: this photo costs double.</div>}
          <div className="row">
            <button className="btn primary" disabled={ended || photoBusy || busy || photoUsed(g, photoSel) || photoLocked(g) > 0} onClick={() => doPhoto(photoSel)}>
              <Icon name="camera" size={18} />{photoCost(g) ? `Ask · +${photoCost(g)} min` : 'Ask · free'}
            </button>
            <span className="small muted">Adds a 5 min time bonus at the end; the hider picks one of 2 cards. Free if no photo exists.</span>
          </div>
        </section>
      )}

      {(tab === 'ride' || tab === 'final') && dest != null && (
        <section className="focus glass">
          <div className="head">
            <div className="grow">
              <div className="kicker"><Icon name="ride" size={14} />Ride to · {candSet.has(dest) ? 'still possible' : 'already ruled out'} · {fmtKm(stDist(here, S[dest]))} away</div>
              <div className="qtext" style={{ marginBottom: 4 }}>{S[dest].en} <span className="jp muted" style={{ fontWeight: 500 }}>{S[dest].ja}</span></div>
            </div>
            <button className="x" onClick={() => setDest(null)} aria-label="Close"><Icon name="close" size={18} /></button>
          </div>
          {dest === g.here && <div className="warn">You are already at {here.en}.</div>}
          {journey && (() => {
            const rm = rideMinutes(g, journey);
            return (
              <>
                {g.curse && <div className="warn">{CARD_INFO[g.curse].name}: {CARD_INFO[g.curse].text}{rm.extra ? ` (+${rm.extra} min)` : ''}</div>}
                {rm.saved > 0 && <div className="good-note">{g.effects.bullet ? 'Bullet Ticket' : 'Express Pass'}{g.effects.bullet && g.effects.express ? ' and Express Pass' : ''}: {rm.saved} min saved.</div>}
                {g.endgame && (() => {
                  const ws = windowSweep(g, journey);
                  return ws.swept.size || ws.spotted != null
                    ? <div className="final-note"><Icon name="eye" size={16} />From the window: this ride checks {ws.swept.size + (ws.spotted != null ? 1 : 0)} possible station{ws.swept.size + (ws.spotted != null ? 1 : 0) > 1 ? 's' : ''} on the way.</div>
                    : null;
                })()}
                <ul className={'legs' + (legsOpen ? '' : ' folded')} id="ride-legs">
                  {journey.legs.map((l, i) => {
                    const L = l.line >= 0 ? E.data.lines[l.line] : null;
                    return (
                      <li key={i}>
                        <span className={'bar ' + (L ? L.mode : 'walk')} />
                        <span>
                          <b>{L ? L.en : 'Walk'}</b>{L && <span className="sub"> · {L.op}</span>}
                          <div className="sub">{S[l.from].en} → {S[l.to].en}{l.stops ? ` · ${l.stops} stop${l.stops > 1 ? 's' : ''}` : ''}{l.wait ? ` · wait ~${Math.round(l.wait)} min` : ''}</div>
                        </span>
                        <span className="mins">{Math.round(l.minutes)}′</span>
                      </li>
                    );
                  })}
                </ul>
                <div className="row ride-actions">
                  <button className="btn primary" onClick={doRide}><Icon name="ride" size={18} />Ride · +{fmtTime(rm.total)}</button>
                  <button className="btn legs-toggle" aria-expanded={legsOpen} aria-controls="ride-legs" onClick={() => setLegsOpen(!legsOpen)}>
                    <Icon name="chevron" size={16} />{legsOpen ? 'Hide journey' : 'Show detailed journey'}
                  </button>
                </div>
              </>
            );
          })()}
        </section>
      )}

      {tab === 'final' && splitSel && plan && (
        <section className="focus glass final-card">
          <div className="head">
            <div className="grow">
              <div className="kicker" style={{ color: 'var(--amber)' }}><Icon name="target" size={14} />Split · 1 use · free</div>
              <div className="qtext">“Are you in the {plan.labels[0]} or the {plan.labels[1]} half?”</div>
            </div>
            <button className="x" onClick={() => setSplitSel(false)} aria-label="Close"><Icon name="close" size={18} /></button>
          </div>
          <div className="split">
            <div className="yes"><b>{plan.first.size}</b><span>{plan.labels[0]} half (highlighted)</span></div>
            <div><b>{g.candidates.length - plan.first.size}</b><span>{plan.labels[1]} half</span></div>
          </div>
          <button className="btn amber" onClick={doSplit}><Icon name="target" size={18} />Use Split · free</button>
        </section>
      )}

      {tab === 'powers' && powerSel != null && g.seekerHand[powerSel] && (() => {
        const k = g.seekerHand[powerSel];
        const why = powerBlock(g, k);
        return (
          <section className="focus glass">
            <div className="head">
              <div className="grow">
                <div className="kicker" style={{ color: 'var(--violet)' }}><Icon name={SEEKER_INFO[k].icon} size={14} />Your power</div>
                <div className="qtext" style={{ marginBottom: 4 }}>{SEEKER_INFO[k].name}</div>
                <p className="small muted" style={{ margin: '0 0 12px', lineHeight: 1.5 }}>{SEEKER_INFO[k].text}</p>
              </div>
              <button className="x" onClick={() => setPowerSel(null)} aria-label="Close"><Icon name="close" size={18} /></button>
            </div>
            {why && <div className="warn">Can’t use it now: {why}</div>}
            <button className="btn violet" disabled={ended || !!why} onClick={() => doPower(powerSel)}><Icon name={SEEKER_INFO[k].icon} size={18} />Use {SEEKER_INFO[k].name}</button>
          </section>
        );
      })()}

      {/* ------------------------------------------------ bottom dock: the bottom quarter of the screen */}
      <nav className="dock glass" aria-label="Actions">
        <div className="dock-top">
          <div className="tabs" role="tablist">
            {([
              ['ask', 'ask', 'Ask'],
              ['ride', 'ride', 'Ride'],
              ['powers', 'cards', 'Powers'],
              ...(g.endgame ? [['final', 'target', 'Final'] as [Tab, string, string]] : []),
            ] as [Tab, string, string][]).map(([t, ic, label]) => (
              <button
                key={t} role="tab" aria-label={label} aria-selected={tab === t} className={'tab' + (tab === t ? ' on' : '') + (t === 'final' ? ' final' : '')}
                onClick={() => { setTab(t); setHoverKey(null); setSplitSel(false); }}
              >
                <Icon name={ic} size={18} />
                <span className={t === 'powers' || t === 'final' ? 'lbl-long' : ''}>{label}</span>
                {t === 'powers' && g.seekerHand.length > 0 && <span className="badge">{g.seekerHand.length}</span>}
              </button>
            ))}
          </div>
          <div className="dock-hint">{hint}</div>
        </div>

        <div className="dock-body">
          {tab === 'ask' && (
            <>
              <div className="cats" role="tablist" aria-label="Question categories">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id} role="tab" aria-selected={cat === c.id}
                    className={'cat tint-' + CAT_TINT[c.id] + (cat === c.id ? ' on' : '') + (categoryLocked(c.id, ctx) ? ' locked' : '')}
                    onClick={() => setCat(c.id)}
                  >
                    <Icon name={CAT_ICON[c.id]} size={16} />{c.label}
                    {c.id === 'thermo' && <span className={'uses' + (thermoUsed(g) >= THERMO_USES ? ' out' : '')} title={`${THERMO_USES} uses per game`}>{Math.max(0, THERMO_USES - thermoUsed(g))}/{THERMO_USES}</span>}
                  </button>
                ))}
              </div>
              <div className="strip" onPointerLeave={() => setHoverKey(null)}>
                {(() => {
                  const lock = categoryLocked(cat, ctx);
                  if (lock) return <div className="empty">Locked: {lock}.</div>;
                  const thermoNote = cat === 'thermo' ? (
                    <div className="uses-card" key="uses">
                      <b>{Math.max(0, THERMO_USES - thermoUsed(g))} of {THERMO_USES} left</b>
                      <span>Thermometer uses</span>
                      <span className="pips">{Array.from({ length: THERMO_USES }).map((_, i) => <i key={i} className={i < thermoUsed(g) ? 'used' : ''} />)}</span>
                    </div>
                  ) : null;
                  if (cat === 'photo') {
                    if (photoLocked(g)) return <div className="empty">Locked: Camera Shy, for {photoLocked(g)} more question{photoLocked(g) > 1 ? 's' : ''}.</div>;
                    return PHOTO_KINDS.map((k) => {
                      const used = photoUsed(g, k);
                      return (
                        <button key={k} className={'tile tint-photo' + (used ? ' dim' : '')} aria-pressed={photoSel === k} disabled={ended}
                          title={PHOTO_INFO[k].ask} onClick={() => { const on = photoSel === k; clearFocusCards(); setPhotoSel(on ? null : k); }}>
                          <span className="t-title">{PHOTO_INFO[k].name}</span>
                          {used ? <span className="why">already used</span> : null}
                          <span className="t-meta"><span className="row" style={{ gap: 4 }}><Icon name={PHOTO_ICON[k]} size={13} />Photo</span><span className={'cost' + (g.effects.freeAsk ? ' free' : '')}>{g.effects.freeAsk ? 'FREE' : `+${photoCost(g)}′`}</span></span>
                        </button>
                      );
                    });
                  }
                  const cityNote = cat === 'city' ? (
                    <div className="uses-card" key="city-uses">
                      <b>{cityName(E.data, cityOf(E.data, here))}</b>
                      <span>{Math.max(0, LINE_RIDE_USES - lineRidesUsed(g))} of {LINE_RIDE_USES} line rides left</span>
                      <span className="pips">{Array.from({ length: LINE_RIDE_USES }).map((_, i) => <i key={i} className={i < lineRidesUsed(g) ? 'used' : ''} />)}</span>
                    </div>
                  ) : null;
                  return [thermoNote, cityNote, ...questions.filter((q) => q.cat === cat).map((q) => {
                    const why = ended ? 'game over' : availability(E, g, q, ctx);
                    const cost = questionCost(g, q);
                    return (
                      <button
                        key={q.key} className={'tile tint-' + CAT_TINT[q.cat] + (q.spot ? ' lineride' : '') + (why ? ' dim' : '')} aria-pressed={selKey === q.key} disabled={ended}
                        title={q.ask}
                        onPointerEnter={(ev) => { if (ev.pointerType === 'mouse') setHoverKey(q.key); }}
                        onPointerLeave={(ev) => { if (ev.pointerType === 'mouse') setHoverKey(null); }}
                        onFocus={() => setHoverKey(q.key)}
                        onBlur={() => setHoverKey(null)}
                        onClick={() => toggleQuestion(q)}
                      >
                        <span className="t-title">{q.group}</span>
                        {why ? <span className="why">{why}</span> : null}
                        <span className="t-meta">
                          <span className="row" style={{ gap: 4 }}><Icon name={q.spot ? 'eye' : 'target'} size={13} />{q.spot ? 'Window' : selKey === q.key ? 'Shown' : 'Preview'}</span>
                          <span className={'cost' + (cost ? '' : ' free')}>{cost ? `+${cost}′` : 'FREE'}</span>
                        </span>
                      </button>
                    );
                  })];
                })()}
              </div>
            </>
          )}

          {tab === 'ride' && (
            <>
              <div className="searchwrap">
                <Icon name="search" size={18} />
                <input
                  className="search" aria-label="Find a station" placeholder="Find a station (English or 日本語)…"
                  value={query} onChange={(ev) => setQuery(ev.target.value)}
                />
              </div>
              <div className="strip">
                {results.length === 0 && <div className="empty">No station matches “{query}”.</div>}
                {results.map((id) => (
                  <button
                    key={id} className="tile dest" aria-pressed={dest === id}
                    onClick={() => { clearFocusCards(); setDest(id); setFocus({ lat: S[id].lat, lon: S[id].lon }); }}
                  >
                    <span>
                      <span className="t-title"><span className={'dot' + (candSet.has(id) ? '' : ' out')} />{S[id].en}</span>
                      <span className="ja">{S[id].ja} · {E.data.meta.prefs[S[id].pref]?.en}</span>
                    </span>
                    <span className="t-meta"><span>{candSet.has(id) ? 'Possible' : 'Ruled out'}</span><span className="cost">{isFinite(tree.time[id]) ? fmtTime(tree.time[id]) : '—'}</span></span>
                  </button>
                ))}
              </div>
            </>
          )}

          {tab === 'powers' && (
            <div className="strip">
              {g.endgame && (
                <div className="empty">
                  <b>Locked in the Final Approach.</b> Powers can’t be used or earned once {ENDGAME_AT} or fewer stations are left. Use the <b>Final</b> tab instead.
                </div>
              )}
              {!g.endgame && g.seekerHand.length === 0 && g.candidates.length >= POWER_UNLOCK && (
                <div className="empty">
                  <b>Locked.</b> Powers can be earned once fewer than <b>{POWER_UNLOCK}</b> stations are still possible ({g.candidates.length.toLocaleString('en')} now). Then you get one free, and every question that rules out 25% or more of them earns another.
                </div>
              )}
              {!g.endgame && g.seekerHand.length === 0 && g.candidates.length < POWER_UNLOCK && (
                <div className="empty">
                  No powers right now. Ask questions that rule out at least <b>25%</b> of the stations still possible to earn one (<b>60%</b> earns two). Each time you draw two and pick one: keep it, or use it now. You can hold 4.
                </div>
              )}
              {g.seekerHand.map((k, i) => (
                <button key={i} className={'tile power' + (powerBlock(g, k) ? ' dim off' : '')} aria-pressed={powerSel === i} title={powerBlock(g, k) ?? undefined} onClick={() => { clearFocusCards(); setPowerSel(powerSel === i ? null : i); }}>
                  <span className="row" style={{ gap: 8 }}><Icon name={SEEKER_INFO[k].icon} size={20} className="pi" /><span className="t-title">{SEEKER_INFO[k].name}</span></span>
                  <span className="why" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{SEEKER_INFO[k].text}</span>
                </button>
              ))}
            </div>
          )}

          {tab === 'final' && (
            <>
              <div className="cats" role="tablist" aria-label="Final approach tools">
                {([['window', 'eye', 'Watch from the window'], ['letters', 'kanji', 'First letter'], ['split', 'target', g.splitUsed ? 'Split · used' : 'Split · 1 left']] as [FinalSub, string, string][]).map(([k, ic, label]) => (
                  <button key={k} role="tab" aria-selected={finalSub === k} className={'cat' + (finalSub === k ? ' on' : '') + (k === 'split' && g.splitUsed ? ' locked' : '')}
                    onClick={() => { setFinalSub(k); clearFocusCards(); if (k === 'split' && plan) { setSplitSel(true); fitCandidates(); } }}>
                    <Icon name={ic} size={16} />{label}
                  </button>
                ))}
              </div>
              <div className="strip" onPointerLeave={() => setHoverKey(null)}>
                {finalSub === 'window' && sweeps.length === 0 && <div className="empty">No other possible station is reachable.</div>}
                {finalSub === 'window' && sweeps.map(({ id, n }) => (
                  <button key={id} className="tile dest" aria-pressed={dest === id}
                    onClick={() => { clearFocusCards(); setDest(id); setFocus({ lat: S[id].lat, lon: S[id].lon }); }}>
                    <span>
                      <span className="t-title"><span className="dot" />{S[id].en}</span>
                      <span className="ja">{S[id].ja} · {E.data.meta.prefs[S[id].pref]?.en}</span>
                    </span>
                    <span className="t-meta">
                      <span className="row" style={{ gap: 4, color: n ? 'var(--amber)' : undefined }} title={`${n} possible station(s) checked on the way`}><Icon name="eye" size={13} />{n ? `+${n} en route` : 'direct'}</span>
                      <span className="cost">{fmtTime(tree.time[id])}</span>
                    </span>
                  </button>
                ))}
                {finalSub === 'letters' && letters.map((q) => {
                  const why = ended ? 'game over' : availability(E, g, q, ctx);
                  const cost = questionCost(g, q);
                  const n = g.candidates.filter((c) => q.answer(S[c]) === 'y').length;
                  return (
                    <button key={q.key} className={'tile letter' + (why ? ' dim' : '')} aria-pressed={selKey === q.key} disabled={ended}
                      title={q.ask}
                      onPointerEnter={(ev) => { if (ev.pointerType === 'mouse') setHoverKey(q.key); }}
                      onPointerLeave={(ev) => { if (ev.pointerType === 'mouse') setHoverKey(null); }}
                      onFocus={() => setHoverKey(q.key)} onBlur={() => setHoverKey(null)}
                      onClick={() => toggleQuestion(q)}>
                      <span className="big-letter">{q.group}</span>
                      {why ? <span className="why">{why}</span> : null}
                      <span className="t-meta"><span>{n} stn</span><span className={'cost' + (cost ? '' : ' free')}>{cost ? `+${cost}′` : 'FREE'}</span></span>
                    </button>
                  );
                })}
                {finalSub === 'split' && (
                  g.splitUsed
                    ? <div className="empty">Split used. {(g.log.find((l) => l.t === 'split') as Extract<LogEntry, { t: 'split' }> | undefined)?.text}.</div>
                    : plan
                      ? <button className="tile final-tile" aria-pressed={splitSel} onClick={() => { if (!splitSel) fitCandidates(); setSplitSel(!splitSel); }}>
                          <span className="row" style={{ gap: 8 }}><Icon name="target" size={20} /><span className="t-title">Split the map</span></span>
                          <span className="why">The hider tells you which half ({plan.labels[0]} or {plan.labels[1]}) they are in. Free, once per game.</span>
                        </button>
                      : <div className="empty">Only one station left: go and look!</div>
                )}
              </div>
            </>
          )}

        </div>
      </nav>

      {spotted != null && !showEnd && !finalIntro && (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="spot-title" onClick={() => setSpotted(null)}>
          <div className="modal" onClick={(ev) => ev.stopPropagation()}>
            <div className="art final">
              <div className="card-art"><Icon name="eye" size={36} /></div>
              <div className="kind">Final approach · from the window</div>
              <h3 id="spot-title">Someone familiar on the platform</h3>
            </div>
            <div className="body">
              <p>As your train stopped at <b>{S[spotted].en}</b> ({S[spotted].ja}), you caught a glimpse of someone familiar on the platform.</p>
              <p>You could not get off in time. That station is still possible: ride back and check it.</p>
              <div className="row">
                <button className="btn primary" autoFocus onClick={() => { const id = spotted; setSpotted(null); clearFocusCards(); setDest(id); setFocus({ lat: S[id].lat, lon: S[id].lon, zoom: 12 }); }}>Plan a ride there</button>
                <button className="btn ghost" onClick={() => setSpotted(null)}>Close</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {finalIntro && !showEnd && <FinalIntro left={g.candidates.length} onClose={() => { setFinalIntro(false); setAnswer(null); fitCandidates(); }} />}
      {!ended && !showEnd && !intro && tut.ui}
      {!intro && pops.ui}
      {activity.ui}
      {settings.ui}
      {intro && <Countdown from={S[g.start].en} fromJa={S[g.start].ja} onDone={() => setIntro(false)} />}
      {explain.length > 0 && !showEnd && !finalIntro && !pops.open && !intro && <ExplainModal x={explain[0]} onClose={closeExplain} />}
      {pickOpen && <PowerPick g={g} unlock={g.powerPicks![0].unlock} disabled={busy} onPick={doPick} />}
      {showEnd && ended && (
        <EndCard g={g} e={E} bonus={bonus} onClose={() => setShowEnd(false)} onExit={onExit} onNewPractice={onNewPractice} />
      )}
    </div>
  );
}

function FinalIntro({ left, onClose }: { left: number; onClose: () => void }) {
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="final-title" onClick={onClose}>
      <div className="modal" onClick={(ev) => ev.stopPropagation()}>
        <div className="art final">
          <div className="card-art"><Icon name="target" size={44} /></div>
          <div className="kind">End game mode activated</div>
          <h3 id="final-title">Final Approach</h3>
          <p className="small muted" style={{ margin: '6px 0 0' }}>Only {left} station{left === 1 ? '' : 's'} still possible (≤ {ENDGAME_AT}). New tools are in the <b>Final</b> tab.</p>
        </div>
        <div className="body">
          <div className="final-list">
            <div><span className="ic"><Icon name="eye" size={20} /></span><span><b>Watch from the window</b>Every ride now rules out each possible station your train stops at on the way, not just where you get off.</span></div>
            <div><span className="ic"><Icon name="kanji" size={20} /></span><span><b>First letter</b>Ask whether the station’s English name starts with a given letter. 10 min each.</span></div>
            <div><span className="ic"><Icon name="cards" size={20} /></span><span><b>Powers locked</b>Your power cards can no longer be used or earned. From here it is the window, first letters and the Split.</span></div>
            <div><span className="ic"><Icon name="target" size={20} /></span><span><b>Split · 1 use</b>Once per game, for free, the hider tells you which half of the remaining stations they are in.</span></div>
          </div>
          <button className="btn amber block" autoFocus onClick={onClose}>Start the final approach</button>
        </div>
      </div>
    </div>
  );
}

function ExplainModal({ x, onClose }: { x: Explain; onClose: () => void }) {
  const hider = x.kind === 'hider';
  const info = hider ? CARD_INFO[x.card as CardKind] : SEEKER_INFO[x.card as SeekerKind];
  const icon = hider ? HIDER_ICON[x.card as CardKind] : SEEKER_INFO[x.card as SeekerKind].icon;
  const title = hider ? (x.blocked ? 'Curse blocked' : x.card === 'veto' ? 'The hider used a Veto' : 'The hider played a curse') : 'New power unlocked';
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="explain-title" onClick={onClose}>
      <div className="modal" onClick={(ev) => ev.stopPropagation()}>
        <div className={'art' + (hider ? '' : ' power')}>
          <div className="card-art"><Icon name={icon} size={44} /></div>
          <div className="kind">{title}</div>
          <h3 id="explain-title">{info.name}</h3>
        </div>
        <div className="body">
          <p><b>What it does:</b> {info.text}</p>
          {hider && x.blocked && <p>Your <b>Shield</b> stopped it, so it has no effect this time.</p>}
          {hider && !x.blocked && x.card !== 'veto' && <p>After every answer the hider picks one of 2 or 3 cards. Curses slow you down; you can clear them with the <b>Clear Signal</b> power or block the next one with a <b>Shield</b>.</p>}
          {hider && x.card === 'veto' && <p>The hider vetoes questions that would give too much away. Try a question that splits the map less sharply, or come back to it later.</p>}
          {!hider && <p>You earned it with a question that ruled out a big share of the stations still possible (powers can be earned below {POWER_UNLOCK} stations). Find it in the <b>Powers</b> tab and use it whenever you like.</p>}
          <p className="small">This explanation only appears the first time.</p>
          <button className="btn primary block" autoFocus onClick={onClose}>Got it</button>
        </div>
      </div>
    </div>
  );
}

export function Log({ g, e, large }: { g: GameState; e: Engine; large?: boolean }) {
  const S = e.data.stations;
  const items = [...g.log].reverse();
  return (
    <ul className="log">
      {items.map((l, i) => {
        switch (l.t) {
          case 'start': return <li key={i}><span className="tm">0:00</span><span>Start at <b>{S[l.at].en}</b>. Somewhere in Japan, someone is hiding at a station.</span></li>;
          case 'ask': return <li key={i}><span className="tm">{fmtTime(l.time)}</span><span>“{l.text}” <b>{l.answer}</b> · {l.left.toLocaleString('en')} left <span className="muted">({l.cost ? `+${l.cost} min` : 'free'})</span></span></li>;
          case 'veto': return <li key={i} className="bad"><span className="tm">{fmtTime(l.time)}</span><span>Veto on “{l.text}” <span className="muted">(+{l.cost} min)</span></span></li>;
          case 'ride': return <li key={i} className="ride"><span className="tm">{fmtTime(l.time)}</span><span>Rode {S[l.from].en} → <b>{S[l.to].en}</b> · {fmtTime(l.minutes)}{l.extra ? ` +${l.extra} min curse` : ''}{l.saved ? ` −${l.saved} min express` : ''}{l.swept ? ` · ${l.swept} ruled out from the window` : ''}{l.spotted != null ? ` · spotted someone at ${S[l.spotted].en}` : ''}</span></li>;
          case 'curse': return <li key={i} className="bad"><span className="tm">{fmtTime(l.time)}</span><span>Hider plays <b>{CARD_INFO[l.card].name}</b>: {CARD_INFO[l.card].text}{l.detail ? ` (${l.detail})` : ''}</span></li>;
          case 'blocked': return <li key={i} className="good"><span className="tm">{fmtTime(l.time)}</span><span>Shield blocked <b>{CARD_INFO[l.card].name}</b>.</span></li>;
          case 'reward': return l.picked
            ? <li key={i} className="good"><span className="tm">{fmtTime(l.time)}</span><span>{l.cards.length ? <>{l.used ? 'Picked and used' : 'Picked and kept'} <b>{SEEKER_INFO[l.cards[0]].name}</b></> : 'Took no power'}{l.left?.length ? ` · put back ${l.left.map((c) => SEEKER_INFO[c].name).join(', ')}` : ''}</span></li>
            : <li key={i} className="good"><span className="tm">{fmtTime(l.time)}</span><span>Earned {l.cards.length ? <b>{l.cards.map((c) => SEEKER_INFO[c].name).join(', ')}</b> : 'nothing'}{l.lost ? ` (${l.lost} lost: hand full)` : ''}</span></li>;
          case 'power': return <li key={i} className="good"><span className="tm">{fmtTime(l.time)}</span><span>Used <b>{SEEKER_INFO[l.card].name}</b>{l.detail ? `: ${l.detail}` : ''}{l.removed ? ` · ${l.removed.toLocaleString('en')} ruled out` : ''}</span></li>;
          case 'endgame': return <li key={i} className="final"><span className="tm">{fmtTime(l.time)}</span><span><b>Final approach</b>: {l.left} stations left. Window, first-letter and Split tools unlocked.</span></li>;
          case 'split': return <li key={i} className="final"><span className="tm">{fmtTime(l.time)}</span><span><b>Split</b>: {l.text} · {l.removed} ruled out</span></li>;
          case 'photo': return l.photo
            ? <li key={i}><span className="tm">{fmtTime(l.time)}</span><span>Photo: <b>{PHOTO_INFO[l.kind].name}</b>{l.photo.km != null ? ` · ${l.photo.km} km from the hider` : ''} <span className="muted">(+{l.cost} min)</span><PhotoView p={l.photo} reveal={g.status !== 'playing'} small={!large} /></span></li>
            : <li key={i}><span className="tm">{fmtTime(l.time)}</span><span className="muted">No photo found ({PHOTO_INFO[l.kind].name}), no time charged.</span></li>;
          case 'draw': return null;
          case 'found': return <li key={i} className="ride"><span className="tm">{fmtTime(l.time)}</span><span><b>Found!</b> The hider was at {S[l.at].en}.</span></li>;
          case 'giveup': return <li key={i} className="bad"><span className="tm">{fmtTime(l.time)}</span><span>Gave up.</span></li>;
          case 'timeout': return <li key={i} className="bad"><span className="tm">{fmtTime(l.time)}</span><span>Turn timer ran out: <b>+{l.minutes % 60 ? fmtTime(l.minutes) : `${l.minutes / 60} h`}</b> to {g.mode === 'versus' ? 'the hider’s' : 'your'} time.</span></li>;
        }
      })}
    </ul>
  );
}

/** the hiding station's own photo, above its name sign at the end of a hunt; nothing if none is found */
function StationPhoto({ s }: { s: Station }) {
  const [ph, setPh] = useState<Photo | null | undefined>(undefined);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let on = true;
    setPh(undefined);
    setLoaded(false);
    stationPhoto(s).then((p) => { if (on) setPh(p); });
    return () => { on = false; };
  }, [s.id]);  // eslint-disable-line react-hooks/exhaustive-deps
  if (ph === null) return null;
  return (
    <figure className={'end-photo' + (loaded ? ' in' : '')}>
      {ph && <img src={ph.url} alt={`${s.en} station`} onLoad={() => setLoaded(true)} onError={() => setPh(null)} />}
      {ph && loaded && <figcaption><a href={ph.page} target="_blank" rel="noopener noreferrer">{ph.credit}</a></figcaption>}
    </figure>
  );
}

/** "Give up?": what it costs, with Keep playing as the easy way out */
function GiveUpDialog({ remote, daily, onCancel, onConfirm }: { remote?: string; daily: boolean; onCancel: () => void; onConfirm: () => void }) {
  const text = remote
    ? `This round ends and ${remote} gets the time so far plus 60 min.`
    : `You’ll see where they were hiding, and this hunt ends without a medal.${daily ? ' It counts as your one attempt at today’s daily.' : ''}`;
  return <ConfirmDialog id="gu" icon="flag" title="Give up?" text={text} stay="Keep playing" leave="Give up" onCancel={onCancel} onConfirm={onConfirm} />;
}

/** a small "are you sure?" pop-up: staying is the primary button */
function ConfirmDialog({ id, icon, title, text, stay, leave, onCancel, onConfirm }: { id: string; icon: string; title: string; text: string; stay: string; leave: string; onCancel: () => void; onConfirm: () => void }) {
  useEffect(() => {
    const k = (ev: KeyboardEvent) => ev.key === 'Escape' && onCancel();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onCancel]);
  return (
    <div className="overlay" role="alertdialog" aria-modal="true" aria-labelledby={id + '-title'} aria-describedby={id + '-text'} onClick={onCancel}>
      <div className="modal giveup" onClick={(ev) => ev.stopPropagation()}>
        <div className="body">
          <h3 id={id + '-title'}><Icon name={icon} size={22} />{title}</h3>
          <p id={id + '-text'}>{text}</p>
          <div className="row">
            <button className="btn primary" autoFocus onClick={onCancel}>{stay}</button>
            <button className="btn ghost" onClick={onConfirm}>{leave}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** minutes until the next daily (midnight in Japan), ticking once a minute */
function useNextDaily(): number {
  const left = () => Math.ceil((86400000 - ((Date.now() + 9 * 3600e3) % 86400000)) / 60000);
  const [m, setM] = useState(left);
  useEffect(() => { const t = setInterval(() => setM(left()), 30000); return () => clearInterval(t); }, []);
  return m;
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** the final time counts up once when the card opens (still with reduced motion) */
function useCountUp(to: number, ms = 900): number {
  const [v, setV] = useState(() => (reducedMotion() ? to : 0));
  useEffect(() => {
    if (reducedMotion()) { setV(to); return; }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      setV(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return v;
}

function EndCard({ g, e, bonus, onClose, onExit, onNewPractice }: { g: GameState; e: Engine; bonus: number; onClose: () => void; onExit: () => void; onNewPractice?: () => void }) {
  const S = e.data.stations;
  const hide = S[g.hide];
  const asks = g.log.filter((l) => l.t === 'ask' || l.t === 'veto').length;
  const rides = g.log.filter((l) => l.t === 'ride').length;
  const found = g.status === 'found';
  const daily = g.mode === 'daily';
  const dateKey = g.seedKey.replace('daily:', '');
  const title = daily ? `Daily hunt #${dailyNumber(dateKey)}` : `Practice · ${g.difficulty}`;
  const perfect = perfectTime(e, g);
  const final = finalTime(g);
  const medal = found ? medalFor(final, perfect) : null;
  const info = shareInfo(g, S[g.start], final, medal);
  const shownTime = useCountUp(found ? final : g.time);
  const nextIn = useNextDaily();
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState<string | null>(null);
  const sharedT = useRef<ReturnType<typeof setTimeout>>();
  // Share opens a small menu: Download (a PNG) or Copy (the image on the clipboard)
  const [shareOpen, setShareOpen] = useState(false);
  const shareRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!shareOpen) return;
    // the actions sit at the bottom of the card: bring the menu into view
    shareRef.current?.querySelector('.share-menu')?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    const out = (ev: PointerEvent) => { if (!shareRef.current?.contains(ev.target as Node)) setShareOpen(false); };
    const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); setShareOpen(false); } };
    addEventListener('pointerdown', out);
    addEventListener('keydown', esc, true);
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', esc, true); };
  }, [shareOpen]);
  const doShare = (how: 'download' | 'copy') => {
    setShareOpen(false);
    const show = (t: string) => { setShared(t); clearTimeout(sharedT.current); sharedT.current = setTimeout(() => setShared(null), 2200); };
    track('share-image', { mode: g.mode, how });
    (how === 'copy' ? copyImage(info) : downloadImage(info))
      .then((r) => show(r === 'copied' ? 'Copied to Clipboard' : 'Image saved'))
      .catch(() => show('Could not make the image'));
  };
  useEffect(() => () => clearTimeout(sharedT.current), []);
  const copy = () => {
    track('copy-text', { mode: g.mode });
    const t = shareText(info);
    (navigator.clipboard?.writeText(t) ?? Promise.reject()).then(() => setCopied(true)).catch(() => { prompt('Copy your result:', t); });
  };
  // only the first attempt goes on the board
  const first = daily ? dailyResults()[dateKey] : undefined;
  const limit = (m: Medal) => Math.floor(perfect * MEDAL_LIMITS[m as keyof typeof MEDAL_LIMITS]);
  const better = medal && medal !== 'conductor' ? MEDALS[MEDALS.indexOf(medal) - 1] : null;
  // the line that brings them back: how close the next medal was, and when (and where) the next hunt starts
  const today = jstDateKey();
  const tomorrow = new Date(Date.parse(today + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  const cityOn = (d: string) => START_CITIES[dailyStartCity(d)].en;
  const todayOpen = !dailyResults()[today] && dateKey !== today;
  const how = !found ? 'The hider got away this time.'
    : medal === 'conductor' ? 'Conductor: as good as it gets.'
    : `${fmtTime(Math.max(1, final - limit(better!)))} off ${MEDAL_NAME[better!]}.`;
  const next = todayOpen ? ` Today’s hunt starts in ${cityOn(today)}.` : ` Tomorrow’s hunt starts in ${cityOn(tomorrow)} in ${fmtTime(nextIn)}.`;
  const pref = e.data.meta.prefs[hide.pref]?.en;
  const medalNote = (m: Medal) => m === 'bronze' ? `over ${fmtTime(limit('silver'))}` : `up to ${fmtTime(limit(m))}`;
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="end-title">
      <div className="modal end-card">
        <div className="eh-photo">
          <StationPhoto s={hide} />
          <div className="eh-stn"><div className="ja" lang="ja">{hide.ja}</div><div className="en">{hide.en}{pref ? `, ${pref}` : ''}</div></div>
        </div>
        <div className="eh-in">
          <div className="eh-head"><h3 id="end-title">{title} · {found ? 'Found' : 'Got away'}</h3><span>{S[g.start].en} start</span></div>
          <div className="eh-time">
            <span className="tm" aria-label={found ? fmtTime(final) : `${fmtTime(g.time)} played`}>{fmtTime(shownTime)}</span>
            {medal && <span className="eh-medal"><i className={'medal-dot ' + medal} aria-hidden="true" />{MEDAL_NAME[medal]}</span>}
          </div>
          <div className="eh-sub">
            {found ? <>{asks} question{asks === 1 ? '' : 's'} · {rides} ride{rides === 1 ? '' : 's'}{bonus ? ` · ${fmtTime(bonus)} bonus` : ''} · perfect run {fmtTime(perfect)}</> : <>{asks} questions · {rides} rides · played</>}
          </div>
          <ol className="eh-steps" aria-label="Medals for this hunt">
            {MEDALS.map((m) => (
              <li key={m} className={m === medal ? 'on ' + m : m === better ? 'next' : ''} title={`${MEDAL_NAME[m]}: ${medalNote(m)}`}>
                <i aria-hidden="true" /><span>{MEDAL_NAME[m]}</span><span className="lim">{medalNote(m)}</span>
              </li>
            ))}
          </ol>
          <p className="eh-nudge"><span className="mk" aria-hidden="true" /><span>{how}{daily || found ? next : ''}</span></p>
          {daily && <EndBoard date={dateKey} perfect={perfect} isToday={dateKey === today} streakDays={streak(dateKey)} mine={first?.found ? { final: first.final, asks: first.asks, rides: first.rides } : null} />}
          <div className="eh-acts">
            <span className="tip-wrap share-wrap" ref={shareRef}>
              <button className="btn primary" aria-haspopup="menu" aria-expanded={shareOpen} onClick={() => setShareOpen(!shareOpen)}><Icon name="share" size={18} />Share</button>
              {shareOpen && (
                <span className="share-menu" role="menu" aria-label="Share your ticket">
                  <button role="menuitem" autoFocus onClick={() => doShare('download')}><Icon name="download" size={18} />Download</button>
                  <button role="menuitem" onClick={() => doShare('copy')}><Icon name="copy" size={18} />Copy</button>
                </span>
              )}
              {shared && <span className="tip" role="status">{shared}</span>}
            </span>
            <button className="btn" onClick={copy} aria-label="Copy text" title="Copy text"><Icon name={copied ? 'check' : 'copy'} size={18} /></button>
            <button className="btn" onClick={onClose} title="Look at the map"><Icon name="map" size={18} />Map</button>
            <button className="btn" onClick={onExit} aria-label="Home" title="Home"><Icon name="home" size={18} /></button>
          </div>
          {onNewPractice && <button className="btn block eh-again" onClick={onNewPractice}>New practice hunt</button>}
        </div>
      </div>
    </div>
  );
}

/** load the picture as a blob so its address (which contains the file name) is never shown */
function useBlobUrl(url: string): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let obj: string | null = null;
    setSrc(null);
    fetch(url, { referrerPolicy: 'no-referrer' })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => { obj = URL.createObjectURL(b); if (alive) setSrc(obj); })
      .catch(() => { if (alive) setSrc(url); });
    return () => { alive = false; if (obj) URL.revokeObjectURL(obj); };
  }, [url]);
  return src;
}

function PhotoView({ p, reveal, small }: { p: Photo; reveal: boolean; small?: boolean }) {
  const [big, setBig] = useState(false);
  const src = useBlobUrl(p.url);
  useEffect(() => {
    if (!big) return;
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setBig(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [big]);
  // the author, licence and page are only shown once the round is over: they often name the place
  const caption = reveal
    ? <a href={p.page} target="_blank" rel="noreferrer">{p.credit}</a>
    : 'Photo: Wikimedia Commons · credit shown after the game';
  return (
    <>
      <figure className={'photo' + (small ? ' sm' : '')}>
        <button className="photo-img" onClick={() => src && setBig(true)} aria-label="Enlarge photo" onContextMenu={(ev) => !reveal && ev.preventDefault()}>
          {src ? <img src={src} alt="Photo sent by the hider" draggable={false} /> : <span className="photo-wait">Developing photo…</span>}
        </button>
        <figcaption>{caption}</figcaption>
      </figure>
      {big && src && (
        <div className="overlay photo-big" role="dialog" aria-modal="true" aria-label="Photo" onClick={() => setBig(false)} onContextMenu={(ev) => !reveal && ev.preventDefault()}>
          <img src={src} alt="Photo sent by the hider" draggable={false} />
          <div className="small">{reveal ? p.credit : 'Tap to close'}</div>
        </div>
      )}
    </>
  );
}

/** the seekers' turn timer in the top bar (mm:ss); red in the last minute */
export function TurnClock({ turn, label }: { turn: { left: number; paused: boolean }; label: string }) {
  const m = Math.floor(turn.left / 60), s = String(turn.left % 60).padStart(2, '0');
  return (
    <div className={'stat turn-clock' + (turn.left <= 60 && !turn.paused ? ' low' : '')} role="timer" aria-label={`${label}: ${m} minutes ${s} seconds left${turn.paused ? ', paused while the team votes' : ''}`}>
      <b>{turn.paused ? 'Vote' : `${m}:${s}`}</b><span>{label}</span>
    </div>
  );
}

/** single player: the medal for the final time */
export function MedalBadge({ medal, small }: { medal: Medal; small?: boolean }) {
  return <span className={'medal ' + medal + (small ? ' sm' : '')}><i className={'medal-dot ' + medal} aria-hidden="true" />{MEDAL_NAME[medal]}</span>;
}
