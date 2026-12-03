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
export const NEAREST: Record<Exclude<PhotoKind, 'area' | 'station'>, { types: string[]; km: number }> = {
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

/** look up the photo the hider sends. The same game, kind and station always give the same photo. */
export async function fetchPhoto(kind: PhotoKind, s: Station, seedKey: string): Promise<Photo | null> {
  const rng = new Rng(hashSeed(`${seedKey}:photo:${kind}:${s.id}`));
  try {
    if (kind === 'area') return await areaPhoto(s, rng);
    if (kind === 'station') return await viewPhoto(s, rng);
    return await nearestPhoto(kind, s);
  } catch {
    return null;
  }
}
