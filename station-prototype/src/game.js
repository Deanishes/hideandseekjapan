// Game shell: player controller, HUD, route-map UI, train trip, clues and the hide-and-seek loop.
import * as THREE from '../lib/three.module.min.js';
import { RNG } from './rng.js';
import { THEMES, generateLine, departuresAt, nextDeparture, fmtTime, makeClue, MIN_PER_STOP } from './world.js';
import { buildStation, makeTrain, makePerson } from './station.js';
import * as T from './textures.js';

const $ = (id) => document.getElementById(id);
const START_TIME = 10 * 60; const DEADLINE = 17 * 60 + 30; const EYE = 1.62;
const CARD_INFO = {
  lantern: { name: 'Lantern', text: 'Clue stubs glow brightly at every station.' },
  radar: { name: 'Radar', text: 'Asks: is the hider within 3 stops of here?' },
  compass: { name: 'Compass', text: 'Points toward the hider along the line.' },
};

// ---------- renderer & scenes ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 1500);
camera.rotation.order = 'YXZ';

const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  uniforms: { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color() } },
  vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
  fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunColor; varying vec3 vP;
    void main(){ vec3 d = normalize(vP); float h = max(d.y, 0.0); vec3 c = mix(horizon, top, pow(h, 0.55));
      float s = max(dot(d, normalize(sunDir)), 0.0); c += sunColor * (pow(s, 600.0) * 3.0 + pow(s, 10.0) * 0.3);
      if (d.y < 0.0) c = horizon * 0.85; gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
function makeEnv(scene) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), skyMat); sky.frustumCulled = false; scene.add(sky);
  const sun = new THREE.DirectionalLight(0xffffff, 2.5); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5a6b3a, 0.8); scene.add(hemi);
  scene.fog = new THREE.Fog(0xffffff, 60, 420);
  return { sky, sun, hemi, scene };
}
const scene = new THREE.Scene(); const env = makeEnv(scene);
const tripScene = new THREE.Scene(); const tripEnv = makeEnv(tripScene);

function resize() {
  const w = innerWidth; const h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ---------- audio (tiny synth, no files) ----------
const audio = { ctx: null, master: null, bellTimer: null };
function audioInit() {
  if (audio.ctx) return;
  try {
    audio.ctx = new (window.AudioContext || window.webkitAudioContext)();
    audio.master = audio.ctx.createGain(); audio.master.gain.value = 0.5; audio.master.connect(audio.ctx.destination);
    // wind bed
    const len = audio.ctx.sampleRate * 2; const buf = audio.ctx.createBuffer(1, len, audio.ctx.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = audio.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = audio.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const g = audio.ctx.createGain(); g.gain.value = 0.05; src.connect(lp).connect(g).connect(audio.master); src.start();
  } catch (e) { audio.ctx = null; }
}
function tone(freq, t0, dur, type = 'sine', vol = 0.2) {
  if (!audio.ctx) return; const c = audio.ctx; const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(0, c.currentTime + t0);
  g.gain.linearRampToValueAtTime(vol, c.currentTime + t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t0 + dur);
  o.connect(g).connect(audio.master); o.start(c.currentTime + t0); o.stop(c.currentTime + t0 + dur + 0.05);
}
const sfx = {
  chime() { tone(988, 0, 0.5, 'sine', 0.18); tone(1319, 0.12, 0.7, 'sine', 0.16); },
  buy() { tone(523, 0, 0.12, 'square', 0.06); tone(784, 0.1, 0.2, 'square', 0.06); tone(300, 0.35, 0.25, 'triangle', 0.15); },
  melody() { [659, 784, 880, 1047, 880, 784].forEach((f, i) => tone(f, i * 0.16, 0.3, 'triangle', 0.09)); },
  bellStart() { if (!audio.ctx || audio.bellTimer) return; const ring = () => { tone(740, 0, 0.35, 'triangle', 0.12); tone(1480, 0, 0.2, 'sine', 0.04); }; ring(); audio.bellTimer = setInterval(ring, 480); },
  bellStop() { clearInterval(audio.bellTimer); audio.bellTimer = null; },
  win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.5, 'triangle', 0.12)); },
};

// ---------- game state ----------
const G = {
  mode: 'title', themeId: 'japan', seed: '', line: null, cur: 0, hiderIdx: 0, clock: START_TIME,
  clues: [], collected: new Set(), cards: [], lantern: false, vendUsed: new Set(), visited: new Set(), trips: 0,
  station: null, tokens: [], hider: null, train: null, trainAnim: null, panel: null, selected: null,
};
const player = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, vy: 0, bob: 0 };
const keys = new Set();

function randomSeed() {
  const w = ['kumo', 'tetsu', 'hoshi', 'kaze', 'yuki', 'mori', 'sora', 'umi', 'hana', 'tsuki', 'fern', 'ember', 'owl', 'moss'];
  return `${w[Math.floor(Math.random() * w.length)]}-${Math.floor(Math.random() * 9000 + 1000)}`;
}
$('seed').value = randomSeed();
$('reroll').onclick = () => { $('seed').value = randomSeed(); };
document.querySelectorAll('.theme').forEach((b) => b.onclick = () => {
  G.themeId = b.dataset.theme; document.querySelectorAll('.theme').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
});
$('start').onclick = () => { audioInit(); startGame($('seed').value.trim() || randomSeed(), G.themeId); };
$('againSame').onclick = () => startGame(G.seed, G.themeId);
$('againNew').onclick = () => { $('endScreen').classList.add('hidden'); $('title').classList.remove('hidden'); $('seed').value = randomSeed(); G.mode = 'title'; };

function startGame(seed, themeId) {
  G.seed = seed; G.themeId = themeId;
  G.line = generateLine(seed, themeId);
  const rng = new RNG(seed + ':game:' + themeId); const n = G.line.stations.length;
  G.cur = rng.int(0, n - 1);
  do { G.hiderIdx = rng.int(0, n - 1); } while (Math.abs(G.hiderIdx - G.cur) < 3);
  Object.assign(G, { clock: START_TIME, clues: [], collected: new Set(), cards: ['lantern'], lantern: false, vendUsed: new Set(), visited: new Set(), trips: 0 });
  document.documentElement.style.setProperty('--line', G.line.operator.color);
  document.body.classList.toggle('fantasy', themeId === 'fantasy');
  buildTripScene();
  $('title').classList.add('hidden'); $('endScreen').classList.add('hidden'); $('hud').classList.remove('hidden');
  if (isTouch) $('touch').classList.remove('hidden');
  loadStation(G.cur);
  G.mode = 'walk';
  renderCards(); updateHUD();
  toast(themeId === 'japan' ? 'You are the seeker' : 'You are the seeker', `The hider is at one of ${n} stations on the ${G.line.operator.en}. Find the route map to plan a ride. Look for clue stubs (yellow tickets) around each station. They escape at ${fmtTime(DEADLINE)}.`, 9000);
}

// ---------- station loading ----------
function disposeGroup(g) {
  g.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) for (const m of [].concat(o.material)) { for (const k of ['map', 'emissiveMap']) if (m[k]) m[k].dispose(); m.dispose(); }
  });
}
const tokenGlowTex = T.radialGlow('#fff7a8');
function loadStation(idx) {
  if (G.station) { scene.remove(G.station.group); disposeGroup(G.station.group); }
  const st = G.line.stations[idx];
  G.station = buildStation(G.line, st);
  scene.add(G.station.group);
  G.visited.add(idx);
  // place clue stubs and (maybe) the hider on rule-based spots
  const rng = new RNG(st.seed + ':tokens');
  const spots = rng.shuffle(G.station.spots);
  const hiderSpots = spots.filter((p) => !p.tag.startsWith('under'));
  G.tokens = []; G.hider = null;
  let used = new Set();
  if (idx === G.hiderIdx) {
    const hs = hiderSpots[0]; used.add(hs);
    const h = makePerson(new RNG(G.seed + 'hider'), { coat: '#e4f222', hat: '#0c0a08', bag: '#0c0a08' });
    h.scale.set(1, 0.68, 1); h.position.copy(hs.pos); h.position.y -= 0.05; h.rotation.y = rng.range(0, 6.28);
    G.station.group.add(h); G.hider = { obj: h, spot: hs };
  }
  let k = 0;
  for (const sp of spots) {
    if (k >= 2) break; if (used.has(sp)) continue; used.add(sp);
    const key = `${idx}:${k}`; const kk = k++;
    if (G.collected.has(key)) continue;
    const g = new THREE.Group();
    const stub = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.01, 0.14), new THREE.MeshStandardMaterial({ color: 0xe4f222, emissive: 0xe4f222, emissiveIntensity: 0.3 }));
    stub.rotation.y = rng.range(0, 6); stub.position.y = 0.02; g.add(stub);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tokenGlowTex, color: 0xfff7a8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 }));
    glow.scale.setScalar(0.7); glow.position.y = 0.15; g.add(glow);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.25, 6, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff7a8, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending }));
    beam.position.y = 3; beam.visible = false; g.add(beam);
    g.position.copy(sp.pos); G.station.group.add(g);
    G.tokens.push({ key, k: kk, spot: sp, obj: g, glow, beam, stub });
  }
  // put the player on the platform
  player.pos.copy(G.station.spawn.pos); player.pos.y = G.station.heightAt(player.pos.x, player.pos.z) ?? 1;
  player.yaw = G.station.spawn.yaw; player.pitch = -0.05;
  applyTime(G.clock);
  updateHUD();
}

function stationInteractables() {
  const list = G.station.interact.slice();
  for (const t of G.tokens) list.push({ pos: t.obj.position.clone().setY(t.obj.position.y + 0.2), r: 1.9, label: 'Pick up the clue stub', kind: 'token', token: t });
  if (G.hider) list.push({ pos: G.hider.obj.position.clone().setY(G.hider.obj.position.y + 0.8), r: 2.3, label: `Tag the ${G.line.theme.hiderWord.toLowerCase()}!`, kind: 'hider' });
  return list;
}

// ---------- time of day ----------
const C = (h) => new THREE.Color(h);
function smooth(a, b, x) { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); }
function applyTime(min) {
  const th = G.line.theme; const fantasy = th.id === 'fantasy';
  const t = Math.min(Math.max((min - 360) / (1110 - 360), 0), 1);
  const alt = Math.sin(t * Math.PI) * (Math.PI / 3); const az = Math.PI * (0.15 + 0.7 * t);
  const dir = new THREE.Vector3(Math.cos(az) * Math.cos(alt), Math.sin(alt), -Math.sin(az) * Math.cos(alt)).normalize();
  let day = smooth(0.05, 0.75, Math.sin(alt)); if (fantasy) day *= 0.65;
  const top = C(th.sky.duskTop).lerp(C(th.sky.noonTop), day); const hor = C(th.sky.duskHorizon).lerp(C(th.sky.noonHorizon), day);
  const sunCol = C(0xff8a4a).lerp(C(0xfff3e0), day);
  skyMat.uniforms.top.value.copy(top); skyMat.uniforms.horizon.value.copy(hor); skyMat.uniforms.sunDir.value.copy(dir); skyMat.uniforms.sunColor.value.copy(sunCol);
  for (const e of [env, tripEnv]) {
    e.sun.color.copy(sunCol); e.sun.intensity = 0.7 + 2.3 * day; e.sun.userData.dir = dir;
    e.hemi.intensity = 0.45 + 0.6 * day; e.hemi.color.copy(top).lerp(C(0xffffff), 0.5); e.hemi.groundColor.set(fantasy ? 0x2a3a2c : 0x5a6b3a);
    e.scene.fog.color.copy(hor);
  }
  const night = 1 - day; const lampOn = fantasy ? 0.8 + night * 2 : smooth(0.45, 0.85, night) * 2.4 + 0.15;
  if (G.station) {
    for (const m of G.station.lamps) m.emissiveIntensity = lampOn;
    for (const l of G.station.pointLights) l.intensity = fantasy ? 3 + night * 6 : smooth(0.4, 0.85, night) * 8;
  }
  renderer.toneMappingExposure = fantasy ? 1.1 : 1.0;
}
function placeSun(e, center) {
  const d = e.sun.userData.dir || new THREE.Vector3(0, 1, 0);
  const c = new THREE.Vector3(Math.round(center.x / 4) * 4, 0, Math.round(center.z / 4) * 4);
  e.sun.target.position.copy(c); e.sun.position.copy(c).addScaledVector(d, 120);
}

// ---------- input ----------
const isTouch = matchMedia('(pointer: coarse)').matches;
let dragging = false;
addEventListener('keydown', (e) => {
  if (G.mode === 'title') return;
  const k = e.key.toLowerCase();
  if (k === 'escape') { closePanels(); return; }
  if (k === 'tab') { e.preventDefault(); togglePanel('clueUI', renderClueLog); return; }
  if (G.panel) return;
  if (k === 'g') { togglePanel('genPanel', renderGen); return; }
  if (k === 'e' || k === 'enter') { doInteract(); return; }
  if (['1', '2', '3'].includes(k)) { playCard(Number(k) - 1); return; }
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
canvas.addEventListener('mousedown', (e) => {
  if (G.mode === 'title' || G.panel || isTouch) return;
  dragging = true;
  if (!document.pointerLockElement && canvas.requestPointerLock) {
    try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (err) { /* sandboxed: drag to look instead */ }
  }
});
addEventListener('mouseup', () => { dragging = false; });
addEventListener('mousemove', (e) => {
  if (G.mode === 'title' || G.panel) return;
  if (document.pointerLockElement === canvas || dragging) look(e.movementX, e.movementY, document.pointerLockElement ? 0.0022 : 0.004);
});
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) dragging = false; updateResumeHint(); });
function look(dx, dy, s) { player.yaw -= dx * s; player.pitch = Math.max(-1.35, Math.min(1.35, player.pitch - dy * s)); }
function updateResumeHint() { $('resume').classList.toggle('hidden', isTouch || !!document.pointerLockElement || G.mode !== 'walk' || !!G.panel); }

// touch: left = joystick, right = look
const touch = { joyId: null, joyO: null, joy: new THREE.Vector2(), lookId: null, last: null };
canvas.addEventListener('touchstart', (e) => {
  for (const t of e.changedTouches) {
    if (t.clientX < innerWidth * 0.45 && touch.joyId === null) { touch.joyId = t.identifier; touch.joyO = [t.clientX, t.clientY]; }
    else if (touch.lookId === null) { touch.lookId = t.identifier; touch.last = [t.clientX, t.clientY]; }
  }
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === touch.joyId) { touch.joy.set((t.clientX - touch.joyO[0]) / 50, (t.clientY - touch.joyO[1]) / 50).clampLength(0, 1); const k = $('joy').querySelector('i'); k.style.transform = `translate(${touch.joy.x * 36}px,${touch.joy.y * 36}px)`; }
    if (t.identifier === touch.lookId) { look(t.clientX - touch.last[0], t.clientY - touch.last[1], 0.006); touch.last = [t.clientX, t.clientY]; }
  }
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchend', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === touch.joyId) { touch.joyId = null; touch.joy.set(0, 0); $('joy').querySelector('i').style.transform = ''; }
    if (t.identifier === touch.lookId) touch.lookId = null;
  }
});
$('useBtn').onclick = () => doInteract();

// ---------- interaction ----------
let focus = null;
function findFocus() {
  if (G.mode !== 'walk' || G.panel) return null;
  const eye = player.pos.clone(); eye.y += EYE;
  const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  let best = null; let bestD = Infinity;
  for (const it of stationInteractables()) {
    const d = it.pos.clone().sub(eye); const flat = Math.hypot(d.x, d.z);
    if (flat > it.r) continue;
    const dot = (d.x * fwd.x + d.z * fwd.z) / Math.max(flat, 0.001);
    if (flat > 0.6 && dot < 0.55) continue;
    const score = flat - dot;
    if (score < bestD) { bestD = score; best = it; }
  }
  return best;
}
function doInteract() {
  if (G.mode !== 'walk' || !focus) return;
  const st = G.line.stations[G.cur]; const jp = G.line.theme.id === 'japan';
  switch (focus.kind) {
    case 'map': openMap(); break;
    case 'timetable': openTimetable(); break;
    case 'sign': toast(`${st.name.main}${jp ? ' · ' + st.name.kana : ''}`, `${st.name.roman}${st.town ? ' · ' + G.line.region + st.town : ' · ' + G.line.region}. Station ${st.code} on the ${G.line.operator.en}.`); break;
    case 'vending': {
      if (G.vendUsed.has(G.cur)) { toast('Sold out', `You've already bought from this ${G.line.theme.vendingLabel}. Try another station.`); break; }
      if (G.cards.length >= 3) { toast('Hands full', 'You can hold 3 cards. Play one first (keys 1–3).'); break; }
      const rng = new RNG(st.seed + ':vend'); const card = rng.pick(['radar', 'compass', 'radar', 'lantern', 'compass']);
      G.vendUsed.add(G.cur); G.cards.push(card); renderCards(); sfx.buy();
      toast(`${jp ? 'ガコン!' : 'Clunk!'} You got a ${CARD_INFO[card].name} card`, CARD_INFO[card].text + ' Press ' + G.cards.length + ' to play it.');
      break;
    }
    case 'token': {
      const t = focus.token; G.collected.add(t.key);
      G.station.group.remove(t.obj); G.tokens = G.tokens.filter((x) => x !== t);
      const clue = makeClue(G.line, new RNG(st.seed + ':clue' + t.k), G.cur, G.hiderIdx);
      addClue(clue, `${st.name.main}, ${t.spot.tag}`); sfx.chime();
      break;
    }
    case 'hider': endGame(true); break;
  }
}
function addClue(clue, where) {
  G.clues.push({ ...clue, where }); updateHUD();
  const left = G.line.stations.filter(alive).length;
  toast('Clue found', `${clue.text} (${left} station${left === 1 ? '' : 's'} still possible)`, 8000);
}
function alive(s) { return G.clues.every((c) => c.test(s)); }

function playCard(i) {
  const card = G.cards[i]; if (!card || G.mode !== 'walk') return;
  G.cards.splice(i, 1); renderCards();
  const rng = new RNG(`${G.seed}:card:${G.trips}:${i}:${G.cur}`);
  if (card === 'lantern') { G.lantern = true; toast('Lantern lit', 'Clue stubs now shine with a beam at every station.'); sfx.chime(); }
  if (card === 'radar') addClue(makeClue(G.line, rng, G.cur, G.hiderIdx, 'within'), `Radar at ${G.line.stations[G.cur].name.main}`);
  if (card === 'compass') addClue(makeClue(G.line, rng, G.cur, G.hiderIdx, 'dir'), `Compass at ${G.line.stations[G.cur].name.main}`);
}

// ---------- HUD ----------
const toastsEl = $('toasts');
function toast(title, text, ms = 6000) {
  const d = document.createElement('div'); d.className = 'toast';
  const b = document.createElement('b'); b.textContent = title; d.append(b, document.createTextNode(text));
  toastsEl.prepend(d); while (toastsEl.children.length > 3) toastsEl.lastChild.remove();
  setTimeout(() => d.remove(), ms);
}
function updateHUD() {
  if (!G.line) return;
  const st = G.line.stations[G.cur];
  $('stCode').textContent = G.line.operator.code; $('stNum').textContent = String(st.index + 1).padStart(2, '0');
  $('stName').textContent = st.name.main;
  $('stSub').textContent = G.line.theme.id === 'japan' ? `${st.name.kana} · ${st.name.roman} · ${G.line.operator.en}` : `${G.line.operator.en} · ${G.line.region}`;
  $('clock').textContent = fmtTime(G.clock);
  $('deadline').textContent = `Hider escapes at ${fmtTime(DEADLINE)}`;
  $('clueBtn').textContent = `Clues ${G.clues.length} · Tab`;
}
function renderCards() {
  const el = $('cards'); el.innerHTML = '';
  G.cards.forEach((c, i) => {
    const b = document.createElement('button'); b.className = 'pcard'; b.type = 'button';
    const t = document.createElement('b'); t.textContent = `${i + 1} · ${CARD_INFO[c].name}`;
    b.append(t, document.createTextNode(CARD_INFO[c].text)); b.onclick = () => playCard(i); el.append(b);
  });
}
$('clueBtn').onclick = () => togglePanel('clueUI', renderClueLog);
function renderClueList(el) {
  el.innerHTML = '';
  if (!G.clues.length) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = 'No clues yet. Search the station.'; el.append(li); return; }
  for (const c of G.clues.slice().reverse()) {
    const li = document.createElement('li'); li.textContent = c.text;
    const sm = document.createElement('small'); sm.textContent = c.where; li.append(sm); el.append(li);
  }
}
function renderClueLog() { renderClueList($('clueLog')); }
function renderGen() {
  const st = G.line.stations[G.cur]; const dl = $('genList'); dl.innerHTML = '';
  const rows = [
    ['Seed', `${G.seed} / ${G.line.theme.label}`], ['Station type', 'Rural halt'], ['Name', `${st.name.main}${st.name.kana !== 'halt' ? ' (' + st.name.kana + ', ' + st.name.roman + ')' : ''}`],
    ['Name parts', st.name.parts.join(' + ')], ['Region', G.line.region + (st.town || '')], ['Line', `${G.line.operator.en} (${G.line.operator.code}), colour ${G.line.operator.color}`],
    ['Station building', st.hasBuilding ? 'Yes, staffed-style waiting room' : 'No, shelter only'], ['Level crossing', st.hasCrossing ? 'Yes' : 'No'],
    ['Surroundings', st.surroundings], ['Platform length', st.platformLength + ' m'], ['Exit side', st.side > 0 ? 'East end' : 'West end'],
    ['Vending', `${st.vending.id} ${G.line.theme.vendingLabel}`], ['Clue spots found', String(G.station.spots.length)],
  ];
  for (const [k, v] of rows) { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = v; dl.append(dt, dd); }
}

// ---------- panels ----------
function togglePanel(id, render) {
  if (G.panel === id) { closePanels(); return; }
  if (G.mode !== 'walk') return;
  closePanels(); render && render(); $(id).classList.remove('hidden'); G.panel = id;
  if (document.pointerLockElement) document.exitPointerLock(); keys.clear(); updateResumeHint();
}
function closePanels() {
  for (const id of ['mapUI', 'ttUI', 'clueUI', 'genPanel']) $(id).classList.add('hidden');
  G.panel = null; updateResumeHint();
}
document.querySelectorAll('[data-close]').forEach((b) => b.onclick = closePanels);
document.querySelectorAll('.panelWrap').forEach((w) => w.addEventListener('mousedown', (e) => { if (e.target === w && w.id !== 'endScreen') closePanels(); }));

function openTimetable() {
  togglePanel('ttUI', () => {
    const st = G.line.stations; const i = G.cur; const jp = G.line.theme.id === 'japan';
    $('ttTitle').textContent = jp ? `${st[i].name.main}駅 時刻表 · Timetable` : `${st[i].name.main} · Timetable`;
    $('ttW').textContent = i > 0 ? `For ${st[0].name.main}` : '—'; $('ttE').textContent = i < st.length - 1 ? `For ${st[st.length - 1].name.main}` : '—';
    const W = departuresAt(G.line, i, -1); const E = departuresAt(G.line, i, 1); const body = $('ttBody'); body.innerHTML = '';
    for (let h = 5; h <= 23; h++) {
      const tr = document.createElement('tr');
      const cell = (list) => { const td = document.createElement('td'); const ms = list.filter((t) => Math.floor(t / 60) === h); td.textContent = ms.map((t) => String(t % 60).padStart(2, '0')).join('  '); if (ms.length && ms[ms.length - 1] < G.clock) td.className = 'past'; return td; };
      const hd = document.createElement('td'); hd.className = 'h'; hd.textContent = h;
      tr.append(cell(W), hd, cell(E)); body.append(tr);
    }
  });
}

function openMap() {
  G.selected = null;
  togglePanel('mapUI', renderMap);
}
function renderMap() {
  const line = G.line; const jp = line.theme.id === 'japan';
  $('mapTitle').textContent = jp ? `${line.operator.name} 路線図 · ${line.operator.en}` : `${line.operator.en}: map of the line`;
  const alive_ = line.stations.filter(alive).length;
  $('mapSub').textContent = `${alive_} of ${line.stations.length} stations still possible. Pick a station to plan a ride.`;
  const el = $('stations'); el.innerHTML = '';
  for (const s of line.stations) {
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'sbtn' + (s.index === G.cur ? ' cur' : '') + (alive(s) ? '' : ' out') + (G.selected === s.index ? ' sel' : '') + (G.visited.has(s.index) ? ' visited' : '');
    const nm = document.createElement('span'); nm.className = 'nm jp'; nm.textContent = s.name.main;
    const dot = document.createElement('span'); dot.className = 'dot';
    const code = document.createElement('span'); code.className = 'code'; code.textContent = s.code;
    const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = s.index === G.cur ? 'You are here' : '';
    b.append(nm, dot, code, tag);
    b.onclick = () => { G.selected = s.index === G.cur ? null : s.index; renderMap(); };
    el.append(b);
  }
  const plan = $('plan'); plan.innerHTML = '';
  if (G.selected === null) {
    const p = document.createElement('p'); p.className = 'muted'; p.style.margin = '0';
    p.textContent = 'Choose a station on the line above. Trains run roughly hourly, so the timetable matters: every minute you wait is a minute the hider keeps.';
    plan.append(p);
  } else {
    const dest = line.stations[G.selected]; const dir = Math.sign(G.selected - G.cur); const stops = Math.abs(G.selected - G.cur);
    const dep = nextDeparture(line, G.cur, dir, G.clock);
    const h = document.createElement('div'); h.className = 'jp'; h.style.fontWeight = '700'; h.textContent = `To ${dest.name.main}${jp ? ' (' + dest.name.roman + ')' : ''}`;
    plan.append(h);
    if (dep === undefined) {
      const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'No more trains today in that direction.'; plan.append(p);
    } else {
      const arr = dep + stops * MIN_PER_STOP;
      const big = document.createElement('div'); big.className = 'big'; big.textContent = `${fmtTime(dep)} → ${fmtTime(arr)}`;
      const m = document.createElement('div'); m.className = 'muted';
      m.textContent = `Wait ${dep - G.clock} min, then ${stops} stop${stops > 1 ? 's' : ''} (${stops * MIN_PER_STOP} min) toward ${dir > 0 ? line.stations[line.stations.length - 1].name.main : line.stations[0].name.main}.` + (arr > DEADLINE ? ' Arrives after the hider escapes!' : '') + (alive(dest) ? '' : ' Your clues rule this station out.');
      const go = document.createElement('button'); go.className = 'btn'; go.type = 'button'; go.style.marginTop = '12px'; go.textContent = 'Board this train';
      go.onclick = () => board(G.selected, dep, arr);
      plan.append(big, m, go);
    }
  }
  renderClueList($('mapClues'));
}

// ---------- train ride ----------
let tripState = null;
function board(destIdx, dep, arr) {
  closePanels(); if (document.pointerLockElement) document.exitPointerLock();
  const dir = Math.sign(destIdx - G.cur);
  toast(`Waiting for the ${fmtTime(dep)}`, `${dep - G.clock} minutes on the bench. The ${G.line.theme.id === 'japan' ? 'one‑car diesel' : 'old steam railcar'} rumbles in.`, 4500);
  G.clock = dep; applyTime(G.clock); updateHUD();
  G.mode = 'arriving'; updateResumeHint();
  if (G.train) scene.remove(G.train);
  G.train = makeTrain(G.line); G.train.position.set(-dir * 160, 0.25, 0); scene.add(G.train);
  G.trainAnim = { phase: 'in', t: 0, dir, destIdx, dep, arr };
  if (G.station.crossingLights.length) sfx.bellStart();
}
function updateTrain(dt) {
  const a = G.trainAnim; if (!a) return;
  a.t += dt;
  if (a.phase === 'in') {
    const T_IN = 5; const u = Math.min(a.t / T_IN, 1); const e = 1 - (1 - u) ** 2.2;
    G.train.position.x = -a.dir * 160 * (1 - e);
    if (u >= 1) { a.phase = 'stopped'; a.t = 0; sfx.bellStop(); sfx.melody(); }
  } else if (a.phase === 'stopped') {
    if (a.t > 1.6) { a.phase = 'fadeout'; a.t = 0; $('fade').style.opacity = 1; }
  } else if (a.phase === 'fadeout') {
    if (a.t > 0.6) { G.trainAnim = null; startTrip(a); }
  } else if (a.phase === 'leave') {
    const u = a.t; G.train.position.x = a.dir * 2.2 * u * u;
    if (u > 9) { scene.remove(G.train); disposeGroup(G.train); G.train = null; G.trainAnim = null; }
  }
}

let trip = null;
function buildTripScene() {
  // A moving-scenery loop: the train stays put, the world slides past.
  for (const c of tripScene.children.slice()) if (![tripEnv.sky, tripEnv.sun, tripEnv.sun.target, tripEnv.hemi].includes(c)) { tripScene.remove(c); disposeGroup(c); }
  const th = G.line.theme; const fantasy = th.id === 'fantasy'; const rng = new RNG(G.seed + ':trip');
  const groundTex = fantasy ? T.speckle(th.grass, 0.15, [60, 60], 'tg') : T.paddyTex([60, 60], 'tripPaddy');
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.9 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; tripScene.add(ground);
  const trackTex = T.sleepersTex([60, 1], th.id);
  const track = new THREE.Mesh(new THREE.PlaneGeometry(600, 3.4), new THREE.MeshStandardMaterial({ map: trackTex })); track.rotation.x = -Math.PI / 2; track.position.y = 0.05; tripScene.add(track);
  const train = makeTrain(G.line); train.position.y = 0.25; tripScene.add(train);
  const movers = [];
  const trunkM = new THREE.MeshStandardMaterial({ color: 0x4b3826 });
  for (let i = 0; i < 110; i++) {
    const g = new THREE.Group(); const sc = rng.range(0.8, 1.8);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 3, 6), trunkM); trunk.position.y = 1.5; g.add(trunk);
    const can = new THREE.Mesh(fantasy ? new THREE.IcosahedronGeometry(2.4, 0) : new THREE.ConeGeometry(1.6, 6, 7), new THREE.MeshStandardMaterial({ color: rng.pick(fantasy ? ['#2b4f35', '#3a6b4a', '#b0507a'] : ['#2f5a32', '#3b6a35', '#28502c']), flatShading: true }));
    can.position.y = fantasy ? 4.6 : 5.2; g.add(can); g.scale.setScalar(sc);
    g.traverse((o) => { o.castShadow = true; });
    const z = rng.chance(0.5) ? rng.range(-60, -9) : rng.range(9, 60);
    g.position.set(rng.range(-150, 150), 0, z); tripScene.add(g); movers.push({ obj: g, speed: 1 });
  }
  for (let x = -150; x < 150; x += 30) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 8, 8), new THREE.MeshStandardMaterial({ color: fantasy ? 0x4a3424 : 0x7d756a }));
    p.position.set(x, 4, 7); p.castShadow = true; tripScene.add(p); movers.push({ obj: p, speed: 1 });
  }
  trip = { ground, groundTex, trackTex, train, movers };
}
function startTrip(a) {
  const st = G.line.stations; const from = st[G.cur]; const to = st[a.destIdx];
  G.mode = 'trip'; tripState = { t: 0, a, dur: 5 }; updateResumeHint();
  $('tripFrom').textContent = from.name.main; $('tripTo').textContent = to.name.main;
  const lo = Math.min(G.cur, a.destIdx); const hi = Math.max(G.cur, a.destIdx);
  let names = st.slice(lo, hi + 1).map((s) => s.name.main); if (a.dir < 0) names = names.reverse();
  $('tripStops').textContent = ''; names.forEach((n) => { const sp = document.createElement('span'); sp.textContent = n; $('tripStops').append(sp); });
  $('tripUI').classList.remove('hidden');
  trip.train.rotation.y = a.dir > 0 ? 0 : Math.PI;
  setTimeout(() => { $('fade').style.opacity = 0; }, 50);
}
function updateTrip(dt) {
  const s = tripState; s.t += dt; const u = Math.min(s.t / s.dur, 1); const a = s.a;
  const speed = 26 * Math.sin(Math.min(u * 1.15, 1) * Math.PI * 0.5 + 0.35);
  const sx = speed * dt * (a.dir > 0 ? 1 : -1);
  for (const m of trip.movers) { m.obj.position.x -= sx; if (m.obj.position.x < -160) m.obj.position.x += 300; if (m.obj.position.x > 160) m.obj.position.x -= 300; }
  trip.groundTex.offset.x += sx / 10; trip.trackTex.offset.x += sx / 10;
  trip.train.position.y = 0.25 + Math.sin(s.t * 18) * 0.015;
  // camera dolly: from the trackside, swinging toward the front of the train
  const ang = -0.9 + u * 0.8;
  camera.position.set(Math.sin(ang) * 22 * (a.dir > 0 ? 1 : -1), 4.5 - u * 1.2, Math.cos(ang) * 22);
  camera.lookAt(a.dir * 3 * u, 2.4, 0);
  G.clock = a.dep + (a.arr - a.dep) * u; updateHUD(); applyTime(G.clock);
  $('tripBar').firstElementChild.style.width = (u * 100) + '%';
  if (s.t > s.dur - 0.5 && !s.fading) { s.fading = true; $('fade').style.opacity = 1; }
  if (s.t > s.dur + 0.1) arriveAt(a);
}
function arriveAt(a) {
  $('tripUI').classList.add('hidden');
  G.cur = a.destIdx; G.clock = a.arr; G.trips++;
  loadStation(G.cur);
  // the train you came on is at the platform, then pulls away
  G.train = makeTrain(G.line); G.train.position.set(0, 0.25, 0); scene.add(G.train);
  G.trainAnim = { phase: 'leave', t: 0, dir: a.dir };
  G.mode = 'walk'; tripState = null;
  setTimeout(() => { $('fade').style.opacity = 0; }, 60);
  const st = G.line.stations[G.cur];
  toast(`${st.name.main}${G.line.theme.id === 'japan' ? ' · ' + st.name.roman : ''}`, `Arrived ${fmtTime(G.clock)}. ${G.line.stations.filter(alive).length} stations still possible.`);
  if (G.clock > DEADLINE) endGame(false);
  updateResumeHint();
}

function endGame(win) {
  G.mode = 'end'; if (document.pointerLockElement) document.exitPointerLock(); closePanels();
  const st = G.line.stations; const h = st[G.hiderIdx];
  $('endTitle').textContent = win ? 'Found them!' : 'They got away';
  $('endText').textContent = win
    ? `Tagged at ${h.name.main} at ${fmtTime(G.clock)}, ${G.trips} ride${G.trips === 1 ? '' : 's'} and ${G.clues.length} clue${G.clues.length === 1 ? '' : 's'}. Seed: ${G.seed}.`
    : `It's past ${fmtTime(DEADLINE)}. The hider was at ${h.name.main} (${h.code}). Seed: ${G.seed}.`;
  $('endScreen').classList.remove('hidden'); if (win) sfx.win();
}

// ---------- main loop ----------
const clock = new THREE.Clock();
const fwd = new THREE.Vector3(); const right = new THREE.Vector3();
function updatePlayer(dt) {
  let mx = 0; let mz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) mz += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) mz -= 1;
  if (keys.has('KeyA')) mx -= 1; if (keys.has('KeyD')) mx += 1;
  if (keys.has('ArrowLeft')) player.yaw += dt * 2; if (keys.has('ArrowRight')) player.yaw -= dt * 2;
  if (touch.joyId !== null) { mx += touch.joy.x; mz -= touch.joy.y; }
  const len = Math.hypot(mx, mz);
  if (len > 0.05 && G.mode === 'walk' && !G.panel) {
    const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 6.5 : 3.4) * Math.min(len, 1);
    fwd.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw)); right.set(-fwd.z, 0, fwd.x);
    const v = fwd.clone().multiplyScalar(mz / Math.max(len, 1)).addScaledVector(right, mx / Math.max(len, 1)).multiplyScalar(speed * dt);
    const st = G.station; const r = 0.3;
    const tryMove = (nx, nz) => {
      const h = st.heightAt(nx, nz); if (h === null) return false;
      if (Math.abs(h - st.heightAt(player.pos.x, player.pos.z)) > 0.4) return false;
      if (st.blocked(nx, nz, r)) return false;
      player.pos.x = nx; player.pos.z = nz; return true;
    };
    if (!tryMove(player.pos.x + v.x, player.pos.z + v.z)) { tryMove(player.pos.x + v.x, player.pos.z); tryMove(player.pos.x, player.pos.z + v.z); }
    player.bob += dt * speed * 2.2;
  }
  const target = G.station.heightAt(player.pos.x, player.pos.z) ?? player.pos.y;
  player.pos.y += (target - player.pos.y) * Math.min(1, dt * 14);
  camera.position.set(player.pos.x, player.pos.y + EYE + Math.sin(player.bob) * 0.03, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
}
function updateStationFx(dt, time) {
  const st = G.station; if (!st) return;
  const ringing = G.trainAnim && G.trainAnim.phase === 'in';
  const on = Math.floor(time * 2.1) % 2;
  st.crossingLights.forEach((pair) => { pair[0].emissiveIntensity = ringing && on ? 3 : 0; pair[1].emissiveIntensity = ringing && !on ? 3 : 0; });
  for (const a of st.animated) {
    if (a.type === 'arm') { const target = ringing ? 0 : a.dir * 1.45; a.obj.rotation.z += (target - a.obj.rotation.z) * Math.min(1, dt * 2); }
    if (a.type === 'fireflies') {
      const p = a.obj.geometry.attributes.position; const b = a.obj.userData.base;
      for (let i = 0; i < p.count; i++) { p.array[i * 3] = b[i * 3] + Math.sin(time * 0.6 + i) * 0.8; p.array[i * 3 + 1] = b[i * 3 + 1] + Math.sin(time * 1.3 + i * 1.7) * 0.4; }
      p.needsUpdate = true; a.obj.material.opacity = 0.6 + Math.sin(time * 3) * 0.2;
    }
  }
  for (const t of G.tokens) {
    t.glow.position.y = 0.15 + Math.sin(time * 2.5 + t.k) * 0.04;
    t.glow.material.opacity = G.lantern ? 0.95 : 0.35 + Math.sin(time * 3 + t.k) * 0.12;
    t.glow.scale.setScalar(G.lantern ? 1.3 : 0.6);
    t.beam.visible = G.lantern;
    t.stub.material.emissiveIntensity = G.lantern ? 1.6 : 0.35;
  }
}
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05); const time = clock.elapsedTime;
  if (G.mode === 'title') {
    if (!G.titleBuilt) { G.titleBuilt = true; G.line = generateLine('title-demo', 'japan'); G.cur = 4; loadStation(4); G.line = G.line; }
    const a = time * 0.05; const c = G.station.spawn.pos;
    camera.position.set(c.x + Math.sin(a) * 26, 7, c.z + 6 + Math.cos(a) * 26); camera.lookAt(c.x, 2, c.z + 2);
    placeSun(env, c); renderer.render(scene, camera); return;
  }
  if (G.mode === 'trip') { updateTrip(dt); placeSun(tripEnv, new THREE.Vector3()); renderer.render(tripScene, camera); return; }
  updatePlayer(dt);
  updateTrain(dt);
  updateStationFx(dt, time);
  focus = findFocus();
  const pr = $('prompt');
  if (focus) { pr.innerHTML = ''; const k = document.createElement('kbd'); k.textContent = isTouch ? 'Use' : 'E'; pr.append(k, document.createTextNode(focus.label)); pr.classList.remove('hidden'); }
  else pr.classList.add('hidden');
  placeSun(env, player.pos);
  renderer.render(scene, camera);
}
frame();
// handy from the browser console while prototyping
window.__proto = { G, player, openMap, board, loadStation, applyTime };
