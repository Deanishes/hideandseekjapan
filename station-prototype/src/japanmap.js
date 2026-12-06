// Canvas map of Japan drawn from the main game's prefecture, rail and station data.
// Used for the route map (pan, zoom, pick a station) and for the ride view (animated train).
const LON0 = 137; const LAT0 = 36; const KX = Math.cos(LAT0 * Math.PI / 180);
export const proj = (lon, lat) => [(lon - LON0) * KX, -(lat - LAT0)];

export class JapanMap {
  constructor(canvas, D, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.D = D; this.opts = opts;
    this.center = [0, 0]; this.zoom = 60; this.state = {}; this.anim = null;
    this.pts = D.stations.map((s) => proj(s.lon, s.lat));
    this.prefPaths = D.prefShapes.map((p) => ({ p: p.p, rings: p.rings.map((r) => r.map(([x, y]) => proj(x, y))) }));
    this.rail = D.rail.map((r) => ({ l: r.l, m: r.m, c: r.c.map(([x, y]) => proj(x, y)) }));
    if (opts.interactive) this.bind();
    this.resize();
  }
  resize() {
    const r = this.c.getBoundingClientRect(); const dpr = Math.min(devicePixelRatio, 2);
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.c.width = Math.round(this.w * dpr); this.c.height = Math.round(this.h * dpr); this.dpr = dpr; this.draw();
  }
  toScreen([x, y]) { return [(x - this.center[0]) * this.zoom + this.w / 2, (y - this.center[1]) * this.zoom + this.h / 2]; }
  toMap(sx, sy) { return [(sx - this.w / 2) / this.zoom + this.center[0], (sy - this.h / 2) / this.zoom + this.center[1]]; }
  lookAt(lon, lat, zoom) { this.center = proj(lon, lat); if (zoom) this.zoom = zoom; this.draw(); }
  flyTo(lon, lat, zoom, ms = 900) {
    const from = { c: this.center.slice(), z: this.zoom }; const to = { c: proj(lon, lat), z: zoom }; const t0 = performance.now();
    const step = (now) => {
      const u = Math.min((now - t0) / ms, 1); const e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
      const lz = Math.exp(Math.log(from.z) + (Math.log(to.z) - Math.log(from.z)) * e);
      this.center = [from.c[0] + (to.c[0] - from.c[0]) * e, from.c[1] + (to.c[1] - from.c[1]) * e]; this.zoom = lz; this.draw();
      if (u < 1) this.anim = requestAnimationFrame(step);
    };
    cancelAnimationFrame(this.anim); this.anim = requestAnimationFrame(step);
  }
  fitJapan() { this.flyTo(137.5, 37.6, Math.min(this.w / 26, this.h / 22)); }

  bind() {
    const c = this.c; const ptrs = new Map(); let moved = 0; let pinch = null;
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.offsetX, e.offsetY]); moved = 0; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: this.zoom }; } });
    c.addEventListener('pointermove', (e) => {
      if (!ptrs.has(e.pointerId)) { this.hover(e.offsetX, e.offsetY); return; }
      const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, [e.offsetX, e.offsetY]);
      if (ptrs.size === 2 && pinch) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); this.zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (pinch.z * d / pinch.d) / this.zoom); return; }
      const dx = e.offsetX - prev[0]; const dy = e.offsetY - prev[1]; moved += Math.abs(dx) + Math.abs(dy);
      this.center[0] -= dx / this.zoom; this.center[1] -= dy / this.zoom; this.draw();
    });
    const up = (e) => { if (ptrs.has(e.pointerId) && ptrs.size === 1 && moved < 6) this.click(e.offsetX, e.offsetY); ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', (e) => ptrs.delete(e.pointerId));
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  }
  zoomAt(sx, sy, f) {
    const before = this.toMap(sx, sy); this.zoom = Math.min(Math.max(this.zoom * f, 12), 9000);
    const after = this.toMap(sx, sy); this.center[0] += before[0] - after[0]; this.center[1] += before[1] - after[1]; this.draw();
  }
  nearest(sx, sy, maxPx = 14) {
    const st = this.state; let best = null; let bd = maxPx;
    for (const id of st.demoIds || []) { const s = this.D.byId.get(id); const [x, y] = this.toScreen(proj(s.lon, s.lat)); const d = Math.hypot(x - sx, y - sy) - 6; if (d < bd) { bd = d; best = s; } }
    if (best) return best;
    if (this.zoom < 120) return null; // too far out to pick single stations
    this.D.stations.forEach((s, i) => { const [x, y] = this.toScreen(this.pts[i]); const d = Math.hypot(x - sx, y - sy); if (d < bd) { bd = d; best = s; } });
    return best;
  }
  click(sx, sy) { const s = this.nearest(sx, sy); this.opts.onPick && this.opts.onPick(s); }
  hover(sx, sy) { const s = this.nearest(sx, sy, 10); this.c.style.cursor = s ? 'pointer' : 'grab'; if ((s && s.id) !== (this.state.hover && this.state.hover.id)) { this.state.hover = s; this.draw(); } }
  set(st) { Object.assign(this.state, st); this.draw(); }

  draw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = null; this.render(); });
  }
  render() {
    const g = this.g; const st = this.state; const z = this.zoom; const D = this.D;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = '#c9d8dc'; g.fillRect(0, 0, this.w, this.h);
    // graticule
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1; g.setLineDash([2, 6]);
    for (let lon = 122; lon <= 150; lon += 2) { const [x] = this.toScreen(proj(lon, 36)); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, this.h); g.stroke(); }
    for (let lat = 24; lat <= 46; lat += 2) { const [, y] = this.toScreen(proj(137, lat)); g.beginPath(); g.moveTo(0, y); g.lineTo(this.w, y); g.stroke(); }
    g.setLineDash([]);
    // prefectures
    const regionOut = st.regionOut || null;
    for (const p of this.prefPaths) {
      g.beginPath();
      for (const ring of p.rings) ring.forEach((pt, i) => { const [x, y] = this.toScreen(pt); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.fillStyle = st.prefTint && st.prefTint[p.p] === 0 ? '#e7e2d3' : '#f6f2e6'; g.fill();
      g.strokeStyle = '#bdb5a2'; g.lineWidth = z > 200 ? 1.2 : 0.7; g.stroke();
    }
    void regionOut;
    // rail lines
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(70,64,56,0.55)'; g.lineWidth = z > 400 ? 1.6 : z > 120 ? 1 : 0.5;
    g.beginPath();
    for (const r of this.rail) r.c.forEach((pt, i) => { const [x, y] = this.toScreen(pt); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.stroke();
    if (st.lineId != null) {
      g.strokeStyle = st.lineColor || '#0072bc'; g.lineWidth = z > 400 ? 6 : 3.5; g.beginPath();
      for (const r of this.rail) if (r.l === st.lineId) r.c.forEach((pt, i) => { const [x, y] = this.toScreen(pt); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.stroke();
    }
    // stations: ruled out first (faint), then still possible (red)
    const alive = st.alive; const rOut = z > 600 ? 2.2 : z > 150 ? 1.4 : 0.9; const rIn = z > 600 ? 3.6 : z > 150 ? 2.2 : 1.3;
    if (alive) {
      g.fillStyle = 'rgba(120,112,98,0.35)';
      g.beginPath();
      D.stations.forEach((s, i) => { if (alive.has(s.id)) return; const [x, y] = this.toScreen(this.pts[i]); if (x < -5 || y < -5 || x > this.w + 5 || y > this.h + 5) return; g.moveTo(x + rOut, y); g.arc(x, y, rOut, 0, 6.283); });
      g.fill();
      g.fillStyle = '#d62828'; g.beginPath();
      D.stations.forEach((s, i) => { if (!alive.has(s.id)) return; const [x, y] = this.toScreen(this.pts[i]); if (x < -5 || y < -5 || x > this.w + 5 || y > this.h + 5) return; g.moveTo(x + rIn, y); g.arc(x, y, rIn, 0, 6.283); });
      g.fill();
    }
    // route being ridden
    if (st.route) {
      g.strokeStyle = '#0c0a08'; g.lineWidth = 9; g.beginPath(); st.route.forEach((pt, i) => { const [x, y] = this.toScreen(pt); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke();
      g.strokeStyle = '#e4f222'; g.lineWidth = 5; g.beginPath();
      const n = Math.max(1, Math.floor(st.route.length * (st.progress ?? 1)));
      st.route.slice(0, n + 1).forEach((pt, i) => { const [x, y] = this.toScreen(pt); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke();
    }
    // labelled stations: the demo stations, the current one, the selection
    const label = (s, txt, sub, color, big) => {
      const [x, y] = this.toScreen(proj(s.lon, s.lat)); const r = big ? 9 : 6;
      g.fillStyle = '#fff'; g.strokeStyle = color; g.lineWidth = 4; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill(); g.stroke();
      if (!txt) return;
      g.font = '700 15px "Noto Sans JP",Inter,sans-serif'; const tw = Math.max(g.measureText(txt).width, sub ? (g.font = '500 11px Inter,sans-serif', g.measureText(sub).width) : 0);
      const bx = x + 14; const by = y - 22; const bh = sub ? 38 : 24;
      g.fillStyle = 'rgba(251,250,243,0.95)'; g.strokeStyle = '#0c0a08'; g.lineWidth = 1.5; g.beginPath(); g.roundRect(bx, by, tw + 16, bh, 7); g.fill(); g.stroke();
      g.fillStyle = '#0c0a08'; g.font = '700 15px "Noto Sans JP",Inter,sans-serif'; g.fillText(txt, bx + 8, by + 17);
      if (sub) { g.font = '500 11px Inter,sans-serif'; g.fillStyle = '#555'; g.fillText(sub, bx + 8, by + 31); }
    };
    for (const id of st.demoIds || []) { const s = D.byId.get(id); if (st.here && s.id === st.here.id) continue; if (st.selected && s.id === st.selected.id) continue; label(s, z > 90 ? s.ja : null, z > 90 ? st.demoSub?.(s) : null, st.lineColor || '#0072bc', false); }
    if (st.hover && (!st.selected || st.hover.id !== st.selected.id)) label(st.hover, st.hover.ja, st.hover.en, '#0c0a08', false);
    if (st.selected) label(st.selected, st.selected.ja, st.selected.en, '#e4b400', true);
    if (st.here) {
      const [x, y] = this.toScreen(proj(st.here.lon, st.here.lat)); const t = performance.now() / 1000;
      g.strokeStyle = 'rgba(214,40,40,0.5)'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 12 + (t % 1.2) * 14, 0, 6.283); g.stroke();
      label(st.here, z > 60 ? `${st.here.ja} 現在地` : null, z > 60 ? 'You are here' : null, '#d62828', true);
      if (st.pulse) this.draw();
    }
    if (st.train) {
      const [x, y] = this.toScreen(st.train);
      g.fillStyle = '#0c0a08'; g.beginPath(); g.roundRect(x - 16, y - 11, 32, 22, 6); g.fill();
      g.fillStyle = st.lineColor || '#0072bc'; g.fillRect(x - 12, y + 2, 24, 4); g.fillStyle = '#e4f222'; g.fillRect(x - 11, y - 7, 9, 7); g.fillRect(x + 2, y - 7, 9, 7);
    }
    // scale bar
    const kmPx = z / 111; let km = 1; for (const k of [1, 2, 5, 10, 20, 50, 100, 200, 500]) if (k * kmPx < 140) km = k;
    g.fillStyle = '#0c0a08'; g.fillRect(16, this.h - 22, km * kmPx, 4); g.font = '600 12px Inter,sans-serif'; g.fillText(`${km} km`, 16, this.h - 28);
  }

  // polyline of a rail line between two stations (for the ride animation)
  routeBetween(lineId, a, b) {
    const A = proj(a.lon, a.lat); const B = proj(b.lon, b.lat); let best = null;
    for (const r of this.rail) {
      if (r.l !== lineId) continue;
      let ia = 0; let ib = 0; let da = Infinity; let db = Infinity;
      r.c.forEach((p, i) => { const d1 = Math.hypot(p[0] - A[0], p[1] - A[1]); const d2 = Math.hypot(p[0] - B[0], p[1] - B[1]); if (d1 < da) { da = d1; ia = i; } if (d2 < db) { db = d2; ib = i; } });
      const score = da + db; if (!best || score < best.score) best = { score, r, ia, ib };
    }
    if (!best || best.score > 0.05) return [A, B];
    const { r, ia, ib } = best; const seg = ia <= ib ? r.c.slice(ia, ib + 1) : r.c.slice(ib, ia + 1).reverse();
    return [A, ...seg, B];
  }
}

export function pointAlong(route, u) {
  const lens = []; let total = 0;
  for (let i = 1; i < route.length; i++) { const l = Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]); lens.push(l); total += l; }
  let d = u * total;
  for (let i = 0; i < lens.length; i++) { if (d <= lens[i]) { const t = lens[i] ? d / lens[i] : 0; return [route[i][0] + (route[i + 1][0] - route[i][0]) * t, route[i][1] + (route[i + 1][1] - route[i][1]) * t]; } d -= lens[i]; }
  return route[route.length - 1];
}
