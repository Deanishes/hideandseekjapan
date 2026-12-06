// Themes and line generation. A theme is a "skin + naming rules"; the station rules are shared.
// Swapping theme keeps the game logic identical — that's the whole point of the prototype.
import { RNG } from './rng.js';

// ---------- Japan naming ----------
// [kanji, kana, romaji, rendaku kana, rendaku romaji]
const JP_PARTS = [
  ['山', 'やま', 'yama'], ['川', 'かわ', 'kawa', 'がわ', 'gawa'], ['田', 'た', 'ta', 'だ', 'da'],
  ['野', 'の', 'no'], ['沢', 'さわ', 'sawa', 'ざわ', 'zawa'], ['原', 'はら', 'hara', 'ばら', 'bara'],
  ['森', 'もり', 'mori'], ['谷', 'たに', 'tani', 'だに', 'dani'], ['浜', 'はま', 'hama'],
  ['松', 'まつ', 'matsu'], ['杉', 'すぎ', 'sugi'], ['竹', 'たけ', 'take', 'だけ', 'dake'],
  ['石', 'いし', 'ishi'], ['岩', 'いわ', 'iwa'], ['宮', 'みや', 'miya'], ['橋', 'はし', 'hashi', 'ばし', 'bashi'],
  ['坂', 'さか', 'saka', 'ざか', 'zaka'], ['崎', 'さき', 'saki', 'ざき', 'zaki'], ['島', 'しま', 'shima', 'じま', 'jima'],
  ['木', 'き', 'ki', 'ぎ', 'gi'], ['本', 'もと', 'moto'], ['尾', 'お', 'o'], ['根', 'ね', 'ne'],
  ['柳', 'やなぎ', 'yanagi'], ['桜', 'さくら', 'sakura', 'ざくら', 'zakura'], ['梅', 'うめ', 'ume'],
  ['赤', 'あか', 'aka'], ['白', 'しら', 'shira'], ['黒', 'くろ', 'kuro'], ['青', 'あお', 'ao'],
  ['戸', 'と', 'to', 'ど', 'do'], ['井', 'い', 'i'], ['鹿', 'しか', 'shika'], ['滝', 'たき', 'taki', 'だき', 'daki'],
];
const JP_PREFIX = [
  ['上', 'かみ', 'kami'], ['下', 'しも', 'shimo'], ['東', 'ひがし', 'higashi'], ['西', 'にし', 'nishi'],
  ['北', 'きた', 'kita'], ['南', 'みなみ', 'minami'], ['新', 'しん', 'shin'], ['中', 'なか', 'naka'], ['奥', 'おく', 'oku'],
];

function jpName(rng) {
  const shape = rng.weighted([['AB', 6], ['PA', 2], ['PAB', 1.5]]);
  const pieces = [];
  if (shape.startsWith('P')) pieces.push({ k: rng.pick(JP_PREFIX), prefix: true });
  const a = rng.pick(JP_PARTS); pieces.push({ k: a });
  if (shape.endsWith('B')) { let b = rng.pick(JP_PARTS); while (b === a) b = rng.pick(JP_PARTS); pieces.push({ k: b }); }
  let main = '', kana = '', roman = '';
  pieces.forEach((p, i) => {
    const r = p.k; const voiced = i > 0 && !p.prefix && r[3] && rng.chance(0.5);
    main += r[0]; kana += voiced ? r[3] : r[1]; roman += voiced ? r[4] : r[2];
  });
  roman = roman.replace('nn', "n'n").replace(/^./, (c) => c.toUpperCase());
  return { main, kana, roman, parts: pieces.filter((p) => !p.prefix).map((p) => p.k[0]), partRoman: Object.fromEntries(pieces.map((p) => [p.k[0], p.k[2]])) };
}

// ---------- Fantasy naming ----------
const FX_A = ['Moss', 'Fern', 'Thorn', 'Elder', 'Bramble', 'Willow', 'Ash', 'Glimmer', 'Owl', 'Hazel', 'Rook', 'Amber', 'Briar', 'Frost', 'Toad', 'Wren', 'Candle', 'Hollow'];
const FX_B = ['brook', 'mere', 'wick', 'dell', 'ford', 'glen', 'stead', 'combe', 'wood', 'gate', 'fall', 'holt', 'lea', 'moor', 'hythe'];
const FX_P = ['Upper', 'Lower', 'Old', 'Little', 'Far'];
function fxName(rng) {
  const a = rng.pick(FX_A); const b = rng.pick(FX_B);
  const pre = rng.chance(0.28) ? rng.pick(FX_P) + ' ' : '';
  const main = pre + a + b;
  return { main, kana: 'halt', roman: main, parts: [a, b[0].toUpperCase() + b.slice(1)], partRoman: {} };
}

export const THEMES = {
  japan: {
    id: 'japan', label: 'Rural Japan', blurb: 'Unstaffed halts, rice paddies, hourly diesels.',
    operators: [
      { name: '山並線', en: 'Yamanami Line', code: 'YN', color: '#2e9e4f' },
      { name: '川蝉線', en: 'Kawasemi Line', code: 'KW', color: '#1f7fd1' },
      { name: '茜線', en: 'Akane Line', code: 'AK', color: '#e0561b' },
      { name: '峠線', en: 'Tōge Line', code: 'TG', color: '#8a4fbf' },
    ],
    regions: ['長野県', '岩手県', '秋田県', '島根県', '高知県', '新潟県', '山形県', '徳島県'],
    townSuffix: ['町', '村'],
    makeName: jpName,
    vendingColors: [['red', '#c8282a'], ['blue', '#1f5fb8'], ['white', '#e9e9e4'], ['green', '#2f8a4a']],
    vendingLabel: 'vending machine',
    sky: { noonTop: 0x4f8fd8, noonHorizon: 0xcfe3ee, duskTop: 0x2b3a6b, duskHorizon: 0xf2a65a },
    grass: '#6f9a47', grassDark: '#4f7a33', fog: 0xc9dbe0,
    platform: '#b9b6ae', wood: '#7a5536', roof: '#55687a', wall: '#e8e1d2', trim: '#4a3526',
    lampColor: 0xf4fbff, trainBody: '#e9ece8', fireflies: false,
    trackLabel: 'Track', stationWord: '駅', hiderWord: 'Hider',
  },
  fantasy: {
    id: 'fantasy', label: 'Fantasy Forest', blurb: 'Same rules, new skin: lantern halts on an old woodland railway.',
    operators: [
      { name: 'Old Root Line', en: 'Old Root Line', code: 'OR', color: '#d1a42a' },
      { name: 'Lantern Way', en: 'Lantern Way', code: 'LW', color: '#e07b39' },
      { name: 'Mistwood Railway', en: 'Mistwood Railway', code: 'MW', color: '#4fb3a6' },
      { name: 'Bramble Branch', en: 'Bramble Branch', code: 'BB', color: '#b0507a' },
    ],
    regions: ['Fernwold Vale', 'The Gloaming Reach', 'Thistledown Shire', 'Hollowmere Wilds'],
    townSuffix: [''],
    makeName: fxName,
    vendingColors: [['violet', '#7b4fd1'], ['teal', '#2aa198'], ['amber', '#d9922b'], ['rose', '#c9457a']],
    vendingLabel: 'potion cabinet',
    sky: { noonTop: 0x3f5f8f, noonHorizon: 0xb7c9b0, duskTop: 0x221a45, duskHorizon: 0xe0866a },
    grass: '#3f6b3c', grassDark: '#2a4a2c', fog: 0x8fa69a,
    platform: '#8d9184', wood: '#5e3d27', roof: '#2f4a33', wall: '#cdbb98', trim: '#3a2618',
    lampColor: 0xffb45e, trainBody: '#2f3b36', fireflies: true,
    trackLabel: 'Track', stationWord: ' Halt', hiderWord: 'Hider',
  },
};

// ---------- Line generation ----------
export const MIN_PER_STOP = 4;

export function generateLine(seed, themeId) {
  const theme = THEMES[themeId];
  const rng = new RNG(seed + ':line:' + themeId);
  const operator = rng.pick(theme.operators);
  const region = rng.pick(theme.regions);
  const count = 12;
  const used = new Set();
  const stations = [];
  for (let i = 0; i < count; i++) {
    const srng = new RNG(`${seed}:${themeId}:st${i}`);
    let name; let guard = 0;
    do { name = theme.makeName(srng); } while (used.has(name.main) && guard++ < 20);
    used.add(name.main);
    const town = themeId === 'japan' ? theme.makeName(srng).main + srng.pick(theme.townSuffix) : '';
    const vend = srng.pick(theme.vendingColors);
    stations.push({
      index: i,
      code: `${operator.code} ${String(i + 1).padStart(2, '0')}`,
      name, town,
      seed: `${seed}:${themeId}:st${i}:layout`,
      type: 'rural',
      hasBuilding: srng.chance(0.55),
      hasCrossing: srng.chance(0.5),
      surroundings: srng.weighted([['paddy', 5], ['forest', 3], ['village', 2]]),
      vending: { id: vend[0], color: vend[1] },
      platformLength: Math.round(srng.range(38, 60)),
      side: srng.chance(0.5) ? 1 : -1,
    });
  }
  // Line-level timetable: departures from each terminal; each station's time is offset by its distance.
  const east = []; const west = [];
  for (const list of [east, west]) {
    let t = 5 * 60 + rng.int(20, 50);
    while (t < 23 * 60) { list.push(t); t += rng.pick([35, 45, 50, 60, 60, 75, 90]); }
  }
  return { seed, theme, operator, region, stations, east, west };
}

// Departures at station i toward a direction (+1 = toward higher index).
export function departuresAt(line, i, dir) {
  const n = line.stations.length;
  if ((dir > 0 && i === n - 1) || (dir < 0 && i === 0)) return [];
  const base = dir > 0 ? line.east : line.west;
  const off = (dir > 0 ? i : n - 1 - i) * MIN_PER_STOP;
  return base.map((t) => t + off);
}

export function nextDeparture(line, i, dir, now) {
  return departuresAt(line, i, dir).find((t) => t >= now + 1);
}

export function fmtTime(m) {
  m = Math.round(m);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// ---------- Clues ----------
// Each clue is generated from a station seed and is always TRUE about the hider's station.
// test(station) returns whether a candidate station is still consistent with the clue.
export function makeClue(line, rng, hereIdx, hiderIdx, forcedKind) {
  const st = line.stations; const hider = st[hiderIdx]; const jp = line.theme.id === 'japan';
  const kind = forcedKind || rng.pick(['dir', 'within', 'part', 'part', 'building', 'crossing', 'vending']);
  const termA = st[0].name.main; const termB = st[st.length - 1].name.main;
  if (hereIdx === hiderIdx && (kind === 'dir' || kind === 'within')) {
    return { text: 'Fresh footprints, still warm. The hider is at THIS station.', test: (s) => s.index === hereIdx };
  }
  switch (kind) {
    case 'dir': {
      const toward = hiderIdx > hereIdx ? termB : termA;
      return { text: `A torn ticket stub: the hider rode on toward ${toward} from ${st[hereIdx].name.main}.`,
        test: (s) => (hiderIdx > hereIdx ? s.index > hereIdx : s.index < hereIdx) };
    }
    case 'within': {
      const n = rng.int(2, 4); const d = Math.abs(hiderIdx - hereIdx); const yes = d <= n;
      return { text: yes ? `A station attendant's note: the hider is within ${n} stops of ${st[hereIdx].name.main}.`
        : `A station attendant's note: the hider is MORE than ${n} stops from ${st[hereIdx].name.main}.`,
        test: (s) => (Math.abs(s.index - hereIdx) <= n) === yes };
    }
    case 'part': {
      const pool = st.flatMap((s) => s.name.parts);
      const part = rng.chance(0.55) ? rng.pick(hider.name.parts) : rng.pick(pool);
      const yes = hider.name.parts.includes(part);
      const r = st.map((s) => s.name.partRoman[part]).find(Boolean);
      const roman = jp && r ? ` (${r})` : '';
      const label = jp ? `「${part}」${roman}` : `“${part}”`;
      return { text: `Scribbled on a timetable: the hider's station name ${yes ? 'contains' : 'does NOT contain'} ${label}.`,
        test: (s) => s.name.parts.includes(part) === yes };
    }
    case 'building': {
      const yes = hider.hasBuilding;
      return { text: yes ? 'A lost umbrella tag: the hider waits somewhere with a proper station building.' : 'A lost umbrella tag: the hider is at a halt with only a shelter, no station building.',
        test: (s) => s.hasBuilding === yes };
    }
    case 'crossing': {
      const yes = hider.hasCrossing;
      return { text: yes ? 'A recording on a phone: level crossing bells near the hider.' : 'A recording on a phone: total silence. No level crossing at the hider\'s station.',
        test: (s) => s.hasCrossing === yes };
    }
    case 'vending':
    default: {
      const col = rng.chance(0.5) ? hider.vending.id : rng.pick(line.theme.vendingColors)[0];
      const yes = hider.vending.id === col;
      return { text: `A receipt: the ${line.theme.vendingLabel} at the hider's station ${yes ? 'IS' : 'is NOT'} ${col}.`,
        test: (s) => (s.vending.id === col) === yes };
    }
  }
}
