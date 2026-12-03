// Online 1v1 transport. GitHub Pages is static, so the two browsers talk through public
// MQTT-over-WebSocket relays. We connect to several at once, publish to all of them and
// de-duplicate what comes back, so the game keeps working if one relay is down.
import mqtt, { type MqttClient } from 'mqtt';

// shiftr.io's public playground listens on the normal HTTPS port (443), so it still works on
// Wi-Fi and office networks that block the other relays' ports. Its public login is documented.
const DEFAULT_BROKERS = [
  'wss://public:public@public.cloud.shiftr.io',
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

export function brokers(): string[] {
  try {
    const q = new URLSearchParams(location.search).get('broker');
    if (q) return q.split(',');
  } catch { /* ignore */ }
  return DEFAULT_BROKERS;
}

export const PREFIX = 'hide-and-seek-japan/v1/';

export interface RoomHandlers<S, A> {
  onState: (s: S) => void;
  onAct: (a: A) => void;
  onStatus: (connected: number, total: number) => void;
  /** a relay (re)connected: a good moment to republish or resend */
  onConnect?: () => void;
}

export class Room<S extends { rev: number }, A extends { id: string }> {
  private clients: MqttClient[] = [];
  private seenActs = new Set<string>();
  private rev = -1;
  private live = new Set<number>();
  private urls: string[];
  constructor(private code: string, private h: RoomHandlers<S, A>) {
    this.urls = brokers();
    this.open();
  }

  private open() {
    const urls = this.urls;
    this.live.clear();
    urls.forEach((raw, i) => {
      const u = new URL(raw);
      const username = decodeURIComponent(u.username) || undefined;
      const password = decodeURIComponent(u.password) || undefined;
      u.username = '';
      u.password = '';
      const c = mqtt.connect(u.toString(), {
        clientId: 'hsj_' + Math.random().toString(36).slice(2, 12),
        username,
        password,
        clean: true,
        reconnectPeriod: 3000,
        connectTimeout: 8000,
        keepalive: 20,
      });
      c.on('connect', () => {
        this.live.add(i);
        this.h.onStatus(this.live.size, urls.length);
        c.subscribe([this.topic('state'), this.topic('act')], { qos: 1 }, () => this.h.onConnect?.());
      });
      const down = () => {
        if (this.live.delete(i)) this.h.onStatus(this.live.size, urls.length);
      };
      c.on('close', down);
      c.on('offline', down);
      c.on('error', () => { /* reconnects automatically */ });
      c.on('message', (topic, payload) => this.receive(topic, payload));
      this.clients.push(c);
    });
    this.h.onStatus(0, urls.length);
  }

  /** phones freeze background tabs and their sockets die silently: start fresh connections */
  restart() {
    for (const c of this.clients) c.end(true);
    this.clients = [];
    this.open();
  }

  private topic(k: 'state' | 'act') {
    return PREFIX + this.code + '/' + k;
  }

  private receive(topic: string, payload: Uint8Array) {
    let msg: unknown;
    try {
      msg = JSON.parse(new TextDecoder().decode(payload));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    if (topic.endsWith('/state')) {
      const s = msg as S;
      if (typeof s.rev !== 'number' || s.rev <= this.rev) return;
      this.rev = s.rev;
      this.h.onState(s);
    } else {
      const a = msg as A;
      if (!a.id || this.seenActs.has(a.id)) return;
      this.seenActs.add(a.id);
      this.h.onAct(a);
    }
  }

  /** publish the shared match state (retained, so a player who reconnects gets it straight away) */
  publishState(s: S) {
    if (s.rev > this.rev) this.rev = s.rev;
    const body = JSON.stringify(s);
    for (const c of this.clients) if (c.connected) c.publish(this.topic('state'), body, { qos: 1, retain: true });
  }

  sendAct(a: A) {
    const body = JSON.stringify(a);
    for (const c of this.clients) if (c.connected) c.publish(this.topic('act'), body, { qos: 1 });
  }

  get connected() {
    return this.live.size;
  }

  close() {
    for (const c of this.clients) c.end(true);
    this.clients = [];
  }
}
