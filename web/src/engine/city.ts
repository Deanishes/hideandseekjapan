// City questions: inside Tokyo's 23 wards and the 20 designated cities, where stations sit close
// together, seekers can ask about the nearest hospital, library and so on, and ride a line
// through the city watching every platform from the window.
import type { GameData, Station } from './data';

/** web/public/data/city.json, made by pipeline/build_city.py */
export interface CityData {
  cities: { en: string; ja: string }[];
  kinds: string[];
  /** per kind: [English name, Japanese name, lat, lon] */
  poi: Record<string, [string, string, number, number][]>;
  /** station id -> [city index or -1, then per kind: facility index (-1: none within 5 km), km] */
  st: Record<string, number[]>;
}

export const CITY_KINDS: Record<string, { label: string; noun: string }> = {
  hospital: { label: 'Nearest hospital', noun: 'hospital' },
  library: { label: 'Nearest library', noun: 'library' },
  museum: { label: 'Nearest museum', noun: 'museum' },
  park: { label: 'Nearest park', noun: 'park' },
  university: { label: 'Nearest university', noun: 'university' },
  police: { label: 'Nearest police station', noun: 'police station' },
};

/** the line ride along a city line: uses per game, and the time it takes */
export const LINE_RIDE_USES = 2;
export const LINE_RIDE_MIN = 20;
export const LINE_RIDE_MAX = 60;

/** index of the big city the station is in, or -1 */
export function cityOf(d: GameData, s: Station): number {
  return d.city?.st[s.id]?.[0] ?? -1;
}

export function cityName(d: GameData, c: number): string {
  return d.city?.cities[c]?.en ?? '';
}

/** the nearest facility of a kind to a station (within 5 km), or null */
export function nearestOf(d: GameData, s: Station, kind: string): { i: number; km: number; en: string; ja: string } | null {
  const c = d.city;
  if (!c) return null;
  const k = c.kinds.indexOf(kind);
  const row = c.st[s.id];
  if (k < 0 || !row) return null;
  const i = row[1 + k * 2];
  if (i < 0) return null;
  const p = c.poi[kind][i];
  return { i, km: row[2 + k * 2], en: p[0], ja: p[1] };
}

/** stations of a line inside a city, and the minutes it takes to ride all of it there */
export function lineInCity(d: GameData, line: number, c: number): { stations: Set<number>; minutes: number } {
  const L = d.lines[line];
  const stations = new Set<number>();
  let minutes = 0;
  if (!L || c < 0) return { stations, minutes };
  const inC = (id: number) => d.city?.st[id]?.[0] === c;
  for (const [a, b, m] of L.edges) {
    if (inC(a)) stations.add(a);
    if (inC(b)) stations.add(b);
    if (inC(a) && inC(b)) minutes += m;
  }
  return { stations, minutes };
}

/** game minutes for a line ride: the time to ride the line through the city, rounded to 5 */
export function lineRideCost(minutes: number): number {
  return Math.min(LINE_RIDE_MAX, Math.max(LINE_RIDE_MIN, Math.round(minutes / 5) * 5));
}
