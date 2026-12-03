import { useState } from 'react';
import Icon from './Icon';

// Small synthesised sound effects (no audio files): a card flick and a two-note station chime.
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

/** arriving at a station: a two-note platform chime */
export function playArrive() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  tone(a, 1046.5, t, 0.45, 0.045);
  tone(a, 1318.5, t + 0.16, 0.6, 0.04);
  tone(a, 2093, t, 0.25, 0.008);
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
    <button className="btn sm ghost" onClick={flip} aria-pressed={on} title="Sound effects">
      <Icon name={on ? 'volume' : 'mute'} size={16} />Sound {on ? 'on' : 'off'}
    </button>
  );
}
