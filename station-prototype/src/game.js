// Station Hubs · Japan demo: renderer, player, station interactions, post-box questions,
// route map and the board → depart → map ride → arrive sequence.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { RNG } from './rng.js';
import * as HS from './hs.js';
import * as T from './textures.js';
import { buildStation, PY } from './station.js';
import { makeTrain, FLOOR_Y, DOOR_X } from './train.js';
import { JapanMap, proj, pointAlong } from './japanmap.js';
import { LINE, STATIONS, RIDE } from './demo.js';

const $ = (id) => document.getElementById(id);
const EYE = 1.6; const START_CLOCK = 14 * 60 + 20;
const isTouch = matchMedia('(pointer: coarse)').matches;
const DEMO_IDS = [1613, 1578];

// ---------- renderer, post-processing, sky ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.62;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(68, 1, 0.05, 6000); camera.rotation.order = 'YXZ';
scene.fog = new THREE.FogExp2(0xc8cfd0, 0.0016);

const sky = new Sky(); sky.scale.setScalar(5000); scene.add(sky);
const skyU = sky.material.uniforms; skyU.turbidity.value = 3.2; skyU.rayleigh.value = 1.1; skyU.mieCoefficient.value = 0.004; skyU.mieDirectionalG.value = 0.86;
const envScene = new THREE.Scene(); const envSky = new Sky(); envSky.scale.setScalar(5000); envSky.material = sky.material; envScene.add(envSky);
const pmrem = new THREE.PMREMGenerator(renderer); let envRT = null;

const sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 300 });
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.025; scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xdbe6ff, 0x6a5a3a, 0.35); scene.add(hemi);

let quality = isTouch || innerWidth < 900 ? 'fast' : 'high';
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera); composer.addPass(renderPass);
const gtao = new GTAOPass(scene, camera, 1, 1); gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.2, scale: 1.1, samples: 12 }); gtao.blendIntensity = 0.9; composer.addPass(gtao);
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.55, 0.88); composer.addPass(bloom);
composer.addPass(new OutputPass());
const smaa = new SMAAPass(1, 1); composer.addPass(smaa);
function applyQuality() {
  const pr = quality === 'high' ? Math.min(devicePixelRatio, 1.75) : Math.min(devicePixelRatio, 1);
  renderer.setPixelRatio(pr); composer.setPixelRatio(pr);
  gtao.enabled = quality === 'high';
  const ms = quality === 'high' ? 4096 : 2048;
  if (sun.shadow.mapSize.x !== ms) { sun.shadow.mapSize.set(ms, ms); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  $('qualBtn').textContent = `Quality: ${quality === 'high' ? 'High' : 'Fast'}`;
  resize();
}
function resize() {
  const w = innerWidth; const h = innerHeight; renderer.setSize(w, h, false); composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  if (mapView) mapView.resize(); if (rideView && !$('rideUI').classList.contains('hidden')) rideView.resize();
}
addEventListener('resize', resize);

// sun position from the world clock (late autumn: low sun, early sunset)
let lastEnvElev = null;
function setClock(gameMinutes) {
  const clock = START_CLOCK + gameMinutes;
  const t = (clock - 390) / (1010 - 390); // 6:30 → 16:50
  const elev = Math.max(-3, Math.sin(Math.min(Math.max(t, 0), 1.08) * Math.PI) * 34);
  const az = THREE.MathUtils.degToRad(10 + 55 * Math.min(Math.max(t, 0), 1.1)); // from south toward west
  const e = THREE.MathUtils.degToRad(elev);
  const dir = new THREE.Vector3(-Math.cos(az) * Math.cos(e), Math.sin(e), -Math.sin(az) * Math.cos(e)).normalize();
  skyU.sunPosition.value.copy(dir);
  const day = THREE.MathUtils.smoothstep(elev, -2, 18);
  sun.color.setHSL(0.08, 0.6 * (1 - day) + 0.15, 0.55 + 0.3 * day);
  sun.intensity = 0.15 + 3.2 * THREE.MathUtils.smoothstep(elev, -1, 12);
  sun.userData.dir = dir;
  hemi.intensity = 0.12 + 0.3 * day;
  scene.fog.color.setHSL(0.09 - 0.04 * day, 0.25, 0.35 + 0.42 * day);
  renderer.toneMappingExposure = 0.55 + 0.25 * (1 - day);
  const night = 1 - THREE.MathUtils.smoothstep(elev, 0, 14);
  if (station) {
    for (const m of station.lamps) m.emissiveIntensity = 0.25 + night * 3.5;
    for (const l of station.lights) l.light.intensity = l.day + (l.night - l.day) * night;
  }
  if (lastEnvElev === null || Math.abs(lastEnvElev - elev) > 1.5) {
    lastEnvElev = elev; const old = envRT; envRT = pmrem.fromScene(envScene, 0, 1, 6000); scene.environment = envRT.texture; if (old) old.dispose();
    scene.environmentIntensity = 0.35 + 0.35 * day;
  }
  return clock;
}
const clockStr = (gameMinutes) => { const c = START_CLOCK + gameMinutes; return `${Math.floor(c / 60) % 24}:${String(Math.round(c) % 60).padStart(2, '0')}`; };

// ---------- audio (small synth, no files) ----------
const A = { ctx: null, out: null, engine: null, bell: null, foot: 0 };
function audioInit() {
  if (A.ctx) return;
  try {
    const c = new (window.AudioContext || window.webkitAudioContext)(); A.ctx = c; A.out = c.createGain(); A.out.gain.value = 0.6; A.out.connect(c.destination);
    const noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; A.noise = noise;
    const bed = (freq, q, gain, type = 'lowpass') => { const s = c.createBufferSource(); s.buffer = noise; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = c.createGain(); g.gain.value = gain; s.connect(f).connect(g).connect(A.out); s.start(); return g; };
    bed(380, 0.5, 0.045); A.river = bed(900, 0.4, 0.02, 'bandpass');
    // crickets (suzumushi) chirping
    const cr = c.createOscillator(); cr.frequency.value = 4300; const crg = c.createGain(); crg.gain.value = 0; const lfo = c.createOscillator(); lfo.frequency.value = 22; const lg = c.createGain(); lg.gain.value = 0.006;
    lfo.connect(lg).connect(crg.gain); cr.connect(crg).connect(A.out); cr.start(); lfo.start(); A.cricket = crg;
    setInterval(() => { if (!A.ctx) return; const t = c.currentTime; crg.gain.cancelScheduledValues(t); crg.gain.setValueAtTime(0, t); crg.gain.linearRampToValueAtTime(0.006, t + 0.05); crg.gain.linearRampToValueAtTime(0, t + 0.6); }, 1400);
    // diesel engine bed (off until a train is near)
    const e1 = c.createOscillator(); e1.type = 'sawtooth'; e1.frequency.value = 42; const e2 = c.createOscillator(); e2.type = 'square'; e2.frequency.value = 84;
    const ef = c.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 260; const eg = c.createGain(); eg.gain.value = 0;
    e1.connect(ef); e2.connect(ef); ef.connect(eg).connect(A.out); e1.start(); e2.start(); A.engine = { g: eg, f1: e1, f2: e2 };
  } catch (err) { A.ctx = null; }
}
function tone(freq, t0, dur, type = 'sine', vol = 0.2, slide) {
  if (!A.ctx) return; const c = A.ctx; const o = c.createOscillator(); const g = c.createGain(); o.type = type; o.frequency.value = freq;
  if (slide) o.frequency.linearRampToValueAtTime(slide, c.currentTime + t0 + dur);
  g.gain.setValueAtTime(0, c.currentTime + t0); g.gain.linearRampToValueAtTime(vol, c.currentTime + t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t0 + dur);
  o.connect(g).connect(A.out); o.start(c.currentTime + t0); o.stop(c.currentTime + t0 + dur + 0.05);
}
function hiss(t0, dur, freq, vol, type = 'bandpass') {
  if (!A.ctx) return; const c = A.ctx; const s = c.createBufferSource(); s.buffer = A.noise; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; const g = c.createGain();
  g.gain.setValueAtTime(vol, c.currentTime + t0); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t0 + dur); s.connect(f).connect(g).connect(A.out); s.start(c.currentTime + t0, Math.random() * 2); s.stop(c.currentTime + t0 + dur + 0.05);
}
const sfx = {
  step() { hiss(0, 0.09, 700 + Math.random() * 300, 0.05); },
  card() { [880, 1175, 1568, 2093].forEach((f, i) => tone(f, i * 0.07, 0.5, 'triangle', 0.08)); },
  post() { hiss(0, 0.35, 2500, 0.06, 'highpass'); tone(110, 0.3, 0.25, 'sine', 0.25); },
  stamp() { tone(70, 0, 0.25, 'sine', 0.4); hiss(0, 0.1, 400, 0.1); },
  chime() { tone(1318, 0, 0.6, 'sine', 0.15); tone(1046, 0.38, 0.9, 'sine', 0.15); },
  horn() { tone(370, 0, 1.4, 'sawtooth', 0.05); tone(466, 0, 1.4, 'sawtooth', 0.04); },
  brake() { tone(2400, 0, 1.6, 'sine', 0.02, 1900); },
  clunk() { tone(90, 0, 0.3, 'square', 0.12); hiss(0.05, 0.2, 300, 0.12, 'lowpass'); },
  bellOn() { if (!A.ctx || A.bell) return; const ring = () => { tone(760, 0, 0.32, 'triangle', 0.08); tone(1520, 0, 0.18, 'sine', 0.03); }; ring(); A.bell = setInterval(ring, 470); },
  bellOff() { clearInterval(A.bell); A.bell = null; },
};
function engine(level, speed = 0) {
  if (!A.engine) return; const t = A.ctx.currentTime;
  A.engine.g.gain.setTargetAtTime(level * 0.09, t, 0.3); A.engine.f1.frequency.setTargetAtTime(40 + speed * 3, t, 0.3); A.engine.f2.frequency.setTargetAtTime(80 + speed * 6, t, 0.3);
}

// ---------- data ----------
let D = null; let G = null; let station = null; let stationCfg = null; let mapView = null; let rideView = null; let miniView = null;
async function loadData() {
  const res = await fetch('./data/japan.json');
  const total = Number(res.headers.get('content-length')) || 1600000;
  const reader = res.body.getReader(); const chunks = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; $('loadBar').style.width = Math.min(100, (got / total) * 100) + '%'; $('loadText').textContent = `Station data ${(got / 1048576).toFixed(1)} MB`; }
  const buf = new Uint8Array(got); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
  D = HS.parseData(JSON.parse(new TextDecoder().decode(buf)));
  $('loadBar').style.width = '100%'; $('loadText').textContent = `${D.stations.length.toLocaleString('en')} stations ready`;
  $('start').disabled = false; $('start').textContent = 'Start';
}

// ---------- station loading ----------
let cards = []; // power cards lying around this station
function disposeTree(o) { o.traverse((m) => { if (m.geometry) m.geometry.dispose(); if (m.material) for (const mm of [].concat(m.material)) mm.dispose(); }); }
function loadStation(id) {
  if (station) { scene.remove(station.group); disposeTree(station.group); }
  stationCfg = STATIONS[id]; station = buildStation(stationCfg, LINE); scene.add(station.group);
  cards = [];
  if (G) {
    const rng = new RNG(`${G.seed}:cards:${id}`); const spots = rng.shuffle(station.spots).slice(0, 3);
    spots.forEach((sp, k) => {
      const key = `${id}:${k}`; if (G.found.has(key)) return;
      const power = HS.powerAt(G, id, k);
      const g = new THREE.Group(); g.position.copy(sp.pos);
      const face = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.004, 0.21), [0, 0, new THREE.MeshStandardMaterial({ map: T.powerCardFace(HS.POWERS[power]), emissive: 0xe4f222, emissiveIntensity: 0.25, roughness: 0.4 }), 0, 0, 0].map((m) => m || new THREE.MeshStandardMaterial({ color: 0x0c0a08 })));
      face.position.y = 0.012; face.rotation.y = rng.range(0, 6.28); face.castShadow = true; g.add(face);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.radialGlow('#fff6a0'), color: 0xfff6a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 }));
      glow.scale.setScalar(0.55); glow.position.y = 0.08; g.add(glow);
      station.group.add(g); cards.push({ key, power, spot: sp, obj: g, glow, face, k });
    });
  }
  const sp = stationCfg.spawn; player.pos.set(sp.x, PY, sp.z); player.yaw = sp.yaw; player.pitch = -0.04;
  setClock(G ? G.time : 0); placeSun();
}

// ---------- player ----------
const player = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, bob: 0, stepT: 0 };
const keys = new Set(); let dragging = false; let mode = 'title'; let panel = null;
addEventListener('keydown', (e) => {
  if (mode === 'title' || mode === 'loading') return;
  const k = e.key.toLowerCase();
  if (k === 'escape') { closePanels(); return; }
  if (k === 'tab') { e.preventDefault(); if (mode === 'walk') togglePanel('logUI', renderLog); return; }
  if (panel || mode !== 'walk') return;
  if (k === 'e' || k === 'enter') { interact(); return; }
  if (/^[1-6]$/.test(k)) { openHandCard(Number(k) - 1); return; }
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
canvas.addEventListener('mousedown', () => {
  if (mode !== 'walk' || panel || isTouch) return; dragging = true;
  if (!document.pointerLockElement && canvas.requestPointerLock) { try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (err) { /* drag to look instead */ } }
});
addEventListener('mouseup', () => { dragging = false; });
addEventListener('mousemove', (e) => {
  if (mode !== 'walk' || panel) return;
  if (document.pointerLockElement === canvas || dragging) look(e.movementX, e.movementY, document.pointerLockElement ? 0.0021 : 0.0042);
});
document.addEventListener('pointerlockchange', hintUpdate);
function look(dx, dy, s) { player.yaw -= dx * s; player.pitch = Math.max(-1.3, Math.min(1.3, player.pitch - dy * s)); }
function hintUpdate() { $('hint').classList.toggle('hidden', isTouch || !!document.pointerLockElement || mode !== 'walk' || !!panel); }
// touch: left half joystick, right half look
const touch = { joy: null, o: null, v: new THREE.Vector2(), look: null, last: null };
canvas.addEventListener('touchstart', (e) => {
  for (const t of e.changedTouches) {
    if (t.clientX < innerWidth * 0.45 && touch.joy === null) { touch.joy = t.identifier; touch.o = [t.clientX, t.clientY]; }
    else if (touch.look === null) { touch.look = t.identifier; touch.last = [t.clientX, t.clientY]; }
  }
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === touch.joy) { touch.v.set((t.clientX - touch.o[0]) / 50, (t.clientY - touch.o[1]) / 50).clampLength(0, 1); $('joy').firstElementChild.style.transform = `translate(${touch.v.x * 36}px,${touch.v.y * 36}px)`; }
    if (t.identifier === touch.look && mode === 'walk' && !panel) { look(t.clientX - touch.last[0], t.clientY - touch.last[1], 0.006); touch.last = [t.clientX, t.clientY]; }
  }
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchend', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === touch.joy) { touch.joy = null; touch.v.set(0, 0); $('joy').firstElementChild.style.transform = ''; }
    if (t.identifier === touch.look) touch.look = null;
  }
});
$('useBtn').onclick = () => interact();

const fwd = new THREE.Vector3(); const right = new THREE.Vector3();
function updatePlayer(dt) {
  if (mode === 'walk' && !panel) {
    let mx = 0; let mz = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) mz += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) mz -= 1;
    if (keys.has('KeyA')) mx -= 1; if (keys.has('KeyD')) mx += 1;
    if (keys.has('ArrowLeft')) player.yaw += dt * 2; if (keys.has('ArrowRight')) player.yaw -= dt * 2;
    if (touch.joy !== null) { mx += touch.v.x; mz -= touch.v.y; }
    const len = Math.hypot(mx, mz);
    if (len > 0.05) {
      const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 5.2 : 2.7) * Math.min(len, 1);
      fwd.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw)); right.set(-fwd.z, 0, fwd.x);
      const v = fwd.clone().multiplyScalar(mz / Math.max(len, 1)).addScaledVector(right, mx / Math.max(len, 1)).multiplyScalar(speed * dt);
      const here = station.heightAt(player.pos.x, player.pos.z);
      const ok = (x, z) => { const h = station.heightAt(x, z); return h !== null && Math.abs(h - (here ?? h)) < 0.45 && !station.blocked(x, z, 0.28); };
      if (ok(player.pos.x + v.x, player.pos.z + v.z)) { player.pos.x += v.x; player.pos.z += v.z; }
      else if (ok(player.pos.x + v.x, player.pos.z)) player.pos.x += v.x;
      else if (ok(player.pos.x, player.pos.z + v.z)) player.pos.z += v.z;
      player.bob += dt * speed * 2.4; player.stepT += dt * speed;
      if (player.stepT > 1.35) { player.stepT = 0; sfx.step(); }
    }
    const target = station.heightAt(player.pos.x, player.pos.z); if (target !== null) player.pos.y += (target - player.pos.y) * Math.min(1, dt * 12);
  }
  camera.position.set(player.pos.x, player.pos.y + EYE + Math.sin(player.bob) * 0.025, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
}
function placeSun() {
  const d = sun.userData.dir || new THREE.Vector3(0, 1, 0); const c = new THREE.Vector3(Math.round(camera.position.x / 2) * 2, 0, Math.round(camera.position.z / 2) * 2);
  sun.target.position.copy(c); sun.position.copy(c).addScaledVector(d, 150);
}

// ---------- interaction ----------
let focus = null;
function interactables() {
  const list = station.interact.slice();
  for (const c of cards) list.push({ pos: c.obj.position.clone().setY(c.obj.position.y + 0.1), r: 1.9, label: 'Pick up the card', kind: 'card', card: c });
  return list;
}
function findFocus() {
  if (mode !== 'walk' || panel) return null;
  const eye = camera.position; const f = new THREE.Vector3(); camera.getWorldDirection(f);
  let best = null; let bs = Infinity;
  for (const it of interactables()) {
    const d = it.pos.clone().sub(eye); const flat = Math.hypot(d.x, d.z); if (flat > it.r) continue;
    const dir = d.clone().normalize(); const dot = dir.dot(f);
    if (dot < (it.kind === 'card' ? 0.75 : 0.6) && flat > 0.7) continue;
    const s = flat * (1.6 - dot); if (s < bs) { bs = s; best = it; }
  }
  return best;
}
function interact() {
  if (mode !== 'walk' || panel || !focus) return;
  const cfg = stationCfg;
  switch (focus.kind) {
    case 'post': openPost(); break;
    case 'map': openMap(); break;
    case 'card': pickCard(focus.card); break;
    case 'sign': toast(`${cfg.ja} · ${cfg.kana}`, `${cfg.roman} · ${cfg.town}. JR West ${LINE.ja} ${LINE.en}: ← ${cfg.prev.ja} ${cfg.prev.roman} · ${cfg.next.ja} ${cfg.next.roman} →`); break;
    case 'timetable': toast('時刻表 · Timetable', `A handful of trains a day each way. In Daily Ticket the average wait on the ${LINE.en} is ${LINE.wait} min, so that's what a ride costs here.`); break;
    case 'vending': sfx.clunk(); toast('ガコン!', 'A hot can of coffee, ¥130. Warm hands, no clues.'); break;
    case 'gate': toast('The exit is closed', 'The game is played between stations: you can only leave by train. Find the route map in the waiting room.'); break;
  }
}

// ---------- power cards ----------
function pickCard(c) {
  G.found.add(c.key); station.group.remove(c.obj); cards = cards.filter((x) => x !== c); sfx.card();
  showCard(c.power, `Found ${c.spot.tag} at ${stationCfg.ja}`, [
    { label: G.hand.length >= HS.HAND_MAX ? 'Hand full' : 'Keep it', disabled: G.hand.length >= HS.HAND_MAX, primary: true, fn: () => { G.hand.push(c.power); renderHand(); } },
    { label: 'Use it now', fn: () => usePower(c.power) },
  ]);
}
function showCard(id, where, buttons) {
  const p = HS.POWERS[id]; const el = $('bigCard'); el.innerHTML = '';
  const top = document.createElement('div'); const ic = document.createElement('div'); ic.className = 'ic'; ic.textContent = p.icon; top.append(ic);
  if (p.rare) { const r = document.createElement('span'); r.className = 'rare'; r.textContent = 'Rare'; top.append(r); top.style.display = 'flex'; top.style.justifyContent = 'space-between'; top.style.alignItems = 'flex-start'; }
  const bot = document.createElement('div'); const ja = document.createElement('div'); ja.className = 'ja'; ja.textContent = p.ja;
  const h = document.createElement('h3'); h.textContent = p.name; const t = document.createElement('p'); t.textContent = p.text; bot.append(ja, h, t);
  el.append(top, bot); $('cardWhere').textContent = where;
  const row = $('cardBtns'); row.innerHTML = '';
  for (const b of buttons) { const x = document.createElement('button'); x.type = 'button'; x.className = b.primary ? 'btn' : 'btn ghost'; x.style.background = b.primary ? '' : 'var(--paper)'; x.textContent = b.label; x.disabled = !!b.disabled; x.onclick = () => { closePanels(); b.fn(); }; row.append(x); }
  openPanel('cardUI');
}
function openHandCard(i) {
  const id = G.hand[i]; if (!id) return;
  showCard(id, 'From your hand', [{ label: 'Use it', primary: true, fn: () => { G.hand.splice(i, 1); renderHand(); usePower(id); } }, { label: 'Keep for later', fn: () => {} }]);
}
function usePower(id) {
  const r = HS.playPower(D, G, id); updateHUD(); sfx.chime();
  toast(HS.POWERS[id].name, `${r.text}${r.ruledOut ? ` ${r.ruledOut.toLocaleString('en')} stations ruled out.` : ''}`, 7000);
  checkPinned();
}
function renderHand() {
  const el = $('hand'); el.innerHTML = '';
  G.hand.forEach((id, i) => {
    const p = HS.POWERS[id]; const b = document.createElement('button'); b.type = 'button'; b.className = 'pcard'; b.title = p.text;
    const ic = document.createElement('div'); ic.className = 'ic'; ic.textContent = p.icon; const nm = document.createElement('b'); nm.textContent = p.name; const k = document.createElement('small'); k.textContent = isTouch ? 'Tap to use' : `Key ${i + 1}`;
    b.append(ic, nm, k); b.onclick = () => openHandCard(i); el.append(b);
  });
  if (!G.hand.length) { const s = document.createElement('div'); s.id = 'handHint'; s.textContent = 'No power cards yet. Search the station.'; el.append(s); }
  const fx = $('effects'); fx.innerHTML = '';
  for (const [k, label] of [['express', 'Express Pass ready'], ['freeAsk', 'Next question free'], ['bullet', 'Bullet Ticket ready']]) if (G.effects[k]) { const c = document.createElement('span'); c.className = 'chip'; c.textContent = label; fx.append(c); }
}

// ---------- HUD ----------
function toast(title, text, ms = 6000) {
  const d = document.createElement('div'); d.className = 'toast'; const b = document.createElement('b'); b.textContent = title; d.append(b, document.createTextNode(text));
  $('toasts').prepend(d); while ($('toasts').children.length > 3) $('toasts').lastChild.remove(); setTimeout(() => d.remove(), ms);
}
function updateHUD() {
  if (!G) return; const cfg = stationCfg;
  $('stName').textContent = cfg.ja; $('stSub').textContent = `${cfg.kana} · ${cfg.roman} · JR West ${LINE.ja}`;
  $('gameTime').textContent = HS.fmtClock(G.time);
  $('aliveLine').textContent = `${G.alive.size.toLocaleString('en')} station${G.alive.size === 1 ? '' : 's'} possible`;
  renderHand();
}
function renderLog() {
  const ul = $('logList'); ul.innerHTML = '';
  if (!G.log.length) { const li = document.createElement('li'); li.textContent = 'Nothing asked yet. Find the red post box.'; ul.append(li); return; }
  for (const e of G.log.slice().reverse()) {
    const li = document.createElement('li'); if (e.power) li.className = 'pw';
    const b = document.createElement('b'); b.textContent = e.power ? `${e.ask}: ${e.say}` : e.say; const q = document.createElement('div'); q.textContent = e.power ? '' : e.ask;
    const s = document.createElement('small'); s.textContent = `At ${e.at}${e.cost ? ` · ${e.cost} min` : ''} · ${e.ruledOut.toLocaleString('en')} ruled out · ${e.left.toLocaleString('en')} left`;
    li.append(b, q, s); ul.append(li);
  }
}
$('logBtn').onclick = () => { if (mode === 'walk') togglePanel('logUI', renderLog); };
$('qualBtn').onclick = () => { quality = quality === 'high' ? 'fast' : 'high'; applyQuality(); };
$('giveUp').onclick = () => { closePanels(); endGame(false); };

// ---------- panels ----------
function openPanel(id) { closePanels(); $(id).classList.remove('hidden'); panel = id; if (document.pointerLockElement) document.exitPointerLock(); keys.clear(); hintUpdate(); }
function togglePanel(id, render) { if (panel === id) { closePanels(); return; } render && render(); openPanel(id); }
function closePanels() { for (const id of ['postUI', 'mapUI', 'cardUI', 'logUI']) $(id).classList.add('hidden'); panel = null; hintUpdate(); }
document.querySelectorAll('[data-close]').forEach((b) => b.onclick = closePanels);

// ---------- post box: ask the hider ----------
let qs = []; let cat = 'radar'; let picked = null;
function openPost() {
  qs = HS.buildQuestions(D, D.byId.get(stationCfg.id), G.rideFrom ? D.byId.get(G.rideFrom) : null);
  picked = null; $('reply').classList.add('hidden'); renderPost(); openPanel('postUI');
}
function renderPost() {
  const cats = $('cats'); cats.innerHTML = '';
  for (const c of HS.CATEGORIES) {
    const lock = HS.lockReason(c.id, G); const n = qs.filter((q) => q.cat === c.id && !G.asked.has(q.key)).length;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'cat'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(c.id === cat));
    const l = document.createElement('span'); l.textContent = c.label; const s = document.createElement('small'); s.textContent = lock || `${n} left`;
    b.append(l, s); b.disabled = !!lock || n === 0; b.onclick = () => { cat = c.id; picked = null; renderPost(); }; cats.append(b);
  }
  const c = HS.CATEGORIES.find((x) => x.id === cat); $('catHint').textContent = c.hint;
  const list = $('qList'); list.innerHTML = ''; const lock = HS.lockReason(cat, G);
  for (const q of qs.filter((x) => x.cat === cat)) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'q'; b.setAttribute('aria-selected', String(picked === q));
    const t = document.createElement('b'); t.textContent = q.group; const s = document.createElement('small'); s.textContent = G.asked.has(q.key) ? 'Already asked' : `${G.effects.freeAsk ? 'Free' : q.cost + ' min'}`;
    b.append(t, s); b.disabled = G.asked.has(q.key) || !!lock; b.onclick = () => { picked = q; renderPost(); }; list.append(b);
  }
  $('pcText').textContent = picked ? picked.ask : 'Choose a question.';
  $('pcStamp').innerHTML = ''; const st = document.createElement('div'); const sb = document.createElement('b');
  sb.textContent = picked ? (G.effects.freeAsk ? '0' : String(picked.cost)) : '—'; st.append(sb, document.createTextNode('min')); $('pcStamp').append(st);
  $('postBtn').disabled = !picked;
}
$('postBtn').onclick = () => {
  if (!picked) return; const q = picked; sfx.post();
  const pc = $('postcard'); pc.classList.add('fly'); $('postBtn').disabled = true;
  setTimeout(() => {
    pc.classList.remove('fly');
    const r = HS.ask(D, G, q); updateHUD(); showReply(q, r); sfx.stamp();
  }, 700);
};
function showReply(q, r) {
  $('rAsk').textContent = `“${q.ask}”`;
  const hk = $('rHanko'); hk.className = 'hanko' + (r.answer === 'y' ? '' : ' no'); hk.textContent = r.answer === 'y' ? 'はい' : 'いいえ'; hk.style.fontSize = r.answer === 'y' ? '30px' : '24px';
  $('rSay').textContent = r.say;
  $('rRes').textContent = `${r.ruledOut.toLocaleString('en')} station${r.ruledOut === 1 ? '' : 's'} ruled out · ${r.left.toLocaleString('en')} still possible · ${r.cost ? r.cost + ' min' : 'free'}`;
  $('reply').classList.remove('hidden');
  requestAnimationFrame(() => {
    if (!miniView) miniView = new JapanMap($('miniMap'), D, {}); else miniView.resize();
    miniView.set({ alive: G.alive, here: D.byId.get(stationCfg.id), lineId: LINE.id, lineColor: LINE.color });
    fitAlive(miniView);
  });
  picked = null;
}
function fitAlive(view) {
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
  for (const id of G.alive) { const s = D.byId.get(id); const [x, y] = proj(s.lon, s.lat); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const here = D.byId.get(stationCfg.id); const [hx, hy] = proj(here.lon, here.lat); x0 = Math.min(x0, hx); x1 = Math.max(x1, hx); y0 = Math.min(y0, hy); y1 = Math.max(y1, hy);
  const z = Math.min(view.w / Math.max(x1 - x0, 0.05) * 0.85, view.h / Math.max(y1 - y0, 0.05) * 0.85, 3000);
  view.center = [(x0 + x1) / 2, (y0 + y1) / 2]; view.zoom = z; view.draw();
}
$('askMore').onclick = () => { $('reply').classList.add('hidden'); renderPost(); };
$('postDone').onclick = () => { closePanels(); checkPinned(); };
function checkPinned() { if (G.alive.size === 1 && mode === 'walk') setTimeout(() => endGame(true), 600); }

// ---------- route map ----------
function openMap() {
  openPanel('mapUI');
  const here = D.byId.get(stationCfg.id);
  if (!mapView) mapView = new JapanMap($('mapCanvas'), D, { interactive: true, onPick: pickDest }); else mapView.resize();
  mapView.set({ alive: G.alive, here, demoIds: DEMO_IDS, lineId: LINE.id, lineColor: LINE.color, selected: null, pulse: true, demoSub: () => 'Ride here' });
  mapView.lookAt(here.lon, here.lat, 900); mapView.flyTo(here.lon + (stationCfg.id === 1613 ? 0.02 : -0.02), here.lat + (stationCfg.id === 1613 ? 0.02 : -0.02), 2600, 1100);
  $('mapCount').textContent = `${G.alive.size.toLocaleString('en')} of ${D.stations.length.toLocaleString('en')} stations could still be the hider. Pick where to ride next.`;
  $('dest').classList.add('hidden');
  const other = DEMO_IDS.find((i) => i !== stationCfg.id); setTimeout(() => pickDest(D.byId.get(other)), 500);
}
function rideTimes() {
  const wait = G.effects.express ? 0 : LINE.wait; const onBoard = Math.ceil(RIDE.minutes * (G.effects.bullet ? 0.5 : 1));
  return { wait, onBoard, arrive: G.time + wait + onBoard };
}
function pickDest(s) {
  const el = $('dest'); if (!s) { el.classList.add('hidden'); mapView.set({ selected: null }); return; }
  mapView.set({ selected: s }); el.innerHTML = ''; el.classList.remove('hidden');
  const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = s.ja;
  const en = document.createElement('div'); en.className = 'en'; en.textContent = `${s.en} · ${D.prefs[s.pref].en} · ${s.lines.map((l) => D.lines[l]?.[1]).filter(Boolean).slice(0, 3).join(', ')}`;
  el.append(nm, en);
  const here = stationCfg.id;
  if (s.id === here) { const p = document.createElement('p'); p.className = 'note'; p.textContent = 'You are here.'; el.append(p); return; }
  if (DEMO_IDS.includes(s.id)) {
    const t = rideTimes(); const times = document.createElement('div'); times.className = 'times';
    for (const [k, v] of [['Wait', t.wait ? `${t.wait} min` : 'none'], ['On board', `${t.onBoard} min`], ['Arrive at', HS.fmtClock(t.arrive)]]) { const d = document.createElement('div'); d.textContent = k; const b = document.createElement('b'); b.textContent = v; d.prepend(b); times.append(d); }
    const go = document.createElement('button'); go.type = 'button'; go.className = 'btn'; go.textContent = `Take the train to ${s.ja}`; go.onclick = () => startBoarding(s.id);
    const note = document.createElement('p'); note.className = 'note'; note.textContent = `${LINE.ja} ${LINE.en}, ${RIDE.km} km. ${G.alive.has(s.id) ? 'Could still be the hider.' : 'Your answers rule this one out.'}`;
    el.append(times, go, note);
  } else {
    const p = document.createElement('p'); p.className = 'note';
    p.textContent = `${G.alive.has(s.id) ? 'Could still be the hider.' : 'Ruled out.'} Only 北小谷 and 平岩 are built in this demo, so you can't ride here yet.`; el.append(p);
  }
}
$('mapJapan').onclick = () => mapView.fitJapan();
$('mapHere').onclick = () => { const h = D.byId.get(stationCfg.id); mapView.flyTo(h.lon, h.lat, 2600); };
$('mapClose').onclick = closePanels;

// ---------- boarding → departure → ride map → arrival ----------
let seq = null; let train = null;
function run(steps) { seq = { steps, i: 0, t: 0 }; steps[0].start && steps[0].start(); }
function updateSeq(dt) {
  if (!seq) return; const s = seq.steps[seq.i]; seq.t += dt; const u = s.dur ? Math.min(seq.t / s.dur, 1) : 1;
  s.update && s.update(u, dt);
  if (seq.t >= s.dur) { s.end && s.end(); seq.i++; seq.t = 0; if (seq.i >= seq.steps.length) { seq = null; return; } const n = seq.steps[seq.i]; n.start && n.start(); }
}
const fade = (on) => { $('fade').style.opacity = on ? 1 : 0; };
const ease = (u) => u * u * (3 - 2 * u);
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
const lerpAngle = (a, b, t) => { let d = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI; return a + d * t; };

function startBoarding(destId) {
  closePanels(); mode = 'board'; hintUpdate(); $('prompt').classList.add('hidden');
  const fromId = stationCfg.id; const dir = destId === 1578 ? 1 : -1; // Hiraiwa is north (+x) of Kita-Otari
  const times = rideTimes(); G.effects.express = false; G.effects.bullet = false; renderHand();
  const destLabel = dir > 0 ? '糸魚川' : '南小谷';
  let stopX; let walk; let offX = 0; let yaw0 = 0; const boardZ = 2.25;
  const crossing = () => station.crossing.length > 0;
  run([
    { dur: 0.6, start: () => fade(true) },
    { dur: 0.6, start: () => {
      const bx = stationCfg.boardX; player.pos.set(bx, PY, boardZ); player.yaw = yawTo(-dir, -0.35); player.pitch = -0.03;
      train = makeTrain(LINE, destLabel); train.group.rotation.y = dir > 0 ? 0 : Math.PI; stopX = bx - dir * DOOR_X[1];
      train.group.position.set(stopX - dir * 230, 0, 0); scene.add(train.group); fade(false);
      toast(`The ${clockStr(G.time + times.wait)} for ${destLabel}`, times.wait ? `You wait ${times.wait} minutes on the platform.` : 'Express Pass: the train is already rolling in.', 4500);
    } },
    { dur: 8.5, start: () => { sfx.horn(); if (crossing()) sfx.bellOn(); }, update: (u) => {
      const e = 1 - (1 - u) ** 2.4; train.group.position.x = stopX - dir * 230 * (1 - e);
      engine(1 - u * 0.5, (1 - e) * 20); if (u > 0.82 && !train.braked) { train.braked = true; sfx.brake(); }
      const tx = train.group.position.x + dir * 8; player.yaw = lerpAngle(player.yaw, yawTo(tx - player.pos.x, -0.2 - player.pos.z), 0.06);
      G.time = Math.round(G.time); setCrossing(true);
    }, end: () => { G.time += times.wait; updateHUD(); setClock(G.time); } },
    { dur: 1.3, start: () => { sfx.chime(); engine(0.45, 0); }, update: (u) => { train.setDoors(1, ease(u)); player.yaw = lerpAngle(player.yaw, 0, 0.08); } },
    { dur: 2.6, start: () => { walk = { x0: player.pos.x, z0: player.pos.z }; yaw0 = player.yaw; }, update: (u, dt) => {
      const a = Math.min(u / 0.45, 1); const b2 = Math.max((u - 0.45) / 0.55, 0);
      player.pos.z = walk.z0 + (0.6 - walk.z0) * ease(a);
      player.pos.x = walk.x0 - dir * 3.0 * ease(b2);
      player.pos.y = PY + (FLOOR_Y - PY) * ease(a);
      // step in, turn along the aisle, then look out of the far window at the valley
      player.yaw = u < 0.55 ? lerpAngle(yaw0, yawTo(-dir, -0.3), ease(Math.min(u / 0.55, 1))) : lerpAngle(yawTo(-dir, -0.3), dir > 0 ? -0.4 : 0.4, ease((u - 0.55) / 0.45));
      player.pitch = -0.06;
      player.bob += dt * 6; if (Math.random() < dt * 3) sfx.step();
    } },
    { dur: 1.3, start: () => sfx.chime(), update: (u) => train.setDoors(1, 1 - ease(u)), end: () => { offX = player.pos.x - train.group.position.x; } },
    { dur: 5.2, start: () => { engine(1, 4); if (crossing()) sfx.bellOn(); }, update: (u) => {
      const t = u * 5.2; train.group.position.x = stopX + dir * 1.25 * t * t; player.pos.x = train.group.position.x + offX;
      player.pos.y = FLOOR_Y + Math.sin(t * 9) * 0.004; engine(1, t * 3);
      if (u > 0.8) fade(true);
    } },
    { dur: 0.5, start: () => { sfx.bellOff(); engine(0.25, 6); setCrossing(false); } },
    { dur: 8, start: () => startRideMap(fromId, destId, times), update: (u) => updateRideMap(u), end: () => fade(true) },
    { dur: 0.6 },
    { dur: 0.8, start: () => {
      // arrive: new station, train at the platform, you inside facing the door
      $('rideUI').classList.add('hidden'); mode = 'board';
      G.rideFrom = fromId; G.here = D.byId.get(destId); G.trips++;
      loadStation(destId);
      const bx = stationCfg.boardX; stopX = bx - dir * DOOR_X[1];
      scene.remove(train.group); disposeTree(train.group); train = makeTrain(LINE, destLabel); train.group.rotation.y = dir > 0 ? 0 : Math.PI; train.group.position.set(stopX, 0, 0); scene.add(train.group);
      player.pos.set(bx - dir * 3.0, FLOOR_Y, 0.6); player.yaw = yawTo(dir, 0.4); player.pitch = -0.03; engine(0.45, 0);
      fade(false); updateHUD();
    } },
    { dur: 1.3, start: () => sfx.chime(), update: (u) => train.setDoors(1, ease(u)) },
    { dur: 2.6, start: () => { walk = { x0: player.pos.x, z0: player.pos.z, yaw: player.yaw }; }, update: (u, dt) => {
      player.pos.x = walk.x0 + (stationCfg.boardX - walk.x0) * ease(Math.min(u * 1.8, 1));
      player.pos.z = walk.z0 + (2.6 - walk.z0) * ease(Math.max((u - 0.45) / 0.55, 0)); player.pos.y = FLOOR_Y + (PY - FLOOR_Y) * ease(Math.min(Math.max((u - 0.6) / 0.3, 0), 1));
      player.yaw = u < 0.4 ? lerpAngle(walk.yaw, yawTo(dir * 0.5, 1), ease(u / 0.4)) : lerpAngle(yawTo(dir * 0.5, 1), stationCfg.spawn.yaw, ease((u - 0.4) / 0.6)); player.bob += dt * 6; if (Math.random() < dt * 3) sfx.step();
    } },
    { dur: 1.2, start: () => sfx.chime(), update: (u) => train.setDoors(1, 1 - ease(u)) },
    { dur: 7, start: () => {
      mode = 'walk'; hintUpdate(); engine(1, 4); if (crossing()) sfx.bellOn();
      const st = stationCfg; toast(`${st.ja} · ${st.roman}`, `Arrived ${clockStr(G.time)}. Look for power cards, then post a question from the red box.`, 6000);
    }, update: (u) => { const t = u * 7; train.group.position.x = stopX + dir * 1.3 * t * t; engine(1 - u, t * 3); setCrossing(u < 0.6); }, end: () => {
      sfx.bellOff(); engine(0, 0); setCrossing(false); scene.remove(train.group); disposeTree(train.group); train = null;
    } },
  ]);
}
function setCrossing(on) {
  const t = performance.now() / 1000; const blink = Math.floor(t * 2.1) % 2;
  for (const c of station.crossing) {
    c.lamps[0].emissiveIntensity = on && blink ? 4 : 0; c.lamps[1].emissiveIntensity = on && !blink ? 4 : 0;
    const target = on ? 0 : c.face * 1.45; c.arm.rotation.z += (target - c.arm.rotation.z) * 0.05;
  }
}

let ride = null;
function startRideMap(fromId, destId, times) {
  mode = 'ride'; $('rideUI').classList.remove('hidden');
  const a = D.byId.get(fromId); const b = D.byId.get(destId);
  if (!rideView) rideView = new JapanMap($('rideCanvas'), D, {}); rideView.resize();
  const route = rideView.routeBetween(LINE.id, a, b);
  ride = { a, b, route, t0: G.time, times };
  rideView.set({ alive: G.alive, lineId: LINE.id, lineColor: LINE.color, route, progress: 0, train: route[0], here: null, demoIds: [fromId, destId], demoSub: (s) => (s.id === fromId ? 'From' : 'To'), selected: null });
  // start on central Japan, then fly down to the line
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
  for (const [x, y] of route) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const z = Math.min(rideView.w / ((x1 - x0) * 3.2 || 1), rideView.h / ((y1 - y0) * 2.4 || 1));
  const [clon, clat] = [(a.lon + b.lon) / 2, (a.lat + b.lat) / 2 - 0.004];
  rideView.lookAt(137.3, 36.2, Math.min(rideView.w, rideView.h) / 7); setTimeout(() => rideView.flyTo(clon, clat, z, 2600), 400);
  $('rFrom').textContent = a.ja; $('rTo').textContent = b.ja;
  $('rMeta').textContent = `${times.wait ? `Waited ${times.wait} min · ` : ''}${times.onBoard} min on board · ${RIDE.km} km`;
  setTimeout(() => fade(false), 50);
}
function updateRideMap(u) {
  const r = ride; const v = Math.min(Math.max((u - 0.42) / 0.55, 0), 1); const e = ease(v);
  rideView.set({ progress: e, train: pointAlong(r.route, e) });
  G.time = r.t0 + r.times.onBoard * e; $('rideBar').firstElementChild.style.width = (e * 100) + '%';
  $('rClock').textContent = `Game time ${HS.fmtClock(G.time)} · ${clockStr(G.time)}`; updateHUD();
  if (u >= 1) { G.time = r.t0 + r.times.onBoard; setClock(G.time); }
}

// ---------- end ----------
function endGame(win) {
  mode = 'end'; closePanels(); if (document.pointerLockElement) document.exitPointerLock();
  const h = G.hider; const here = D.byId.get(stationCfg.id);
  $('endTitle').textContent = win ? 'Pinned down!' : 'The hider was…';
  $('endText').textContent = win
    ? `Only one station is left: ${h.ja} ${h.en}, ${D.prefs[h.pref].en}. In the full game you'd ride there to tag them. Game time ${HS.fmtClock(G.time)}, ${G.log.length} questions and powers.`
    : `${h.ja} ${h.en} in ${D.prefs[h.pref].en}, ${HS.fmtKm(HS.km(h, here))} from ${here.ja} as the crow flies. You had it down to ${G.alive.size.toLocaleString('en')} stations after ${HS.fmtClock(G.time)} of game time.`;
  $('endUI').classList.remove('hidden');
}
$('again').onclick = () => { $('endUI').classList.add('hidden'); startGame(); };

// ---------- start ----------
function startGame() {
  const seed = `demo-${Math.floor(Math.random() * 1e9)}`;
  G = HS.newGame(D, seed, 1613); G.trips = 0;
  $('title').classList.add('hidden'); $('hud').classList.remove('hidden'); if (isTouch) $('touch').classList.remove('hidden');
  loadStation(1613); mode = 'walk'; updateHUD(); hintUpdate();
  toast('You are the seeker', 'The hider is somewhere in Japan. Search this station for power cards, post questions from the red box, and use the route map in the waiting room to ride on.', 9000);
}
$('start').onclick = () => { audioInit(); if (A.ctx && A.ctx.state === 'suspended') A.ctx.resume(); startGame(); };
if (isTouch) $('ctrlText').textContent = 'Left thumb to walk, right thumb to look, Use button to interact.';

// ---------- loop ----------
const clock = new THREE.Clock(); let simScale = 1;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05) * simScale; const time = clock.elapsedTime;
  if (mode === 'ride') { updateSeq(dt); return; }
  if (mode === 'title' || mode === 'loading') {
    const a = time * 0.04; const c = stationCfg.spawn;
    camera.position.set(c.x + 4 + Math.sin(a) * 22, 6.5 + Math.sin(a * 0.7) * 1.5, 24 + Math.cos(a) * 6); camera.lookAt(c.x + 6 + Math.sin(a) * 6, 1.5, 4);
  } else {
    updateSeq(dt); updatePlayer(dt);
  }
  if (station) {
    station.env.wind.value = time;
    for (const c of cards) { c.glow.material.opacity = 0.28 + Math.sin(time * 3 + c.k) * 0.12; c.face.position.y = 0.012 + Math.max(0, Math.sin(time * 2 + c.k)) * 0.02; }
    if (!seq) setCrossing(false);
  }
  focus = findFocus();
  const pr = $('prompt');
  if (focus) { pr.innerHTML = ''; const k = document.createElement('kbd'); k.textContent = isTouch ? 'Use' : 'E'; pr.append(k, document.createTextNode(focus.label)); pr.classList.remove('hidden'); }
  else pr.classList.add('hidden');
  placeSun();
  composer.render(dt);
}

loadStation(1613); applyQuality(); setClock(0); frame();
loadData().catch((e) => { $('loadText').textContent = 'Could not load the station data: ' + e.message; });
window.__proto = { get G() { return G; }, get mode() { return mode; }, get D() { return D; }, player, get station() { return station; }, startBoarding, openMap, set speed(v) { simScale = v; }, openPost, loadStation, setClock };
