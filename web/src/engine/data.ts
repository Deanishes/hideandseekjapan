import type { CityData } from './city';

export type Mode = 'shinkansen' | 'jr' | 'rail' | 'subway' | 'tram' | 'monorail' | 'funicular';

export interface Station {
  id: number;
  ja: string;
  en: string;
  lat: number;
  lon: number;
  play: boolean;
  lines: number[];
  modes: Mode[];
  ops: string[];
  pref: number;
  muni: string;
  muniEn: string;
  muniCode: string;
  pax: number | null;
  elev: number;
  coast: number;
  hz: 50 | 60;
  air: [number, number];
  city: [number, number];
  cap: [number, number];
  shin: [number, number];
}

export interface Line {
  id: number;
  ja: string;
  en: string;
  opJa: string;
  op: string;
  mode: Mode;
  wait: number;
  edges: [number, number, number, number][]; // a, b, minutes, km
}

export interface Meta {
  prefs: { ja: string; en: string; region: number }[];
  regions: string[];
  airports: { ja: string; en: string; lat: number; lon: number }[];
  cities: { ja: string; en: string; node: number }[];
  capitals: { pref: number; ja: string; en: string; node: number }[];
}

export interface GameData {
  /** facilities and city limits for the City questions (missing: no City questions) */
  city?: CityData;
  stations: Station[]; // indexed by id
  lines: Line[];
  walks: [number, number, number][];
  meta: Meta;
  playable: number[]; // station ids
}

const BASE = import.meta.env.BASE_URL + 'data/';

export async function loadData(): Promise<GameData> {
  const [stations, lj, meta, city] = await Promise.all([
    fetch(BASE + 'stations.json').then((r) => r.json()),
    fetch(BASE + 'lines.json').then((r) => r.json()),
    fetch(BASE + 'meta.json').then((r) => r.json()),
    // optional: the game still works without City questions if this file can't be loaded
    fetch(BASE + 'city.json').then((r) => (r.ok ? (r.json() as Promise<CityData>) : undefined)).catch(() => undefined),
  ]);
  const byId: Station[] = [];
  for (const s of stations as Station[]) byId[s.id] = s;
  majorAirportsOnly(meta, byId);
  return {
    stations: byId,
    lines: lj.lines,
    walks: lj.walks,
    meta,
    city,
    playable: byId.filter((s) => s && s.play).map((s) => s.id),
  };
}

/** airport questions only use the big city airports, not island strips and small regional fields */
export const MAJOR_AIRPORTS = [
  'Haneda (Tokyo Intl)', 'Narita Intl', 'Itami (Osaka Intl)', 'Kansai Intl', 'Kobe Airport', 'Chubu Centrair Intl',
  'New Chitose', 'Hakodate Airport', 'Sendai Airport', 'Niigata Airport', 'Komatsu Airport', 'Shizuoka Airport',
  'Okayama Airport', 'Hiroshima Airport', 'Takamatsu Airport', 'Matsuyama Airport', 'Fukuoka Airport', 'Kitakyushu Airport',
  'Nagasaki Airport', 'Kumamoto Airport', 'Oita Airport', 'Miyazaki Airport', 'Kagoshima Airport', 'Naha Airport',
];

export function majorAirportsOnly(meta: Meta, stations: Station[]) {
  const major = meta.airports.filter((a) => MAJOR_AIRPORTS.includes(a.en));
  if (major.length < 10) return; // unexpected data: keep what we have
  meta.airports = major;
  for (const s of stations) {
    if (!s) continue;
    let best = 0, bd = Infinity;
    major.forEach((a, i) => {
      const d = havKm(s.lat, s.lon, a.lat, a.lon);
      if (d < bd) { bd = d; best = i; }
    });
    s.air = [best, Math.round(bd * 10) / 10];
  }
}

export function havKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = 6371.0088;
  const p1 = (aLat * Math.PI) / 180;
  const p2 = (bLat * Math.PI) / 180;
  const dp = p2 - p1;
  const dl = ((bLon - aLon) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

export function stDist(a: Station, b: Station): number {
  return havKm(a.lat, a.lon, b.lat, b.lon);
}

export function fmtTime(min: number): string {
  const m = Math.round(min);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  if (h === 0) return `${mm} min`;
  return `${h} h ${String(mm).padStart(2, '0')}`;
}

export function fmtKm(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString('en')} km`;
}
