import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { majorAirportsOnly, type GameData, type Station } from '../data';
import type { CityData } from '../city';
import { buildNetwork, shortestTree, journeyTo } from '../routing';
import { newGame, ask, ride, powerBlock, askContext, availability, finalTime, playPower, playSplit, letterQuestions, windowSweep, migrate, hiderKeep, medalFor, perfectTime, POWER_UNLOCK, ENDGAME_AT, type Engine, type GameState } from '../game';
import { buildQuestions, categoryLocked } from '../questions';
import { cardsOffered } from '../cards';
import { cityOf } from '../city';
import { applyAct, hourlyDraws, finishRound, joinMatch, maskGame, newMatch, nextRound, startMatch, startRound, totals, radiusFor, type Act } from '../versus';
import { hiderPlay, tokyoStation, reachableWithin, askPhoto, photoUsed, pickPower, photoLocked, questionCost, rideMinutes } from '../game';
import { DECK, SEEKER_DECK, SEEKER_INFO } from '../cards';
import { ATTRACTIONS, lakeKm, nearestAttraction } from '../places';
import { LOCAL_FOOD } from '../photo';

function load(): GameData {
  const dir = join(__dirname, '../../../public/data');
  const stations = JSON.parse(readFileSync(join(dir, 'stations.json'), 'utf8')) as Station[];
  const lj = JSON.parse(readFileSync(join(dir, 'lines.json'), 'utf8'));
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  const byId: Station[] = [];
  for (const s of stations) byId[s.id] = s;
  majorAirportsOnly(meta, byId);
  const city = JSON.parse(readFileSync(join(dir, 'city.json'), 'utf8')) as CityData;
  return { stations: byId, lines: lj.lines, walks: lj.walks, meta, city, playable: byId.filter((s) => s && s.play).map((s) => s.id) };
}

const data = load();
const net = buildNetwork(data);
const E: Engine = { data, net };
const S = data.stations;

/** greedy bot: ask the question that best splits candidates per minute; ride toward the candidate cluster */
function playBot(g: GameState, maxTurns = 120): GameState {
  for (let turn = 0; turn < maxTurns && g.status === 'playing'; turn++) {
    const tree = shortestTree(net, g.here);
    const ctx = askContext(E, g, tree);
    if (g.candidates.length <= 3) {
      const best = [...g.candidates].sort((a, b) => tree.time[a] - tree.time[b])[0];
      g = ride(E, g, journeyTo(net, tree, best)!);
      continue;
    }
    if (g.endgame && !g.splitUsed) { g = playSplit(E, g).state; continue; }
    const qs = [...buildQuestions(ctx), ...(g.endgame ? letterQuestions(E, g) : [])].filter((q) => !availability(E, g, q, ctx));
    let bestQ = null, bestScore = 0;
    for (const q of qs) {
      let y = 0;
      for (const id of g.candidates) if (q.answer(S[id]) === 'y') y++;
      const p = y / g.candidates.length;
      const info = p <= 0 || p >= 1 ? 0 : -(p * Math.log2(p) + (1 - p) * Math.log2(1 - p));
      const score = info / q.cost;
      if (score > bestScore) { bestScore = score; bestQ = q; }
    }
    // a power draw: use the first usable card now, else keep it (exercises pick and every power)
    if (g.powerPicks?.length) {
      const set = g.powerPicks[0].cards;
      const u = set.findIndex((k) => !powerBlock(g, k));
      g = pickPower(E, g, u >= 0 ? u : 0, u >= 0).state;
      continue;
    }
    // play any power card straight away (exercises every power)
    const usable = g.seekerHand.findIndex((k) => !powerBlock(g, k));
    if (usable >= 0) { g = playPower(E, g, usable).state; continue; }
    if (bestQ && bestScore * 20 > 0.25) { g = ask(E, g, bestQ).state; continue; }
    // ride to the reachable candidate-dense station: the candidate closest to the candidates' median point
    const lat = g.candidates.map((id) => S[id].lat).sort((a, b) => a - b)[g.candidates.length >> 1];
    const lon = g.candidates.map((id) => S[id].lon).sort((a, b) => a - b)[g.candidates.length >> 1];
    let tgt = g.candidates[0], bd = 1e9;
    for (const id of g.candidates) { const d = Math.hypot(S[id].lat - lat, S[id].lon - lon); if (d < bd) { bd = d; tgt = id; } }
    if (tgt === g.here) tgt = g.candidates.find((c) => c !== g.here)!;
    g = ride(E, g, journeyTo(net, tree, tgt)!);
  }
  return g;
}

describe('engine', () => {
  it('start station is not a candidate; v1 saves migrate', () => {
    const g = newGame(data, 'practice', 'easy', 'mig');
    expect(g.candidates.includes(g.start)).toBe(false);
    const old = { ...g, v: 1 } as unknown as GameState;
    delete (old as Partial<GameState>).seekerHand;
    delete (old as Partial<GameState>).effects;
    const m = migrate(old);
    expect(m.seekerHand).toEqual([]);
    expect(m.effects.express).toBe(false);
  });

  it('powers: compass keeps the hider, free question costs nothing, express removes waiting', () => {
    let g = newGame(data, 'practice', 'medium', 'pow');
    g.seekerHand = ['compass', 'freeAsk', 'express', 'scout', 'shield'];
    const r1 = playPower(E, g, 0); g = r1.state;
    expect(g.candidates.includes(g.hide)).toBe(true);
    expect(r1.message).toMatch(/compass points/);
    g = playPower(E, g, 0).state; // free ask
    const tree = shortestTree(net, g.here);
    const q = buildQuestions(askContext(E, g, tree)).find((x) => x.key.startsWith('radar:100'))!;
    g = ask(E, g, q).state;
    // (a Lost Ticket the hider plays on the draw adds time of its own)
    expect((g.log.find((l) => l.t === 'ask') as { cost: number }).cost).toBe(0);
    g = playPower(E, g, 0).state; // express
    const far = g.candidates.find((c) => c !== g.here)!;
    const j = journeyTo(net, shortestTree(net, g.here), far)!;
    const t1 = g.time; const g2 = ride(E, g, j);
    if (g.curse !== 'cancelled') expect(g2.time - t1).toBeLessThanOrEqual(Math.round(j.minutes));
    g = playPower(E, g, 0).state; // scout
    expect(g.candidates.includes(g.hide)).toBe(true);
  });

  it('routes Tokyo -> Shin-Osaka in a plausible time', () => {
    const tokyo = data.playable.find((id) => S[id].ja === '東京')!;
    const osaka = data.playable.find((id) => S[id].ja === '新大阪')!;
    const t = shortestTree(net, tokyo);
    const j = journeyTo(net, t, osaka)!;
    expect(j.minutes).toBeGreaterThan(130);
    expect(j.minutes).toBeLessThan(180);
    expect(j.legs.some((l) => data.lines[l.line]?.mode === 'shinkansen')).toBe(true);
  });

  it('reaches every playable station from Tokyo', () => {
    const tokyo = data.playable.find((id) => S[id].ja === '東京')!;
    const t = shortestTree(net, tokyo);
    const unreached = data.playable.filter((id) => !isFinite(t.time[id]));
    expect(unreached.length).toBe(0);
  });

  it('daily games are deterministic', () => {
    const a = newGame(data, 'daily', 'medium', 'daily:2026-12-03');
    const b = newGame(data, 'daily', 'medium', 'daily:2026-12-03');
    expect(a.hide).toBe(b.hide);
    expect(a.start).toBe(b.start);
  });

  it('hiding spot is never ruled out', () => {
    for (let i = 0; i < 6; i++) {
      const g = playBot(newGame(data, 'practice', (['easy', 'medium', 'hard'] as const)[i % 3], 'sim:' + i), 40);
      expect(g.candidates.includes(g.hide)).toBe(true);
    }
  });

  it('bot finishes games (balance report)', () => {
    const rows: string[] = [];
    let found = 0;
    for (let i = 0; i < 12; i++) {
      const diff = (['easy', 'medium', 'hard'] as const)[i % 3];
      const g0 = newGame(data, 'practice', diff, 'bal:' + i);
      const g = playBot(g0);
      if (g.status === 'found') found++;
      const asks = g.log.filter((l) => l.t === 'ask').length;
      const rides = g.log.filter((l) => l.t === 'ride').length;
      rows.push(`${diff.padEnd(6)} ${S[g.start].en} -> ${S[g.hide].en} (${S[g.hide].ja}) ${g.status} t=${Math.round(finalTime(g) / 60 * 10) / 10}h asks=${asks} rides=${rides}`);
    }
    console.log(rows.join('\n'));
    expect(found).toBeGreaterThanOrEqual(10);
  }, 120000);

  it('powers are only earned below the unlock threshold', () => {
    let g = newGame(data, 'practice', 'medium', 'gate');
    const q = buildQuestions(askContext(E, g, null)).find((x) => x.key.startsWith('radar:350'))!;
    const r = ask(E, g, q);
    expect(g.candidates.length).toBeGreaterThanOrEqual(POWER_UNLOCK);
    expect(r.rewards).toBe(0);
    // with few stations left, a big cut earns a power
    g = structuredClone(g);
    const H = S[g.hide];
    g.candidates = g.candidates.filter((c) => Math.abs(S[c].lat - H.lat) < 1.5).slice(0, 400);
    if (!g.candidates.includes(g.hide)) g.candidates.push(g.hide);
    const qs = buildQuestions(askContext(E, g, null)).filter((x) => !availability(E, g, x, askContext(E, g, null)));
    let earned = 0;
    for (const x of qs) {
      const rr = ask(E, g, x);
      if (!rr.vetoed && rr.removed! / g.candidates.length >= 0.4) { earned = rr.rewards; expect(rr.state.powerPicks?.at(-1)?.cards.length).toBe(2); break; }
    }
    expect(earned).toBeGreaterThan(0);
  });

  it('final approach: activates at 30, window sweep keeps the hider, split halves, letters', () => {
    let g = newGame(data, 'practice', 'easy', 'final');
    const tree = shortestTree(net, g.here);
    // keep 40 stations along a long ride, including the hider
    const far = [...g.candidates].sort((a, b) => tree.time[b] - tree.time[a]).find((c) => isFinite(tree.time[c]))!;
    const j = journeyTo(net, tree, far)!;
    const onPath = j.path.slice(1, -1);
    g.candidates = [...new Set([g.hide, far, ...onPath.slice(0, 20), ...g.candidates.slice(0, 40)])].filter((c) => c !== g.here).slice(0, 40);
    if (!g.candidates.includes(g.hide)) g.candidates.push(g.hide);
    g = migrate(g);
    expect(g.endgame).toBe(false);
    const q = letterQuestions(E, { ...g, candidates: g.candidates }).find((x) => x.answer(S[g.hide]) === 'n')!;
    g.candidates = g.candidates.slice(0, ENDGAME_AT + 5).concat(g.candidates.includes(g.hide) ? [] : [g.hide]);
    g = ask(E, g, q).state;
    // force endgame through migrate for a deterministic check
    g.candidates = g.candidates.slice(0, ENDGAME_AT);
    if (!g.candidates.includes(g.hide)) g.candidates[0] = g.hide;
    g.candidates = [...new Set([...g.candidates, ...onPath.slice(0, 5)])].slice(0, ENDGAME_AT);
    if (!g.candidates.includes(g.hide)) g.candidates[0] = g.hide;
    g = migrate(g);
    expect(g.endgame).toBe(true);
    expect(g.log.some((l) => l.t === 'endgame')).toBe(true);
    const ws = windowSweep(g, j);
    expect(ws.swept.has(g.hide)).toBe(false);
    const before = g.candidates.length;
    const g2 = ride(E, g, j);
    if (g2.status === 'playing') {
      expect(g2.candidates).toContain(g.hide);
      expect(g2.candidates.length).toBe(before - ws.swept.size - (g.candidates.includes(j.to) ? 1 : 0));
    }
    const sp = playSplit(E, g);
    expect(sp.state.splitUsed).toBe(true);
    expect(sp.state.candidates).toContain(g.hide);
    expect(sp.state.candidates.length).toBeLessThanOrEqual(Math.ceil(g.candidates.length / 2));
    expect(playSplit(E, sp.state).state).toBe(sp.state); // only once
    for (const lq of letterQuestions(E, g)) expect(g.candidates.some((c) => lq.answer(S[c]) === 'y')).toBe(true);
  });

  it('daily hunts before the start-city rotation start at Tokyo Station (apart from #3 to #5)', () => {
    for (const d of ['2026-12-01', '2026-12-03']) expect(newGame(data, 'daily', 'medium', 'daily:' + d).start).toBe(tokyoStation(data));
    expect(S[tokyoStation(data)].en).toBe('Tokyo');
  });

  it('1v1: two rounds, hider answers, seeker never sees the spot, reach grows', () => {
    let m = newMatch(E, 'TEST1', { id: 'a', name: 'Ann' }, 2);
    m = joinMatch(m, { id: 'b', name: 'Ben' })!;
    expect(m.phase).toBe('lobby');
    m = startMatch(m)!;
    expect(m.phase).toBe('pick');
    for (let round = 1; round <= 2; round++) {
      expect(m.radius).toBe(radiusFor(round));
      const reach = reachableWithin(E, m.start, m.radius);
      const tree0 = shortestTree(net, m.start);
      const far = reach.filter((id) => tree0.time[id] > m.radius - 40)[0];
      expect(startRound(E, m, m.start)).toBeNull(); // cannot hide at the start
      const r = startRound(E, m, far)!;
      m = r.match;
      let priv = r.priv;
      expect(m.game!.hide).toBe(-1);
      expect(new Set(m.game!.candidates).size).toBe(reach.length);
      // hider arms a veto if they have one; plays a curse if possible
      let n = 0;
      while (priv.status === 'playing' && n++ < 200) {
        const vi = priv.hand.findIndex((c) => c === 'veto' || c === 'cancelled' || c === 'signal');
        if (vi >= 0) { const hp = hiderPlay(priv, vi); if (hp.ok) priv = hp.state; }
        const view = maskGame(priv);
        expect(JSON.stringify(view)).not.toContain(`"hide":${priv.hide}`);
        // bot seeker decides from the masked view only
        const tree = shortestTree(net, view.here);
        const ctx = askContext(E, view, tree);
        let a: Act;
        if (view.candidates.length <= 3 || view.qCount > 40) {
          const best = [...view.candidates].filter((c) => c !== view.here).sort((x, y) => tree.time[x] - tree.time[y])[0];
          a = { id: 'x' + n, from: 'b', type: 'ride', to: best };
        } else {
          const qs = buildQuestions(ctx).filter((q) => !availability(E, view, q, ctx));
          let bq = qs[0], bs = -1;
          for (const q of qs) { let y = 0; for (const id of view.candidates) if (q.answer(S[id]) === 'y') y++; const p = y / view.candidates.length; const sc = Math.min(p, 1 - p); if (sc > bs) { bs = sc; bq = q; } }
          a = bs > 0.02 ? { id: 'x' + n, from: 'b', type: 'ask', key: bq.key } : { id: 'x' + n, from: 'b', type: 'ride', to: [...view.candidates].filter((c) => c !== view.here).sort((x, y) => tree.time[x] - tree.time[y])[0] };
        }
        const next = applyAct(E, priv, a);
        expect(next).not.toBeNull();
        priv = next!;
        expect(priv.candidates).toContain(priv.hide);
      }
      expect(priv.status).toBe('found');
      m = finishRound(m, priv);
      if (round === 1) { expect(m.phase).toBe('roundEnd'); expect(m.hider).toBe(1); m = nextRound(m); expect(m.start).toBe(far); }
    }
    expect(m.phase).toBe('done');
    const t = totals(m);
    expect(t[0]).toBeGreaterThan(0);
    expect(t[1]).toBeGreaterThan(0);
    console.log('1v1 totals', t, m.results.map((r) => `${S[r.spot].en} ${r.time}+${r.bonus}`));
  });

  it('1v1: cards only come from questions, 2 or 3 to choose from; curses wait in the hand', () => {
    let m = joinMatch(newMatch(E, 'TEST2', { id: 'a', name: 'A' }, 2), { id: 'b', name: 'B' })!;
    const reach = reachableWithin(E, m.start, m.radius);
    let g = startRound(E, m, reach[reach.length >> 1])!.priv;
    const ride1 = reach.find((id) => { const t = shortestTree(net, g.here).time[id]; return t > 70 && id !== g.hide; })!;
    // a ride of over an hour: no card any more
    g = hourlyDraws(applyAct(E, g, { id: '1', from: 'b', type: 'ride', to: ride1 })!);
    expect(g.log.some((l) => l.t === 'shift')).toBe(false);
    expect(g.hand.length + (g.picks?.length ?? 0)).toBe(0);
    // every question offers 2 or 3 cards to choose from (1-card questions offer 2)
    expect([1, 2, 3].map(cardsOffered)).toEqual([2, 2, 3]);
    for (let i = 0; i < 3; i++) {
      const ctx = askContext(E, g, shortestTree(net, g.here));
      const q = buildQuestions(ctx).find((x) => !availability(E, g, x, ctx))!;
      g = applyAct(E, g, { id: 'q' + i, from: 'b', type: 'ask', key: q.key })!;
      const offer = g.picks?.[g.picks.length - 1] ?? [];
      expect(offer.length).toBe(cardsOffered(q.draws));
      g = hiderKeep(g, 0);
    }
    expect(g.hand.length).toBe(3);
    expect(g.log.some((l) => l.t === 'curse')).toBe(false);
  });
  it('single player medals: Conductor to ×2.1875, Gold to ×3.125, Silver to ×5, Bronze beyond', () => {
    expect(medalFor(218, 100)).toBe('conductor');
    expect(medalFor(219, 100)).toBe('gold');
    expect(medalFor(312, 100)).toBe('gold');
    expect(medalFor(313, 100)).toBe('silver');
    expect(medalFor(500, 100)).toBe('silver');
    expect(medalFor(501, 100)).toBe('bronze');
    const g = newGame(data, 'practice', 'medium', 'medal-1');
    const p = perfectTime(E, g);
    expect(p).toBe(Math.round(shortestTree(net, g.start).time[g.hide]));
    expect(p).toBeGreaterThan(0);
  });
  it('radar distances once, thermometer 3 times, powers unlock with a free card below 800, photos', () => {
    let g = newGame(data, 'practice', 'medium', 'limits-1');
    const tree0 = shortestTree(net, g.here);
    const r50 = buildQuestions(askContext(E, g, tree0)).find((q) => q.key.startsWith('radar:50:'))!;
    g = ask(E, g, r50).state;
    // ride somewhere else: the 50 km radar stays used there
    const far = data.playable.find((id) => id !== g.here && isFinite(tree0.time[id]) && tree0.time[id] > 40 && tree0.time[id] < 90)!;
    g = ride(E, g, journeyTo(net, tree0, far)!);
    const ctx = askContext(E, g, shortestTree(net, g.here));
    const qs = buildQuestions(ctx);
    expect(availability(E, g, qs.find((q) => q.key.startsWith('radar:50:'))!, ctx)).toBe('already used');
    expect(availability(E, g, qs.find((q) => q.key.startsWith('radar:25:'))!, ctx)).toBeNull();
    // thermometer: 3 uses
    let n = 0;
    for (let i = 0; i < 6 && g.status === 'playing'; i++) {
      const c = askContext(E, g, shortestTree(net, g.here));
      const th = buildQuestions(c).find((q) => q.cat === 'thermo');
      if (th && !availability(E, g, th, c)) { g = ask(E, g, th).state; n++; }
      const t = shortestTree(net, g.here);
      const nxt = data.playable.find((id) => id !== g.here && id !== g.hide && t.time[id] > 30 && t.time[id] < 80 && Math.abs(S[id].lat - S[g.here].lat) > 0.1);
      if (!nxt) break;
      g = ride(E, g, journeyTo(net, t, nxt)!);
    }
    expect(n).toBe(3);
    const c2 = askContext(E, g, shortestTree(net, g.here));
    const th = buildQuestions(c2).find((q) => q.cat === 'thermo');
    if (th) expect(availability(E, g, th, c2)).toBe('all 3 used');
    // powers: switched on with one free card once fewer than 800 remain
    const h = newGame(data, 'practice', 'medium', 'limits-2');
    h.candidates = h.candidates.filter((c) => c === h.hide || S[c].pref === S[h.hide].pref).slice(0, 900);
    if (!h.candidates.includes(h.hide)) h.candidates.push(h.hide);
    const hc = askContext(E, h, shortestTree(net, h.here));
    const q = buildQuestions(hc).find((x) => x.key.startsWith('mode:jr'))!;
    const after = ask(E, h, q).state;
    if (after.candidates.length < POWER_UNLOCK) {
      expect(after.powersOn).toBe(true);
      expect(after.powerPicks?.[0]?.unlock).toBe(true);
      expect(after.powerPicks?.[0]?.cards.length).toBe(2);
      // keep one: it goes to the hand, the other back under the deck
      const kept = pickPower(E, after, 0, false).state;
      expect(kept.seekerHand).toEqual([after.powerPicks![0].cards[0]]);
      expect(kept.seekerDeck[0]).toBe(after.powerPicks![0].cards[1]);
      expect(kept.log.some((l) => l.t === 'reward' && l.unlock && l.picked)).toBe(true);
      expect(kept.powerPicks).toEqual([]);
    }
    expect(POWER_UNLOCK).toBe(800);
    // photos: once each, a missing photo is free
    let p = newGame(data, 'practice', 'medium', 'photo-1');
    p = askPhoto(p, 'statue', null);
    expect(p.time).toBe(0);
    expect(photoUsed(p, 'statue')).toBe(false);
    p = askPhoto(p, 'statue', { url: 'x', credit: 'y', page: 'z', km: 1.2 });
    expect(p.time).toBe(30);
    expect(photoUsed(p, 'statue')).toBe(true);
    expect(askPhoto(p, 'statue', { url: 'x', credit: 'y', page: 'z' }).time).toBe(30);
    // Final Approach: powers are locked
    const fa = newGame(data, 'practice', 'medium', 'lock-1');
    fa.seekerHand = ['refund', 'compass'];
    fa.endgame = true;
    const pr = playPower(E, fa, 0);
    expect(pr.message).toBe('');
    expect(pr.state.seekerHand.length).toBe(2);
    // airport questions only know the major airports
    expect(data.meta.airports.length).toBe(24);
  });
});

describe('city questions', () => {
  it('only inside a big city: nearest facility questions and the line ride', () => {
    const tokyo = tokyoStation(data);
    const g0 = newGame(data, 'practice', 'medium', 'city-1');
    const g = { ...g0, here: tokyo, candidates: data.playable.slice() };
    const ctx = askContext(E, g, null);
    const qs = buildQuestions(ctx).filter((q) => q.cat === 'city');
    expect(cityOf(data, S[tokyo])).toBe(0);
    expect(qs.some((q) => q.key.startsWith('city:hospital:'))).toBe(true);
    expect(categoryLocked('city', ctx)).toBeNull();
    // the same facility is "the same as mine" for the seeker's own station
    for (const q of qs.filter((x) => x.key.startsWith('city:') && !x.key.startsWith('city:in'))) expect(q.answer(S[tokyo])).toBe('y');
    // somewhere rural: the batch is locked
    const rural = data.playable.find((id) => cityOf(data, S[id]) < 0 && S[id].pref === 0)!;
    expect(categoryLocked('city', askContext(E, { ...g, here: rural }, null))).toMatch(/big city/);

    // line ride: a hider on the line is spotted; only that station is left
    const lr = qs.find((q) => q.spot)!;
    expect(lr).toBeTruthy();
    const onLine = data.playable.find((id) => id !== tokyo && lr.answer(S[id]) === 'y')!;
    const a = ask(E, { ...g, hide: onLine }, lr).state;
    expect(a.candidates).toEqual([onLine]);
    const said = a.log.filter((l) => l.t === 'ask').at(-1) as Extract<GameState['log'][number], { t: 'ask' }>;
    expect(said.answer).toContain(S[onLine].en);
    // a hider off the line: every station on the line is ruled out
    const off = data.playable.find((id) => lr.answer(S[id]) === 'n' && cityOf(data, S[id]) === 0)!;
    const b = ask(E, { ...g, hide: off }, lr).state;
    expect(b.candidates.some((id) => lr.answer(S[id]) === 'y')).toBe(false);
    expect(b.candidates).toContain(off);
    // two line rides per game
    const lr2 = qs.filter((q) => q.spot)[1] ?? lr;
    const c = ask(E, { ...b, asked: { ...b.asked, 'lineride:x:0': 1 } }, lr2).state;
    expect(availability(E, c, lr2, askContext(E, c, null))).toMatch(/used|already/);
  });
});

describe('new cards, power picks and questions', () => {
  it('hider curses: toll doubles the next question, camera locks photos, lost adds time, slow and missed slow a ride; Shield and Clear Signal still work', () => {
    let g = newGame(data, 'versus', 'medium', 'curse-1');
    g.hand = ['toll', 'camera', 'lost', 'slow', 'missed'];
    const q = buildQuestions(askContext(E, g, null)).find((x) => x.key.startsWith('radar:100'))!;
    g = hiderPlay(g, 0).state; // toll
    expect(g.toll).toBe(true);
    expect(questionCost(g, q)).toBe(q.cost * 2);
    g = hiderPlay(g, 0).state; // camera
    expect(photoLocked(g)).toBe(3);
    expect(askPhoto(g, 'statue', { url: 'x', credit: 'y', page: 'z' }).time).toBe(g.time);
    const t = g.time;
    g = hiderPlay(g, 0).state; // lost ticket
    expect(g.time).toBe(t + 20);
    g = ask(E, g, q).state;
    expect(g.toll).toBe(false);
    expect(g.time).toBe(t + 20 + q.cost * 2);
    g = hiderPlay(g, 0).state; // local trains only
    expect(g.curse).toBe('slow');
    expect(hiderPlay(g, 0).ok).toBe(false); // one ride curse at a time
    const far = g.candidates.find((c) => c !== g.here)!;
    const j = journeyTo(net, shortestTree(net, g.here), far)!;
    expect(rideMinutes(g, j).extra).toBe(Math.round(j.minutes * 0.5));
    g.seekerHand = ['cleanse', 'shield', 'bullet'];
    g = playPower(E, g, 0).state;
    expect(g.curse).toBe(null);
    expect(photoLocked(g)).toBe(0);
    g = playPower(E, g, 0).state; // shield
    g = hiderPlay(g, 0).state; // missed: blocked
    expect(g.curse).toBe(null);
    expect(g.log.at(-1)!.t).toBe('blocked');
    // bullet: half the time on board
    g = playPower(E, g, 0).state;
    const rm = rideMinutes(g, j);
    expect(rm.saved).toBe(Math.round((j.minutes - j.waitMinutes) / 2));
    expect(ride(E, g, j).effects.bullet).toBe(false);
  });

  it('new powers keep the hider and rule stations out; rare ones are rare', () => {
    for (const k of ['lookout', 'announce', 'insider'] as const) {
      const g = newGame(data, 'practice', 'medium', 'np-' + k);
      g.seekerHand = [k];
      const r = playPower(E, g, 0);
      expect(r.state.candidates.includes(g.hide)).toBe(true);
      expect(r.state.candidates.length).toBeLessThan(g.candidates.length);
    }
    const g = newGame(data, 'practice', 'medium', 'np-gold');
    g.time = 100;
    g.seekerHand = ['golden'];
    expect(playPower(E, g, 0).state.time).toBe(55);
    const rare = SEEKER_DECK.filter((k) => SEEKER_INFO[k].rare);
    expect(rare.length / SEEKER_DECK.length).toBeLessThan(0.2);
    for (const k of new Set(rare)) expect(SEEKER_DECK.filter((x) => x === k).length).toBe(1);
    expect(DECK.length).toBe(20);
  });

  it('use now plays the picked power; a full hand can still use one; neither puts both back', () => {
    let g = newGame(data, 'practice', 'medium', 'pick-1');
    g.time = 60;
    g.powerPicks = [{ cards: ['refund', 'scout'] }];
    const deck = g.seekerDeck.length;
    g = pickPower(E, g, 0, true).state;
    expect(g.time).toBe(45);
    expect(g.seekerHand).toEqual([]);
    expect(g.seekerDeck.length).toBe(deck + 1);
    expect(g.log.at(-1)!.t).toBe('power');
    g.seekerHand = ['express', 'express', 'express', 'express'];
    g.powerPicks = [{ cards: ['refund', 'scout'] }];
    expect(pickPower(E, g, 0, false).message).toBe(''); // can't keep
    const used = pickPower(E, g, 1, true).state;
    expect(used.seekerHand.length).toBe(4);
    const none = pickPower(E, g, -1, false).state;
    expect(none.seekerDeck.slice(0, 2)).toEqual(['refund', 'scout']);
    // versus: the pick goes through the hider's device
    const v = newGame(data, 'versus', 'medium', 'pick-v');
    v.powerPicks = [{ cards: ['refund', 'shield'] }];
    const n = applyAct(E, v, { id: 'a', from: 'x', type: 'pickPower', which: 1, use: true } as Act);
    expect(n?.effects.shield).toBe(true);
  });

  it('question changes: 350 km radar, tourist attraction, large lake, 20 min station names', () => {
    const g = newGame(data, 'practice', 'medium', 'q-1');
    const g2 = { ...g, candidates: g.candidates.slice(0, 100) };
    const qs = buildQuestions(askContext(E, g2, null));
    expect(qs.some((q) => q.key.startsWith('radar:350'))).toBe(true);
    expect(qs.some((q) => q.key.startsWith('radar:500') || q.key.startsWith('match:hz') || q.key.startsWith('meas:city'))).toBe(false);
    const tour = qs.find((q) => q.key.startsWith('match:tour'))!;
    expect(tour.ask).toContain(ATTRACTIONS[nearestAttraction(S[g.here])].en);
    expect(tour.answer(S[g.here])).toBe('y');
    const lake = qs.find((q) => q.key.startsWith('meas:lake'))!;
    expect(lake.group).toBe('Closer to a large lake');
    // a station on the shore of Lake Biwa is close to a large lake; central Tokyo is far
    expect(lakeKm(S[tokyoStation(data)])).toBeGreaterThan(30);
    expect(qs.filter((q) => q.cat === 'name').every((q) => q.cost === 20)).toBe(true);
    expect(LOCAL_FOOD.length).toBe(47);
  });
});
