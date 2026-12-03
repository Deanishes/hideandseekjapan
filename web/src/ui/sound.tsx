import { useState } from 'react';
import Icon from './Icon';

// Small synthesised sound effects (no audio files): train rides, regional station chimes, the start countdown,
// answers, cards, the turn timer and the end of a hunt. One switch (Settings → Sound) turns them all off.
const KEY = 'hsj:sound';
let ctx: AudioContext | null = null;

export function soundOn(): boolean {
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
}

function audio(): AudioContext | null {
  if (!soundOn() || typeof window === 'undefined') return null;
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch { return null; }
}

function tone(a: AudioContext, freq: number, at: number, len: number, vol: number, type: OscillatorType = 'sine', glide?: number) {
  const o = a.createOscillator(), g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (glide) o.frequency.exponentialRampToValueAtTime(glide, at + len * 0.6);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(a.destination);
  o.start(at);
  o.stop(at + len + 0.02);
}

/** a card being played: a soft paper flick and a small rising tick */
export function playCard() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  const n = Math.floor(a.sampleRate * 0.07);
  const buf = a.createBuffer(1, n, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = buf;
  f.type = 'bandpass';
  f.frequency.value = 2600;
  f.Q.value = 0.9;
  g.gain.value = 0.09;
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
  tone(a, 620, t + 0.03, 0.16, 0.045, 'triangle', 930);
}

/** a soft bell voice: a sine with a quiet octave and a faint inharmonic shimmer */
function bell(a: AudioContext, freq: number, at: number, len: number, vol: number, type: OscillatorType = 'sine') {
  tone(a, freq, at, len, vol, type);
  tone(a, freq * 2, at, len * 0.6, vol * 0.18);
  tone(a, freq * 2.76, at, len * 0.3, vol * 0.05);
}

/** short departure-melody style motifs, one per region (semitones above the region's base note) */
export const CHIMES: { base: number; beat: number; notes: number[]; type: OscillatorType }[] = [
  /* Hokkaido */ { base: 698.5, beat: 0.2, notes: [0, 4, 7, 12, 7], type: 'sine' },
  /* Tohoku */ { base: 659.3, beat: 0.17, notes: [7, 4, 2, 0, 2, 4], type: 'sine' },
  /* Kanto */ { base: 784, beat: 0.13, notes: [0, 2, 4, 7, 4, 9, 7], type: 'triangle' },
  /* Chubu */ { base: 587.3, beat: 0.16, notes: [12, 9, 7, 9, 4, 7], type: 'sine' },
  /* Kansai */ { base: 740, beat: 0.12, notes: [0, 5, 9, 12, 9, 5, 7], type: 'triangle' },
  /* Chugoku */ { base: 622.3, beat: 0.16, notes: [4, 7, 9, 7, 4, 2, 4], type: 'sine' },
  /* Shikoku */ { base: 830.6, beat: 0.18, notes: [0, 2, 7, 9, 12], type: 'sine' },
  /* Kyushu */ { base: 554.4, beat: 0.14, notes: [9, 7, 4, 7, 9, 12, 14], type: 'triangle' },
];
/** each line plays its region's motif a little differently: shifted, and faster or slower */
const LINE_VARIANT = [{ shift: 0, pace: 1 }, { shift: 2, pace: 0.9 }, { shift: -3, pace: 1.12 }];

/** arriving at a station: a short platform melody for its region (and line); the default is the old two-note chime */
export function playArrive(where?: { region?: number; line?: number }) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  const c = where?.region != null ? CHIMES[where.region] : undefined;
  if (!c) {
    tone(a, 1046.5, t, 0.45, 0.045);
    tone(a, 1318.5, t + 0.16, 0.6, 0.04);
    tone(a, 2093, t, 0.25, 0.008);
    return;
  }
  const v = LINE_VARIANT[Math.abs(where?.line ?? 0) % LINE_VARIANT.length];
  const beat = c.beat * v.pace;
  c.notes.forEach((n, i) => {
    const last = i === c.notes.length - 1;
    bell(a, c.base * 2 ** ((n + v.shift) / 12), t + i * beat, last ? 0.7 : beat * 2.2, last ? 0.03 : 0.026, c.type);
  });
}

// ------------------------------------------------------------------ the train
let noiseBuf: AudioBuffer | null = null;
/** a few seconds of brown noise, made once */
function noise(a: AudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === a.sampleRate) return noiseBuf;
  const n = a.sampleRate * 2;
  const b = a.createBuffer(1, n, a.sampleRate);
  const d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < n; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last * 3.5;
  }
  noiseBuf = b;
  return b;
}

/** a burst of filtered noise: a rail joint, a camera shutter */
function knock(a: AudioContext, at: number, freq: number, vol: number, len = 0.05, out: AudioNode = a.destination) {
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = noise(a);
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = 1.2;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  src.connect(f).connect(g).connect(out);
  src.start(at, Math.random() * 1.5);
  src.stop(at + len + 0.02);
}

/** a train on the move for `ms` (at most 9 s): a low rumble and the clack of the rail joints; returns a stop */
export function playTrain(ms: number): () => void {
  const a = audio();
  if (!a) return () => {};
  const dur = Math.min(9, Math.max(0.8, ms / 1000));
  const t = a.currentTime + 0.02;
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = noise(a);
  src.loop = true;
  f.type = 'lowpass';
  f.frequency.value = 260;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.05, t + Math.min(0.5, dur / 3));
  g.gain.setValueAtTime(0.05, t + dur - Math.min(0.7, dur / 3));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
  src.stop(t + dur + 0.05);
  // ta-tan, ta-tan: two knocks per rail joint, quieter at the start and the end
  const joints = a.createGain();
  joints.connect(a.destination);
  for (let k = t + 0.25; k < t + dur - 0.3; k += 0.62) {
    const edge = Math.min(1, (k - t) / 0.8, (t + dur - k) / 0.8);
    knock(a, k, 1500, 0.02 * edge, 0.05, joints);
    knock(a, k + 0.13, 1300, 0.017 * edge, 0.05, joints);
  }
  return () => {
    try {
      const now = a.currentTime;
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
      src.stop(now + 0.2);
      joints.gain.setValueAtTime(joints.gain.value, now);
      joints.gain.linearRampToValueAtTime(0, now + 0.1);
    } catch { /* already stopped */ }
  };
}

// ------------------------------------------------------------------ the start countdown and the turn timer
/** a soft tick: the countdown numbers, and the last seconds of a turn */
export function playTick(high = false) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  tone(a, high ? 1568 : 1175, t, 0.09, 0.035, 'triangle');
}

/** 出発: the departure bell at the end of the countdown */
export function playDepart() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  [523.3, 659.3, 784, 1046.5].forEach((f, i) => bell(a, f, t + i * 0.09, i === 3 ? 0.9 : 0.35, 0.03));
}

/** the turn timer ran out: two low notes */
export function playTimeout() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  tone(a, 330, t, 0.22, 0.04, 'triangle');
  tone(a, 247, t + 0.2, 0.35, 0.04, 'triangle');
}

// ------------------------------------------------------------------ answers and moments
/** the hider answers: up for yes, down for no, a low buzz for a veto, a shutter for a photo */
export function playAnswer(kind: 'yes' | 'no' | 'veto' | 'photo') {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  if (kind === 'yes') { tone(a, 659.3, t, 0.14, 0.035); tone(a, 987.8, t + 0.1, 0.24, 0.035); }
  else if (kind === 'no') { tone(a, 587.3, t, 0.14, 0.035); tone(a, 440, t + 0.1, 0.24, 0.032); }
  else if (kind === 'veto') { tone(a, 155, t, 0.28, 0.03, 'square'); tone(a, 147, t + 0.02, 0.28, 0.02, 'sawtooth'); }
  else { knock(a, t, 3200, 0.06, 0.03); knock(a, t + 0.07, 2400, 0.05, 0.04); }
}

/** a power earned: a small sparkle */
export function playReward() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  [1318.5, 1760, 2093].forEach((f, i) => tone(a, f, t + i * 0.07, 0.18, 0.022));
}

/** Final Approach: a low note and a rising three-note call */
export function playFinal() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  tone(a, 110, t, 1.2, 0.035, 'triangle');
  [220, 261.6, 329.6].forEach((f, i) => tone(a, f, t + 0.15 + i * 0.16, i === 2 ? 0.8 : 0.3, 0.035, 'triangle'));
}

/** found the hider: a short fanfare */
export function playFound() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  [523.3, 659.3, 784, 1046.5].forEach((f, i) => bell(a, f, t + i * 0.12, i === 3 ? 1.1 : 0.3, 0.035, 'triangle'));
  bell(a, 784, t + 0.48, 1.1, 0.02);
}

/** gave up: three notes down */
export function playGiveUp() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  [392, 329.6, 261.6].forEach((f, i) => tone(a, f, t + i * 0.18, 0.3, 0.03, 'triangle'));
}

export function SoundToggle() {
  const [on, setOn] = useState(soundOn);
  const flip = () => {
    const v = !on;
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* ignore */ }
    setOn(v);
    if (v) playArrive();
  };
  return (
    <button className="btn sm ghost" onClick={flip} aria-pressed={on} title="All game sounds: trains, chimes, countdown, answers, cards and the turn timer">
      <Icon name={on ? 'volume' : 'mute'} size={16} />Sound {on ? 'on' : 'off'}
    </button>
  );
}

/** the hider's emotes, heard on the seekers' devices */
export function playEmote(id: string) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  if (id === 'wave') {
    // "catch me!": two quick whistles up
    tone(a, 520, t, 0.22, 0.05, 'sine', 1040);
    tone(a, 620, t + 0.24, 0.3, 0.05, 'sine', 1240);
  } else if (id === 'tick') {
    // a clock: tick, tock, tick, tock
    for (let i = 0; i < 4; i++) tone(a, i % 2 ? 1250 : 1650, t + i * 0.22, 0.05, 0.05, 'square');
  } else if (id === 'cold') {
    // brrr: a shivering slide down
    for (let i = 0; i < 6; i++) tone(a, 980 - i * 70 + (i % 2) * 60, t + i * 0.07, 0.09, 0.035, 'triangle');
  } else {
    // ha ha ha
    [720, 640, 560].forEach((f, i) => tone(a, f, t + i * 0.15, 0.12, 0.05, 'triangle', f * 0.85));
  }
}
