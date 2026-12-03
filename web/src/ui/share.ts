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
  x.fillText('Daily Ticket · Hide and Seek in Japan', L + 32, T + 33);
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
  x.fillStyle = C.ink;
  x.font = `400 26px ${SANS}`;
  x.fillText(`${i.asks} questions`, L + 32, T + TH - 40);
  x.fillText(`${i.rides} rides`, L + 260, T + TH - 40);
  x.fillStyle = C.ash;
  x.font = `400 20px ${SANS}`;
  x.textAlign = 'right';
  x.fillText('hideandseekjapan.com', cut - 32, T + TH - 42);
  x.textAlign = 'left';
  // the stub: the final time and medal
  const sx = cut + STUB / 2;
  x.textAlign = 'center';
  x.fillStyle = '#a9a8a6';
  x.font = `400 18px ${SANS}`;
  x.fillText(i.found ? 'FINAL TIME' : 'RESULT', sx, T + 120);
  x.fillStyle = C.hl;
  fit(x, i.found ? fmtTime(i.final) : 'Got away', STUB - 48, 62, SANS);
  x.fillText(i.found ? fmtTime(i.final) : 'Got away', sx, T + 190);
  if (i.medal) {
    x.beginPath();
    x.arc(sx - 62, T + 252, 15, 0, Math.PI * 2);
    x.fillStyle = MEDAL_FILL[i.medal];
    x.fill();
    if (i.medal === 'conductor') { x.lineWidth = 4; x.strokeStyle = C.ink; x.stroke(); }
    x.fillStyle = '#ffffff';
    x.font = `400 26px ${SANS}`;
    x.textAlign = 'left';
    x.fillText(MEDAL_NAME[i.medal], sx - 38, T + 261);
    x.textAlign = 'center';
  }
  // a punched hole
  x.beginPath();
  x.arc(cut + STUB - 40, T + 40, 13, 0, Math.PI * 2);
  x.fillStyle = C.bone;
  x.fill();
  x.fillStyle = '#ffffff';
  x.font = `400 92px ${SANS}`;
  const no = i.title.match(/#\d+/)?.[0] ?? '';
  if (no) {
    fit(x, no, STUB - 60, 92, SANS);
    x.fillText(no, sx, T + TH - 60);
  }
  x.textAlign = 'left';
  return cv;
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
    if (m === 'r') {
      // a small train: a rounded bar with two wheels
      x.fillStyle = C.ink;
      rr(x, cx + w * 0.12, cy + s * 0.2, w * 0.76, s * 0.5, Math.max(2, s * 0.12));
      x.fill();
      x.fillStyle = C.hl;
      x.fillRect(cx + w * 0.24, cy + s * 0.3, w * 0.52, s * 0.14);
      x.fillStyle = C.ink;
      for (const wx of [0.32, 0.68]) { x.beginPath(); x.arc(cx + w * wx, cy + s * 0.8, s * 0.09, 0, Math.PI * 2); x.fill(); }
    } else {
      rr(x, cx, cy, s, s, Math.max(2, s * 0.14));
      x.fillStyle = m === 'y' ? C.hl : m === 'n' ? C.ink : m === 'v' ? '#e0452f' : C.paper;
      x.fill();
      x.lineWidth = 2;
      x.strokeStyle = C.ink;
      x.stroke();
      if (m === 'v') {
        x.strokeStyle = '#ffffff';
        x.lineWidth = Math.max(2, s * 0.1);
        x.beginPath();
        x.moveTo(cx + s * 0.3, cy + s * 0.3); x.lineTo(cx + s * 0.7, cy + s * 0.7);
        x.moveTo(cx + s * 0.7, cy + s * 0.3); x.lineTo(cx + s * 0.3, cy + s * 0.7);
        x.stroke();
      } else if (m === 'p') {
        x.beginPath();
        x.arc(cx + s / 2, cy + s / 2, s * 0.2, 0, Math.PI * 2);
        x.lineWidth = Math.max(1.5, s * 0.08);
        x.strokeStyle = C.ink;
        x.stroke();
      }
    }
    cx += w + gap();
  }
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
  const name = (i.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'daily-ticket') + '.png';
  const url = URL.createObjectURL(await blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}
