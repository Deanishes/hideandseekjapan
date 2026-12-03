// "Today's board": a best-effort daily leaderboard with no server. Each player who opts in publishes
// one retained MQTT message per daily (topic …/board/<date>/<player id>) to the public relays the
// multiplayer already uses; everyone else reads the retained messages back. Anyone can publish there,
// so every entry is untrusted: it is validated and clamped before it is shown.
import mqtt, { type MqttClient } from 'mqtt';
import { medalFor, type Medal } from './engine/game';
import { brokers, PREFIX } from './net';
import { colorOf } from './ui/Colors';

export interface BoardEntry {
  id: string;
  name: string;
  color: string;
  /** final time in minutes */
  final: number;
  asks: number;
  rides: number;
  /** recomputed here from the time, never taken from the message */
  medal: Medal;
  at: number;
}

export const NAME_MAX = 16;
/** the longest believable hunt (minutes) */
export const MAX_FINAL = 72 * 60;
/** entries read per day at most */
export const MAX_ENTRIES = 500;
const ID_RE = /^p_[a-z0-9]{4,16}$/;
// control characters, zero-width and bidi overrides: never shown
const BAD_CHARS = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\uffff]/g;

export function cleanName(v: unknown): string {
  if (typeof v !== 'string') return 'Anonymous';
  const s = Array.from(v.normalize('NFC').replace(BAD_CHARS, '').replace(/\s+/g, ' ').trim()).slice(0, NAME_MAX).join('').trim();
  return s || 'Anonymous';
}

const int = (v: unknown, lo: number, hi: number): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : null;
};

/** validate one message from the relays: null if it is not a believable entry for this daily */
export function cleanEntry(raw: unknown, topicId: string, perfect: number): BoardEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !ID_RE.test(r.id) || r.id !== topicId) return null;
  const final = typeof r.final === 'number' && Number.isFinite(r.final) ? Math.round(r.final) : NaN;
  // nobody can beat the fastest train to the hiding spot, or take days over it
  if (!(final >= Math.max(1, perfect) && final <= MAX_FINAL)) return null;
  const rides = int(r.rides, 0, 300), asks = int(r.asks, 0, 300);
  if (rides == null || asks == null || rides < 1) return null;
  return {
    id: r.id, name: cleanName(r.name), color: colorOf(typeof r.color === 'string' ? r.color : null),
    final, asks, rides, medal: medalFor(final, perfect), at: int(r.at, 0, 4e12) ?? 0,
  };
}

/** the time of a removal marker ({ id, gone: true, at }) for this topic, or null if it is not one */
export function removedAt(raw: unknown, topicId: string): number | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.gone !== true || r.id !== topicId || !ID_RE.test(topicId)) return null;
  return int(r.at, 0, 4e12);
}

/** best first: lower time, then earlier post */
export function ranked(entries: BoardEntry[]): BoardEntry[] {
  return [...entries].sort((a, b) => a.final - b.final || a.at - b.at || (a.id < b.id ? -1 : 1));
}

/** share of the other players on the board that this time beats (0–100), null if nobody else is there */
export function beatPercent(entries: BoardEntry[], myId: string, final: number): number | null {
  const others = entries.filter((e) => e.id !== myId);
  if (!others.length) return null;
  return Math.round((others.filter((e) => e.final > final).length / others.length) * 100);
}

export interface BoardStatus { connected: number; total: number; loading: boolean }

export class DailyBoard {
  private clients: MqttClient[] = [];
  private entries = new Map<string, BoardEntry>();
  private removed = new Map<string, number>();
  private live = new Set<number>();
  private pending: string | null = null;
  private loading = true;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private urls = brokers();
  constructor(private date: string, private perfect: number, private onChange: (entries: BoardEntry[], st: BoardStatus) => void) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('bad date');
    this.timer = setTimeout(() => { this.loading = false; this.emit(); }, 6000);
    this.urls.forEach((raw, i) => {
      let u: URL;
      try { u = new URL(raw); } catch { return; }
      const username = decodeURIComponent(u.username) || undefined, password = decodeURIComponent(u.password) || undefined;
      u.username = '';
      u.password = '';
      const c = mqtt.connect(u.toString(), {
        clientId: 'hsjb_' + Math.random().toString(36).slice(2, 12), username, password,
        clean: true, reconnectPeriod: 5000, connectTimeout: 8000, keepalive: 30,
      });
      c.on('connect', () => {
        this.live.add(i);
        c.subscribe(this.base() + '+', { qos: 0 }, () => {
          if (this.pending) c.publish(this.base() + this.pendingId, this.pending, { qos: 1, retain: true });
          // retained messages arrive right after subscribing: give them a moment
          setTimeout(() => { this.loading = false; this.emit(); }, 1500);
        });
        this.emit();
      });
      const down = () => { if (this.live.delete(i)) this.emit(); };
      c.on('close', down);
      c.on('offline', down);
      c.on('error', () => { /* reconnects */ });
      c.on('message', (topic, payload) => this.receive(topic, payload));
      this.clients.push(c);
    });
    this.emit();
  }
  private pendingId = '';
  private base() { return `${PREFIX}board/${this.date}/`; }

  private receive(topic: string, payload: Uint8Array) {
    if (!topic.startsWith(this.base()) || payload.length > 1024) return;
    const id = topic.slice(this.base().length);
    if (!this.entries.has(id) && this.entries.size >= MAX_ENTRIES) return;
    let raw: unknown;
    try { raw = JSON.parse(new TextDecoder().decode(payload)); } catch { return; }
    // a removal marker ({ id, gone: true, at }) hides the player's older posts, on every relay
    const gone = removedAt(raw, id);
    if (gone != null) {
      if ((this.removed.get(id) ?? -1) >= gone) return;
      this.removed.set(id, gone);
      const had = this.entries.get(id);
      if (had && had.at <= gone) { this.entries.delete(id); this.emit(); }
      return;
    }
    const e = cleanEntry(raw, id, this.perfect);
    if (!e) return;
    if ((this.removed.get(id) ?? -1) >= e.at) return;
    // one entry per player: the latest post wins (it may have come through several relays)
    const cur = this.entries.get(id);
    if (cur && cur.at >= e.at) return;
    this.entries.set(id, e);
    this.emit();
  }

  private emit() {
    this.onChange(ranked([...this.entries.values()]), { connected: this.live.size, total: this.urls.length, loading: this.loading });
  }

  /** publish this player's result (retained, so later visitors see it) */
  post(e: Omit<BoardEntry, 'medal'>) {
    const body = JSON.stringify({ id: e.id, name: cleanName(e.name), color: colorOf(e.color), final: Math.round(e.final), asks: e.asks, rides: e.rides, at: e.at });
    this.pending = body;
    this.pendingId = e.id;
    for (const c of this.clients) if (c.connected) c.publish(this.base() + e.id, body, { qos: 1, retain: true });
    const own = cleanEntry(JSON.parse(body), e.id, this.perfect);
    if (own) { this.entries.set(e.id, own); this.emit(); }
  }

  close() {
    if (this.timer) clearTimeout(this.timer);
    for (const c of this.clients) c.end(true);
    this.clients = [];
  }
}

// ------------------------------------------------------------------ this device's player and posts
export interface LocalPlayer { id: string; name: string; color?: string }
export function localPlayer(): LocalPlayer {
  try {
    const p = JSON.parse(localStorage.getItem('hsj:me') ?? 'null');
    if (p?.id && ID_RE.test(p.id)) return p;
    const n = { ...(p ?? {}), id: 'p_' + Math.random().toString(36).slice(2, 10), name: p?.name ?? '' };
    localStorage.setItem('hsj:me', JSON.stringify(n));
    return n;
  } catch {
    return { id: 'p_' + Math.random().toString(36).slice(2, 10), name: '' };
  }
}
export function saveLocalPlayer(p: LocalPlayer) {
  try { localStorage.setItem('hsj:me', JSON.stringify(p)); } catch { /* ignore */ }
}
const POSTED = 'hsj:board:posted';
export function postedDates(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(POSTED) ?? '{}') ?? {}; } catch { return {}; }
}
export function markPosted(date: string) {
  try { const all = postedDates(); all[date] = true; localStorage.setItem(POSTED, JSON.stringify(all)); } catch { /* ignore */ }
}
