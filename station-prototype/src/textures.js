// Procedural canvas textures (albedo + normal/roughness where it matters). No image files needed.
import * as THREE from 'three';
import { RNG } from './rng.js';

export const JP = '"Noto Sans JP","Hiragino Sans","Yu Gothic","Meiryo","IPAGothic",sans-serif';
const cache = new Map();

export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
export function tex(c, { repeat, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso; t.generateMipmaps = true;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
function memo(key, fn) { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); }

// value-noise helper for organic variation
function noiseField(w, h, rng, scale) {
  const gw = Math.ceil(w / scale) + 2; const gh = Math.ceil(h / scale) + 2;
  const g = Array.from({ length: gw * gh }, () => rng.next());
  const at = (x, y) => {
    const gx = x / scale; const gy = y / scale; const x0 = Math.floor(gx); const y0 = Math.floor(gy);
    const fx = gx - x0; const fy = gy - y0; const sx = fx * fx * (3 - 2 * fx); const sy = fy * fy * (3 - 2 * fy);
    const v = (i, j) => g[((j % gh) * gw + (i % gw))];
    return (v(x0, y0) * (1 - sx) + v(x0 + 1, y0) * sx) * (1 - sy) + (v(x0, y0 + 1) * (1 - sx) + v(x0 + 1, y0 + 1) * sx) * sy;
  };
  return at;
}

// Turn a grey height canvas into a tangent-space normal map
export function normalFrom(hc, strength = 2) {
  const w = hc.width; const h = hc.height; const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const [c, g] = canvas(w, h); const out = g.createImageData(w, h);
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength; const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const len = Math.hypot(dx, dy, 1); const i = (y * w + x) * 4;
    out.data[i] = (-dx / len * 0.5 + 0.5) * 255; out.data[i + 1] = (dy / len * 0.5 + 0.5) * 255; out.data[i + 2] = (1 / len * 0.5 + 0.5) * 255; out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0); return c;
}

function grain(g, w, h, rng, amount, count = w * h * 0.12, size = 2) {
  for (let i = 0; i < count; i++) {
    const v = rng.range(-amount, amount);
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    g.fillRect(rng.next() * w, rng.next() * h, rng.range(0.6, size), rng.range(0.6, size));
  }
}

// ---------- surfaces ----------
export function concrete(base = '#b4b0a6', key = 'conc') {
  return memo('conc' + base + key, () => {
    const S = 512; const rng = new RNG(key); const [c, g] = canvas(S, S); const [hc, hg] = canvas(S, S);
    const n = noiseField(S, S, rng, 64); const n2 = noiseField(S, S, rng, 12);
    const img = g.createImageData(S, S); const himg = hg.createImageData(S, S); const b = new THREE.Color(base);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const v = 0.82 + n(x, y) * 0.22 + (n2(x, y) - 0.5) * 0.08; const i = (y * S + x) * 4;
      img.data[i] = b.r * 255 * v; img.data[i + 1] = b.g * 255 * v; img.data[i + 2] = b.b * 255 * v; img.data[i + 3] = 255;
      const hv = 128 + (n2(x, y) - 0.5) * 60 + rng.range(-14, 14); himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = hv; himg.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0); hg.putImageData(himg, 0, 0);
    // stains and hairline cracks
    for (let i = 0; i < 14; i++) { const r = rng.range(20, 90); const gr = g.createRadialGradient(0, 0, 0, 0, 0, r); gr.addColorStop(0, 'rgba(40,35,25,0.10)'); gr.addColorStop(1, 'rgba(40,35,25,0)'); g.save(); g.translate(rng.next() * S, rng.next() * S); g.fillStyle = gr; g.fillRect(-r, -r, 2 * r, 2 * r); g.restore(); }
    g.strokeStyle = 'rgba(30,28,24,0.35)'; hg.strokeStyle = 'rgba(0,0,0,0.9)';
    for (let i = 0; i < 5; i++) { let x = rng.next() * S; let y = rng.next() * S; g.beginPath(); hg.beginPath(); g.moveTo(x, y); hg.moveTo(x, y); for (let k = 0; k < 14; k++) { x += rng.range(-14, 14); y += rng.range(-14, 14); g.lineTo(x, y); hg.lineTo(x, y); } g.lineWidth = 0.8; hg.lineWidth = 1.2; g.stroke(); hg.stroke(); }
    grain(g, S, S, rng, 0.08);
    return { map: c, normal: normalFrom(hc, 3) };
  });
}

export function tactile() {
  return memo('tactile', () => {
    const S = 128; const [c, g] = canvas(S, S); const [hc, hg] = canvas(S, S); const rng = new RNG('tac');
    g.fillStyle = '#e3b80f'; g.fillRect(0, 0, S, S); hg.fillStyle = '#404040'; hg.fillRect(0, 0, S, S);
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
      const cx = 16 + x * 32; const cy = 16 + y * 32;
      const gr = hg.createRadialGradient(cx, cy, 0, cx, cy, 10); gr.addColorStop(0, '#fff'); gr.addColorStop(0.7, '#bbb'); gr.addColorStop(1, '#404040');
      hg.fillStyle = gr; hg.beginPath(); hg.arc(cx, cy, 10, 0, 7); hg.fill();
      g.fillStyle = '#f0c823'; g.beginPath(); g.arc(cx, cy, 9, 0, 7); g.fill();
    }
    grain(g, S, S, rng, 0.08, 1500);
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.strokeRect(0.5, 0.5, S - 1, S - 1);
    return { map: c, normal: normalFrom(hc, 4) };
  });
}

export function planks(base, key = 'pl', vertical = true, battens = true) {
  return memo('planks' + base + key + vertical + battens, () => {
    const S = 512; const [c, g] = canvas(S, S); const [hc, hg] = canvas(S, S); const rng = new RNG(key);
    const b = new THREE.Color(base); const n = 8; const pw = S / n;
    hg.fillStyle = '#888'; hg.fillRect(0, 0, S, S);
    for (let i = 0; i < n; i++) {
      const f = rng.range(0.82, 1.1); g.fillStyle = `rgb(${b.r * 255 * f},${b.g * 255 * f},${b.b * 255 * f})`;
      const r = vertical ? [i * pw, 0, pw, S] : [0, i * pw, S, pw]; g.fillRect(...r);
      for (let k = 0; k < 26; k++) { // grain lines
        g.strokeStyle = `rgba(0,0,0,${rng.range(0.04, 0.14)})`; g.lineWidth = rng.range(0.5, 1.6); g.beginPath();
        const o = rng.range(2, pw - 2);
        if (vertical) { g.moveTo(i * pw + o, 0); g.bezierCurveTo(i * pw + o + rng.range(-4, 4), S * 0.33, i * pw + o + rng.range(-4, 4), S * 0.66, i * pw + o, S); }
        else { g.moveTo(0, i * pw + o); g.bezierCurveTo(S * 0.33, i * pw + o + rng.range(-4, 4), S * 0.66, i * pw + o + rng.range(-4, 4), S, i * pw + o); }
        g.stroke();
      }
      if (rng.chance(0.35)) { const kx = vertical ? i * pw + rng.range(8, pw - 8) : rng.range(0, S); const ky = vertical ? rng.range(0, S) : i * pw + rng.range(8, pw - 8); g.fillStyle = 'rgba(50,30,15,0.35)'; g.beginPath(); g.ellipse(kx, ky, 4, 9, vertical ? 0 : Math.PI / 2, 0, 7); g.fill(); }
      hg.fillStyle = '#222'; if (vertical) hg.fillRect(i * pw, 0, 2, S); else hg.fillRect(0, i * pw, S, 2);
      g.fillStyle = 'rgba(0,0,0,0.45)'; if (vertical) g.fillRect(i * pw, 0, 2, S); else g.fillRect(0, i * pw, S, 2);
      if (battens && vertical) { g.fillStyle = `rgb(${b.r * 200},${b.g * 200},${b.b * 200})`; g.fillRect(i * pw - 5, 0, 10, S); hg.fillStyle = '#eee'; hg.fillRect(i * pw - 5, 0, 10, S); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(i * pw + 5, 0, 2, S); }
    }
    // weathering toward the bottom
    const wg = g.createLinearGradient(0, S * 0.7, 0, S); wg.addColorStop(0, 'rgba(30,20,10,0)'); wg.addColorStop(1, 'rgba(30,20,10,0.35)'); g.fillStyle = wg; g.fillRect(0, 0, S, S);
    grain(g, S, S, rng, 0.05);
    return { map: c, normal: normalFrom(hc, 2.5) };
  });
}

export function corrugated(base, key = 'cor') {
  return memo('cor' + base + key, () => {
    const S = 512; const [c, g] = canvas(S, S); const [hc, hg] = canvas(S, S); const rng = new RNG(key);
    const b = new THREE.Color(base);
    for (let x = 0; x < S; x++) {
      const w = Math.sin((x / S) * Math.PI * 2 * 16); const f = 0.85 + w * 0.12;
      g.fillStyle = `rgb(${b.r * 255 * f},${b.g * 255 * f},${b.b * 255 * f})`; g.fillRect(x, 0, 1, S);
      const hv = 128 + w * 110; hg.fillStyle = `rgb(${hv},${hv},${hv})`; hg.fillRect(x, 0, 1, S);
    }
    for (let i = 0; i < 40; i++) { // rust streaks running down
      const x = rng.next() * S; const y = rng.next() * S * 0.6; const len = rng.range(40, 260);
      const gr = g.createLinearGradient(0, y, 0, y + len); gr.addColorStop(0, 'rgba(120,60,25,0.45)'); gr.addColorStop(1, 'rgba(120,60,25,0)');
      g.fillStyle = gr; g.fillRect(x, y, rng.range(2, 6), len);
    }
    grain(g, S, S, rng, 0.06);
    return { map: c, normal: normalFrom(hc, 1.5) };
  });
}

export function ballast() {
  return memo('ballast', () => {
    const S = 512; const [c, g] = canvas(S, S); const [hc, hg] = canvas(S, S); const rng = new RNG('bal');
    g.fillStyle = '#6d6a63'; g.fillRect(0, 0, S, S); hg.fillStyle = '#222'; hg.fillRect(0, 0, S, S);
    for (let i = 0; i < 2600; i++) {
      const x = rng.next() * S; const y = rng.next() * S; const r = rng.range(3, 8); const v = rng.int(70, 160); const tint = rng.int(-10, 12);
      g.fillStyle = `rgb(${v + tint},${v},${v - tint})`; g.beginPath(); g.ellipse(x, y, r, r * rng.range(0.6, 1), rng.range(0, 3), 0, 7); g.fill();
      const gr = hg.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#333'); hg.fillStyle = gr; hg.beginPath(); hg.arc(x, y, r, 0, 7); hg.fill();
    }
    // rust dust near the rails
    g.fillStyle = 'rgba(110,60,30,0.18)'; g.fillRect(0, 0, S, S);
    return { map: c, normal: normalFrom(hc, 3) };
  });
}

export function gravel(base = '#8a857a', key = 'grav') {
  return memo('grav' + base + key, () => {
    const S = 512; const [c, g] = canvas(S, S); const [hc, hg] = canvas(S, S); const rng = new RNG(key);
    g.fillStyle = base; g.fillRect(0, 0, S, S); hg.fillStyle = '#555'; hg.fillRect(0, 0, S, S);
    for (let i = 0; i < 9000; i++) { const x = rng.next() * S; const y = rng.next() * S; const r = rng.range(0.8, 3); const v = rng.int(-40, 40); const bc = new THREE.Color(base); g.fillStyle = `rgb(${bc.r * 255 + v},${bc.g * 255 + v},${bc.b * 255 + v})`; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); hg.fillStyle = `rgb(${150 + v},${150 + v},${150 + v})`; hg.beginPath(); hg.arc(x, y, r, 0, 7); hg.fill(); }
    return { map: c, normal: normalFrom(hc, 2) };
  });
}

export function groundDetail() {
  return memo('ground', () => {
    const S = 512; const [c, g] = canvas(S, S); const rng = new RNG('gd'); const n = noiseField(S, S, rng, 48);
    const img = g.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const v = 0.75 + n(x, y) * 0.35 + rng.range(-0.06, 0.06); const i = (y * S + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.min(255, v * 255); img.data[i + 3] = 255; }
    g.putImageData(img, 0, 0);
    return c;
  });
}

// ---------- signs ----------
// JR-style station name sign (駅名標): kana over kanji, romaji, line band with neighbours, town/prefecture
export function stationSign(info, line) {
  const [c, g] = canvas(1536, 560);
  g.fillStyle = '#fbfbf7'; g.fillRect(0, 0, 1536, 560);
  g.fillStyle = '#555'; g.font = `500 32px ${JP}`; g.textAlign = 'left'; g.fillText(info.town, 40, 58);
  g.textAlign = 'center'; g.fillStyle = '#1a1a1a';
  g.font = `700 64px ${JP}`; g.fillText(info.kana, 768, 112);
  g.font = `700 200px ${JP}`; g.fillText(info.ja, 768, 300);
  g.font = `500 54px ${JP}`; g.fillStyle = '#222'; g.fillText(info.roman, 768, 372);
  g.fillStyle = line.color; g.fillRect(0, 412, 1536, 148);
  g.fillStyle = '#fff';
  const side = (s, x, align) => { if (!s) return; g.textAlign = align; g.font = `700 60px ${JP}`; g.fillText(s.ja, x, 482); g.font = `500 34px ${JP}`; g.fillText(s.roman, x, 528); };
  side(info.prev, 104, 'left'); side(info.next, 1432, 'right');
  g.beginPath(); if (info.prev) { g.moveTo(30, 486); g.lineTo(78, 448); g.lineTo(78, 524); } if (info.next) { g.moveTo(1506, 486); g.lineTo(1458, 448); g.lineTo(1458, 524); } g.fill();
  g.font = `500 30px ${JP}`; g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillText(`${line.ja}  ${line.en}`, 768, 530);
  // JR mark
  g.fillStyle = line.color; g.font = `900 46px Inter,${JP}`; g.textAlign = 'right'; g.fillText('JR', 1490, 64);
  return tex(c);
}

export function textBoard(lines, { w = 512, h = 160, bg = '#1d2a3a', fg = '#fff', border, font = JP, vertical = false } = {}) {
  const [c, g] = canvas(w, h);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  if (border) { g.strokeStyle = border; g.lineWidth = Math.max(6, w / 60); g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (vertical) {
    const chars = [...lines[0].t]; const sz = lines[0].size; g.font = `700 ${sz}px ${font}`; g.fillStyle = lines[0].color || fg;
    const total = chars.length * sz * 1.1; chars.forEach((ch, i) => g.fillText(ch, w / 2, h / 2 - total / 2 + sz * 0.55 + i * sz * 1.1));
  } else {
    const step = h / (lines.length + 1);
    lines.forEach((l, i) => { g.font = `${l.weight || 700} ${l.size || 48}px ${font}`; g.fillStyle = l.color || fg; g.fillText(l.t, w / 2, step * (i + 1) + (l.dy || 0)); });
  }
  return tex(c);
}

export function vendingFront(color, seed) {
  const [c, g] = canvas(512, 1024); const rng = new RNG(seed);
  g.fillStyle = color; g.fillRect(0, 0, 512, 1024);
  // header
  g.fillStyle = 'rgba(255,255,255,0.92)'; g.fillRect(24, 22, 464, 70); g.fillStyle = color; g.font = `900 44px ${JP}`; g.textAlign = 'center'; g.fillText('つめた〜い  あったか〜い', 256, 72);
  // display window
  g.fillStyle = '#eef4f6'; g.fillRect(24, 110, 464, 470);
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 6; i++) {
      const x = 36 + i * 75; const y = 124 + row * 152; const hot = row === 2 && i < 3;
      const hue = rng.int(0, 360); const bottle = rng.chance(0.45);
      g.fillStyle = `hsl(${hue},${rng.int(45, 85)}%,${rng.int(30, 55)}%)`;
      if (bottle) { g.beginPath(); g.roundRect(x + 16, y + 30, 32, 80, 6); g.fill(); g.fillRect(x + 25, y + 12, 14, 22); g.fillStyle = '#fff'; g.fillRect(x + 24, y + 8, 16, 7); g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(x + 16, y + 56, 32, 20); }
      else { g.beginPath(); g.roundRect(x + 14, y + 36, 36, 74, 5); g.fill(); g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(x + 19, y + 42, 6, 62); g.fillStyle = '#c9c9c9'; g.fillRect(x + 14, y + 32, 36, 6); }
      g.fillStyle = '#111'; g.fillRect(x + 6, y + 118, 52, 18); g.fillStyle = hot ? '#ff5a3c' : '#5ad1ff'; g.font = `700 15px Inter`; g.fillText(rng.pick(['¥130', '¥140', '¥160', '¥180', '¥110']), x + 32, y + 132);
      g.fillStyle = hot ? '#e33' : '#1a7cff'; g.fillRect(x + 22, y + 140, 20, 6);
    }
  }
  // lower panel
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(24, 600, 464, 2);
  g.fillStyle = '#222'; g.beginPath(); g.roundRect(330, 620, 140, 190, 10); g.fill();
  g.fillStyle = '#7cff9a'; g.font = '700 26px Inter'; g.fillText('000', 400, 670); g.fillStyle = '#999'; g.fillRect(380, 700, 40, 8); g.fillRect(360, 740, 80, 30);
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.font = `700 30px ${JP}`; g.fillText('IC', 160, 700); g.beginPath(); g.arc(160, 690, 46, 0, 7); g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke();
  g.fillStyle = '#111'; g.beginPath(); g.roundRect(40, 870, 432, 110, 10); g.fill(); g.fillStyle = '#2a2a2a'; g.fillRect(56, 886, 400, 78);
  g.fillStyle = 'rgba(255,255,255,0.6)'; g.font = `500 22px ${JP}`; g.fillText('取出口', 256, 932);
  return tex(c);
}

export function poster(seed, title, sub) {
  const [c, g] = canvas(360, 512); const rng = new RNG(seed);
  const hue = rng.int(0, 360);
  const gr = g.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, `hsl(${hue},60%,70%)`); gr.addColorStop(1, `hsl(${(hue + 40) % 360},60%,45%)`);
  g.fillStyle = gr; g.fillRect(0, 0, 360, 512);
  g.fillStyle = `hsla(${(hue + 180) % 360},50%,30%,0.85)`; g.beginPath(); g.moveTo(0, 360); g.lineTo(120, 220); g.lineTo(210, 300); g.lineTo(300, 180); g.lineTo(360, 260); g.lineTo(360, 400); g.lineTo(0, 400); g.fill();
  g.fillStyle = '#fff'; g.fillRect(0, 400, 360, 112);
  g.fillStyle = '#222'; g.font = `700 40px ${JP}`; g.textAlign = 'center'; g.fillText(title, 180, 452); g.font = `500 20px ${JP}`; g.fillStyle = '#666'; g.fillText(sub, 180, 488);
  return tex(c);
}

export function timetable(info, line, seed) {
  const [c, g] = canvas(512, 720); const rng = new RNG(seed);
  g.fillStyle = '#fff'; g.fillRect(0, 0, 512, 720);
  g.fillStyle = line.color; g.fillRect(0, 0, 512, 96);
  g.fillStyle = '#fff'; g.font = `700 38px ${JP}`; g.textAlign = 'center'; g.fillText(`${info.ja}駅 時刻表`, 256, 52); g.font = `500 20px ${JP}`; g.fillText(`${line.ja} ${line.en}`, 256, 82);
  g.fillStyle = '#222'; g.font = `700 22px ${JP}`; g.fillText(`${info.southDir}方面`, 120, 130); g.fillText(`${info.northDir}方面`, 392, 130);
  for (let h = 5; h <= 22; h++) {
    const y = 150 + (h - 5) * 31;
    g.fillStyle = h % 2 ? '#f3f3ef' : '#fff'; g.fillRect(0, y, 512, 31);
    g.fillStyle = '#e8e6dd'; g.fillRect(226, y, 60, 31); g.fillStyle = '#111'; g.font = `700 20px Inter`; g.fillText(String(h), 256, y + 22);
    g.font = '500 19px Inter';
    if (rng.chance(0.45)) g.fillText(String(rng.int(0, 59)).padStart(2, '0'), 120, y + 22);
    if (rng.chance(0.45)) g.fillText(String(rng.int(0, 59)).padStart(2, '0'), 392, y + 22);
  }
  return tex(c);
}

export function radialGlow(color = '#ffffff') {
  return memo('glow' + color, () => {
    const [c, g] = canvas(128, 128); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, color); gr.addColorStop(0.25, color + 'aa'); gr.addColorStop(1, color + '00');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return tex(c);
  });
}

export function powerCardFace(p) {
  const [c, g] = canvas(256, 360);
  g.fillStyle = '#0c0a08'; g.beginPath(); g.roundRect(0, 0, 256, 360, 18); g.fill();
  g.fillStyle = '#e4f222'; g.beginPath(); g.roundRect(10, 10, 236, 340, 12); g.fill();
  g.fillStyle = '#0c0a08'; g.font = '700 120px Inter'; g.textAlign = 'center'; g.fillText(p.icon, 128, 190);
  g.font = `700 30px ${JP}`; g.fillText(p.ja, 128, 270);
  return tex(c);
}
