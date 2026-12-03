import { migrate, type GameState } from './engine/game';

// localStorage can be unavailable (private mode, blocked storage): every access is guarded.
function get<T>(k: string): T | null {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function set(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}
function del(k: string) {
  try {
    localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
}

export interface DailyResult {
  dateKey: string;
  final: number;
  found: boolean;
  asks: number;
  rides: number;
  station: string;
  /** single-player medal (found only) and the perfect time it was measured against */
  medal?: 'conductor' | 'gold' | 'silver' | 'bronze';
  perfect?: number;
}

const GAME = 'hsj:game:';
const DAILY = 'hsj:daily';

export const saveGame = (slot: string, g: GameState) => set(GAME + slot, g);
export const loadGame = (slot: string) => {
  const g = get<GameState>(GAME + slot);
  return g ? migrate(g) : null;
};
export const clearGame = (slot: string) => del(GAME + slot);

export function dailyResults(): Record<string, DailyResult> {
  return get<Record<string, DailyResult>>(DAILY) ?? {};
}
export function saveDaily(r: DailyResult) {
  const all = dailyResults();
  if (all[r.dateKey]) return; // first attempt counts
  all[r.dateKey] = r;
  set(DAILY, all);
}
export function streak(today: string): number {
  const all = dailyResults();
  let n = 0;
  const d = new Date(today + 'T00:00:00Z');
  for (;;) {
    const k = d.toISOString().slice(0, 10);
    if (!all[k]?.found) break;
    n++;
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return n;
}
