// "Take a picture" questions. Photos come from Wikimedia Commons (geotagged photos) and Wikidata
// (statues and monuments with a picture). Both are free, need no key and allow browser requests.
// Only the image, its author and licence are shown: file names and captions would name the place.
import { havKm, type Station } from './data';
import type { Photo, PhotoKind } from './game';
import { Rng, hashSeed } from './rng';

const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const WIKIDATA = 'https://query.wikidata.org/sparql';

/** never leave the player waiting on a slow lookup */
function get(url: string, init: RequestInit = {}, ms = 12000): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  return fetch(url, { ...init, signal: ctl.signal }).finally(() => clearTimeout(t));
}

/** file names that suggest a map, a logo or a station name board */
const SKIP = /(map|logo|plan|diagram|sign|board|駅名標|ekimeihyo|eki-?mei|name ?plate|nameboard|station ?name|timetable|route|路線図|看板|\.svg|\.png|\.gif|\.tif)/i;

interface CommonsPage {
  title: string;
  coordinates?: { lat: number; lon: number }[];
  imageinfo?: { thumburl?: string; url: string; descriptionurl: string; mime: string; thumbwidth?: number; width: number; height: number; extmetadata?: Record<string, { value: string }> }[];
}

function strip(html: string): string {
  const d = new DOMParser().parseFromString(html, 'text/html');
  return (d.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function toPhoto(p: CommonsPage): Photo | null {
  const ii = p.imageinfo?.[0];
  if (!ii || ii.mime !== 'image/jpeg') return null;
  const md = ii.extmetadata ?? {};
  const artist = md.Artist ? strip(md.Artist.value).slice(0, 60) : 'Unknown author';
  const lic = md.LicenseShortName ? strip(md.LicenseShortName.value) : 'see Commons';
  return { url: ii.thumburl ?? ii.url, credit: `${artist} · ${lic} · Wikimedia Commons`, page: ii.descriptionurl };
}

async function commonsNear(lat: number, lon: number, radiusM: number): Promise<CommonsPage[]> {
  const q = new URLSearchParams({
    action: 'query', format: 'json', origin: '*',
    generator: 'geosearch', ggscoord: `${lat}|${lon}`, ggsradius: String(Math.min(10000, Math.round(radiusM))), ggslimit: '30', ggsnamespace: '6',
    prop: 'imageinfo|coordinates', iiprop: 'url|mime|size|extmetadata', iiurlwidth: '960', iiextmetadatafilter: 'Artist|LicenseShortName',
  });
  const r = await get(`${COMMONS}?${q}`);
  if (!r.ok) throw new Error('Commons ' + r.status);
  const j = await r.json();
  return Object.values((j.query?.pages ?? {}) as Record<string, CommonsPage>);
}

function usable(p: CommonsPage, s: Station): boolean {
  const t = p.title.replace(/^File:/, '');
  if (SKIP.test(t)) return false;
  // a file named after the station very likely shows its name board
  if (t.includes(s.ja) || (s.en.length > 3 && t.toLowerCase().includes(s.en.toLowerCase()))) return false;
  const ii = p.imageinfo?.[0];
  return !!ii && ii.mime === 'image/jpeg' && ii.width >= 500 && ii.height >= 350;
}

async function areaPhoto(s: Station, rng: Rng): Promise<Photo | null> {
  // a few random spots within 20 km; the first one with usable photos wins
  for (let tries = 0; tries < 4; tries++) {
    const ang = rng.float() * 2 * Math.PI;
    const km = 3 + Math.sqrt(rng.float()) * 13;
    const lat = s.lat + (km / 111.32) * Math.sin(ang);
    const lon = s.lon + (km / (111.32 * Math.cos((s.lat * Math.PI) / 180))) * Math.cos(ang);
    const pages = (await commonsNear(lat, lon, 4000)).filter((p) => usable(p, s)).filter((p) => {
      const c = p.coordinates?.[0];
      return !c || havKm(s.lat, s.lon, c.lat, c.lon) <= 20;
    });
    if (pages.length) {
      pages.sort((a, b) => a.title.localeCompare(b.title));
      const ph = toPhoto(rng.pick(pages));
      if (ph) return ph;
    }
  }
  return null;
}

/** the view from the station: a photo taken close by, but not of the station building or its signs */
async function viewPhoto(s: Station, rng: Rng): Promise<Photo | null> {
  for (const radius of [400, 900]) {
    const pages = (await commonsNear(s.lat, s.lon, radius)).filter((p) => usable(p, s)).filter((p) => {
      if (/station|駅|platform|ホーム|eki|train|series|系|exit|改札|gate/i.test(p.title)) return false;
      const c = p.coordinates?.[0];
      return !c || havKm(s.lat, s.lon, c.lat, c.lon) <= radius / 1000 + 0.1;
    });
    if (!pages.length) continue;
    pages.sort((a, b) => a.title.localeCompare(b.title));
    const ph = toPhoto(rng.pick(pages));
    if (ph) return ph;
  }
  return null;
}

/** Wikidata types for each "closest …" photo, and how far to look (km) */
export const NEAREST: Record<Exclude<PhotoKind, 'area' | 'station' | 'water' | 'food'>, { types: string[]; km: number }> = {
  // statue, bust, sculpture, bronze sculpture, monument, memorial, war memorial
  statue: { types: ['Q179700', 'Q241045', 'Q860861', 'Q928357', 'Q4989906', 'Q5003624', 'Q575759'], km: 15 },
  // mountain, volcano, stratovolcano, hill, summit
  mountain: { types: ['Q8502', 'Q8072', 'Q169358', 'Q54050', 'Q207326'], km: 40 },
  // Shinto shrine, Buddhist temple, temple
  shrine: { types: ['Q845945', 'Q5393308', 'Q44539'], km: 8 },
  // Japanese castle, castle, castle ruins
  castle: { types: ['Q92026', 'Q23413', 'Q17715832'], km: 80 },
  // bridge, suspension bridge, arch bridge, footbridge
  bridge: { types: ['Q12280', 'Q12570', 'Q158218', 'Q1825472'], km: 12 },
};

async function nearestPhoto(kind: keyof typeof NEAREST, s: Station): Promise<Photo | null> {
  const { types, km } = NEAREST[kind];
  const sparql = `SELECT ?item ?img ?dist WHERE {
    SERVICE wikibase:around { ?item wdt:P625 ?loc . bd:serviceParam wikibase:center "Point(${s.lon} ${s.lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "${km}" . bd:serviceParam wikibase:distance ?dist . }
    ?item wdt:P31 ?t . VALUES ?t { ${types.map((t) => 'wd:' + t).join(' ')} }
    ?item wdt:P18 ?img .
  } ORDER BY ?dist LIMIT 8`;
  const r = await get(`${WIKIDATA}?format=json&query=${encodeURIComponent(sparql)}`, { headers: { Accept: 'application/sparql-results+json' } }, 25000);
  if (!r.ok) throw new Error('Wikidata ' + r.status);
  const j = await r.json();
  const rows = (j.results?.bindings ?? []) as { img: { value: string }; dist: { value: string } }[];
  for (const row of rows) {
    const file = decodeURIComponent(row.img.value.split('/Special:FilePath/')[1] ?? '');
    if (!file || !/\.jpe?g$/i.test(file) || SKIP.test(file)) continue;
    const q = new URLSearchParams({
      action: 'query', format: 'json', origin: '*', titles: 'File:' + file,
      prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: '960', iiextmetadatafilter: 'Artist|LicenseShortName',
    });
    const ir = await get(`${COMMONS}?${q}`);
    if (!ir.ok) continue;
    const ij = await ir.json();
    const page = Object.values((ij.query?.pages ?? {}) as Record<string, CommonsPage>)[0];
    const ph = page && toPhoto(page);
    if (ph) return { ...ph, km: Math.round(Number(row.dist.value) * 10) / 10 };
  }
  return null;
}

/** the largest lake, reservoir, bay or lagoon with a picture within 40 km (by surface area, then distance) */
async function waterPhoto(s: Station): Promise<Photo | null> {
  // lake, reservoir, bay, lagoon, artificial lake, inlet
  const types = ['Q23397', 'Q131681', 'Q39594', 'Q187223', 'Q3215290', 'Q31615'];
  const sparql = `SELECT ?item ?img ?dist ?area WHERE {
    SERVICE wikibase:around { ?item wdt:P625 ?loc . bd:serviceParam wikibase:center "Point(${s.lon} ${s.lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "40" . bd:serviceParam wikibase:distance ?dist . }
    ?item wdt:P31 ?t . VALUES ?t { ${types.map((t) => 'wd:' + t).join(' ')} }
    ?item wdt:P18 ?img .
    OPTIONAL { ?item wdt:P2046 ?area . }
  } ORDER BY DESC(COALESCE(?area, 0)) ?dist LIMIT 8`;
  const r = await get(`${WIKIDATA}?format=json&query=${encodeURIComponent(sparql)}`, { headers: { Accept: 'application/sparql-results+json' } }, 25000);
  if (!r.ok) throw new Error('Wikidata ' + r.status);
  const rows = ((await r.json()).results?.bindings ?? []) as { img: { value: string }; dist: { value: string } }[];
  for (const row of rows) {
    const file = decodeURIComponent(row.img.value.split('/Special:FilePath/')[1] ?? '');
    if (!file || !/\.jpe?g$/i.test(file) || SKIP.test(file)) continue;
    const ph = await commonsFile(file);
    if (ph) return { ...ph, km: Math.round(Number(row.dist.value) * 10) / 10 };
  }
  return null;
}

/** a dish each prefecture is known for, in prefecture order (Hokkaido … Okinawa) */
export const LOCAL_FOOD: string[] = [
  'ジンギスカン', 'せんべい汁', 'わんこそば', '牛タン', 'きりたんぽ', '芋煮', '喜多方ラーメン', '納豆', '宇都宮餃子', '焼きまんじゅう',
  '草加せんべい', 'なめろう', 'もんじゃ焼き', 'シウマイ', 'へぎそば', 'ます寿司', '治部煮', 'ソースカツ丼', 'ほうとう', 'おやき',
  '朴葉味噌', '静岡おでん', '味噌カツ', '伊勢うどん', '鮒寿司', '湯豆腐', 'たこ焼き', '明石焼', '柿の葉寿司', '和歌山ラーメン',
  '松葉ガニ', '出雲そば', 'きびだんご', 'お好み焼き', 'ふぐ', '徳島ラーメン', '讃岐うどん', '鯛めし', 'かつおのたたき', '博多ラーメン',
  '呼子イカ', 'ちゃんぽん', '馬刺し', 'とり天', 'チキン南蛮', 'しろくま', 'ゴーヤーチャンプルー',
];

/** a photo of the hider's prefecture's dish, from Commons (no distance: it shows the area) */
async function foodPhoto(s: Station, rng: Rng): Promise<Photo | null> {
  const dish = LOCAL_FOOD[s.pref];
  if (!dish) return null;
  for (const search of [`intitle:"${dish}"`, dish]) {
    const q = new URLSearchParams({
      action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: search, gsrnamespace: '6', gsrlimit: '20',
      prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: '960', iiextmetadatafilter: 'Artist|LicenseShortName',
    });
    const r = await get(`${COMMONS}?${q}`);
    if (!r.ok) continue;
    const pages = Object.values(((await r.json()).query?.pages ?? {}) as Record<string, CommonsPage>).filter((p) => {
      const ii = p.imageinfo?.[0];
      // the shop's sign or a map would name the place
      return ii && ii.mime === 'image/jpeg' && ii.width >= 500 && ii.height >= 350 && !SKIP.test(p.title) && !/店|駅|station|shop|menu|メニュー/i.test(p.title);
    });
    if (!pages.length) continue;
    pages.sort((a, b) => a.title.localeCompare(b.title));
    const ph = toPhoto(rng.pick(pages.slice(0, 8)));
    if (ph) return ph;
  }
  return null;
}

/** Wikidata types of a station: railway station, railway stop, metro station, tram stop, station */
const STATION_TYPES = ['Q55488', 'Q55678', 'Q928830', 'Q2175765', 'Q1793804'];

async function commonsFile(file: string): Promise<Photo | null> {
  const q = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', titles: 'File:' + file,
    prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: '960', iiextmetadatafilter: 'Artist|LicenseShortName',
  });
  const r = await get(`${COMMONS}?${q}`);
  if (!r.ok) return null;
  const page = Object.values(((await r.json()).query?.pages ?? {}) as Record<string, CommonsPage>)[0];
  return page ? toPhoto(page) : null;
}

/** the station's own picture on Wikidata (the item within 400 m, named like the station if there are several) */
async function wikidataStation(s: Station): Promise<Photo | null> {
  const sparql = `SELECT ?item ?label ?img ?dist WHERE {
    SERVICE wikibase:around { ?item wdt:P625 ?loc . bd:serviceParam wikibase:center "Point(${s.lon} ${s.lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "0.4" . bd:serviceParam wikibase:distance ?dist . }
    ?item wdt:P31 ?t . VALUES ?t { ${STATION_TYPES.map((t) => 'wd:' + t).join(' ')} }
    ?item wdt:P18 ?img .
    OPTIONAL { ?item rdfs:label ?label . FILTER(LANG(?label) = "ja") }
  } ORDER BY ?dist LIMIT 6`;
  const r = await get(`${WIKIDATA}?format=json&query=${encodeURIComponent(sparql)}`, { headers: { Accept: 'application/sparql-results+json' } }, 15000);
  if (!r.ok) return null;
  const rows = ((await r.json()).results?.bindings ?? []) as { img: { value: string }; label?: { value: string } }[];
  rows.sort((a, b) => Number(!(a.label?.value ?? '').includes(s.ja)) - Number(!(b.label?.value ?? '').includes(s.ja)));
  for (const row of rows) {
    const file = decodeURIComponent(row.img.value.split('/Special:FilePath/')[1] ?? '');
    if (!file || !/\.jpe?g$/i.test(file)) continue;
    const ph = await commonsFile(file);
    if (ph) return ph;
  }
  return null;
}

/** Commons files titled with the station's name: photos of the building and platforms first, name boards and ticket machines last */
async function commonsStation(s: Station): Promise<Photo | null> {
  const q = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: `intitle:"${s.ja}駅"`, gsrnamespace: '6', gsrlimit: '20',
    prop: 'imageinfo|coordinates', iiprop: 'url|mime|size|extmetadata', iiurlwidth: '960', iiextmetadatafilter: 'Artist|LicenseShortName',
  });
  const r = await get(`${COMMONS}?${q}`);
  if (!r.ok) return null;
  const pages = Object.values(((await r.json()).query?.pages ?? {}) as Record<string, CommonsPage>);
  const score = (p: CommonsPage): number => {
    const ii = p.imageinfo?.[0];
    if (!ii || ii.mime !== 'image/jpeg' || ii.width < 500 || ii.height < 350) return -99;
    const c = p.coordinates?.[0];
    // a station of the same name elsewhere
    if (c && havKm(s.lat, s.lon, c.lat, c.lon) > 2) return -99;
    let n = c ? 2 : 0;
    if (/駅舎|外観|駅前|入口|出入口|building|entrance/i.test(p.title)) n += 2;
    if (/駅名標|名標|券売機|案内|時刻|路線|運賃|map|logo|sign/i.test(p.title)) n -= 3;
    return n;
  };
  const best = pages.map((p) => ({ p, n: score(p) })).filter((x) => x.n > -99).sort((a, b) => b.n - a.n || a.p.title.localeCompare(b.p.title))[0];
  return best ? toPhoto(best.p) : null;
}

const stationPhotos = new Map<number, Promise<Photo | null>>();
/** a picture of the station itself, for the end of a hunt (the station is no secret by then). null if none is found. */
export function stationPhoto(s: Station): Promise<Photo | null> {
  let p = stationPhotos.get(s.id);
  if (!p) {
    p = (async () => {
      try { return (await wikidataStation(s)) ?? (await commonsStation(s)); } catch { return null; }
    })();
    stationPhotos.set(s.id, p);
  }
  return p;
}

/** look up the photo the hider sends. The same game, kind and station always give the same photo. */
export async function fetchPhoto(kind: PhotoKind, s: Station, seedKey: string): Promise<Photo | null> {
  const rng = new Rng(hashSeed(`${seedKey}:photo:${kind}:${s.id}`));
  try {
    if (kind === 'area') return await areaPhoto(s, rng);
    if (kind === 'station') return await viewPhoto(s, rng);
    if (kind === 'water') return await waterPhoto(s);
    if (kind === 'food') return await foodPhoto(s, rng);
    return await nearestPhoto(kind, s);
  } catch {
    return null;
  }
}
