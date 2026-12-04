import { fmtKm, fmtTime, stDist, type GameData, type Station } from './data';
import type { Tree } from './routing';
import { ATTRACTIONS, lakeKm, nearestAttraction, nearestLake } from './places';
import { CITY_KINDS, LINE_RIDE_USES, cityName, cityOf, lineInCity, lineRideCost, nearestOf } from './city';

/** station-name questions: 20 min each */
export const NAME_COST = 20;

export type Category = 'radar' | 'thermo' | 'matching' | 'measuring' | 'transit' | 'photo' | 'city' | 'name' | 'endgame';

export const CATEGORIES: { id: Category; label: string; hint: string }[] = [
  { id: 'radar', label: 'Radar', hint: 'Is the hider within a distance of you? Each distance can be used once.' },
  { id: 'thermo', label: 'Thermometer', hint: 'After a ride: did you get warmer or colder? 3 uses per game.' },
  { id: 'matching', label: 'Same as mine?', hint: 'Same prefecture, nearest airport, nearest Shinkansen stop…' },
  { id: 'measuring', label: 'Closer than me?', hint: 'Closer to the sea or a large lake, higher up, busier… splits Japan in two.' },
  { id: 'photo', label: 'Take a picture', hint: 'The hider sends you a photo. No names shown. Each kind once.' },
  { id: 'transit', label: 'Transit', hint: 'Which kinds of trains stop there, and how far by train?' },
  { id: 'city', label: 'City', hint: 'Only inside a big city (Tokyo’s 23 wards or a designated city): nearest hospital, library and more, or ride a line through the city.' },
  { id: 'name', label: 'Station name', hint: 'Kanji in the name. Unlocks when 200 or fewer stations are left. Each question costs 20 min.' },
];

export interface Question {
  key: string; // unique id incl. params and (if location-based) station
  cat: Category;
  group: string; // short topic label for the menu
  ask: string; // full question text
  cost: number; // minutes
  draws: number; // hider draws this many cards
  /** answer for a candidate station; candidates are kept if equal to the hider's answer */
  answer: (s: Station) => string;
  /** human text for an answer value */
  say: (a: string) => string;
  /** line ride: a Yes means the seeker spots the hider on one of the platforms */
  spot?: boolean;
}

export interface AskContext {
  data: GameData;
  here: Station;
  rideFrom: Station | null; // thermometer anchor
  reach: Tree | null; // travel-time tree from here
  candidatesLeft: number;
}

export const RADII = [2, 5, 10, 25, 50, 100, 200, 350];
export const REACH = [30, 60, 120, 240];
export const NAME_UNLOCK = 200;
export const THERMO_USES = 3;
export { LINE_RIDE_USES };
export const KANJI: [string, string][] = [
  ['川', 'river'], ['山', 'mountain'], ['田', 'rice field'], ['野', 'field'], ['大', 'big'], ['小', 'small'],
  ['新', 'new'], ['本', 'main / origin'], ['東', 'east'], ['西', 'west'], ['南', 'south'], ['北', 'north'],
  ['中', 'middle'], ['上', 'upper'], ['下', 'lower'], ['前', 'in front of'], ['口', 'entrance'], ['宮', 'shrine'],
  ['寺', 'temple'], ['島', 'island'], ['浜', 'beach'], ['津', 'harbour'], ['崎', 'cape'], ['橋', 'bridge'],
  ['町', 'town'], ['市', 'city / market'], ['井', 'well'], ['沢', 'marsh'], ['谷', 'valley'], ['原', 'plain'],
  ['松', 'pine'], ['森', 'forest'], ['木', 'tree'], ['石', 'stone'], ['岡', 'hill'], ['高', 'high'],
  ['日', 'sun / day'], ['江', 'inlet'], ['駅', 'station'], ['ヶ', '(ga / ke)'],
];

const yesNo = (a: string) => (a === 'y' ? 'Yes' : 'No');
const b = (x: boolean) => (x ? 'y' : 'n');

export function buildQuestions(ctx: AskContext): Question[] {
  const { data, here, rideFrom, reach } = ctx;
  const { meta, lines } = data;
  const H = here.id;
  const qs: Question[] = [];
  const prefName = (p: number) => meta.prefs[p]?.en ?? '?';

  // ---- radar
  for (const r of RADII) {
    qs.push({
      key: `radar:${r}:${H}`, cat: 'radar', group: `${r} km`,
      ask: `Are you within ${r} km of ${here.en}?`,
      cost: r <= 10 ? 15 : 20, draws: 2,
      answer: (s) => b(stDist(s, here) <= r),
      say: (a) => (a === 'y' ? `Yes, inside ${r} km` : `No, farther than ${r} km`),
    });
  }

  // ---- thermometer
  if (rideFrom && rideFrom.id !== H && stDist(rideFrom, here) >= 3) {
    qs.push({
      key: `thermo:${rideFrom.id}:${H}`, cat: 'thermo', group: `${rideFrom.en} → ${here.en}`,
      ask: `I rode from ${rideFrom.en} to ${here.en} (${fmtKm(stDist(rideFrom, here))} as the crow flies). Warmer or colder?`,
      cost: 15, draws: 2,
      answer: (s) => b(stDist(s, here) < stDist(s, rideFrom)),
      say: (a) => (a === 'y' ? `Warmer: closer to ${here.en}` : `Colder: closer to ${rideFrom.en}`),
    });
  }

  // ---- matching
  const region = (s: Station) => meta.prefs[s.pref]?.region ?? -1;
  const m = (key: string, group: string, ask: string, f: (s: Station) => boolean, cost = 20) =>
    qs.push({ key: `match:${key}:${H}`, cat: 'matching', group, ask, cost, draws: 3, answer: (s) => b(f(s)), say: yesNo });
  m('region', 'Region', `Are you in the same region as me (${meta.regions[region(here)]})?`, (s) => region(s) === region(here));
  m('pref', 'Prefecture', `Are you in the same prefecture as me (${prefName(here.pref)})?`, (s) => s.pref === here.pref);
  m('muni', 'Municipality', `Are you in the same municipality as me (${here.muniEn || here.muni})?`, (s) => s.muniCode === here.muniCode);
  m('air', 'Nearest major airport', `Is your nearest major airport the same as mine (${meta.airports[here.air[0]]?.en})?`, (s) => s.air[0] === here.air[0]);
  m('city', 'Nearest big city', `Is your nearest big city the same as mine (${meta.cities[here.city[0]]?.en})?`, (s) => s.city[0] === here.city[0]);
  m('cap', 'Nearest prefectural capital', `Is your nearest prefectural capital the same as mine (${meta.capitals[here.cap[0]]?.en})?`, (s) => s.cap[0] === here.cap[0]);
  m('shin', 'Nearest Shinkansen stop', `Is your nearest Shinkansen station the same as mine (${data.stations[here.shin[0]]?.en})?`, (s) => s.shin[0] === here.shin[0]);
  m('tour', 'Nearest major tourist attraction', `Is your nearest major tourist attraction the same as mine (${ATTRACTIONS[nearestAttraction(here)].en})?`, (s) => nearestAttraction(s) === nearestAttraction(here));
  for (const l of here.lines) {
    const L = lines[l];
    if (!L) continue;
    qs.push({
      key: `line:${l}`, cat: 'matching', group: `Line: ${L.en}`,
      ask: `Does the ${L.en} (${L.op}) stop at your station?`, cost: 15, draws: 2,
      answer: (s) => b(s.lines.includes(l)), say: yesNo,
    });
  }

  // ---- measuring
  const meas = (key: string, group: string, ask: string, val: (s: Station) => number, more: boolean, yes: string, no: string) => {
    const mine = val(here);
    qs.push({
      key: `meas:${key}:${H}`, cat: 'measuring', group, ask, cost: 20, draws: 3,
      answer: (s) => b(more ? val(s) > mine : val(s) < mine),
      say: (a) => (a === 'y' ? yes : no),
    });
  };
  meas('coast', 'Closer to the sea', `Are you closer to the sea than me (${fmtKm(here.coast)})?`, (s) => s.coast, false, 'Closer to the sea', 'Farther from the sea (or equal)');
  meas('air', 'Closer to a major airport', `Are you closer to a major airport than me (${fmtKm(here.air[1])})?`, (s) => s.air[1], false, 'Closer to a major airport', 'Farther (or equal)');
  meas('shin', 'Closer to the Shinkansen', `Are you closer to a Shinkansen station than me (${fmtKm(here.shin[1])})?`, (s) => s.shin[1], false, 'Closer to the Shinkansen', 'Farther (or equal)');
  meas('lake', 'Closer to a large lake', `Are you closer to a large lake than me (${lakeKm(here) ? `${fmtKm(lakeKm(here))}, ${nearestLake(here)}` : `on ${nearestLake(here)}`})?`, lakeKm, false, 'Closer to a large lake', 'Farther (or equal)');
  meas('cap', 'Closer to a capital', `Are you closer to a prefectural capital than me (${fmtKm(here.cap[1])})?`, (s) => s.cap[1], false, 'Closer to a capital', 'Farther (or equal)');
  meas('elev', 'Higher up', `Is your station higher up than mine (${here.elev} m)?`, (s) => s.elev, true, 'Higher up', 'Lower (or equal)');
  meas('pax', 'Busier', `Does your station see more passengers per day than mine (${(here.pax ?? 0).toLocaleString('en')})?`, (s) => s.pax ?? 0, true, 'Busier', 'Quieter (or equal)');

  // ---- transit (location independent)
  const tr = (key: string, group: string, ask: string, f: (s: Station) => boolean) =>
    qs.push({ key: `mode:${key}`, cat: 'transit', group, ask, cost: 15, draws: 2, answer: (s) => b(f(s)), say: yesNo });
  tr('shin', 'Shinkansen', 'Does a Shinkansen stop at your station?', (s) => s.modes.includes('shinkansen'));
  tr('jr', 'JR', 'Is your station served by a JR company?', (s) => s.ops.some((o) => o.startsWith('JR')));
  tr('private', 'Private railway', 'Is your station served by a private (non-JR) railway?', (s) => s.modes.includes('rail'));
  tr('subway', 'Subway', 'Does a subway line stop at your station?', (s) => s.modes.includes('subway'));
  tr('tram', 'Tram / monorail', 'Is your station on a tram, monorail or people-mover?', (s) => s.modes.includes('tram') || s.modes.includes('monorail'));
  tr('multi', 'Several lines', 'Do two or more lines stop at your station?', (s) => s.lines.length >= 2);
  if (reach) {
    for (const n of REACH) {
      qs.push({
        key: `reach:${n}:${H}`, cat: 'transit', group: `Within ${fmtTime(n)} by train`,
        ask: `Can I get from ${here.en} to you by train within ${fmtTime(n)}?`, cost: 20, draws: 2,
        answer: (s) => b(reach.time[s.id] <= n), say: (a) => (a === 'y' ? `Yes, within ${fmtTime(n)}` : `No, more than ${fmtTime(n)}`),
      });
    }
  }

  // ---- city: only inside Tokyo's 23 wards and the designated cities
  const c = cityOf(data, here);
  if (c >= 0) {
    const cn = cityName(data, c);
    qs.push({
      key: `city:in:${c}`, cat: 'city', group: `Also in ${cn}?`,
      ask: `Are you inside ${cn} too?`, cost: 10, draws: 1,
      answer: (s) => b(cityOf(data, s) === c), say: (a) => (a === 'y' ? `Yes, inside ${cn}` : `No, outside ${cn}`),
    });
    for (const [kind, info] of Object.entries(CITY_KINDS)) {
      const mine = nearestOf(data, here, kind);
      if (!mine) continue;
      qs.push({
        key: `city:${kind}:${mine.i}`, cat: 'city', group: info.label,
        ask: `Is your nearest ${info.noun} the same as mine (${mine.en}, ${fmtKm(mine.km)})?`, cost: 15, draws: 2,
        answer: (s) => b(nearestOf(data, s, kind)?.i === mine.i), say: yesNo,
      });
    }
    for (const l of here.lines) {
      const L = lines[l];
      const run = lineInCity(data, l, c);
      if (!L || run.stations.size < 3) continue;
      qs.push({
        key: `lineride:${l}:${c}`, cat: 'city', group: `Ride along: ${L.en}`, spot: true,
        ask: `I ride the ${L.en} through ${cn} and back, watching every platform from the window (${run.stations.size} stations).`,
        cost: lineRideCost(run.minutes), draws: 2,
        answer: (s) => b(run.stations.has(s.id)),
        say: (a) => (a === 'y' ? 'Someone familiar on a platform' : 'Nobody seen from the window'),
      });
    }
  }

  // ---- name
  for (const [k, mean] of KANJI) {
    qs.push({
      key: `kanji:${k}`, cat: 'name', group: `${k} · ${mean}`,
      ask: `Does your station's Japanese name contain ${k} (“${mean}”)?`, cost: NAME_COST, draws: 1,
      answer: (s) => b(s.ja.includes(k)), say: yesNo,
    });
  }
  qs.push({
    key: `namelen:${H}`, cat: 'name', group: 'Longer name',
    ask: `Is your station's Japanese name longer than mine (${here.ja}, ${[...here.ja].length} characters)?`, cost: NAME_COST, draws: 1,
    answer: (s) => b([...s.ja].length > [...here.ja].length), say: yesNo,
  });
  return qs;
}

export function categoryLocked(cat: Category, ctx: AskContext): string | null {
  if (cat === 'name' && ctx.candidatesLeft > NAME_UNLOCK) return `unlocks at ${NAME_UNLOCK} stations left`;
  if (cat === 'thermo' && !(ctx.rideFrom && ctx.rideFrom.id !== ctx.here.id)) return 'ride somewhere first';
  if (cat === 'city' && cityOf(ctx.data, ctx.here) < 0) return ctx.data.city ? 'only inside a big city: Tokyo’s 23 wards or a designated city' : 'city data unavailable';
  return null;
}
