import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { majorAirportsOnly, type GameData, type Station } from '../data';
import { buildNetwork } from '../routing';
import { newGame, dailyStart, dailyStartCity, tokyoStation, archiveDates, START_CITIES, START_EPOCH, ask, buildQuestions, askContext, shortestTree, perfectTime, finalTime, type Engine } from '../game';
import { PERSONAS, PERSONA_EPOCH, PERSONA_IDS, PERSONA_MIN, dailyPersona, personaPool, practicePersona } from '../persona';
import { beatPercent, cleanEntry, cleanName, ranked, removedAt, MAX_FINAL, NAME_MAX } from '../../board';
import { marks, shareInfo, shareText } from '../../ui/share';

function load(): GameData {
  const dir = join(__dirname, '../../../public/data');
  const stations = JSON.parse(readFileSync(join(dir, 'stations.json'), 'utf8')) as Station[];
  const lj = JSON.parse(readFileSync(join(dir, 'lines.json'), 'utf8'));
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  const byId: Station[] = [];
  for (const s of stations) byId[s.id] = s;
  majorAirportsOnly(meta, byId);
  return { stations: byId, lines: lj.lines, walks: lj.walks, meta, playable: byId.filter((s) => s && s.play).map((s) => s.id) };
}
const data = load();
const E: Engine = { data, net: buildNetwork(data) };
const S = data.stations;

describe('daily start cities', () => {
  it('#3 to #5 start outside Tokyo, every other day before the rotation starts in Tokyo', () => {
    const moved: Record<string, string> = { '2026-11-26': '大阪', '2026-11-27': '仙台', '2026-11-28': '広島' };
    for (const d of archiveDates('2026-12-04')) {
      const g = newGame(data, 'daily', 'medium', 'daily:' + d);
      if (moved[d]) {
        expect(S[g.start].ja).toBe(moved[d]);
        expect(g.hide).not.toBe(g.start);
      } else expect(g.start).toBe(tokyoStation(data));
    }
  });
  it('from the rotation start, every city once per 11 days, never twice in a row, never Tokyo first', () => {
    const days = archiveDates('2027-12-31').filter((d) => d >= START_EPOCH).reverse();
    expect(START_CITIES[dailyStartCity(days[0])].en).not.toBe('Tokyo');
    const n = START_CITIES.length;
    for (let i = 0; i + n <= days.length; i += n) {
      expect(new Set(days.slice(i, i + n).map(dailyStartCity)).size).toBe(n);
    }
    for (let i = 1; i < days.length; i++) expect(dailyStartCity(days[i])).not.toBe(dailyStartCity(days[i - 1]));
  });
  it('every start city is a real, playable main station, with a hide at least 30 km away', () => {
    for (let i = 0; i < START_CITIES.length; i++) {
      const id = i === 0 ? tokyoStation(data) : data.playable.filter((x) => S[x].ja === START_CITIES[i].station)[0];
      expect(id, START_CITIES[i].en).toBeDefined();
      expect(data.playable).toContain(id);
    }
    for (const d of archiveDates('2026-12-20').filter((x) => x >= START_EPOCH)) {
      const g = newGame(data, 'daily', 'medium', 'daily:' + d);
      expect(g.start).toBe(dailyStart(data, d));
      expect(g.here).toBe(g.start);
      expect(g.candidates).not.toContain(g.start);
    }
  });
});

describe('hider personalities', () => {
  it('dailies before the first personality day keep their hiding spot', () => {
    // recorded before personalities were added (#3 to #5 moved to other cities later, so they are not listed)
    const before: [string, number][] = [['2026-12-04', 4554], ['2026-12-03', 5944], ['2026-12-02', 5956], ['2026-12-01', 5270], ['2026-11-30', 7767], ['2026-11-29', 1989], ['2026-11-25', 213], ['2026-11-24', 1741]];
    for (const [d, hide] of before) {
      const g = newGame(data, 'daily', 'medium', 'daily:' + d);
      expect(g.hide).toBe(hide);
      expect(g.start).toBe(tokyoStation(data));
      expect(g.persona).toBeUndefined();
    }
    expect(PERSONA_EPOCH > '2026-12-04').toBe(true);
  });
  it('every daily from the epoch has a personality, and hides somewhere that suits it', () => {
    const seen = new Set<string>();
    const d = new Date(PERSONA_EPOCH + 'T00:00:00Z');
    for (let i = 0; i < 60; i++) {
      const k = d.toISOString().slice(0, 10);
      const g = newGame(data, 'daily', 'medium', 'daily:' + k);
      expect(g.persona).toBe(dailyPersona(k));
      const p = PERSONAS[g.persona!];
      if (p.fits) expect(p.fits(S[g.hide])).toBe(true);
      seen.add(g.persona!);
      d.setUTCDate(d.getUTCDate() + 1);
    }
    expect(seen.size).toBe(PERSONA_IDS.length);
  });
  it('pools are big enough on every difficulty, with a fallback', () => {
    const pools = { easy: 20000, medium: 2000, hard: 0 };
    for (const [diff, min] of Object.entries(pools)) {
      const pool = data.playable.filter((id) => (S[id].pax ?? 0) >= min);
      for (const id of PERSONA_IDS) {
        const p = personaPool(pool, S, id);
        expect(p.length, `${diff} ${id}`).toBeGreaterThanOrEqual(PERSONA_MIN);
        expect(p.every((x) => pool.includes(x))).toBe(true);
      }
    }
    // the Mountaineer on Easy has fewer than PERSONA_MIN high stations: the highest of the pool instead
    const easy = data.playable.filter((id) => (S[id].pax ?? 0) >= 20000);
    const m = personaPool(easy, S, 'mountaineer');
    const maxOut = Math.max(...easy.filter((x) => !m.includes(x)).map((x) => S[x].elev));
    expect(Math.min(...m.map((x) => S[x].elev))).toBeGreaterThanOrEqual(maxOut);
  });
  it('practice picks a personality from its seed; the Trickster carries an extra veto', () => {
    expect(practicePersona('a')).toBe(practicePersona('a'));
    let n = 0;
    for (let i = 0; i < 40 && n < 1; i++) {
      const g = newGame(data, 'practice', 'medium', 'trick:' + i);
      if (g.persona !== 'trickster') continue;
      n++;
      expect(g.deck.filter((c) => c === 'veto').length).toBe(3);
    }
    expect(n).toBe(1);
  });
  it('the Trickster vetoes a deep cut that the others would answer', () => {
    // find a trickster game, give it a veto, and ask a question that cuts 50–70%
    for (let i = 0; i < 200; i++) {
      const g = newGame(data, 'practice', 'medium', 'tv:' + i);
      if (g.persona !== 'trickster') continue;
      g.hand = ['veto'];
      const qs = buildQuestions(askContext(E, g, shortestTree(E.net, g.here)));
      const q = qs.find((q) => {
        const ans = q.answer(S[g.hide]);
        const keep = g.candidates.filter((c) => q.answer(S[c]) === ans).length;
        const share = 1 - keep / g.candidates.length;
        return share >= 0.52 && share < 0.68;
      });
      if (!q) continue;
      expect(ask(E, g, q).vetoed).toBe(true);
      expect(ask(E, { ...g, persona: 'commuter' }, q).vetoed).toBe(false);
      return;
    }
    throw new Error('no suitable question found');
  });
});

describe('daily board', () => {
  it('reads removal markers only for their own topic', () => {
    expect(removedAt({ id: 'p_abcd1234', gone: true, at: 5 }, 'p_abcd1234')).toBe(5);
    expect(removedAt({ id: 'p_abcd1234', gone: true, at: 5 }, 'p_other123')).toBeNull();
    expect(removedAt({ id: 'p_abcd1234', gone: 'yes', at: 5 }, 'p_abcd1234')).toBeNull();
    expect(removedAt({ id: 'p_abcd1234', name: 'A', final: 100, asks: 1, rides: 1, at: 5 }, 'p_abcd1234')).toBeNull();
    expect(cleanEntry({ id: 'p_abcd1234', gone: true, at: 5 }, 'p_abcd1234', 50)).toBeNull();
  });
  const ok = { id: 'p_abc123', name: 'Dean', color: '#ff6b4a', final: 400, asks: 9, rides: 5, at: 1 };
  it('accepts a good entry and recomputes the medal', () => {
    const e = cleanEntry({ ...ok, medal: 'conductor' }, 'p_abc123', 100)!;
    expect(e.final).toBe(400);
    expect(e.medal).toBe('silver');
  });
  it('rejects implausible or mismatched entries', () => {
    expect(cleanEntry({ ...ok, final: 99 }, ok.id, 100)).toBeNull();
    expect(cleanEntry({ ...ok, final: MAX_FINAL + 1 }, ok.id, 100)).toBeNull();
    expect(cleanEntry({ ...ok, final: 'x' }, ok.id, 100)).toBeNull();
    expect(cleanEntry({ ...ok, final: NaN }, ok.id, 100)).toBeNull();
    expect(cleanEntry({ ...ok, rides: 0 }, ok.id, 100)).toBeNull();
    expect(cleanEntry(ok, 'p_other1', 100)).toBeNull();
    expect(cleanEntry({ ...ok, id: '<script>' }, '<script>', 100)).toBeNull();
    expect(cleanEntry([ok], ok.id, 100)).toBeNull();
    expect(cleanEntry(null, ok.id, 100)).toBeNull();
  });
  it('cleans names and colours', () => {
    expect(cleanName('  a‮b\u0000c  ')).toBe('abc');
    expect(cleanName('x'.repeat(40)).length).toBe(NAME_MAX);
    expect(cleanName(42)).toBe('Anonymous');
    expect(cleanName('​​')).toBe('Anonymous');
    expect(cleanEntry({ ...ok, color: 'red;background:url(x)' }, ok.id, 100)!.color).toBe('#e4f222');
    expect(cleanEntry({ ...ok, asks: 1e9 }, ok.id, 100)!.asks).toBe(300);
  });
  it('ranks and works out the share beaten', () => {
    const es = [300, 200, 500, 400].map((f, i) => cleanEntry({ ...ok, id: 'p_abcd' + i, final: f }, 'p_abcd' + i, 100)!);
    expect(ranked(es).map((e) => e.final)).toEqual([200, 300, 400, 500]);
    expect(beatPercent(es, 'p_abcd0', 300)).toBe(67);
    expect(beatPercent([es[0]], 'p_abcd0', 300)).toBeNull();
  });
});

describe('share card', () => {
  it('summarises the hunt without the hiding station', () => {
    let g = newGame(data, 'daily', 'medium', 'daily:2026-12-10');
    const qs = buildQuestions(askContext(E, g, shortestTree(E.net, g.here)));
    for (const q of qs.slice(0, 4)) g = ask(E, g, q).state;
    const m = marks(g);
    expect(m.length).toBe(4);
    const info = shareInfo(g, S[g.start], finalTime(g), null);
    const t = shareText(info);
    expect(t).toContain('#17');
    expect(t).toContain('hideandseekjapan.com');
    expect(t).not.toContain(S[g.hide].en);
    expect(t).not.toContain(S[g.hide].ja);
    expect(JSON.stringify(info)).not.toContain(S[g.hide].en);
    expect(perfectTime(E, g)).toBeGreaterThan(0);
  });
});

describe('station chimes', () => {
  it('has a different short melody for every region', async () => {
    const { CHIMES } = await import('../../ui/sound');
    expect(CHIMES.length).toBe(data.meta.regions.length);
    const keys = new Set(CHIMES.map((c) => c.base + ':' + c.notes.join(',')));
    expect(keys.size).toBe(CHIMES.length);
    for (const c of CHIMES) expect(c.notes.length * c.beat).toBeLessThan(1.2);
  });
});
