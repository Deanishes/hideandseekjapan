import type { GameData, Line } from './data';

/**
 * Travel-time model (not a timetable):
 *  - boarding a line costs half its modelled headway (line.wait)
 *  - riding costs the edge minutes (distance / modelled speed + dwell)
 *  - getting off costs TRANSFER_MIN (platform change / exit)
 *  - staying on through a line boundary of the same operator (conventional),
 *    or Shinkansen -> Shinkansen, costs THROUGH_MIN and no new wait
 *  - walking transfers between nearby stations of different names
 * Penalties (curses) are applied by the caller.
 */
export const TRANSFER_MIN = 4;
export const THROUGH_MIN = 2;

export interface Leg {
  line: number; // -1 = walk
  from: number;
  to: number;
  minutes: number; // ride or walk minutes (excluding wait)
  wait: number;
  stops: number;
}

export interface Journey {
  to: number;
  minutes: number;
  waitMinutes: number;
  legs: Leg[];
  path: number[]; // every station passed, in order
}

export interface Network {
  // CSR-ish adjacency per (station,line) state
  lineAdj: Map<number, { to: number; min: number }[]>[]; // per line: station -> neighbours
  linesAt: number[][];
  walks: { to: number; min: number }[][];
  lines: Line[];
}

export function buildNetwork(d: GameData): Network {
  const n = d.stations.length;
  const linesAt: number[][] = Array.from({ length: n }, () => []);
  const lineAdj = d.lines.map((L) => {
    const m = new Map<number, { to: number; min: number }[]>();
    const add = (a: number, b: number, min: number) => {
      let arr = m.get(a);
      if (!arr) m.set(a, (arr = []));
      arr.push({ to: b, min });
    };
    for (const [a, b, min] of L.edges) {
      add(a, b, min);
      add(b, a, min);
    }
    for (const s of m.keys()) linesAt[s].push(L.id);
    return m;
  });
  const walks: { to: number; min: number }[][] = Array.from({ length: n }, () => []);
  for (const [a, b, min] of d.walks) {
    walks[a].push({ to: b, min });
    walks[b].push({ to: a, min });
  }
  return { lineAdj, linesAt, walks, lines: d.lines };
}

function throughOk(a: Line, b: Line): boolean {
  const sa = a.mode === 'shinkansen';
  const sb = b.mode === 'shinkansen';
  if (sa && sb) return true;
  return !sa && !sb && a.opJa === b.opJa;
}

// Binary heap keyed by number
class Heap {
  k: number[] = [];
  v: number[] = [];
  push(key: number, val: number) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop(): [number, number] | null {
    const k = this.k, v = this.v;
    if (!k.length) return null;
    const rk = k[0], rv = v[0];
    const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return [rk, rv];
  }
}

export interface Tree {
  origin: number;
  /** best arrival minutes per station (on foot at the station) */
  time: Float64Array;
  /** total waiting minutes contained in time[] */
  waitPart: Float64Array;
  /** back-pointers per state */
  prev: Map<number, number>;
  stateOf: Int32Array; // best foot state per station
  L: number;
}

// state encoding: station * (L+1) + (line+1); line=-1 -> on foot
export function shortestTree(net: Network, origin: number, waitFactor = 1): Tree {
  const nS = net.linesAt.length;
  const L = net.lines.length;
  const W = L + 1;
  const dist = new Map<number, number>();
  const waitAcc = new Map<number, number>();
  const prev = new Map<number, number>();
  const time = new Float64Array(nS).fill(Infinity);
  const waitPart = new Float64Array(nS);
  const stateOf = new Int32Array(nS).fill(-1);
  const h = new Heap();
  const s0 = origin * W;
  dist.set(s0, 0);
  waitAcc.set(s0, 0);
  h.push(0, s0);
  const relax = (from: number, to: number, nd: number, nw: number) => {
    const cur = dist.get(to);
    if (cur === undefined || nd < cur - 1e-9) {
      dist.set(to, nd);
      waitAcc.set(to, nw);
      prev.set(to, from);
      h.push(nd, to);
    }
  };
  for (;;) {
    const top = h.pop();
    if (!top) break;
    const [d, st] = top;
    if (d > (dist.get(st) ?? Infinity) + 1e-9) continue;
    const s = Math.floor(st / W);
    const line = (st % W) - 1;
    const w = waitAcc.get(st) ?? 0;
    if (line === -1) {
      if (d < time[s]) {
        time[s] = d;
        waitPart[s] = w;
        stateOf[s] = st;
      }
      for (const l of net.linesAt[s]) {
        const wt = net.lines[l].wait * waitFactor;
        relax(st, s * W + l + 1, d + wt, w + wt);
      }
      for (const e of net.walks[s]) relax(st, e.to * W, d + e.min, w);
    } else {
      // get off
      relax(st, s * W, d + (s === origin ? 0 : TRANSFER_MIN), w);
      // through-run onto another line
      const Lc = net.lines[line];
      for (const l2 of net.linesAt[s]) {
        if (l2 !== line && throughOk(Lc, net.lines[l2])) relax(st, s * W + l2 + 1, d + THROUGH_MIN, w);
      }
      const nb = net.lineAdj[line].get(s);
      if (nb) for (const e of nb) relax(st, e.to * W + line + 1, d + e.min, w);
    }
  }
  // arriving on foot at a station includes the TRANSFER_MIN for alighting; fine for game purposes.
  return { origin, time, waitPart, prev, stateOf, L };
}

export function journeyTo(net: Network, tree: Tree, to: number): Journey | null {
  if (!isFinite(tree.time[to])) return null;
  const W = tree.L + 1;
  const states: number[] = [];
  let st = tree.stateOf[to];
  while (st !== undefined && st !== tree.origin * W) {
    states.push(st);
    const p = tree.prev.get(st);
    if (p === undefined) break;
    st = p;
  }
  states.push(tree.origin * W);
  states.reverse();
  const legs: Leg[] = [];
  const path: number[] = [tree.origin];
  let cur: Leg | null = null;
  let pendingWait = 0;
  for (let i = 1; i < states.length; i++) {
    const a = states[i - 1], b = states[i];
    const sa = Math.floor(a / W), sb = Math.floor(b / W);
    const la = (a % W) - 1, lb = (b % W) - 1;
    if (sb !== sa) path.push(sb);
    if (la === -1 && lb === -1 && sa !== sb) {
      // walk
      const e = net.walks[sa].find((x) => x.to === sb)!;
      legs.push({ line: -1, from: sa, to: sb, minutes: e.min, wait: 0, stops: 0 });
      cur = null;
    } else if (la === -1 && lb >= 0) {
      pendingWait = net.lines[lb].wait;
      cur = null;
    } else if (la >= 0 && lb >= 0 && la === lb && sa !== sb) {
      const e = net.lineAdj[la].get(sa)!.find((x) => x.to === sb)!;
      if (!cur || cur.line !== la) {
        cur = { line: la, from: sa, to: sb, minutes: 0, wait: pendingWait, stops: 0 };
        pendingWait = 0;
        legs.push(cur);
      }
      cur.to = sb;
      cur.minutes += e.min;
      cur.stops += 1;
    } else if (la >= 0 && lb >= 0 && la !== lb) {
      // through running: continue as a new leg without wait
      cur = null;
      pendingWait = 0;
    }
  }
  return { to, minutes: tree.time[to], waitMinutes: tree.waitPart[to], legs, path };
}
