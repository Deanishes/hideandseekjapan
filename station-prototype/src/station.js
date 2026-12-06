// The "rural station" generator. Rules live here; names, colours and props come from the line/theme.
// Layout is built in LOCAL coordinates where the exit ramp is at +x; `s` (±1) mirrors it per station.
// Track runs along x at z = 0; the platform is on the +z side.
import * as THREE from '../lib/three.module.min.js';
import { RNG } from './rng.js';
import * as T from './textures.js';

const PLATFORM_Y = 1.0;

function mat(color, opts = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...opts }); }

export function makePerson(rng, opts = {}) {
  const g = new THREE.Group();
  const coat = mat(opts.coat || `hsl(${rng.int(0, 360)},${rng.int(20, 60)}%,${rng.int(25, 55)}%)`);
  const pants = mat(opts.pants || '#2b2f3a');
  const skin = mat(opts.skin || rng.pick(['#f1c9a5', '#d9a57b', '#a8754f', '#e8b993']));
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.8, 8), pants); legs.position.y = 0.4;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.75, 10), coat); body.position.y = 1.15;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), skin); head.position.y = 1.7;
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.18, 0.1, 12), mat(opts.hat || '#222')); hat.position.y = 1.83;
  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, 0.16), hat.material); brim.position.set(0, 1.79, 0.15);
  const bag = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.32, 0.26), mat(opts.bag || '#6b4a2b')); bag.position.set(0.26, 1.0, 0);
  [legs, body, head, hat, brim, bag].forEach((m) => { m.castShadow = true; g.add(m); });
  return g;
}

export function makeTrain(line) {
  const fantasy = line.theme.id === 'fantasy';
  const g = new THREE.Group();
  const body = mat(line.theme.trainBody, { roughness: 0.5, metalness: 0.2 });
  const band = mat(line.operator.color, { roughness: 0.5 });
  const dark = mat('#1b2228', { roughness: 0.2, metalness: 0.3 });
  const glow = new THREE.MeshStandardMaterial({ color: 0xfff6d0, emissive: 0xfff2c0, emissiveIntensity: 2 });
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  const len = 19;
  add(new THREE.BoxGeometry(len, 2.9, 2.85), body, 0, 2.4, 0);
  add(new THREE.BoxGeometry(len - 1, 0.3, 2.6), mat('#555b60'), 0, 4.0, 0); // roof
  add(new THREE.BoxGeometry(len + 0.02, 0.35, 2.9), band, 0, 1.6, 0);
  add(new THREE.BoxGeometry(len + 0.02, 0.12, 2.9), band, 0, 3.55, 0);
  for (let i = -3; i <= 3; i++) add(new THREE.BoxGeometry(1.7, 0.9, 2.88), dark, i * 2.35, 2.75, 0);
  for (const d of [-1, 1]) add(new THREE.BoxGeometry(1.0, 1.9, 2.9), mat(fantasy ? '#6b4a2b' : '#9aa3a8'), d * 6.8, 2.05, 0); // doors
  add(new THREE.BoxGeometry(0.1, 1.0, 2.2), dark, len / 2, 2.85, 0);
  add(new THREE.BoxGeometry(0.1, 1.0, 2.2), dark, -len / 2, 2.85, 0);
  for (const zz of [-0.9, 0.9]) { add(new THREE.BoxGeometry(0.12, 0.25, 0.35), glow, len / 2 + 0.02, 1.4, zz); add(new THREE.BoxGeometry(0.12, 0.25, 0.35), glow, -len / 2 - 0.02, 1.4, zz); }
  for (const x of [-6.5, 6.5]) add(new THREE.BoxGeometry(2.6, 0.6, 2.2), mat('#2a2a2a'), x, 0.7, 0);
  if (fantasy) {
    add(new THREE.CylinderGeometry(0.35, 0.5, 1.4, 12), mat('#2a2a2a', { metalness: 0.5 }), len / 2 - 2, 4.6, 0);
    add(new THREE.CylinderGeometry(0.55, 0.35, 0.3, 12), mat('#c9a45a', { metalness: 0.7, roughness: 0.3 }), len / 2 - 2, 5.35, 0);
    add(new THREE.SphereGeometry(0.4, 12, 8), new THREE.MeshStandardMaterial({ color: 0xffb45e, emissive: 0xff9a3c, emissiveIntensity: 2 }), len / 2 + 0.05, 3.3, 0);
  }
  return g;
}

export function buildStation(line, st) {
  const theme = line.theme; const fantasy = theme.id === 'fantasy';
  const rng = new RNG(st.seed);
  const s = st.side; const L = st.platformLength; const H = L / 2;
  const group = new THREE.Group();
  const zones = []; const obstacles = []; const interact = []; const spots = []; const lamps = []; const pointLights = [];
  const crossingLights = []; const animated = [];

  const W = (x) => s * x; // local -> world x
  const V = (x, y, z) => new THREE.Vector3(W(x), y, z);
  const boxAt = (m, x0, x1, y0, y1, z0, z1, { cast = true, receive = true, parent = group } = {}) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x1 - x0), y1 - y0, z1 - z0), m);
    mesh.position.set(W((x0 + x1) / 2), (y0 + y1) / 2, (z0 + z1) / 2);
    mesh.castShadow = cast; mesh.receiveShadow = receive; parent.add(mesh); return mesh;
  };
  const block = (x0, x1, z0, z1) => obstacles.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0, z1 });
  const zone = (x0, x1, z0, z1, y0, y1 = y0) => zones.push({ x0, x1, z0, z1, y0, y1 });
  const plane = (m, w, h, x, y, z, rotY = 0) => { // vertical plane facing +z by default (rotY in local frame)
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.copy(V(x, y, z));
    p.rotation.y = s < 0 && Math.abs(Math.sin(rotY)) > 0.5 ? -rotY : rotY; group.add(p); return p;
  };

  // ---------- materials ----------
  const M = {
    grass: new THREE.MeshStandardMaterial({ map: T.speckle(theme.grass, 0.12, [120, 120], 'grass'), roughness: 1 }),
    concrete: mat('#fff', { map: T.speckle(theme.platform, 0.1, [L / 4, 1], 'conc') }),
    concreteSide: mat(fantasy ? '#6d7166' : '#8f8c85', { map: T.speckle(fantasy ? '#6d7166' : '#8f8c85', 0.15, [L / 3, 1], 'side') }),
    asphalt: mat('#fff', { map: T.speckle('#4a4c50', 0.12, [40, 3], 'asph') }),
    ballast: mat('#fff', { map: T.speckle(fantasy ? '#5d5a50' : '#7a776f', 0.35, [120, 2], 'ball') }),
    sleeper: mat(fantasy ? '#4a3424' : '#6b5a4a'),
    rail: mat('#8d9296', { metalness: 0.8, roughness: 0.35 }),
    wood: mat('#fff', { map: T.planks(theme.wood, [1, 1], true, st.seed + 'w') }),
    wall: mat('#fff', { map: T.planks(theme.wall, [4, 1], true, st.seed + 'wall') }),
    trim: mat(theme.trim),
    roof: mat('#fff', { map: T.corrugated(theme.roof, [6, 2]), roughness: 0.7, metalness: 0 }),
    metal: mat(fantasy ? '#3b3b38' : '#c8ccce', { metalness: 0.5, roughness: 0.5 }),
    darkMetal: mat('#3a3f44', { metalness: 0.5, roughness: 0.5 }),
    white: mat('#f4f4f0'),
    tactile: mat('#fff', { map: T.tactile([L / 0.3, 1]) }),
    lamp: new THREE.MeshStandardMaterial({ color: theme.lampColor, emissive: theme.lampColor, emissiveIntensity: 0.2 }),
    pole: mat(fantasy ? '#4a3424' : '#7d756a'),
    leaf: mat(fantasy ? '#2b4f35' : '#2f5a32'),
    leaf2: mat(fantasy ? '#3a6b4a' : '#4a7a3a'),
    trunk: mat('#4b3826'),
  };
  lamps.push(M.lamp);

  // ---------- ground, track ----------
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), M.grass);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; group.add(ground);
  boxAt(M.ballast, -300, 300, 0, 0.25, -1.7, 1.7, { cast: false });
  const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.12, 2.1), M.sleeper, 700);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 700; i++) { dummy.position.set(-210 + i * 0.6, 0.29, 0); dummy.updateMatrix(); sleepers.setMatrixAt(i, dummy.matrix); }
  sleepers.receiveShadow = true; group.add(sleepers);
  for (const z of [-0.53, 0.53]) boxAt(M.rail, -300, 300, 0.33, 0.45, z - 0.035, z + 0.035, { cast: false });

  // ---------- platform ----------
  boxAt(M.concrete, -H, H, 0, PLATFORM_Y, 1.6, 5);
  boxAt(M.concreteSide, -H, H, 0.05, PLATFORM_Y - 0.02, 1.58, 1.6, { cast: false });
  boxAt(fantasy ? mat('#c9a45a', { metalness: 0.6, roughness: 0.4 }) : M.white, -H, H, PLATFORM_Y, PLATFORM_Y + 0.006, 1.62, 1.75, { cast: false });
  if (!fantasy) boxAt(M.tactile, -H, H, PLATFORM_Y, PLATFORM_Y + 0.01, 2.3, 2.6, { cast: false });
  zone(-H + 0.3, H, 1.75, 4.75, PLATFORM_Y);
  // platform-end fence (far end)
  boxAt(M.metal, -H, -H + 0.08, PLATFORM_Y, PLATFORM_Y + 1.1, 1.8, 5, { cast: true });
  block(-H - 0.2, -H + 0.25, 1.6, 5);

  // ramp down to the plaza
  const rampLen = 7; const ramp = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(rampLen, PLATFORM_Y), 0.3, 2.0), M.concrete);
  ramp.position.set(W(H + rampLen / 2), PLATFORM_Y / 2 - 0.12, 3.9); ramp.rotation.z = -s * Math.atan2(PLATFORM_Y, rampLen); ramp.receiveShadow = true; group.add(ramp);
  zone(H, H + rampLen, 3.1, 4.7, PLATFORM_Y, 0);
  for (const z of [2.9, 4.9]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(rampLen, PLATFORM_Y), 0.06, 0.06), M.metal);
    rail.position.set(W(H + rampLen / 2), PLATFORM_Y / 2 + 0.9, z); rail.rotation.z = ramp.rotation.z; group.add(rail);
    for (let k = 0; k <= 3; k++) { const x = H + (k / 3) * rampLen; const yb = PLATFORM_Y * (1 - k / 3); boxAt(M.metal, x - 0.03, x + 0.03, yb, yb + 0.95, z - 0.03, z + 0.03, { cast: false }); }
  }
  // front fence between platform end and ramp (track side)
  boxAt(M.metal, H - 0.05, H + 0.05, PLATFORM_Y, PLATFORM_Y + 1.0, 1.65, 2.9);

  // plaza + road
  const plaza = boxAt(M.asphalt, H + rampLen - 2, H + 26, 0, 0.03, 2.9, 15, { cast: false });
  plaza.material = mat('#fff', { map: T.speckle(fantasy ? '#6e6a5c' : '#55585c', 0.12, [6, 4], 'plaza') });
  zone(H + rampLen, H + 26, 3.1, 15, 0);
  boxAt(M.asphalt, -300, 300, 0, 0.02, 15, 21, { cast: false });
  zone(-120, 120, 15, 21, 0);
  if (!fantasy) for (let x = -120; x < 120; x += 6) boxAt(M.white, x, x + 3, 0.02, 0.025, 17.95, 18.05, { cast: false });
  // low fence at plaza track side
  const fence = (x0, x1, z, y0 = 0, h = 1.0) => {
    boxAt(fantasy ? M.trunk : M.metal, x0, x1, y0 + h - 0.06, y0 + h, z - 0.03, z + 0.03, { cast: false });
    boxAt(fantasy ? M.trunk : M.metal, x0, x1, y0 + h * 0.45, y0 + h * 0.45 + 0.05, z - 0.03, z + 0.03, { cast: false });
    for (let x = x0; x <= x1; x += 2) boxAt(fantasy ? M.trunk : M.metal, x - 0.04, x + 0.04, y0, y0 + h, z - 0.04, z + 0.04, { cast: false });
  };
  fence(H + rampLen - 2, H + 26, 2.85);

  // ---------- station building (optional) ----------
  const bx0 = H - 14; const bx1 = H - 4; const bc = (bx0 + bx1) / 2;
  let mapBoard; let timeBoard;
  if (st.hasBuilding) {
    const by = PLATFORM_Y; const bh = 3.0; const bz1 = 10;
    boxAt(M.concreteSide, bx0 - 0.2, bx1 + 0.2, 0, by, 5, bz1 + 0.2); // foundation
    boxAt(M.wood, bx0, bx1, by, by + 0.02, 5, bz1, { cast: false }); // floor
    // walls (front has a doorway)
    boxAt(M.wall, bx0, bc - 1.6, by, by + bh, 5, 5.15); boxAt(M.wall, bc + 1.6, bx1, by, by + bh, 5, 5.15);
    boxAt(M.wall, bc - 1.6, bc + 1.6, by + 2.4, by + bh, 5, 5.15);
    boxAt(M.wall, bx0, bx1, by, by + bh, bz1 - 0.15, bz1);
    boxAt(M.wall, bx0, bx0 + 0.15, by, by + bh, 5, bz1); boxAt(M.wall, bx1 - 0.15, bx1, by, by + bh, 5, bz1);
    boxAt(M.trim, bx0 - 0.05, bx1 + 0.05, by, by + 0.5, 4.98, 5.17);
    // window strip in back wall (interior) - cosy light
    boxAt(new THREE.MeshStandardMaterial({ color: 0xbfd8e6, emissive: 0x6a8290, emissiveIntensity: 0.4 }), bc - 2.5, bc + 2.5, by + 1.4, by + 2.2, bz1 - 0.17, bz1 - 0.16, { cast: false });
    block(bx0, bc - 1.6, 4.95, 5.2); block(bc + 1.6, bx1, 4.95, 5.2);
    block(bx0, bx1, bz1 - 0.2, bz1 + 0.3); block(bx0 - 0.2, bx0 + 0.2, 5, bz1); block(bx1 - 0.2, bx1 + 0.2, 5, bz1);
    zone(bx0 + 0.3, bx1 - 0.3, 4.6, bz1 - 0.35, by);
    // gable roof: triangular prism
    const roofGeo = new THREE.CylinderGeometry(1, 1, (bx1 - bx0) + 1.2, 3, 1);
    const roof = new THREE.Mesh(roofGeo, M.roof); roof.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    roof.scale.set((bz1 - 5 + 1.2) / 1.732, 1, 1.07); roof.position.set(W(bc), by + bh + 0.54, (5 + bz1) / 2);
    roof.castShadow = true; group.add(roof);
    boxAt(M.trim, bx0 - 0.6, bx1 + 0.6, by + bh - 0.05, by + bh + 0.08, 4.4, bz1 + 0.6, { cast: true });
    boxAt(mat(fantasy ? '#8a6a4a' : '#efeae0'), bx0 + 0.15, bx1 - 0.15, by + bh - 0.07, by + bh - 0.05, 5.15, bz1 - 0.15, { cast: false });
    // canopy over the door
    boxAt(M.roof, bc - 2.2, bc + 2.2, by + 2.55, by + 2.65, 3.9, 5.0);
    // building name board over the door
    const nameTex = fantasy ? T.textSign([{ t: st.name.main + theme.stationWord, size: 64 }], { bg: '#3a2617', fg: '#e9d9b0', serif: true, border: '#c9a45a', w: 768, h: 140 })
      : T.textSign([{ t: st.name.main + '駅', size: 72 }], { bg: '#fbfbf8', fg: '#1a1a1a', border: line.operator.color, w: 768, h: 140 });
    plane(new THREE.MeshStandardMaterial({ map: nameTex }), 3.0, 0.55, bc, by + 2.85, 4.97, Math.PI);
    // interior: bench, ticket machine, notice board, clock
    const benchIn = bench(M, bc - 1.5, bc + 2.5, bz1 - 0.65, by, boxAt, true);
    block(bc - 1.5, bc + 2.5, bz1 - 1.0, bz1); spots.push({ pos: V(bc + 0.5, by + 0.05, bz1 - 0.55), tag: 'under the waiting-room bench' });
    boxAt(mat('#d8dde0'), bx1 - 1.2, bx1 - 0.2, by, by + 1.6, 5.6, 6.4); block(bx1 - 1.3, bx1, 5.5, 6.5);
    plane(new THREE.MeshStandardMaterial({ color: 0x223344, emissive: 0x2a5a7a, emissiveIntensity: 0.8 }), 0.5, 0.4, bx1 - 1.22, by + 1.25, 6.0, -Math.PI / 2);
    if (!fantasy) { // IC card readers at the door
      for (const dx of [-1.3, 1.3]) { boxAt(mat('#bfc5c9'), bc + dx - 0.12, bc + dx + 0.12, by, by + 1.0, 5.3, 5.7); boxAt(new THREE.MeshStandardMaterial({ color: 0x2299ff, emissive: 0x1a6bff, emissiveIntensity: 0.6 }), bc + dx - 0.1, bc + dx + 0.1, by + 1.0, by + 1.02, 5.35, 5.65, { cast: false }); }
    }
    const notice = boxAt(M.trim, bx1 - 0.17, bx1 - 0.15, by + 1.2, by + 2.3, 7.0, 9.0, { cast: false });
    for (let i = 0; i < 3; i++) plane(new THREE.MeshStandardMaterial({ map: T.posterTex(st.seed + 'p' + i, fantasy) }), 0.45, 0.62, bx1 - 0.18, by + 1.75, 7.3 + i * 0.68, -Math.PI / 2);
    mapBoard = { x: bx0 + 0.16, y: by + 1.65, z: 7.0, rot: Math.PI / 2, w: 2.6, h: 1.46 };
    timeBoard = { x: bx0 + 0.16, y: by + 1.5, z: 9.0, rot: Math.PI / 2, w: 0.9, h: 1.35 };
    spots.push({ pos: V(bx1 - 0.5, by + 0.05, 9.4), tag: 'in the waiting-room corner' });
    const pl = new THREE.PointLight(theme.lampColor, 0, 9, 1.6); pl.position.copy(V(bc, by + 2.7, 7.5)); group.add(pl); pointLights.push(pl);
    boxAt(M.lamp, bc - 1, bc + 1, by + 2.9, by + 2.95, 7.4, 7.6, { cast: false });
  }

  // ---------- platform back fence ----------
  for (let x = -H; x < H; x += 2) {
    const x1 = Math.min(x + 2, H);
    if (st.hasBuilding && x1 > bx0 - 0.1 && x < bx1 + 0.1) continue;
    fence(x, x1, 5.0, PLATFORM_Y, 1.1);
  }

  // ---------- shelter ----------
  const sxMax = st.hasBuilding ? bx0 - 4 : H - 6; const sx = rng.range(-H + 7, Math.max(-H + 8, sxMax));
  const shelter = { x0: sx - 2.6, x1: sx + 2.6 };
  boxAt(M.wood, shelter.x0, shelter.x1, PLATFORM_Y, PLATFORM_Y + 2.5, 4.75, 4.9);
  boxAt(M.wood, shelter.x0, shelter.x0 + 0.12, PLATFORM_Y, PLATFORM_Y + 2.5, 3.6, 4.9);
  boxAt(M.wood, shelter.x1 - 0.12, shelter.x1, PLATFORM_Y, PLATFORM_Y + 2.5, 3.6, 4.9);
  const sroof = boxAt(M.roof, shelter.x0 - 0.3, shelter.x1 + 0.3, PLATFORM_Y + 2.5, PLATFORM_Y + 2.62, 3.0, 5.1);
  sroof.rotation.x = -0.08;
  block(shelter.x0, shelter.x1, 4.7, 5.0); block(shelter.x0 - 0.1, shelter.x0 + 0.2, 3.6, 5); block(shelter.x1 - 0.2, shelter.x1 + 0.1, 3.6, 5);
  bench(M, sx - (st.hasBuilding ? 1.8 : 2.3), sx + (st.hasBuilding ? 1.8 : 0.2), 4.4, PLATFORM_Y, boxAt);
  block(sx - 2.3, sx + 1.8, 4.1, 4.75);
  spots.push({ pos: V(sx - 0.5, PLATFORM_Y + 0.05, 4.4), tag: 'under the shelter bench' });
  spots.push({ pos: V(shelter.x0 - 0.6, PLATFORM_Y + 0.05, 4.4), tag: 'behind the shelter' });
  boxAt(M.lamp, sx - 0.8, sx + 0.8, PLATFORM_Y + 2.42, PLATFORM_Y + 2.47, 3.9, 4.1, { cast: false });
  const spl = new THREE.PointLight(theme.lampColor, 0, 8, 1.6); spl.position.copy(V(sx, PLATFORM_Y + 2.2, 3.8)); group.add(spl); pointLights.push(spl);
  if (!st.hasBuilding) {
    mapBoard = { x: sx + 1.4, y: PLATFORM_Y + 1.6, z: 4.74, rot: Math.PI, w: 1.9, h: 1.07 };
    timeBoard = { x: sx + 2.3, y: PLATFORM_Y + 1.6, z: 3.95, rot: -Math.PI / 2, w: 0.6, h: 0.9, side: true };
  }

  // route map + timetable boards (the key interactables)
  {
    const mb = mapBoard; const mTex = T.routeMapTex(line, st.index);
    const m = plane(new THREE.MeshStandardMaterial({ map: mTex, emissiveMap: mTex, emissive: 0xffffff, emissiveIntensity: 0.15 }), mb.w, mb.h, mb.x, mb.y, mb.z, mb.rot);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(mb.w + 0.12, mb.h + 0.12, 0.04), M.trim); frame.position.copy(m.position); frame.rotation.y = m.rotation.y; frame.translateZ(-0.03); group.add(frame);
    interact.push({ pos: m.position.clone(), r: 2.6, label: 'Study the route map', kind: 'map' });
    const tb = timeBoard; const tTex = T.timetableTex(line, st.index);
    let tx = tb.x; let tz = tb.z;
    if (tb.side) { tx = shelter.x1 - 0.13; tz = 4.2; }
    const t = plane(new THREE.MeshStandardMaterial({ map: tTex }), tb.w, tb.h, tx, tb.y, tz, tb.side ? -Math.PI / 2 : tb.rot);
    interact.push({ pos: t.position.clone(), r: 2.2, label: 'Read the timetable', kind: 'timetable' });
  }

  // ---------- station name signs (駅名標) ----------
  const signTex = T.stationSignTex(line, st);
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.6 });
  // two signs, kept clear of the shelter, the building and each other
  const okSign = (x) => Math.abs(x - sx) >= 4.4 && !(st.hasBuilding && x > bx0 - 1.8 && x < bx1 + 1.8);
  const cands = []; for (let x = -H + 3; x <= H - 3; x += 0.5) if (okSign(x)) cands.push(x);
  const nearest = (t, list) => list.reduce((a, c) => (Math.abs(c - t) < Math.abs(a - t) ? c : a), list[0]);
  const signXs = [];
  if (cands.length) {
    signXs.push(nearest(-H * 0.5, cands));
    const rest = cands.filter((x) => Math.abs(x - signXs[0]) >= 5);
    if (rest.length) signXs.push(nearest(H * 0.3, rest));
  }
  for (const x of signXs) {
    const sg = plane(signMat, 2.6, 1.02, x, PLATFORM_Y + 2.0, 4.55);
    sg.rotation.y = 0; // faces the track (+z normal faces... we want to face -z toward the track)
    sg.rotation.y = Math.PI;
    // a second face so it reads from both sides
    const back = plane(signMat, 2.6, 1.02, x, PLATFORM_Y + 2.0, 4.6); back.rotation.y = 0;
    boxAt(fantasy ? M.trunk : M.darkMetal, x - 1.4, x + 1.4, PLATFORM_Y + 1.42, PLATFORM_Y + 2.58, 4.56, 4.59);
    for (const d of [-1.2, 1.2]) boxAt(fantasy ? M.trunk : M.darkMetal, x + d - 0.05, x + d + 0.05, PLATFORM_Y, PLATFORM_Y + 2.55, 4.53, 4.62);
    block(x - 1.3, x + 1.3, 4.45, 4.7);
    spots.push({ pos: V(x + 1.6, PLATFORM_Y + 0.05, 4.5), tag: 'by a station sign' });
    interact.push({ pos: V(x, PLATFORM_Y + 2.0, 4.5), r: 2.4, label: 'Read the station sign', kind: 'sign' });
  }
  // exit sign
  const exitTex = fantasy ? T.textSign([{ t: 'Way Out →', size: 56 }], { bg: '#3a2617', fg: '#e9d9b0', serif: true, w: 512, h: 128 })
    : T.textSign([{ t: '出口  Exit  →', size: 54, color: '#111' }], { bg: '#f3cf1b', w: 512, h: 128 });
  const exitSign = plane(new THREE.MeshStandardMaterial({ map: exitTex }), 1.4, 0.35, H - 1.2, PLATFORM_Y + 2.4, 3.6, Math.PI / 2);
  exitSign.rotation.y = s > 0 ? -Math.PI / 2 : Math.PI / 2; // faces back along the platform
  boxAt(M.darkMetal, H - 1.25, H - 1.15, PLATFORM_Y, PLATFORM_Y + 2.6, 4.2, 4.3);

  // ---------- platform lamps + benches ----------
  for (let x = -H + 3; x < H - 1; x += 9) {
    if (x > shelter.x0 - 0.5 && x < shelter.x1 + 0.5) continue;
    boxAt(M.pole, x - 0.06, x + 0.06, PLATFORM_Y, PLATFORM_Y + 3.4, 4.7, 4.82);
    boxAt(M.pole, x - 0.04, x + 0.04, PLATFORM_Y + 3.3, PLATFORM_Y + 3.38, 3.3, 4.8, { cast: false });
    if (fantasy) {
      const lan = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), M.lamp); lan.position.copy(V(x, PLATFORM_Y + 3.05, 3.4)); group.add(lan);
      boxAt(M.trunk, x - 0.01, x + 0.01, PLATFORM_Y + 3.2, PLATFORM_Y + 3.33, 3.39, 3.41, { cast: false });
    } else {
      boxAt(M.lamp, x - 0.6, x + 0.6, PLATFORM_Y + 3.2, PLATFORM_Y + 3.28, 3.3, 3.5, { cast: false });
    }
  }
  const benchCount = rng.int(1, 3);
  for (let i = 0; i < benchCount; i++) {
    const x = rng.range(-H + 3, H - 4);
    if (x > shelter.x0 - 2 && x < shelter.x1 + 2) continue;
    if (signXs.some((sxx) => Math.abs(sxx - x) < 3)) continue;
    if (st.hasBuilding && x > bx0 - 2 && x < bx1 + 1) continue;
    bench(M, x - 0.9, x + 0.9, 4.45, PLATFORM_Y, boxAt);
    block(x - 0.95, x + 0.95, 4.15, 4.75);
    spots.push({ pos: V(x, PLATFORM_Y + 0.05, 4.45), tag: 'under a platform bench' });
  }
  spots.push({ pos: V(-H + 1.0, PLATFORM_Y + 0.05, 3.4), tag: 'at the far end of the platform' });

  // ---------- plaza props ----------
  // vending machine / potion cabinet
  const vx = H + rampLen + 2.2;
  const vend = boxAt(mat(st.vending.color, { roughness: 0.5 }), vx - 0.5, vx + 0.5, 0, 1.85, 5.6, 6.4);
  plane(new THREE.MeshStandardMaterial({ map: T.vendingTex(st.vending.color, fantasy, st.seed), emissive: 0xffffff, emissiveMap: T.vendingTex(st.vending.color, fantasy, st.seed), emissiveIntensity: 0.35 }), 0.94, 1.8, vx, 0.92, 5.59, Math.PI);
  block(vx - 0.55, vx + 0.55, 5.5, 6.5);
  interact.push({ pos: V(vx, 1.1, 5.5), r: 2.0, label: fantasy ? 'Buy from the potion cabinet' : 'Buy from the vending machine', kind: 'vending' });
  spots.push({ pos: V(vx + 0.9, 0.05, 6.0), tag: `behind the ${theme.vendingLabel}` });
  const vl = new THREE.PointLight(st.vending.color, 0, 4, 2); vl.position.copy(V(vx, 1.2, 4.9)); group.add(vl); pointLights.push(vl);

  // post box
  const px = H + rampLen + 5.5;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.25, 16), mat(fantasy ? '#6b4a2b' : '#d0201c', { roughness: 0.4 }));
  post.position.copy(V(px, 0.62, 5.8)); post.castShadow = true; group.add(post);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), post.material); cap.position.copy(V(px, 1.25, 5.8)); group.add(cap);
  if (fantasy) { const owl = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), mat('#8a6a4a')); owl.position.copy(V(px, 1.6, 5.8)); owl.scale.y = 1.3; group.add(owl); }
  block(px - 0.35, px + 0.35, 5.45, 6.15);
  spots.push({ pos: V(px + 0.55, 0.05, 6.1), tag: fantasy ? 'by the owl post' : 'by the post box' });

  // bicycles
  for (let i = 0; i < rng.int(2, 5); i++) {
    const bxp = H + rampLen + 9 + i * 0.9; const b = bike(rng); b.position.copy(V(bxp, 0, 6.2)); b.rotation.y = Math.PI / 2; group.add(b);
  }
  boxAt(M.metal, H + rampLen + 8.5, H + rampLen + 13.5, 0, 0.5, 6.9, 7.0);
  block(H + rampLen + 8.4, H + rampLen + 13.6, 5.4, 7.1);
  spots.push({ pos: V(H + rampLen + 14.2, 0.05, 6.4), tag: 'next to the bike rack' });

  // bus stop
  const busX = H + rampLen + 12;
  boxAt(M.darkMetal, busX - 0.05, busX + 0.05, 0, 2.3, 14.4, 14.5);
  const busSign = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.05, 20), new THREE.MeshStandardMaterial({ map: T.textSign([{ t: fantasy ? 'Coach' : 'バス', size: 120, color: '#fff' }], { bg: fantasy ? '#6b4a2b' : '#1d6fd1', w: 256, h: 256 }) }));
  busSign.rotation.x = Math.PI / 2; busSign.position.copy(V(busX, 2.5, 14.45)); group.add(busSign);
  spots.push({ pos: V(busX + 0.6, 0.05, 14.0), tag: 'at the bus stop' });

  // track signal at the ramp end
  const sigX = H + 14;
  boxAt(M.darkMetal, sigX - 0.08, sigX + 0.08, 0, 4.2, -2.4, -2.25);
  boxAt(mat('#111'), sigX - 0.25, sigX + 0.25, 3.3, 4.4, -2.5, -2.25);
  const sigLamp = new THREE.MeshStandardMaterial({ color: 0x33ff66, emissive: 0x22ff55, emissiveIntensity: 2 });
  boxAt(sigLamp, sigX - 0.12, sigX + 0.12, 3.95, 4.2, -2.52, -2.5, { cast: false });

  // ---------- level crossing (optional) ----------
  if (st.hasCrossing) {
    const cx = H + 33;
    boxAt(M.asphalt, cx - 3, cx + 3, 0, 0.27, -40, 15, { cast: false });
    boxAt(M.rail, cx - 3, cx + 3, 0.27, 0.33, -0.6, -0.46, { cast: false }); boxAt(M.rail, cx - 3, cx + 3, 0.27, 0.33, 0.46, 0.6, { cast: false });
    zone(cx - 3, cx + 3, -40, 15, 0);
    for (const [px2, pz, face] of [[cx - 3.6, -2.4, 1], [cx + 3.6, 2.4, -1]]) {
      const yb = mat('#111'); const yl = mat('#f2c81b');
      for (let k = 0; k < 6; k++) boxAt(k % 2 ? yb : yl, px2 - 0.08, px2 + 0.08, k * 0.5, k * 0.5 + 0.5, pz - 0.08, pz + 0.08);
      const xs = new THREE.Group(); const xm = mat('#f2c81b');
      for (const r of [0.6, -0.6]) { const bar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 0.04), xm); bar.rotation.z = r; xs.add(bar); }
      xs.position.copy(V(px2, 3.3, pz)); group.add(xs);
      const lamps2 = [];
      for (const dx of [-0.35, 0.35]) {
        const lm = new THREE.MeshStandardMaterial({ color: 0x551111, emissive: 0xff1a1a, emissiveIntensity: 0 });
        const l = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 16), lm); l.rotation.x = Math.PI / 2; l.position.copy(V(px2 + dx, 2.5, pz + 0.12 * face)); group.add(l);
        const l2 = l.clone(); l2.position.z = pz - 0.12 * face; group.add(l2);
        lamps2.push(lm); boxAt(mat('#111'), px2 + dx - 0.2, px2 + dx + 0.2, 2.3, 2.7, pz - 0.1, pz + 0.1, { cast: false });
      }
      crossingLights.push(lamps2);
      // barrier arm
      const arm = new THREE.Group(); arm.position.copy(V(px2, 1.0, pz + 0.3 * face));
      const dirW = s * face; // the arm reaches across the road toward the crossing centre
      for (let k = 0; k < 5; k++) { const sgm = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 0.06), k % 2 ? yb : yl); sgm.position.x = dirW * (0.3 + k * 0.6); arm.add(sgm); }
      arm.rotation.z = dirW * 1.45; group.add(arm); animated.push({ type: 'arm', obj: arm, dir: dirW });
      block(px2 - 0.25, px2 + 0.25, pz - 0.25, pz + 0.25);
    }
    spots.push({ pos: V(cx - 3.9, 0.05, 3.4), tag: 'by the level crossing' });
  }

  // ---------- surroundings ----------
  surroundings(group, st, theme, rng, M, H, s, animated);

  // spawn mid-platform by the track (where the train doors open), looking along the open length of the platform
  const spawnX = Math.max(-H + 4, Math.min(H - 4, st.hasBuilding ? bc - 8 : sx + 5));
  const lookDir = st.hasBuilding ? -1 : 1;
  const spawn = { pos: V(spawnX, PLATFORM_Y, 2.5), yaw: Math.atan2(-s * lookDir, -0.45) };

  // ---------- NPCs ----------
  const npcs = [];
  for (let i = 0; i < rng.int(0, 2); i++) {
    const p = makePerson(rng); const x = rng.range(-H + 4, H - 6);
    if (Math.abs(x - spawnX) < 6) continue;
    p.position.copy(V(x, PLATFORM_Y, rng.range(2.9, 4.0))); p.rotation.y = Math.PI + rng.range(-0.5, 0.5); group.add(p); npcs.push(p);
    block(x - 0.3, x + 0.3, p.position.z - 0.3, p.position.z + 0.3);
  }

  // spawn on the platform near the middle, looking at the sign side
  const fn = {
    toLocal: (x, z) => [s * x, z],
    heightAt(x, z) {
      const [lx, lz] = [s * x, z]; let best = null;
      for (const zn of zones) {
        if (lx >= zn.x0 && lx <= zn.x1 && lz >= zn.z0 && lz <= zn.z1) {
          const y = zn.y0 === zn.y1 ? zn.y0 : zn.y0 + (zn.y1 - zn.y0) * ((lx - zn.x0) / (zn.x1 - zn.x0));
          best = best === null ? y : Math.max(best, y);
        }
      }
      return best;
    },
    blocked(x, z, r) {
      const [lx, lz] = [s * x, z];
      return obstacles.some((o) => lx > o.x0 - r && lx < o.x1 + r && lz > o.z0 - r && lz < o.z1 + r);
    },
  };
  return { group, ...fn, interact, spots, spawn, lamps, pointLights, crossingLights, animated, npcs, trainStopZ: 0, platformY: PLATFORM_Y, side: s };
}

function bench(M, x0, x1, z, y, boxAt, back = false) {
  boxAt(M.wood, x0, x1, y + 0.42, y + 0.48, z - 0.22, z + 0.22);
  if (back || true) boxAt(M.wood, x0, x1, y + 0.6, y + 0.9, z + 0.2, z + 0.25);
  for (const x of [x0 + 0.15, x1 - 0.15]) boxAt(M.darkMetal, x - 0.04, x + 0.04, y, y + 0.45, z - 0.2, z + 0.2);
}

function bike(rng) {
  const g = new THREE.Group(); const frameM = mat(`hsl(${rng.int(0, 360)},50%,45%)`, { metalness: 0.4 });
  const tyre = mat('#1a1a1a');
  for (const x of [-0.5, 0.5]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.035, 6, 20), tyre); w.position.set(x, 0.35, 0); g.add(w); }
  const f1 = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.05, 0.05), frameM); f1.position.set(0, 0.62, 0); g.add(f1);
  const f2 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.05), frameM); f2.position.set(-0.15, 0.55, 0); g.add(f2);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.5), frameM); bar.position.set(0.45, 0.95, 0); g.add(bar);
  const basket = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.22, 0.35), mat('#888', { wireframe: true })); basket.position.set(0.68, 0.82, 0); g.add(basket);
  g.traverse((o) => { o.castShadow = true; });
  return g;
}

function surroundings(group, st, theme, rng, M, H, s, animated) {
  const fantasy = theme.id === 'fantasy';
  const dummy = new THREE.Object3D();
  // keep-out area around the station
  const clear = (x, z) => (z > -4 && z < 24 && x * s > -H - 12 && x * s < H + 60);

  // mountains
  const mtnMat = new THREE.MeshStandardMaterial({ color: fantasy ? 0x2a4038 : 0x3e5a4c, roughness: 1, flatShading: true });
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + rng.range(-0.1, 0.1); const d = rng.range(230, 340);
    const geo = new THREE.ConeGeometry(rng.range(60, 120), rng.range(45, fantasy ? 130 : 95), 7, 3);
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) { if (pos.getY(k) < geo.parameters.height / 2 - 0.1) { pos.setX(k, pos.getX(k) + rng.range(-8, 8)); pos.setZ(k, pos.getZ(k) + rng.range(-8, 8)); pos.setY(k, pos.getY(k) + rng.range(-5, 5)); } }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mtnMat); m.position.set(Math.cos(a) * d, geo.parameters.height / 2 - 6, Math.sin(a) * d); group.add(m);
  }

  // fields
  if (!fantasy && (st.surroundings === 'paddy' || st.surroundings === 'village')) {
    const pm = new THREE.MeshStandardMaterial({ map: T.paddyTex([3, 3], st.seed + 'pad'), roughness: 0.55, metalness: 0.1 });
    const ridge = mat('#6b5a3f');
    for (const [z0, z1] of [[-70, -6], [26, 90]]) {
      for (let x = -140; x < 140; x += 22) for (let z = z0; z < z1; z += 16) {
        if (st.surroundings === 'village' && z > 0 && Math.abs(x) < 60) continue;
        const p = new THREE.Mesh(new THREE.PlaneGeometry(21, 15), pm); p.rotation.x = -Math.PI / 2; p.position.set(x + 11, 0.04, z + 8); p.receiveShadow = true; group.add(p);
        const r1 = new THREE.Mesh(new THREE.BoxGeometry(22, 0.25, 0.6), ridge); r1.position.set(x + 11, 0.1, z); group.add(r1);
        const r2 = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.25, 16), ridge); r2.position.set(x, 0.1, z + 8); group.add(r2);
      }
    }
  }

  // trees
  const treeCount = fantasy ? 420 : st.surroundings === 'forest' ? 520 : 140;
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3, 6);
  const canopyGeo = fantasy ? new THREE.IcosahedronGeometry(2.6, 0) : new THREE.ConeGeometry(1.6, 6.5, 7);
  const trunks = new THREE.InstancedMesh(trunkGeo, M.trunk, treeCount);
  const canopies = new THREE.InstancedMesh(canopyGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), treeCount);
  let n = 0;
  for (let i = 0; i < treeCount * 4 && n < treeCount; i++) {
    const x = rng.range(-200, 200); const z = rng.weighted([[-1, 1], [1, 1]]) > 0 ? rng.range(24, 180) : rng.range(-180, -7);
    if (clear(x, z)) continue;
    if (!fantasy && st.surroundings !== 'forest' && Math.abs(z) < 95 && rng.chance(0.85)) continue; // fields stay open
    const sc = rng.range(0.8, fantasy ? 2.2 : 1.6);
    dummy.position.set(x, 1.5 * sc, z); dummy.scale.set(sc, sc, sc); dummy.rotation.set(0, rng.range(0, 6), 0); dummy.updateMatrix(); trunks.setMatrixAt(n, dummy.matrix);
    dummy.position.set(x, (fantasy ? 4.8 : 5.5) * sc, z); dummy.updateMatrix(); canopies.setMatrixAt(n, dummy.matrix);
    canopies.setColorAt(n, new THREE.Color(rng.pick(fantasy ? ['#2b4f35', '#3a6b4a', '#24433a', '#4a5f2f'] : ['#2f5a32', '#28502c', '#3b6a35'])));
    n++;
  }
  trunks.count = n; canopies.count = n; trunks.castShadow = canopies.castShadow = true;
  group.add(trunks, canopies);

  // village houses
  if (st.surroundings === 'village' || fantasy) {
    for (let i = 0; i < (fantasy ? 6 : 12); i++) {
      const x = rng.range(-90, 90); const z = rng.range(28, 55);
      if (clear(x, z)) continue;
      const w = rng.range(6, 10); const d = rng.range(5, 8); const h = rng.range(3, 5);
      const hm = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(fantasy ? '#cdbb98' : rng.pick(['#e8e1d2', '#d9d2c3', '#c8b89a', '#8a7a66'])));
      hm.position.set(x, h / 2, z); hm.castShadow = hm.receiveShadow = true; group.add(hm);
      const rf = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, w + 0.8, 3), mat(fantasy ? '#2f4a33' : rng.pick(['#3d4b5a', '#5a3a30', '#2f3a40', '#6b6b6b']), { flatShading: true }));
      rf.rotation.set(-Math.PI / 2, 0, Math.PI / 2); rf.scale.set((d + 0.8) / 1.732, 1, 1.1); rf.position.set(x, h + 0.55, z); rf.castShadow = true; group.add(rf);
    }
  }

  // utility poles with sagging wires (Japan) / lantern strings (fantasy)
  const poleZ = 22.5; const poles = [];
  for (let x = -150; x <= 150; x += 30) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 9, 8), M.pole); p.position.set(x, 4.5, poleZ); p.castShadow = true; group.add(p);
    if (!fantasy) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.8), M.pole); arm.position.set(x, 8.3, poleZ); group.add(arm); }
    poles.push(x);
  }
  const wireMat = new THREE.LineBasicMaterial({ color: 0x1a1a1a });
  const bulbGeo = new THREE.SphereGeometry(0.12, 6, 4); const bulbs = [];
  for (let i = 0; i < poles.length - 1; i++) {
    for (const off of fantasy ? [0] : [-0.8, 0, 0.8]) {
      const pts = [];
      for (let k = 0; k <= 12; k++) { const t = k / 12; pts.push(new THREE.Vector3(poles[i] + 30 * t, 8.3 - Math.sin(Math.PI * t) * 0.9, poleZ + off)); }
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
      if (fantasy) for (let k = 1; k < 12; k += 1) bulbs.push(pts[k]);
    }
  }
  if (fantasy) {
    const im = new THREE.InstancedMesh(bulbGeo, M.lamp, bulbs.length);
    bulbs.forEach((p, i) => { dummy.position.copy(p).y -= 0.2; dummy.scale.setScalar(1); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); });
    group.add(im);
    // giant mushrooms
    const capM = mat('#b0507a', { roughness: 0.6 }); const stemM = mat('#e9dcc0');
    const dotM = new THREE.MeshStandardMaterial({ color: 0xfff4d6, emissive: 0xffe3a0, emissiveIntensity: 0.4 });
    for (let i = 0; i < 40; i++) {
      const x = rng.range(-80, 80); const z = rng.chance(0.5) ? rng.range(-60, -6) : rng.range(24, 70);
      if (clear(x, z)) continue;
      const sc = rng.range(0.6, 2.4);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.25 * sc, 0.35 * sc, 2 * sc, 10), stemM); stem.position.set(x, sc, z);
      const capg = new THREE.Mesh(new THREE.SphereGeometry(1.1 * sc, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), rng.chance(0.5) ? capM : mat(rng.pick(['#c9622f', '#7b4fd1', '#2aa198'])));
      capg.position.set(x, 2 * sc - 0.1, z); capg.scale.y = 0.6;
      stem.castShadow = capg.castShadow = true; group.add(stem, capg);
      for (let k = 0; k < 4; k++) { const dt = new THREE.Mesh(new THREE.SphereGeometry(0.12 * sc, 6, 4), dotM); const a = rng.range(0, 6.28); dt.position.set(x + Math.cos(a) * 0.6 * sc, 2 * sc + 0.2 * sc, z + Math.sin(a) * 0.6 * sc); group.add(dt); }
    }
    // fireflies
    const ffGeo = new THREE.BufferGeometry(); const N = 260; const arr = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { arr[i * 3] = rng.range(-60, 60); arr[i * 3 + 1] = rng.range(0.5, 5); arr[i * 3 + 2] = rng.chance(0.5) ? rng.range(-30, -3) : rng.range(6, 40); }
    ffGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const ff = new THREE.Points(ffGeo, new THREE.PointsMaterial({ color: 0xfff1a0, size: 0.35, map: T.radialGlow('#ffffff'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    ff.userData.base = arr.slice(); group.add(ff); animated.push({ type: 'fireflies', obj: ff });
    // flowers
    const fl = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 5, 4), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x6688ff, emissiveIntensity: 0.6 }), 900);
    let f = 0;
    for (let i = 0; i < 3000 && f < 900; i++) { const x = rng.range(-70, 70); const z = rng.range(-40, 50); if (z > -3 && z < 22) continue; dummy.position.set(x, 0.15, z); dummy.updateMatrix(); fl.setMatrixAt(f, dummy.matrix); fl.setColorAt(f, new THREE.Color(rng.pick(['#9ab8ff', '#ffd0f0', '#fff1a0']))); f++; }
    fl.count = f; group.add(fl);
  }
}
