// The shareable result: a ticket-stub image drawn on a canvas, and the same summary as emoji text.
// Neither shows the hiding station.
import { fmtTime } from '../engine/data';
import { MEDAL_NAME, dailyNumber, type GameState, type Medal } from '../engine/game';
import { PERSONAS } from '../engine/persona';

export const SITE = 'https://hideandseekjapan.com';
export type Mark = 'y' | 'n' | 'v' | 'p' | 'r';

/** the hunt in order: each question (yes / no / vetoed / photo) and each ride */
export function marks(g: GameState): Mark[] {
  const out: Mark[] = [];
  for (const l of g.log) {
    if (l.t === 'ask') out.push(l.raw === 'y' ? 'y' : 'n');
    else if (l.t === 'veto') out.push('v');
    else if (l.t === 'photo' && l.photo) out.push('p');
    else if (l.t === 'ride') out.push('r');
  }
  return out;
}

export interface ShareInfo {
  title: string;
  date: string;
  fromJa: string;
  fromEn: string;
  found: boolean;
  final: number;
  medal: Medal | null;
  asks: number;
  rides: number;
  persona: string | null;
  marks: Mark[];
}

export function shareInfo(g: GameState, start: { ja: string; en: string }, final: number, medal: Medal | null): ShareInfo {
  const daily = g.mode === 'daily';
  const dateKey = daily ? g.seedKey.replace('daily:', '') : '';
  const all = marks(g);
  return {
    title: daily ? `Daily hunt #${dailyNumber(dateKey)}` : `Practice · ${g.difficulty}`,
    date: daily ? new Date(dateKey + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '',
    fromJa: start.ja, fromEn: start.en,
    found: g.status === 'found', final, medal,
    asks: all.filter((m) => m !== 'r' && m !== 'p').length,
    rides: all.filter((m) => m === 'r').length,
    persona: g.persona ? PERSONAS[g.persona].name : null,
    marks: all,
  };
}

const EMOJI: Record<Mark, string> = { y: '🟨', n: '⬛', v: '🟥', p: '📷', r: '🚃' };
const MEDAL_EMOJI: Record<Medal, string> = { conductor: '🎫', gold: '🥇', silver: '🥈', bronze: '🥉' };

export function shareText(i: ShareInfo): string {
  const lines = [
    `🎫 Daily Ticket · ${i.title}${i.date ? ` · ${i.date}` : ''}`,
    `🚉 From ${i.fromEn} to ❓`,
    i.found ? `${i.medal ? MEDAL_EMOJI[i.medal] + ' ' + MEDAL_NAME[i.medal] + ' · ' : ''}found in ${fmtTime(i.final)}` : '🏳️ The hider got away',
    `❓ ${i.asks} questions · 🚃 ${i.rides} rides`,
  ];
  // the moves, 10 to a line
  const em = i.marks.map((m) => EMOJI[m]);
  for (let k = 0; k < em.length; k += 10) lines.push(em.slice(k, k + 10).join(''));
  lines.push(SITE);
  return lines.join('\n');
}

// ------------------------------------------------------------------ the ticket image
const C = { hl: '#e4f222', ink: '#0c0a08', obsidian: '#1a1919', paper: '#ffffff', bone: '#f4f2f0', ash: '#6d6c6b', smoke: '#d3d3d3' };
const MEDAL_FILL: Record<Medal, string> = { conductor: C.hl, gold: '#e0b12b', silver: '#b9bcc2', bronze: '#b8743f' };
const SANS = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const JP = "'Noto Sans JP', 'Hiragino Sans', 'Yu Gothic', sans-serif";

function rr(x: CanvasRenderingContext2D, l: number, t: number, w: number, h: number, r: number) {
  x.beginPath();
  x.moveTo(l + r, t);
  x.arcTo(l + w, t, l + w, t + h, r);
  x.arcTo(l + w, t + h, l, t + h, r);
  x.arcTo(l, t + h, l, t, r);
  x.arcTo(l, t, l + w, t, r);
  x.closePath();
}

/** shrink a font until the text fits */
function fit(x: CanvasRenderingContext2D, text: string, max: number, size: number, family: string) {
  let s = size;
  x.font = `400 ${s}px ${family}`;
  while (s > 10 && x.measureText(text).width > max) x.font = `400 ${--s}px ${family}`;
}

/** draw the ticket stub on a 1200 × 630 canvas (2× for sharp text) */
export async function drawTicket(i: ShareInfo, scale = 2): Promise<HTMLCanvasElement> {
  try { await Promise.all([document.fonts.load(`400 40px Inter`), document.fonts.load(`400 40px 'Noto Sans JP'`, i.fromJa)]); } catch { /* system fonts */ }
  const logo = await loadLogo();
  const W = 1200, H = 630;
  const cv = document.createElement('canvas');
  cv.width = W * scale;
  cv.height = H * scale;
  const x = cv.getContext('2d')!;
  x.scale(scale, scale);
  x.fillStyle = C.bone;
  x.fillRect(0, 0, W, H);
  // the ticket
  const L = 48, T = 48, TW = W - 96, TH = H - 96, STUB = 300, cut = L + TW - STUB;
  rr(x, L, T, TW, TH, 18);
  x.fillStyle = C.paper;
  x.fill();
  x.save();
  rr(x, L, T, TW, TH, 18);
  x.clip();
  // header band
  x.fillStyle = C.hl;
  x.fillRect(L, T, TW - STUB, 64);
  // the stub is obsidian
  x.fillStyle = C.obsidian;
  x.fillRect(cut, T, STUB, TH);
  x.restore();
  rr(x, L, T, TW, TH, 18);
  x.lineWidth = 3;
  x.strokeStyle = C.ink;
  x.stroke();
  // perforation and notches
  x.setLineDash([10, 9]);
  x.lineWidth = 3;
  x.strokeStyle = C.smoke;
  x.beginPath();
  x.moveTo(cut, T + 24);
  x.lineTo(cut, T + TH - 24);
  x.stroke();
  x.setLineDash([]);
  for (const cy of [T, T + TH]) {
    x.beginPath();
    x.arc(cut, cy, 17, 0, Math.PI * 2);
    x.fillStyle = C.bone;
    x.fill();
  }
  // header text
  x.fillStyle = C.ink;
  x.textBaseline = 'middle';
  x.font = `400 24px ${SANS}`;
  if (logo) {
    // the Daily Ticket logo (black on the yellow band), then the game's name
    const lh = 40, lw = (logo.width / logo.height) * lh;
    x.drawImage(logo, L + 30, T + 12, lw, lh);
    x.fillText('Hide and Seek in Japan', L + 30 + lw + 18, T + 33);
  } else x.fillText('Daily Ticket · Hide and Seek in Japan', L + 32, T + 33);
  x.textAlign = 'right';
  x.font = `400 22px ${JP}`;
  x.fillText('乗 車 券', cut - 32, T + 33);
  x.textAlign = 'left';
  // title and date
  x.textBaseline = 'alphabetic';
  x.font = `400 44px ${SANS}`;
  x.fillText(i.title, L + 32, T + 128);
  x.fillStyle = C.ash;
  x.font = `400 22px ${SANS}`;
  x.fillText([i.date, i.persona ? `Hider: ${i.persona}` : ''].filter(Boolean).join(' · '), L + 32, T + 162);
  // route: From [start] ···· To [?]
  const ry = T + 272;
  x.fillStyle = C.ash;
  x.font = `400 18px ${SANS}`;
  x.fillText('From', L + 32, ry - 62);
  x.fillStyle = C.ink;
  fit(x, i.fromJa, 260, 64, JP);
  x.fillText(i.fromJa, L + 32, ry + 4);
  const jaW = x.measureText(i.fromJa).width;
  x.fillStyle = C.ash;
  x.font = `400 20px ${SANS}`;
  x.fillText(i.fromEn, L + 32, ry + 36);
  const boxX = cut - 32 - 78;
  x.setLineDash([2, 8]);
  x.lineWidth = 3;
  x.strokeStyle = C.ink;
  x.lineCap = 'round';
  x.beginPath();
  x.moveTo(L + 32 + jaW + 24, ry - 20);
  x.lineTo(boxX - 22, ry - 20);
  x.stroke();
  x.setLineDash([8, 6]);
  x.lineWidth = 2.5;
  rr(x, boxX, ry - 62, 78, 78, 12);
  x.stroke();
  x.setLineDash([]);
  x.fillStyle = C.ink;
  x.font = `400 48px ${SANS}`;
  x.textAlign = 'center';
  x.fillText('?', boxX + 39, ry - 6);
  x.fillStyle = C.ash;
  x.font = `400 18px ${SANS}`;
  x.fillText('To', boxX + 39, ry - 74);
  x.font = `400 20px ${SANS}`;
  x.fillText(i.found ? 'Found' : 'Got away', boxX + 39, ry + 36);
  x.textAlign = 'left';
  // the moves: one square per question, a small train per ride
  drawMarks(x, i.marks, L + 32, T + 352, cut - L - 64, T + TH - 108 - (T + 352));
  // footer: questions and rides
  x.strokeStyle = '#e5e7eb';
  x.lineWidth = 1.5;
  x.beginPath();
  x.moveTo(L + 32, T + TH - 84);
  x.lineTo(cut - 32, T + TH - 84);
  x.stroke();
  // the key: each mark with how many there were (only the kinds that happened)
  const count = (m: Mark) => i.marks.filter((k) => k === m).length;
  const KEY: [Mark, string][] = [['y', 'yes'], ['n', 'no'], ['v', 'vetoed'], ['p', 'photo'], ['r', 'ride']];
  const items = KEY.map(([m, label]) => ({ m, n: count(m), label })).filter((k) => k.n)
    .map((k) => ({ ...k, t: `${k.n} ${k.label}${(k.m === 'p' || k.m === 'r') && k.n !== 1 ? 's' : ''}` }));
  // the largest size at which the whole key fits on one line
  let fs = 24;
  const keyWidth = (f: number) => {
    x.font = `400 ${f}px ${SANS}`;
    return items.reduce((a, k) => a + (k.m === 'r' ? f * 0.62 : f) + 8 + x.measureText(k.t).width + f, -f);
  };
  while (fs > 12 && keyWidth(fs) > cut - L - 64) fs--;
  let kx = L + 32;
  x.font = `400 ${Math.round(fs * 0.88)}px ${SANS}`;
  x.textBaseline = 'middle';
  for (const k of items) {
    drawMark(x, k.m, kx, T + TH - 47 - fs / 2, fs);
    kx += (k.m === 'r' ? fs * 0.62 : fs) + 8;
    x.fillStyle = C.ink;
    x.fillText(k.t, kx, T + TH - 47);
    kx += x.measureText(k.t).width + fs;
  }
  x.textBaseline = 'alphabetic';
  // the stub: the final time and medal
  const sx = cut + STUB / 2;
  x.textAlign = 'center';
  x.fillStyle = '#a9a8a6';
  x.font = `400 18px ${SANS}`;
  x.fillText(i.found ? 'FINAL TIME' : 'RESULT', sx, T + 120);
  x.fillStyle = C.hl;
  fit(x, i.found ? fmtTime(i.final) : 'Got away', STUB - 48, 62, SANS);
  x.fillText(i.found ? fmtTime(i.final) : 'Got away', sx, T + 190);
  // the medal, drawn big (a flag when the hider got away), with its name under it
  if (i.medal) drawMedal(x, sx, T + 296, 56, i.medal);
  else drawFlag(x, sx, T + 316);
  x.fillStyle = '#ffffff';
  x.font = `400 28px ${SANS}`;
  x.fillText(i.medal ? MEDAL_NAME[i.medal] : 'Not found', sx, T + TH - 74);
  x.fillStyle = '#a9a8a6';
  x.font = `400 18px ${SANS}`;
  x.fillText('hideandseekjapan.com', sx, T + TH - 34);
  // a punched hole
  x.beginPath();
  x.arc(cut + STUB - 40, T + 40, 13, 0, Math.PI * 2);
  x.fillStyle = C.bone;
  x.fill();
  x.textAlign = 'left';
  return cv;
}

let logoP: Promise<HTMLImageElement | null> | null = null;
function loadLogo(): Promise<HTMLImageElement | null> {
  logoP ??= new Promise((res) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => res(null);
    im.src = (import.meta.env?.BASE_URL ?? '/') + 'logo-daily-ticket-black.png';
  });
  return logoP;
}

function star(x: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  x.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5, rr2 = k % 2 ? r * 0.45 : r;
    x.lineTo(cx + Math.cos(a) * rr2, cy + Math.sin(a) * rr2);
  }
  x.closePath();
}

/** a medal on a ribbon: the disc in the medal's colour with a star; Conductor is the brand yellow */
function drawMedal(x: CanvasRenderingContext2D, cx: number, cy: number, r: number, m: Medal) {
  // two ribbon tails behind the disc
  for (const side of [-1, 1]) {
    x.beginPath();
    x.moveTo(cx + side * r * 0.15, cy);
    x.lineTo(cx + side * r * 0.85, cy + r * 0.25);
    x.lineTo(cx + side * r * 0.72, cy + r * 1.75);
    x.lineTo(cx + side * r * 0.45, cy + r * 1.5);
    x.lineTo(cx + side * r * 0.2, cy + r * 1.8);
    x.closePath();
    x.fillStyle = side < 0 ? C.hl : '#f2f0ec';
    x.fill();
  }
  x.beginPath();
  x.arc(cx, cy, r, 0, Math.PI * 2);
  x.fillStyle = MEDAL_FILL[m];
  x.fill();
  x.lineWidth = 4;
  x.strokeStyle = m === 'conductor' ? C.ink : 'rgba(12,10,8,0.28)';
  x.stroke();
  x.beginPath();
  x.arc(cx, cy, r * 0.74, 0, Math.PI * 2);
  x.lineWidth = 2;
  x.strokeStyle = 'rgba(12,10,8,0.22)';
  x.stroke();
  star(x, cx, cy + 2, r * 0.46);
  x.fillStyle = m === 'conductor' ? C.ink : 'rgba(12,10,8,0.55)';
  x.fill();
}

function drawFlag(x: CanvasRenderingContext2D, cx: number, cy: number) {
  x.strokeStyle = '#ffffff';
  x.lineWidth = 5;
  x.lineCap = 'round';
  x.beginPath();
  x.moveTo(cx - 34, cy - 56);
  x.lineTo(cx - 34, cy + 64);
  x.stroke();
  x.beginPath();
  x.moveTo(cx - 34, cy - 54);
  x.quadraticCurveTo(cx, cy - 72, cx + 40, cy - 46);
  x.lineTo(cx + 40, cy + 4);
  x.quadraticCurveTo(cx, cy - 22, cx - 34, cy - 4);
  x.closePath();
  x.fillStyle = C.hl;
  x.fill();
}

function drawMarks(x: CanvasRenderingContext2D, ms: Mark[], left: number, top: number, width: number, height: number) {
  if (!ms.length) return;
  // the largest square size that fits every mark in the box
  let s = 30;
  const gap = () => Math.max(4, Math.round(s * 0.22));
  const rows = () => {
    let r = 1, cx = 0;
    for (const m of ms) {
      const w = m === 'r' ? s * 0.62 : s;
      if (cx + w > width) { r++; cx = 0; }
      cx += w + gap();
    }
    return r;
  };
  while (s > 8 && rows() * (s + gap()) > height) s--;
  let cx = left, cy = top;
  for (const m of ms) {
    const w = m === 'r' ? s * 0.62 : s;
    if (cx + w > left + width) { cx = left; cy += s + gap(); }
    drawMark(x, m, cx, cy, s);
    cx += w + gap();
  }
}

/** one mark: yes = yellow with a tick, no = black with a dash, vetoed = red with a cross,
 * photo = white with a camera, ride = a small train */
function drawMark(x: CanvasRenderingContext2D, m: Mark, cx: number, cy: number, s: number) {
  const lw = Math.max(2, s * 0.1);
  x.lineCap = 'round';
  x.lineJoin = 'round';
  if (m === 'r') {
    const w = s * 0.62;
    x.fillStyle = C.ink;
    rr(x, cx + w * 0.12, cy + s * 0.2, w * 0.76, s * 0.5, Math.max(2, s * 0.12));
    x.fill();
    x.fillStyle = C.hl;
    x.fillRect(cx + w * 0.24, cy + s * 0.3, w * 0.52, s * 0.14);
    x.fillStyle = C.ink;
    for (const wx of [0.32, 0.68]) { x.beginPath(); x.arc(cx + w * wx, cy + s * 0.8, s * 0.09, 0, Math.PI * 2); x.fill(); }
    return;
  }
  rr(x, cx, cy, s, s, Math.max(2, s * 0.14));
  x.fillStyle = m === 'y' ? C.hl : m === 'n' ? C.ink : m === 'v' ? '#e0452f' : C.paper;
  x.fill();
  x.lineWidth = 2;
  x.strokeStyle = C.ink;
  x.stroke();
  x.lineWidth = lw;
  x.beginPath();
  if (m === 'y') {
    x.strokeStyle = C.ink;
    x.moveTo(cx + s * 0.27, cy + s * 0.52); x.lineTo(cx + s * 0.43, cy + s * 0.68); x.lineTo(cx + s * 0.74, cy + s * 0.34);
  } else if (m === 'n') {
    x.strokeStyle = '#ffffff';
    x.moveTo(cx + s * 0.3, cy + s * 0.5); x.lineTo(cx + s * 0.7, cy + s * 0.5);
  } else if (m === 'v') {
    x.strokeStyle = '#ffffff';
    x.moveTo(cx + s * 0.3, cy + s * 0.3); x.lineTo(cx + s * 0.7, cy + s * 0.7);
    x.moveTo(cx + s * 0.7, cy + s * 0.3); x.lineTo(cx + s * 0.3, cy + s * 0.7);
  } else {
    // a camera: body, viewfinder bump, lens
    x.strokeStyle = C.ink;
    x.lineWidth = Math.max(1.5, s * 0.07);
    rr(x, cx + s * 0.2, cy + s * 0.35, s * 0.6, s * 0.4, s * 0.06);
    x.moveTo(cx + s * 0.38, cy + s * 0.35); x.lineTo(cx + s * 0.43, cy + s * 0.26); x.lineTo(cx + s * 0.57, cy + s * 0.26); x.lineTo(cx + s * 0.62, cy + s * 0.35);
    x.stroke();
    x.beginPath();
    x.arc(cx + s / 2, cy + s * 0.55, s * 0.11, 0, Math.PI * 2);
  }
  x.stroke();
}

export function canvasBlob(cv: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('no image'))), 'image/png'));
}

/** share the image (Web Share API with files), else download it; returns what happened */
/** put the ticket image on the clipboard; where a browser can't hold images there, the PNG downloads instead */
export async function copyImage(i: ShareInfo): Promise<'copied' | 'downloaded'> {
  // the blob is passed as a promise so Safari still counts the click as the reason for the write
  const blob = drawTicket(i).then(canvasBlob);
  const CI = (window as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
  if (CI && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new CI({ 'image/png': blob })]);
      return 'copied';
    } catch { /* fall back to a download */ }
  }
  return saveBlob(i, await blob);
}

/** save the ticket image as a PNG file */
export async function downloadImage(i: ShareInfo): Promise<'downloaded'> {
  return saveBlob(i, await drawTicket(i).then(canvasBlob));
}

function saveBlob(i: ShareInfo, blob: Blob): 'downloaded' {
  const name = (i.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'daily-ticket') + '.png';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}
