import { describe, expect, it } from 'vitest';
import { joinMatch, keptHand, nextRound, seekerOf, seekersOf, startGroup, finishRound, leaders, type Match } from '../versus';
import { cardBlock, hiderKeep, bonusMinutes, powerBlock, type GameState } from '../game';
import { DECK } from '../cards';
import { pickFirst, radiusFor, turnLabel } from '../versus';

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

  it('the hider keeps one card of a multi-card draw; bonuses add up', () => {
    const g = { hand: ['veto'], discard: [], picks: [['bonus15', 'cancelled', 'bonus60']], qBonus: 15 } as unknown as GameState;
    const n = hiderKeep(g, 2);
    expect(n.hand).toEqual(['veto', 'bonus60']);
    expect(n.discard).toEqual(['bonus15', 'cancelled']);
    expect(n.picks).toEqual([]);
    expect(bonusMinutes(n)).toBe(75);
  });

  it('reach is 3 h 30 from Tokyo, then 4 h 30', () => {
    expect(radiusFor(1)).toBe(210);
    expect(radiusFor(2)).toBe(270);
    expect(radiusFor(5)).toBe(270);
  });

  it('labels turns as rounds where everyone hides once', () => {
    const m = { ...base('duel'), players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], rounds: 4 };
    expect(turnLabel(m, 1)).toBe('Round 1 of 2 · turn 1 of 2');
    expect(turnLabel(m, 4)).toBe('Round 2 of 2 · turn 2 of 2');
  });

  it('the host chooses who hides first', () => {
    expect(joinMatch({ ...base('duel'), first: 'guest' }, { id: 'b', name: 'B' })!.hider).toBe(1);
    expect(joinMatch({ ...base('duel'), first: 'host' }, { id: 'b', name: 'B' })!.hider).toBe(0);
    expect(joinMatch({ ...base('duel'), first: 'random' }, { id: 'b', name: 'B' }, () => 0.9)!.hider).toBe(1);
    let g = joinMatch(base('group'), { id: 'b', name: 'B' })!;
    g = joinMatch(g, { id: 'c', name: 'C' })!;
    expect(startGroup(g, 2)!.hider).toBe(2);
    expect(startGroup(g, 'random', () => 0.5)!.hider).toBe(1);
    expect(pickFirst(3, 7)).toBe(0);
  });

  it('keep none, no bonus cards in the deck, and unplayable cards are flagged', () => {
    const g = { hand: ['veto'], discard: [], picks: [['signal', 'amnesia']], qBonus: 10, curse: 'cancelled', vetoArmed: true, amnesia: null, qCount: 0,
      effects: { express: false, freeAsk: false, shield: true }, endgame: false } as unknown as GameState;
    const n = hiderKeep(g, -1);
    expect(n.hand).toEqual(['veto']);
    expect(n.discard).toEqual(['signal', 'amnesia']);
    expect(DECK.some((c) => c.startsWith('bonus'))).toBe(false);
    expect(cardBlock(g, 'signal')).toMatch(/already waiting/);
    expect(cardBlock(g, 'veto')).toMatch(/already armed/);
    expect(cardBlock(g, 'amnesia')).toBeNull();
    expect(powerBlock(g, 'shield')).toMatch(/already up/);
    expect(powerBlock(g, 'cleanse')).toBeNull();
    expect(powerBlock({ ...g, curse: null }, 'cleanse')).toMatch(/No curse/);
  });
});
