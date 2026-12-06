// Hide-and-seek rules, ported from the main Daily Ticket game: the same question set, costs and
// seeker powers, over the same station data (built by tools/build_data.py).
import { RNG } from './rng.js';

export const RADAR_KM = [2, 5, 10, 25, 50, 100, 200, 350];
export const NAME_UNLOCK = 200;
export const THERMO_USES = 3;
export const HAND_MAX = 6;
export const KANJI = [['川', 'river'], ['山', 'mountain'], ['田', 'rice field'], ['野', 'field'], ['大', 'big'], ['小', 'small'], ['新', 'new'], ['本', 'main / origin'], ['東', 'east'], ['西', 'west'], ['南', 'south'], ['北', 'north'], ['中', 'middle'], ['上', 'upper'], ['下', 'lower'], ['前', 'in front of'], ['口', 'entrance'], ['宮', 'shrine'], ['寺', 'temple'], ['島', 'island'], ['浜', 'beach'], ['津', 'harbour'], ['崎', 'cape'], ['橋', 'bridge'], ['町', 'town'], ['市', 'city / market'], ['井', 'well'], ['沢', 'marsh'], ['谷', 'valley'], ['原', 'plain'], ['松', 'pine'], ['森', 'forest'], ['木', 'tree'], ['石', 'stone'], ['岡', 'hill'], ['高', 'high'], ['日', 'sun / day'], ['江', 'inlet'], ['駅', 'station'], ['ヶ', '(ga / ke)']];

export const CATEGORIES = [
  { id: 'radar', label: 'Radar', ja: 'レーダー', hint: 'Is the hider within a distance of you? Each distance once.' },
  { id: 'thermo', label: 'Thermometer', ja: '温度計', hint: 'After a ride: did you get warmer or colder? 3 per game.' },
  { id: 'matching', label: 'Same as mine?', ja: '同じ？', hint: 'Same prefecture, nearest airport, nearest Shinkansen stop…' },
  { id: 'measuring', label: 'Closer than me?', ja: '比べる', hint: 'Closer to the sea, higher up, busier… splits Japan in two.' },
  { id: 'transit', label: 'Transit', ja: '路線', hint: 'Which kinds of trains stop there?' },
  { id: 'name', label: 'Station name', ja: '駅名', hint: `Kanji in the name. Unlocks at ${NAME_UNLOCK} stations left.` },
];

// Seeker powers (the main game's deck, minus the two that only counter hider curses).
export const POWERS = {
  express: { name: 'Express Pass', ja: '急行券', text: 'Your next ride has no waiting time: the train is already on the platform.', icon: '⚡' },
  freeAsk: { name: 'Free Question', ja: '無料質問', text: 'Your next question costs no game time.', icon: '✉' },
  scout: { name: 'Local Scout', ja: '地元の噂', text: 'A local tip rules out a fifth of the stations still possible. Never the hiding spot.', icon: '◎' },
  compass: { name: 'Compass', ja: '方位磁石', text: 'Shows whether the hider is north, east, south or west of you.', icon: '✣', rare: true },
  refund: { name: 'Time Refund', ja: '払い戻し', text: 'Takes 15 minutes off your game time.', icon: '↺' },
  lookout: { name: 'Lookout Tower', ja: '展望台', text: 'A free 25 km radar from where you stand.', icon: '◉' },
  announce: { name: 'Platform Announcement', ja: '構内放送', text: 'You overhear whether the hider’s station sees more than 10,000 passengers a day.', icon: '♪' },
  bullet: { name: 'Bullet Ticket', ja: '新幹線券', text: 'Your next ride is half the time on board.', icon: '➤', rare: true },
  golden: { name: 'Golden Ticket', ja: '金の切符', text: 'Takes 45 minutes off your game time.', icon: '★', rare: true },
  insider: { name: 'Regional Map', ja: '地方図', text: 'Shows which region the hider is in, and rules out every station outside it.', icon: '▦', rare: true },
};
const DECK = [...Array(4).fill('express'), ...Array(3).fill('freeAsk'), ...Array(2).fill('scout'), ...Array(3).fill('refund'), ...Array(3).fill('lookout'), ...Array(2).fill('announce'), 'compass', 'bullet', 'golden', 'insider'];

// ---------- data ----------
export function parseData(raw) {
  const f = raw.fields; const idx = Object.fromEntries(f.map((k, i) => [k, i]));
  const stations = raw.stations.map((r) => ({
    id: r[idx.id], ja: r[idx.ja], en: r[idx.en], lat: r[idx.lat], lon: r[idx.lon], pref: r[idx.pref], muni: r[idx.muni],
    lines: r[idx.lines], modes: r[idx.modes], jr: r[idx.jr] === 1, pax: r[idx.pax], elev: r[idx.elev], coast: r[idx.coast],
    air: r[idx.air], airKm: r[idx.airKm], city: r[idx.city], cap: r[idx.cap], capKm: r[idx.capKm], shin: r[idx.shin], shinKm: r[idx.shinKm],
  }));
  const byId = new Map(stations.map((s) => [s.id, s]));
  const modeBit = Object.fromEntries(raw.modes.map((m, i) => [m, 1 << i]));
  return { ...raw, stations, byId, modeBit };
}

export function km(a, b) {
  const R = 6371; const toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR; const dLon = (b.lon - a.lon) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export const fmtKm = (e) => (e < 1 ? `${Math.round(e * 1000)} m` : e < 10 ? `${e.toFixed(1)} km` : `${Math.round(e).toLocaleString('en')} km`);
export const fmtDur = (m) => { m = Math.round(m); const h = Math.floor(m / 60); return h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m % 60} min`; };
export const fmtClock = (m) => { m = Math.max(0, Math.round(m)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const yn = (b) => (b ? 'y' : 'n');
const sayYN = (a) => (a === 'y' ? 'Yes' : 'No');

// ---------- questions (same wording, costs and rules as the main game) ----------
export function buildQuestions(D, here, rideFrom) {
  const q = []; const pref = (s) => D.prefs[s.pref]; const region = (s) => pref(s)?.region ?? -1;
  for (const r of RADAR_KM) q.push({ key: `radar:${r}`, cat: 'radar', group: `${r} km`, ask: `Are you within ${r} km of ${here.en}?`, cost: r <= 10 ? 15 : 20, answer: (s) => yn(km(s, here) <= r), say: (a) => (a === 'y' ? `Yes, inside ${r} km` : `No, farther than ${r} km`) });
  if (rideFrom && rideFrom.id !== here.id && km(rideFrom, here) >= 3) {
    q.push({ key: `thermo:${rideFrom.id}:${here.id}`, cat: 'thermo', group: `${rideFrom.en} → ${here.en}`, ask: `I rode from ${rideFrom.en} to ${here.en} (${fmtKm(km(rideFrom, here))} as the crow flies). Warmer or colder?`, cost: 15, answer: (s) => yn(km(s, here) < km(s, rideFrom)), say: (a) => (a === 'y' ? `Warmer: closer to ${here.en}` : `Colder: closer to ${rideFrom.en}`) });
  }
  const M = (k, group, ask, fn, cost = 20) => q.push({ key: `match:${k}`, cat: 'matching', group, ask, cost, answer: (s) => yn(fn(s)), say: sayYN });
  M('region', 'Region', `Are you in the same region as me (${D.regions[region(here)]})?`, (s) => region(s) === region(here));
  M('pref', 'Prefecture', `Are you in the same prefecture as me (${pref(here).en})?`, (s) => s.pref === here.pref);
  M('muni', 'Municipality', `Are you in the same municipality as me (${D.munis[here.muni][1]})?`, (s) => s.muni === here.muni);
  M('air', 'Nearest major airport', `Is your nearest major airport the same as mine (${D.airports[here.air]})?`, (s) => s.air === here.air);
  M('city', 'Nearest big city', `Is your nearest big city the same as mine (${D.cities[here.city]})?`, (s) => s.city === here.city);
  M('cap', 'Nearest prefectural capital', `Is your nearest prefectural capital the same as mine (${D.capitals[here.cap]})?`, (s) => s.cap === here.cap);
  M('shin', 'Nearest Shinkansen stop', `Is your nearest Shinkansen station the same as mine (${D.shinNames[here.shin]})?`, (s) => s.shin === here.shin);
  for (const l of here.lines) { const L = D.lines[l]; if (L) q.push({ key: `line:${l}`, cat: 'matching', group: `Line: ${L[1]}`, ask: `Does the ${L[1]} (${L[2]}) stop at your station?`, cost: 15, answer: (s) => yn(s.lines.includes(l)), say: sayYN }); }
  const Ms = (k, group, ask, val, higher, yes, no) => { const mine = val(here); q.push({ key: `meas:${k}`, cat: 'measuring', group, ask, cost: 20, answer: (s) => yn(higher ? val(s) > mine : val(s) < mine), say: (a) => (a === 'y' ? yes : no) }); };
  Ms('coast', 'Closer to the sea', `Are you closer to the sea than me (${fmtKm(here.coast)})?`, (s) => s.coast, false, 'Closer to the sea', 'Farther from the sea (or equal)');
  Ms('air', 'Closer to a major airport', `Are you closer to a major airport than me (${fmtKm(here.airKm)})?`, (s) => s.airKm, false, 'Closer to a major airport', 'Farther (or equal)');
  Ms('shin', 'Closer to the Shinkansen', `Are you closer to a Shinkansen station than me (${fmtKm(here.shinKm)})?`, (s) => s.shinKm, false, 'Closer to the Shinkansen', 'Farther (or equal)');
  Ms('cap', 'Closer to a capital', `Are you closer to a prefectural capital than me (${fmtKm(here.capKm)})?`, (s) => s.capKm, false, 'Closer to a capital', 'Farther (or equal)');
  Ms('elev', 'Higher up', `Is your station higher up than mine (${here.elev} m)?`, (s) => s.elev, true, 'Higher up', 'Lower (or equal)');
  Ms('pax', 'Busier', `Does your station see more passengers per day than mine (${here.pax.toLocaleString('en')})?`, (s) => s.pax, true, 'Busier', 'Quieter (or equal)');
  const T = (k, group, ask, fn) => q.push({ key: `mode:${k}`, cat: 'transit', group, ask, cost: 15, answer: (s) => yn(fn(s)), say: sayYN });
  const has = (s, m) => (s.modes & D.modeBit[m]) !== 0;
  T('shin', 'Shinkansen', 'Does a Shinkansen stop at your station?', (s) => has(s, 'shinkansen'));
  T('jr', 'JR', 'Is your station served by a JR company?', (s) => s.jr);
  T('private', 'Private railway', 'Is your station served by a private (non-JR) railway?', (s) => has(s, 'rail'));
  T('subway', 'Subway', 'Does a subway line stop at your station?', (s) => has(s, 'subway'));
  T('tram', 'Tram / monorail', 'Is your station on a tram, monorail or people-mover?', (s) => has(s, 'tram') || has(s, 'monorail'));
  T('multi', 'Several lines', 'Do two or more lines stop at your station?', (s) => s.lines.length >= 2);
  for (const [k, gloss] of KANJI) q.push({ key: `kanji:${k}`, cat: 'name', group: `${k} · ${gloss}`, ask: `Does your station's Japanese name contain ${k} (“${gloss}”)?`, cost: 20, answer: (s) => yn(s.ja.includes(k)), say: sayYN });
  q.push({ key: `namelen:${here.id}`, cat: 'name', group: 'Longer name', ask: `Is your station's Japanese name longer than mine (${here.ja}, ${[...here.ja].length} characters)?`, cost: 20, answer: (s) => yn([...s.ja].length > [...here.ja].length), say: sayYN });
  return q;
}

export function lockReason(cat, G) {
  if (cat === 'name' && G.alive.size > NAME_UNLOCK) return `Unlocks at ${NAME_UNLOCK} stations left`;
  if (cat === 'thermo' && !G.rideFrom) return 'Ride somewhere first';
  if (cat === 'thermo' && G.thermoUsed >= THERMO_USES) return 'All 3 used';
  return null;
}

// ---------- game state ----------
export function newGame(D, seed, startId) {
  const rng = new RNG(`${seed}:hider`);
  const start = D.byId.get(startId);
  let hider; do { hider = rng.pick(D.stations); } while (km(hider, start) < 40);
  return {
    seed, hider, here: start, rideFrom: null, time: 0, alive: new Set(D.stations.map((s) => s.id)),
    asked: new Set(), log: [], hand: [], found: new Set(), thermoUsed: 0,
    effects: { express: false, freeAsk: false, bullet: false },
  };
}

export function ask(D, G, q) {
  const cost = G.effects.freeAsk ? 0 : q.cost; G.effects.freeAsk = false;
  const a = q.answer(G.hider); const before = G.alive.size;
  for (const id of [...G.alive]) if (q.answer(D.byId.get(id)) !== a) G.alive.delete(id);
  G.asked.add(q.key); if (q.cat === 'thermo') G.thermoUsed++;
  G.time += cost;
  const entry = { ask: q.ask, say: q.say(a), answer: a, cost, ruledOut: before - G.alive.size, left: G.alive.size, at: G.here.ja, cat: q.cat };
  G.log.push(entry); return entry;
}

// The power card hidden at a given spot (deterministic per seed, station and spot).
export function powerAt(G, stationId, k) { return new RNG(`${G.seed}:power:${stationId}:${k}`).pick(DECK); }

export function playPower(D, G, id) {
  const here = G.here; const h = G.hider; const before = G.alive.size;
  const keep = (fn) => { for (const sid of [...G.alive]) if (!fn(D.byId.get(sid))) G.alive.delete(sid); };
  let text = '';
  switch (id) {
    case 'express': G.effects.express = true; text = 'Your next train will be waiting on the platform.'; break;
    case 'freeAsk': G.effects.freeAsk = true; text = 'Your next question is free.'; break;
    case 'bullet': G.effects.bullet = true; text = 'Your next ride takes half the time on board.'; break;
    case 'refund': G.time = Math.max(0, G.time - 15); text = '15 minutes taken off your game time.'; break;
    case 'golden': G.time = Math.max(0, G.time - 45); text = '45 minutes taken off your game time.'; break;
    case 'scout': {
      const rng = new RNG(`${G.seed}:scout:${G.time}:${G.alive.size}`);
      const pool = [...G.alive].filter((sid) => sid !== h.id); const n = Math.floor(G.alive.size / 5);
      for (const sid of rng.shuffle(pool).slice(0, n)) G.alive.delete(sid);
      text = 'A local tip rules out a fifth of the stations.'; break;
    }
    case 'lookout': { const inside = km(h, here) <= 25; keep((s) => (km(s, here) <= 25) === inside); text = inside ? 'From the lookout: the hider is within 25 km.' : 'From the lookout: the hider is more than 25 km away.'; break; }
    case 'announce': { const busy = h.pax > 10000; keep((s) => (s.pax > 10000) === busy); text = busy ? 'Their station sees more than 10,000 passengers a day.' : 'Their station sees 10,000 passengers a day or fewer.'; break; }
    case 'insider': { const r = D.prefs[h.pref].region; keep((s) => D.prefs[s.pref].region === r); text = `The hider is in ${D.regions[r]}.`; break; }
    case 'compass': {
      const dir = (s) => { const dy = s.lat - here.lat; const dx = (s.lon - here.lon) * Math.cos(here.lat * Math.PI / 180); return Math.abs(dy) >= Math.abs(dx) ? (dy >= 0 ? 'north' : 'south') : (dx >= 0 ? 'east' : 'west'); };
      const d = dir(h); keep((s) => dir(s) === d); text = `The needle points ${d}.`; break;
    }
  }
  G.log.push({ ask: POWERS[id].name, say: text, power: true, ruledOut: before - G.alive.size, left: G.alive.size, at: here.ja, cost: 0 });
  return { text, ruledOut: before - G.alive.size };
}
