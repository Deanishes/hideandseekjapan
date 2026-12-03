import { describe, expect, it } from 'vitest';
import { joinMatch, keptHand, nextRound, seekerOf, seekersOf, startGroup, finishRound, leaders, type Match } from '../versus';
import type { GameState } from '../game';

const base = (mode: 'duel' | 'group'): Match => ({
  v: 1, code: 'ABCDE', rev: 1, by: 'a', phase: 'lobby', players: [{ id: 'a', name: 'A' }], rounds: mode === 'group' ? 2 : 2,
  round: 1, hider: 0, start: 0, radius: 210, game: null, results: [], done: [], mode, each: mode === 'group' ? 2 : undefined,
});

describe('multiplayer', () => {
  it('1v1 starts as soon as the second player joins and refuses a third', () => {
    const m = joinMatch(base('duel'), { id: 'b', name: 'B' })!;
    expect(m.phase).toBe('pick');
    expect(joinMatch({ ...m, phase: 'lobby' }, { id: 'c', name: 'C' })).toBeNull();
    expect(seekerOf(m)).toBe(1);
  });
  it('group waits for the host, then rounds = turns each x players and the hider rotates', () => {
    let m = base('group');
    for (const id of ['b', 'c']) m = joinMatch(m, { id, name: id })!;
    expect(m.phase).toBe('lobby');
    const s = startGroup(m)!;
    expect(s.rounds).toBe(6);
    expect(seekersOf(s)).toEqual([1, 2]);
    const g = { status: 'found', time: 100, hand: [], hide: 7 } as unknown as GameState;
    const e1 = finishRound({ ...s, phase: 'seek' }, g);
    expect(e1.hider).toBe(1);
    const r2 = nextRound(e1);
    expect(r2.start).toBe(7);
    expect(seekersOf(r2)).toEqual([0, 2]);
    expect(leaders(e1)).toEqual([0]);
  });
  it('a hand over the limit keeps its most valuable cards for scoring', () => {
    const h = keptHand(['bonus5', 'bonus20', 'cancelled', 'bonus10', 'veto', 'bonus5', 'signal', 'bonus10']);
    expect(h.length).toBe(6);
    expect(h).not.toContain('cancelled');
    expect(h).not.toContain('signal');
  });
});
