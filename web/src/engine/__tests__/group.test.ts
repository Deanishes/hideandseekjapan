import { describe, expect, it } from 'vitest';
import { firstChoice, removePlayer, joinMatch, keptHand, nextRound, seekerOf, seekersOf, startMatch, finishRound, leaders, updatePlayer, type Match } from '../versus';
import { cardBlock, hiderKeep, turnTimeout, type Engine, bonusMinutes, powerBlock, type GameState } from '../game';
import { DECK } from '../cards';
import { pickFirst, radiusFor, turnLabel } from '../versus';

const base = (mode: 'duel' | 'group'): Match => ({
  v: 1, code: 'ABCDE', rev: 1, by: 'a', phase: 'lobby', players: [{ id: 'a', name: 'A' }], rounds: mode === 'group' ? 2 : 2,
  round: 1, hider: 0, start: 0, radius: 210, game: null, results: [], done: [], mode, each: mode === 'group' ? 2 : undefined,
});

describe('multiplayer', () => {
  it('Veto is rare; running out of turn time adds an hour to the hider', () => {
    expect(DECK.filter((c) => c === 'veto').length).toBe(1);
    expect(DECK.length).toBe(12);
    const g = { status: 'playing', time: 40, log: [] } as unknown as GameState;
    const n = turnTimeout(g, 60);
    expect(n.time).toBe(100);
    expect(n.log).toEqual([{ t: 'timeout', minutes: 60, time: 100 }]);
    expect(g.time).toBe(40);
    expect(turnTimeout({ ...g, status: 'found' } as GameState, 60).time).toBe(40);
  });
  it('the host removes a quiet player: in the lobby, as a seeker, as the hider, down to one player', () => {
    const E = { data: { playable: [7], stations: { 7: { ja: '東京', modes: ['shinkansen'] } } } } as unknown as Engine;
    let l = base('group');
    for (const id of ['b', 'c', 'd']) l = joinMatch(l, { id, name: id.toUpperCase() })!;
    // lobby: gone from the list, can't come back, the host can't be removed
    const l2 = removePlayer(E, { ...l, firstPick: 3 }, 'c')!;
    expect(l2.players.map((p) => p.id)).toEqual(['a', 'b', 'd']);
    expect(l2.firstPick).toBe(2);
    expect(joinMatch(l2, { id: 'c', name: 'C' })).toBeNull();
    expect(removePlayer(E, l, 'a')).toBeNull();
    // seeking: B hides, C (a seeker) goes quiet: the game goes on, B still hides
    const seek: Match = { ...startMatch(l, 1)!, phase: 'seek', game: {} as GameState, results: [{ round: 0, hider: 2, time: 50, bonus: 0, spot: 1, found: true }] };
    const s1 = removePlayer(E, seek, 'c')!;
    expect(s1.phase).toBe('seek');
    expect(s1.players[s1.hider].id).toBe('b');
    expect(s1.results).toEqual([]);
    expect(s1.rounds).toBe(6);
    // the hider (B) goes quiet: the round ends without a score, C hides next from the same start
    const s2 = removePlayer(E, seek, 'b')!;
    expect(s2.phase).toBe('pick');
    expect(s2.game).toBeNull();
    expect(s2.players[s2.hider].id).toBe('c');
    expect(s2.start).toBe(seek.start);
    // 1v1: one player left goes back to the lobby
    const d = { ...startMatch(joinMatch(base('duel'), { id: 'b', name: 'B' })!)!, phase: 'seek' as const, start: 3 };
    const d1 = removePlayer(E, d, 'b')!;
    expect(d1.phase).toBe('lobby');
    expect(d1.players.map((p) => p.id)).toEqual(['a']);
    expect(d1.start).toBe(7);
  });
  it('1v1 waits in the lobby until the host is ready, and refuses a third player', () => {
    const l = joinMatch(base('duel'), { id: 'b', name: 'B' })!;
    expect(l.phase).toBe('lobby');
    expect(joinMatch(l, { id: 'c', name: 'C' })).toBeNull();
    const m = startMatch(l)!;
    expect(m.phase).toBe('pick');
    expect(m.rounds).toBe(2);
    expect(seekerOf(m)).toBe(1);
    expect(startMatch(base('duel'))).toBeNull();
  });
  it('players change their colour or name in the lobby only', () => {
    const l = joinMatch(base('duel'), { id: 'b', name: 'B', color: '#e4f222' })!;
    const n = updatePlayer(l, 'b', { color: '#3fa9f5', name: '  Bea ' })!;
    expect(n.players[1]).toEqual({ id: 'b', name: 'Bea', color: '#3fa9f5' });
    expect(updatePlayer(l, 'zz', { color: '#3fa9f5' })).toBeNull();
    expect(updatePlayer(startMatch(l)!, 'b', { color: '#3fa9f5' })).toBeNull();
  });
  it('group waits for the host, then rounds = turns each x players and the hider rotates', () => {
    let m = base('group');
    for (const id of ['b', 'c']) m = joinMatch(m, { id, name: id })!;
    expect(m.phase).toBe('lobby');
    const s = startMatch(m)!;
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
    const d = joinMatch(base('duel'), { id: 'b', name: 'B' })!;
    expect(startMatch({ ...d, firstPick: 1 })!.hider).toBe(1);
    expect(startMatch({ ...d, firstPick: 0 })!.hider).toBe(0);
    expect(startMatch({ ...d, firstPick: 'random' }, undefined, () => 0.9)!.hider).toBe(1);
    // rooms made before the lobby kept the choice in 'first'
    expect(firstChoice({ ...d, first: 'guest' })).toBe(1);
    expect(firstChoice({ ...d, firstPick: 5 })).toBe(0);
    let g = joinMatch(base('group'), { id: 'b', name: 'B' })!;
    g = joinMatch(g, { id: 'c', name: 'C' })!;
    expect(startMatch(g, 2)!.hider).toBe(2);
    expect(startMatch(g, 'random', () => 0.5)!.hider).toBe(1);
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
