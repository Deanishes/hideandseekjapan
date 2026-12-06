// Canvas-drawn textures: every sign, board and surface is generated, so nothing needs hand-made art
// to swap station names, line colours or themes.
import * as THREE from '../lib/three.module.min.js';
import { RNG } from './rng.js';
import { departuresAt, fmtTime } from './world.js';

const JP_FONT = '"Noto Sans JP","Hiragino Sans","Yu Gothic","Meiryo","IPAGothic",sans-serif';
const SERIF = 'Georgia,"Times New Roman",serif';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, repeat, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
function shade(hex, f) {
  const c = new THREE.Color(hex); c.multiplyScalar(f); return '#' + c.getHexString();
}

export function speckle(base, amount, repeat, seed = 'speck', size = 256) {
  const [c, g] = canvas(size, size); const r = new RNG(seed);
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  for (let i = 0; i < size * size * 0.08; i++) {
    const v = r.range(-amount, amount);
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    g.fillRect(r.int(0, size), r.int(0, size), r.int(1, 3), r.int(1, 3));
  }
  return tex(c, repeat);
}

export function planks(base, repeat, vertical = false, seed = 'planks') {
  const [c, g] = canvas(256, 256); const r = new RNG(seed);
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) {
    g.fillStyle = shade(base, r.range(0.82, 1.12));
    if (vertical) g.fillRect(i * 32, 0, 31, 256); else g.fillRect(0, i * 32, 256, 31);
    g.strokeStyle = 'rgba(0,0,0,0.12)';
    for (let k = 0; k < 6; k++) { g.beginPath(); const o = r.range(0, 32); if (vertical) { g.moveTo(i * 32 + o, 0); g.bezierCurveTo(i * 32 + o + 3, 80, i * 32 + o - 3, 170, i * 32 + o, 256); } else { g.moveTo(0, i * 32 + o); g.bezierCurveTo(80, i * 32 + o + 3, 170, i * 32 + o - 3, 256, i * 32 + o); } g.stroke(); }
  }
  g.fillStyle = 'rgba(0,0,0,0.35)';
  for (let i = 0; i < 8; i++) { if (vertical) g.fillRect(i * 32 + 31, 0, 1, 256); else g.fillRect(0, i * 32 + 31, 256, 1); }
  return tex(c, repeat);
}

export function corrugated(base, repeat) {
  const [c, g] = canvas(128, 128);
  const grd = g.createLinearGradient(0, 0, 16, 0);
  grd.addColorStop(0, shade(base, 0.8)); grd.addColorStop(0.5, shade(base, 1.15)); grd.addColorStop(1, shade(base, 0.8));
  for (let x = 0; x < 128; x += 16) { g.save(); g.translate(x, 0); g.fillStyle = grd; g.fillRect(0, 0, 16, 128); g.restore(); }
  return tex(c, repeat);
}

export function tactile(repeat) {
  const [c, g] = canvas(64, 64);
  g.fillStyle = '#e8c21a'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#f7d93a';
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) { g.beginPath(); g.arc(8 + x * 16, 8 + y * 16, 4.5, 0, 7); g.fill(); }
  return tex(c, repeat);
}

export function sleepersTex(repeat, theme) {
  // ballast with sleepers painted on, used for the scrolling trip scene
  const [c, g] = canvas(256, 128); const r = new RNG('ballast');
  g.fillStyle = theme === 'fantasy' ? '#5d5a50' : '#77746d'; g.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${r.int(40, 200)},${r.int(40, 190)},${r.int(40, 180)},0.5)`; g.fillRect(r.int(0, 256), r.int(0, 128), 2, 2); }
  g.fillStyle = theme === 'fantasy' ? '#4a3424' : '#5b4a3c';
  for (let x = 0; x < 256; x += 32) g.fillRect(x + 4, 14, 14, 100);
  g.fillStyle = '#9aa0a4'; g.fillRect(0, 40, 256, 5); g.fillRect(0, 83, 256, 5);
  return tex(c, repeat);
}

export function paddyTex(repeat, seed) {
  const [c, g] = canvas(256, 256); const r = new RNG(seed);
  g.fillStyle = '#5f7f6a'; g.fillRect(0, 0, 256, 256);
  for (let y = 4; y < 256; y += 10) for (let x = 2; x < 256; x += 8) {
    g.fillStyle = `rgba(${r.int(70, 110)},${r.int(140, 175)},${r.int(50, 80)},0.95)`;
    g.fillRect(x + r.range(-1, 1), y, 3, 5);
  }
  return tex(c, repeat);
}

// ---------- Station name sign (駅名標) ----------
export function stationSignTex(line, st) {
  const [c, g] = canvas(1024, 400);
  const prev = line.stations[st.index - 1]; const next = line.stations[st.index + 1];
  const col = line.operator.color;
  if (line.theme.id === 'japan') {
    g.fillStyle = '#fbfbf8'; g.fillRect(0, 0, 1024, 400);
    g.fillStyle = '#555'; g.font = `500 26px ${JP_FONT}`; g.textAlign = 'left';
    g.fillText(`${line.region}${st.town}`, 28, 42);
    g.textAlign = 'center'; g.fillStyle = '#222';
    g.font = `500 38px ${JP_FONT}`; g.fillText(st.name.kana, 540, 78);
    g.font = `700 128px ${JP_FONT}`; g.fillText(st.name.main, 540, 205);
    g.font = `500 40px ${JP_FONT}`; g.fillStyle = '#333'; g.fillText(st.name.roman, 540, 258);
    // station number badge
    g.fillStyle = '#fff'; g.strokeStyle = col; g.lineWidth = 12;
    g.beginPath(); g.roundRect(118, 108, 104, 112, 12); g.fill(); g.stroke();
    g.fillStyle = col; g.font = `700 30px ${JP_FONT}`; g.fillText(line.operator.code, 170, 148);
    g.fillStyle = '#111'; g.font = `700 52px ${JP_FONT}`; g.fillText(String(st.index + 1).padStart(2, '0'), 170, 204);
    // line band
    g.fillStyle = col; g.fillRect(0, 290, 1024, 110);
    g.fillStyle = '#fff';
    const side = (s, x, align, arrow) => {
      if (!s) return;
      g.textAlign = align; g.font = `700 44px ${JP_FONT}`; g.fillText(s.name.main, x, 342);
      g.font = `500 24px ${JP_FONT}`; g.fillText(s.name.roman, x, 378);
    };
    side(prev, 70, 'left'); side(next, 954, 'right');
    g.beginPath();
    if (prev) { g.moveTo(22, 335); g.lineTo(52, 310); g.lineTo(52, 360); }
    if (next) { g.moveTo(1002, 335); g.lineTo(972, 310); g.lineTo(972, 360); }
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.font = `500 22px ${JP_FONT}`; g.textAlign = 'center';
    g.fillText(line.operator.name + ' ' + line.operator.en, 512, 382);
  } else {
    const grd = g.createLinearGradient(0, 0, 0, 400); grd.addColorStop(0, '#4b3221'); grd.addColorStop(1, '#3a2617');
    g.fillStyle = grd; g.fillRect(0, 0, 1024, 400);
    const r = new RNG(st.seed + 'grain'); g.strokeStyle = 'rgba(0,0,0,0.25)';
    for (let i = 0; i < 40; i++) { g.beginPath(); const y = r.range(0, 290); g.moveTo(0, y); g.bezierCurveTo(300, y + r.range(-6, 6), 700, y + r.range(-6, 6), 1024, y); g.stroke(); }
    g.strokeStyle = '#c9a45a'; g.lineWidth = 6; g.strokeRect(14, 14, 996, 372);
    g.fillStyle = '#e9d9b0'; g.textAlign = 'center';
    g.font = `italic 26px ${SERIF}`; g.fillText(line.region, 512, 58);
    g.font = `bold 104px ${SERIF}`; g.fillText(st.name.main, 512, 175);
    g.font = `italic 30px ${SERIF}`; g.fillText(`~ a halt of the ${line.operator.name} ~`, 512, 232);
    g.fillStyle = shade(col, 0.75); g.fillRect(20, 276, 984, 104);
    g.fillStyle = '#fff4d6';
    g.font = `bold 40px ${SERIF}`;
    if (prev) { g.textAlign = 'left'; g.fillText('← ' + prev.name.main, 44, 342); }
    if (next) { g.textAlign = 'right'; g.fillText(next.name.main + ' →', 980, 342); }
  }
  return tex(c);
}

export function textSign(lines, opts = {}) {
  const w = opts.w || 512; const h = opts.h || 160;
  const [c, g] = canvas(w, h);
  g.fillStyle = opts.bg || '#1d2a3a'; g.fillRect(0, 0, w, h);
  if (opts.border) { g.strokeStyle = opts.border; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8); }
  g.fillStyle = opts.fg || '#fff'; g.textAlign = opts.align || 'center'; g.textBaseline = 'middle';
  const step = h / (lines.length + 1);
  lines.forEach((l, i) => { g.font = l.font || `700 ${l.size || 48}px ${opts.serif ? SERIF : JP_FONT}`; g.fillStyle = l.color || opts.fg || '#fff'; g.fillText(l.t, opts.align === 'left' ? 24 : w / 2, step * (i + 1)); });
  return tex(c);
}

export function routeMapTex(line, idx) {
  const [c, g] = canvas(1024, 576); const jp = line.theme.id === 'japan'; const F = jp ? JP_FONT : SERIF;
  g.fillStyle = jp ? '#f6f5ef' : '#e8dcc0'; g.fillRect(0, 0, 1024, 576);
  g.fillStyle = '#222'; g.textAlign = 'left'; g.font = `700 40px ${F}`;
  g.fillText(jp ? '路線図  Route Map' : 'Map of the Line', 36, 62);
  g.font = `500 24px ${F}`; g.fillStyle = '#555'; g.fillText(`${line.operator.name}${jp ? ' ' + line.operator.en : ''}`, 36, 98);
  const n = line.stations.length; const x0 = 70; const x1 = 954; const y = 330;
  g.strokeStyle = line.operator.color; g.lineWidth = 16; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
  line.stations.forEach((s, i) => {
    const x = x0 + (x1 - x0) * (i / (n - 1));
    g.fillStyle = '#fff'; g.strokeStyle = '#222'; g.lineWidth = 4;
    g.beginPath(); g.arc(x, y, i === idx ? 18 : 12, 0, 7); g.fill(); g.stroke();
    if (i === idx) { g.fillStyle = '#d62828'; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); }
    g.save(); g.translate(x + 6, y - 30); g.rotate(-Math.PI / 4);
    g.fillStyle = i === idx ? '#d62828' : '#222'; g.font = `${i === idx ? 700 : 500} 28px ${F}`; g.fillText(s.name.main, 0, 0); g.restore();
  });
  const cx = x0 + (x1 - x0) * (idx / (n - 1));
  g.fillStyle = '#d62828'; g.textAlign = 'center'; g.font = `700 26px ${F}`;
  g.fillText(jp ? '現在地 You are here' : 'You are here', Math.min(Math.max(cx, 150), 874), y + 60);
  g.fillStyle = '#444'; g.font = `500 22px ${F}`;
  g.fillText(jp ? '— 調べる [E] で路線図を開く —' : '— press E to study the map —', 512, 540);
  return tex(c);
}

export function timetableTex(line, idx) {
  const [c, g] = canvas(512, 768); const jp = line.theme.id === 'japan'; const F = jp ? JP_FONT : SERIF;
  const st = line.stations;
  g.fillStyle = jp ? '#ffffff' : '#efe3c4'; g.fillRect(0, 0, 512, 768);
  g.fillStyle = line.operator.color; g.fillRect(0, 0, 512, 92);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = `700 34px ${F}`;
  g.fillText(jp ? `${st[idx].name.main}駅 時刻表` : `${st[idx].name.main} Timetable`, 256, 42);
  g.font = `500 20px ${F}`; g.fillText(jp ? 'Timetable' : 'Departures, all days', 256, 74);
  const westT = idx > 0 ? st[0].name.main : '—'; const eastT = idx < st.length - 1 ? st[st.length - 1].name.main : '—';
  g.fillStyle = '#222'; g.font = `700 20px ${F}`;
  g.fillText(`${westT}${jp ? '方面' : ''}`, 112, 122); g.fillText(`${eastT}${jp ? '方面' : ''}`, 400, 122);
  const W = departuresAt(line, idx, -1); const E = departuresAt(line, idx, 1);
  for (let h = 5; h <= 23; h++) {
    const yy = 150 + (h - 5) * 32;
    g.fillStyle = h % 2 ? 'rgba(0,0,0,0.05)' : 'rgba(0,0,0,0)'; g.fillRect(0, yy - 22, 512, 32);
    g.fillStyle = '#fff'; g.fillRect(232, yy - 22, 48, 32);
    g.fillStyle = '#111'; g.font = `700 22px ${F}`; g.fillText(String(h), 256, yy);
    g.font = `500 20px ${F}`;
    g.fillText(W.filter((t) => Math.floor(t / 60) === h).map((t) => String(t % 60).padStart(2, '0')).join('  '), 112, yy);
    g.fillText(E.filter((t) => Math.floor(t / 60) === h).map((t) => String(t % 60).padStart(2, '0')).join('  '), 400, yy);
  }
  return tex(c);
}

export function vendingTex(color, fantasy, seed) {
  const [c, g] = canvas(256, 512); const r = new RNG(seed);
  g.fillStyle = color; g.fillRect(0, 0, 256, 512);
  g.fillStyle = fantasy ? '#140c1e' : '#e9f2f5'; g.fillRect(16, 24, 224, 250);
  for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) {
    const x = 26 + i * 36; const y = 36 + row * 80;
    if (fantasy) {
      const hue = r.int(0, 360);
      g.fillStyle = `hsl(${hue},80%,60%)`; g.beginPath(); g.arc(x + 14, y + 40, 12, 0, 7); g.fill(); g.fillRect(x + 10, y + 14, 8, 20);
      g.fillStyle = '#c9a45a'; g.fillRect(x + 9, y + 10, 10, 5);
    } else {
      g.fillStyle = `hsl(${r.int(0, 360)},${r.int(40, 80)}%,${r.int(35, 60)}%)`;
      g.beginPath(); g.roundRect(x, y + 6, 28, 50, 6); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(x + 4, y + 12, 4, 38);
    }
    g.fillStyle = fantasy ? '#c9a45a' : '#111'; g.fillRect(x + 4, y + 62, 20, 6);
  }
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(150, 300, 70, 110);
  g.fillStyle = '#222'; g.fillRect(40, 430, 176, 46);
  g.fillStyle = fantasy ? '#e9d9b0' : '#fff'; g.font = `700 28px ${fantasy ? SERIF : JP_FONT}`; g.textAlign = 'center';
  g.fillText(fantasy ? 'Elixirs' : 'つめた〜い', 92, 340);
  return tex(c);
}

export function posterTex(seed, fantasy) {
  const [c, g] = canvas(256, 360); const r = new RNG(seed);
  const hue = r.int(0, 360);
  g.fillStyle = `hsl(${hue},55%,${r.int(55, 80)}%)`; g.fillRect(0, 0, 256, 360);
  g.fillStyle = `hsl(${(hue + 160) % 360},60%,40%)`;
  g.beginPath(); g.arc(r.int(60, 200), r.int(90, 200), r.int(40, 90), 0, 7); g.fill();
  g.fillStyle = '#fff'; g.fillRect(0, 270, 256, 90);
  g.fillStyle = '#222'; g.font = `700 30px ${fantasy ? SERIF : JP_FONT}`; g.textAlign = 'center';
  g.fillText(r.pick(fantasy ? ['Harvest Fair', 'Lost Familiar', 'Moon Market', 'Owl Post'] : ['夏祭り', '紅葉まつり', '観光案内', 'ご注意']), 128, 318);
  return tex(c);
}

export function radialGlow(color = '#fff') {
  const [c, g] = canvas(64, 64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, color); grd.addColorStop(0.3, color + 'aa'); grd.addColorStop(1, color + '00');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return tex(c);
}
