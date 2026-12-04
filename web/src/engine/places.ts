// Fixed places for two questions: the nearest major tourist attraction (matching) and the
// distance to a large lake (measuring). Coordinates are approximate centres.
import type { Station } from './data';

export interface Attraction { en: string; lat: number; lon: number }

export const ATTRACTIONS: Attraction[] = [
  // Hokkaido
  { en: 'Odori Park, Sapporo', lat: 43.0597, lon: 141.3466 }, { en: 'Otaru Canal', lat: 43.199, lon: 140.994 },
  { en: 'Mount Hakodate', lat: 41.759, lon: 140.704 }, { en: 'Furano flower fields', lat: 43.342, lon: 142.383 },
  { en: 'Shiretoko', lat: 44.07, lon: 145.12 }, { en: 'Lake Toya', lat: 42.6, lon: 140.85 },
  { en: 'Asahiyama Zoo', lat: 43.768, lon: 142.48 }, { en: 'Lake Mashu', lat: 43.57, lon: 144.53 },
  // Tohoku
  { en: 'Hirosaki Castle', lat: 40.608, lon: 140.464 }, { en: 'Lake Towada', lat: 40.47, lon: 140.88 },
  { en: 'Chuson-ji, Hiraizumi', lat: 38.999, lon: 141.1 }, { en: 'Kakunodate samurai district', lat: 39.596, lon: 140.562 },
  { en: 'Matsushima Bay', lat: 38.37, lon: 141.06 }, { en: 'Yamadera', lat: 38.3125, lon: 140.4375 },
  { en: 'Zao Onsen', lat: 38.166, lon: 140.396 }, { en: 'Tsuruga Castle, Aizu', lat: 37.4877, lon: 139.9298 },
  { en: 'Ginzan Onsen', lat: 38.57, lon: 140.53 },
  // Kanto
  { en: 'Nikko Toshogu', lat: 36.7581, lon: 139.5986 }, { en: 'Kusatsu Onsen', lat: 36.6206, lon: 138.5961 },
  { en: 'Ashikaga Flower Park', lat: 36.315, lon: 139.52 }, { en: 'Kawagoe old town', lat: 35.925, lon: 139.485 },
  { en: 'Senso-ji', lat: 35.7148, lon: 139.7967 }, { en: 'Tokyo Skytree', lat: 35.7101, lon: 139.8107 },
  { en: 'Meiji Jingu', lat: 35.6764, lon: 139.6993 }, { en: 'Tokyo Tower', lat: 35.6586, lon: 139.7454 },
  { en: 'Tokyo Disney Resort', lat: 35.6329, lon: 139.8804 }, { en: 'Narita-san', lat: 35.786, lon: 140.318 },
  { en: 'Yokohama Chinatown', lat: 35.4424, lon: 139.646 }, { en: 'Great Buddha of Kamakura', lat: 35.3167, lon: 139.5358 },
  { en: 'Enoshima', lat: 35.299, lon: 139.48 }, { en: 'Hitachi Seaside Park', lat: 36.404, lon: 140.594 },
  // Chubu
  { en: 'Hakone and Lake Ashi', lat: 35.2048, lon: 139.025 }, { en: 'Mount Fuji, Kawaguchiko', lat: 35.5167, lon: 138.75 },
  { en: 'Atami', lat: 35.096, lon: 139.072 }, { en: 'Matsumoto Castle', lat: 36.238, lon: 137.969 },
  { en: 'Jigokudani Monkey Park', lat: 36.7327, lon: 138.4626 }, { en: 'Zenko-ji', lat: 36.6617, lon: 138.1878 },
  { en: 'Tateyama Kurobe', lat: 36.576, lon: 137.619 }, { en: 'Shirakawa-go', lat: 36.2578, lon: 136.9061 },
  { en: 'Takayama old town', lat: 36.1408, lon: 137.2595 }, { en: 'Kenroku-en', lat: 36.5621, lon: 136.6623 },
  { en: 'Eihei-ji', lat: 36.055, lon: 136.355 }, { en: 'Sado Island', lat: 38.018, lon: 138.368 },
  { en: 'Nagoya Castle', lat: 35.1856, lon: 136.8996 }, { en: 'Inuyama Castle', lat: 35.388, lon: 136.939 },
  // Kansai
  { en: 'Ise Grand Shrine', lat: 34.4551, lon: 136.7256 }, { en: 'Fushimi Inari', lat: 34.9671, lon: 135.7727 },
  { en: 'Kinkaku-ji', lat: 35.0394, lon: 135.7292 }, { en: 'Arashiyama', lat: 35.0094, lon: 135.6668 },
  { en: 'Kiyomizu-dera', lat: 34.9949, lon: 135.785 }, { en: 'Nara Park and Todai-ji', lat: 34.689, lon: 135.8398 },
  { en: 'Osaka Castle', lat: 34.6873, lon: 135.5262 }, { en: 'Dotonbori', lat: 34.6687, lon: 135.5013 },
  { en: 'Universal Studios Japan', lat: 34.6654, lon: 135.4323 }, { en: 'Himeji Castle', lat: 34.8394, lon: 134.6939 },
  { en: 'Kobe Harbour', lat: 34.682, lon: 135.187 }, { en: 'Mount Koya', lat: 34.213, lon: 135.585 },
  { en: 'Kumano Nachi Taisha', lat: 33.6684, lon: 135.89 }, { en: 'Amanohashidate', lat: 35.57, lon: 135.19 },
  { en: 'Hikone Castle', lat: 35.276, lon: 136.252 },
  // Chugoku and Shikoku
  { en: 'Tottori Sand Dunes', lat: 35.5408, lon: 134.2289 }, { en: 'Izumo Taisha', lat: 35.4019, lon: 132.6855 },
  { en: 'Korakuen, Okayama', lat: 34.6675, lon: 133.9353 }, { en: 'Kurashiki Bikan', lat: 34.595, lon: 133.772 },
  { en: 'Hiroshima Peace Memorial', lat: 34.3955, lon: 132.4536 }, { en: 'Itsukushima Shrine, Miyajima', lat: 34.2959, lon: 132.3199 },
  { en: 'Akiyoshidai', lat: 34.233, lon: 131.303 }, { en: 'Kintaikyo Bridge', lat: 34.1675, lon: 132.178 },
  { en: 'Naoshima', lat: 34.46, lon: 133.995 }, { en: 'Kotohira-gu', lat: 34.184, lon: 133.81 },
  { en: 'Naruto whirlpools', lat: 34.238, lon: 134.651 }, { en: 'Iya Valley', lat: 33.877, lon: 133.833 },
  { en: 'Dogo Onsen', lat: 33.852, lon: 132.7865 }, { en: 'Kochi Castle', lat: 33.5607, lon: 133.5315 },
  // Kyushu and Okinawa
  { en: 'Dazaifu Tenmangu', lat: 33.5215, lon: 130.5349 }, { en: 'Huis Ten Bosch', lat: 33.085, lon: 129.788 },
  { en: 'Glover Garden, Nagasaki', lat: 32.734, lon: 129.869 }, { en: 'Kumamoto Castle', lat: 32.8063, lon: 130.7058 },
  { en: 'Mount Aso', lat: 32.884, lon: 131.104 }, { en: 'Beppu hells', lat: 33.3156, lon: 131.4741 },
  { en: 'Yufuin', lat: 33.266, lon: 131.369 }, { en: 'Takachiho Gorge', lat: 32.703, lon: 131.308 },
  { en: 'Sakurajima', lat: 31.585, lon: 130.657 }, { en: 'Yakushima', lat: 30.35, lon: 130.53 },
  { en: 'Shuri Castle', lat: 26.217, lon: 127.7195 }, { en: 'Churaumi Aquarium', lat: 26.6944, lon: 127.8779 },
];

/** large lakes: a centre and a rough radius (km); long lakes have several points */
export const LAKES: { en: string; lat: number; lon: number; r: number }[] = [
  { en: 'Lake Biwa', lat: 35.38, lon: 136.13, r: 10 }, { en: 'Lake Biwa', lat: 35.2, lon: 136.05, r: 8 }, { en: 'Lake Biwa', lat: 35.06, lon: 135.92, r: 3 },
  { en: 'Lake Kasumigaura', lat: 36.05, lon: 140.38, r: 8 }, { en: 'Lake Kitaura', lat: 36.0, lon: 140.55, r: 3 },
  { en: 'Lake Saroma', lat: 44.15, lon: 143.85, r: 8 }, { en: 'Lake Inawashiro', lat: 37.48, lon: 140.1, r: 5 },
  { en: 'Nakaumi', lat: 35.47, lon: 133.2, r: 6 }, { en: 'Lake Shinji', lat: 35.45, lon: 132.95, r: 6 },
  { en: 'Lake Kussharo', lat: 43.62, lon: 144.33, r: 5 }, { en: 'Lake Shikotsu', lat: 42.77, lon: 141.33, r: 5 },
  { en: 'Lake Toya', lat: 42.6, lon: 140.85, r: 4 }, { en: 'Lake Hamana', lat: 34.73, lon: 137.58, r: 4 },
  { en: 'Lake Ogawara', lat: 40.78, lon: 141.33, r: 5 }, { en: 'Lake Towada', lat: 40.47, lon: 140.88, r: 4 },
  { en: 'Lake Abashiri', lat: 43.97, lon: 144.18, r: 3 }, { en: 'Lake Akan', lat: 43.45, lon: 144.1, r: 2 },
  { en: 'Lake Suwa', lat: 36.05, lon: 138.08, r: 2 }, { en: 'Lake Chuzenji', lat: 36.74, lon: 139.47, r: 2 },
  { en: 'Lake Kawaguchi', lat: 35.51, lon: 138.76, r: 2 }, { en: 'Lake Yamanaka', lat: 35.42, lon: 138.87, r: 2 },
  { en: 'Lake Ashi', lat: 35.21, lon: 139.0, r: 2 }, { en: 'Lake Tazawa', lat: 39.72, lon: 140.66, r: 2 },
  { en: 'Hachirogata', lat: 39.95, lon: 140.05, r: 4 }, { en: 'Lake Jusan', lat: 41.03, lon: 140.35, r: 3 },
  { en: 'Lake Ikeda', lat: 31.23, lon: 130.56, r: 2 }, { en: 'Lake Inba', lat: 35.77, lon: 140.2, r: 2 },
];

const R = 6371;
const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180, dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

const attrCache = new Map<number, number>();
/** index into ATTRACTIONS of the station's nearest major tourist attraction */
export function nearestAttraction(s: Station): number {
  let v = attrCache.get(s.id);
  if (v === undefined) {
    v = 0;
    let best = Infinity;
    ATTRACTIONS.forEach((a, i) => { const d = km(s, a); if (d < best) { best = d; v = i; } });
    attrCache.set(s.id, v);
  }
  return v;
}

const lakeCache = new Map<number, number>();
/** km from the station to the shore of the nearest large lake (0 when on it), one decimal */
export function lakeKm(s: Station): number {
  let v = lakeCache.get(s.id);
  if (v === undefined) {
    v = Infinity;
    for (const l of LAKES) v = Math.min(v, Math.max(0, km(s, l) - l.r));
    v = Math.round(v * 10) / 10;
    lakeCache.set(s.id, v);
  }
  return v;
}

/** the name of the nearest large lake */
export function nearestLake(s: Station): string {
  let best = Infinity, name = LAKES[0].en;
  for (const l of LAKES) { const d = km(s, l) - l.r; if (d < best) { best = d; name = l.en; } }
  return name;
}
