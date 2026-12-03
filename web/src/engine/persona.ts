// Hider personalities for the computer hider (daily and practice). A personality narrows the hiding
// pool to stations that suit it, and the Trickster plays curses and vetoes harder. The clue shown to
// the player is deliberately a hint, not a rule-book.
import type { Station } from './data';
import { Rng, hashSeed } from './rng';

export type PersonaId = 'wanderer' | 'commuter' | 'beachcomber' | 'mountaineer' | 'trickster';

export interface Persona {
  id: PersonaId;
  name: string;
  /** the clue: a hint at the kind of station, never the rule itself */
  clue: string;
  icon: string;
  /** does a station suit this hider? (null: any station) */
  fits: ((s: Station) => boolean) | null;
  /** fallback ranking when too few stations fit: higher suits better */
  score: ((s: Station) => number) | null;
}

export const PERSONAS: Record<PersonaId, Persona> = {
  wanderer: {
    id: 'wanderer', name: 'The Wanderer', icon: 'lantern',
    clue: 'Likes a quiet platform and a long wait for the next train. Big-city lights are a long way off.',
    fits: (s) => (s.pax ?? 0) < 6000 && s.city[1] > 40,
    score: (s) => s.city[1] - (s.pax ?? 0) / 200,
  },
  commuter: {
    id: 'commuter', name: 'The Commuter', icon: 'city',
    clue: 'Hides in plain sight: lost in the rush-hour crowd, where nobody looks twice.',
    fits: (s) => (s.pax ?? 0) >= 40000,
    score: (s) => s.pax ?? 0,
  },
  beachcomber: {
    id: 'beachcomber', name: 'The Beachcomber', icon: 'wave',
    clue: 'Never strays far from the smell of salt.',
    fits: (s) => s.coast <= 2,
    score: (s) => -s.coast,
  },
  mountaineer: {
    id: 'mountaineer', name: 'The Mountaineer', icon: 'mountain',
    clue: 'Prefers thin air and a view down the valley.',
    fits: (s) => s.elev >= 200,
    score: (s) => s.elev,
  },
  trickster: {
    id: 'trickster', name: 'The Trickster', icon: 'curse',
    clue: 'Could be anywhere. Expect more curses, and questions refused when they cut too close.',
    fits: null,
    score: null,
  },
};
export const PERSONA_IDS = Object.keys(PERSONAS) as PersonaId[];

/** the first daily with a personality (JST): earlier dailies keep their original hiding spot */
export const PERSONA_EPOCH = '2026-12-05';
/** fewer matching stations than this: fall back to the best-suited stations of the pool */
export const PERSONA_MIN = 25;

/** the personality of a daily (null before PERSONA_EPOCH) */
export function dailyPersona(dateKey: string): PersonaId | null {
  if (dateKey < PERSONA_EPOCH) return null;
  return PERSONA_IDS[hashSeed('persona:' + dateKey) % PERSONA_IDS.length];
}

/** a random personality for a practice hunt, from its seed */
export function practicePersona(seedKey: string): PersonaId {
  return new Rng(hashSeed('persona:' + seedKey)).pick(PERSONA_IDS);
}

/** narrow a difficulty pool to the stations that suit the personality */
export function personaPool(pool: number[], S: Station[], id: PersonaId | null | undefined): number[] {
  const p = id ? PERSONAS[id] : null;
  if (!p || !p.fits) return pool;
  const fit = pool.filter((i) => p.fits!(S[i]));
  if (fit.length >= PERSONA_MIN) return fit;
  // too few: the best-suited few per cent of the pool (at least PERSONA_MIN)
  const n = Math.min(pool.length, Math.max(PERSONA_MIN, Math.round(pool.length * 0.03)));
  return [...pool].sort((a, b) => p.score!(S[b]) - p.score!(S[a]) || a - b).slice(0, n);
}
