// Eki stamps: every station a player arrives at on a ride earns a stamp; where they found the hider
// earns the special "found" stamp, and a multiplayer hiding spot the "hid" stamp. Stored on this device.
import { jstDateKey } from './engine/game';

export type StampKind = 'visit' | 'found' | 'hid';
export interface Stamp {
  /** first date collected (JST) */
  d: string;
  /** first found the hider here */
  f?: string;
  /** first hid here (multiplayer) */
  h?: string;
}
const KEY = 'hsj:stamps';

export function stamps(): Record<string, Stamp> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

/** collect a stamp; returns what is new: the stamp itself, or its found / hid mark (null: nothing new) */
export function addStamp(id: number, kind: StampKind, date = jstDateKey()): { first: boolean; kind: StampKind } | null {
  const all = stamps();
  const k = String(id);
  const cur = all[k];
  const mark = kind === 'found' ? 'f' : kind === 'hid' ? 'h' : null;
  if (cur && (!mark || cur[mark])) return null;
  const next: Stamp = cur ? { ...cur } : { d: date };
  if (mark) next[mark] = date;
  all[k] = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    return null; // storage unavailable: nothing was kept
  }
  return { first: !cur, kind };
}
