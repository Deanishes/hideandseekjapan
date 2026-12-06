// The "rural halt" station type. A real station's data (name, line, town, neighbours) plus a few
// layout flags go in; a walkable, enclosed 3D station comes out.
// Local frame: track along x at z = 0, platform on the +z side, north = +x.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG } from './rng.js';
import * as T from './textures.js';

export const PY = 0.95; // platform height

// ---------- material helpers ----------
const texCache = new Map();
function surface(key, canv, opts = {}) {
  // one THREE.Texture per canvas, wrapped; UVs are in metres / tile
  if (!texCache.has(key)) {
    const map = T.tex(canv.map, { repeat: [1, 1] });
    const normal = canv.normal ? T.tex(canv.normal, { repeat: [1, 1], srgb: false }) : null;
    texCache.set(key, { map, normal });
  }
  const t = texCache.get(key);
  return new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normal, normalScale: new THREE.Vector2(opts.ns ?? 0.8, opts.ns ?? 0.8), roughness: opts.rough ?? 0.9, metalness: opts.metal ?? 0, color: opts.color ?? 0xffffff });
}
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...o });

// world-scale box UVs: each face gets coordinates in metres divided by tile
function boxUV(geo, tile, off = [0, 0, 0]) {
  const p = geo.attributes.position; const n = geo.attributes.normal; const uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + off[0]; const y = p.getY(i) + off[1]; const z = p.getZ(i) + off[2];
    const ax = Math.abs(n.getX(i)); const ay = Math.abs(n.getY(i));
    if (ax > 0.5) uv.setXY(i, z / tile, y / tile); else if (ay > 0.5) uv.setXY(i, x / tile, z / tile); else uv.setXY(i, x / tile, y / tile);
  }
  uv.needsUpdate = true; return geo;
}

export function buildStation(cfg, line) {
  const rng = new RNG('station:' + cfg.id);
  const group = new THREE.Group();
  const zones = []; const obstacles = []; const interact = []; const spots = []; const lamps = []; const lights = [];
  const anim = [];
  const L = cfg.platformLength; const H = L / 2;

  const box = (m, x0, x1, y0, y1, z0, z1, { cast = true, receive = true, tile = 0, round = 0, parent = group } = {}) => {
    const w = x1 - x0; const h = y1 - y0; const d = z1 - z0;
    const geo = round ? new RoundedBoxGeometry(w, h, d, 2, round) : new THREE.BoxGeometry(w, h, d);
    if (tile) boxUV(geo, tile, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]);
    const mesh = new THREE.Mesh(geo, m); mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    mesh.castShadow = cast; mesh.receiveShadow = receive; parent.add(mesh); return mesh;
  };
  const plane = (m, w, h, x, y, z, rotY = 0, parent = group) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.set(x, y, z); p.rotation.y = rotY; p.receiveShadow = true; parent.add(p); return p; };
  const block = (x0, x1, z0, z1) => obstacles.push({ x0, x1, z0, z1 });
  const zone = (x0, x1, z0, z1, y0, y1 = y0, axis = 'x') => zones.push({ x0, x1, z0, z1, y0, y1, axis });

  // ---------- materials ----------
  const M = {
    conc: surface('conc', T.concrete('#b3afa5', 'pc'), { ns: 0.6 }),
    concDark: surface('concD', T.concrete('#8d8a82', 'pcd'), { ns: 0.8 }),
    ballast: surface('ballast', T.ballast(), { ns: 1 }),
    gravel: surface('gravel', T.gravel('#8b867a', 'g1'), { ns: 0.8 }),
    asphalt: surface('asph', T.gravel('#56575a', 'asph'), { ns: 0.5, rough: 0.95 }),
    tactile: surface('tac', T.tactile(), { ns: 1, rough: 0.6 }),
    woodDark: surface('woodD', T.planks('#4a3322', 'wd', true, true), { ns: 1 }),
    woodLight: surface('woodL', T.planks('#a87c52', 'wl', false, false), { ns: 0.6 }),
    roof: surface('roofTin', T.corrugated(cfg.roofColor || '#7a3b2c', 'rf'), { ns: 1.2, rough: 0.55, metal: 0.35 }),
    plaster: std(0xeae4d6, { roughness: 0.95 }),
    white: std(0xf2f2ee, { roughness: 0.5 }),
    steelWhite: std(0xe8e8e2, { roughness: 0.4, metalness: 0.3 }),
    steel: std(0x9aa0a4, { roughness: 0.35, metalness: 0.8 }),
    darkSteel: std(0x2f3337, { roughness: 0.5, metalness: 0.6 }),
    rail: std(0xb9bec2, { roughness: 0.25, metalness: 0.95 }),
    railSide: std(0x5a3d2a, { roughness: 0.9, metalness: 0.3 }),
    sleeper: surface('concS', T.concrete('#9b988f', 'sl'), { ns: 0.8 }),
    alu: std(0xc9ccce, { roughness: 0.3, metalness: 0.85 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xd8e6ee, roughness: 0.05, metalness: 0, transmission: 0, transparent: true, opacity: 0.22, envMapIntensity: 1.5, side: THREE.DoubleSide, depthWrite: false }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e6, emissiveIntensity: 0.3 }),
    red: std(0xc8191e, { roughness: 0.35, metalness: 0.1 }),
    blueSeat: std(0x2a6fb5, { roughness: 0.45 }),
    black: std(0x151515, { roughness: 0.6 }),
    green: std(0x2c6b3a),
  };
  lamps.push(M.lamp);

  // ---------- track ----------
  {
    const shape = new THREE.Shape(); shape.moveTo(-2.4, 0); shape.lineTo(-1.5, 0.32); shape.lineTo(1.5, 0.32); shape.lineTo(2.4, 0); shape.lineTo(-2.4, 0);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 900, bevelEnabled: false }); geo.rotateY(Math.PI / 2); geo.translate(-450, 0, 0);
    const uv = geo.attributes.uv; const p = geo.attributes.position; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 3, p.getZ(i) / 3);
    const bed = new THREE.Mesh(geo, M.ballast); bed.receiveShadow = true; group.add(bed);
    const sl = new THREE.InstancedMesh(boxUV(new THREE.BoxGeometry(0.24, 0.16, 2.0), 1), M.sleeper, 1400); const d = new THREE.Object3D();
    for (let i = 0; i < 1400; i++) { d.position.set(-420 + i * 0.6, 0.38, 0); d.rotation.y = (rng.next() - 0.5) * 0.02; d.updateMatrix(); sl.setMatrixAt(i, d.matrix); }
    sl.receiveShadow = true; sl.castShadow = true; group.add(sl);
    for (const z of [-0.5335, 0.5335]) {
      box(M.railSide, -450, 450, 0.46, 0.56, z - 0.035, z + 0.035, { cast: false });
      box(M.rail, -450, 450, 0.56, 0.6, z - 0.033, z + 0.033, { cast: false });
    }
  }

  // ---------- platform ----------
  box(M.conc, -H, H, 0, PY, 1.55, 5.2, { tile: 3 });
  box(M.concDark, -H, H, PY - 0.06, PY + 0.02, 1.45, 1.75, { tile: 2 }); // coping overhang
  box(M.white, -H, H, PY + 0.02, PY + 0.025, 1.47, 1.62, { cast: false });
  box(M.tactile, -H, H, PY + 0.02, PY + 0.03, 2.15, 2.45, { cast: false, tile: 0.3 });
  // platform-end slope at the -x end (closed by a fence)
  box(M.conc, -H - 3, -H, 0, PY * 0.5, 1.55, 5.2, { tile: 3 });
  zone(-H + 0.25, H, 1.75, 4.95, PY);

  // ---------- fences (the station is enclosed: you can't leave) ----------
  const pipeFence = (x0, x1, z, y0, h = 1.1, posts = 2.0, m = M.steelWhite) => {
    const ax = Math.abs(x1 - x0) > 0.01 ? 'x' : 'z';
    if (ax === 'x') {
      for (const yy of [h, h * 0.55]) box(m, Math.min(x0, x1), Math.max(x0, x1), y0 + yy - 0.03, y0 + yy + 0.03, z - 0.03, z + 0.03, { cast: false });
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1) + 0.01; x += posts) box(m, x - 0.03, x + 0.03, y0, y0 + h + 0.04, z - 0.03, z + 0.03, { cast: false });
    }
  };
  const pipeFenceZ = (x, z0, z1, y0, h = 1.1, posts = 2.0, m = M.steelWhite) => {
    for (const yy of [h, h * 0.55]) box(m, x - 0.03, x + 0.03, y0 + yy - 0.03, y0 + yy + 0.03, z0, z1, { cast: false });
    for (let z = z0; z <= z1 + 0.01; z += posts) box(m, x - 0.03, x + 0.03, y0, y0 + h + 0.04, z - 0.03, z + 0.03, { cast: false });
  };
  const hedge = (x0, x1, z0, z1, h = 1.1) => {
    const m = std(0x3f5a2a, { roughness: 1 }); const geo = new RoundedBoxGeometry(x1 - x0, h, z1 - z0, 2, 0.25);
    const mesh = new THREE.Mesh(geo, m); mesh.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
    block(x0, x1, z0, z1);
  };
  pipeFenceZ(-H + 0.1, 1.7, 5.2, PY); block(-H - 0.3, -H + 0.25, 1.5, 5.3);

  // ---------- station building or shelter ----------
  const B = cfg.building; let mapPos; let mapRot;
  const bx0 = B ? B.x0 : 0; const bx1 = B ? B.x1 : 0;
  if (B) {
    const z0 = 5.2; const z1 = 11.0; const h = 3.1; const y = PY; const midx = (bx0 + bx1) / 2;
    box(M.concDark, bx0 - 0.3, bx1 + 0.3, 0, y, z0, z1 + 0.3, { tile: 2 });
    box(M.woodLight, bx0, bx1, y, y + 0.03, z0, z1, { tile: 2, cast: false });
    // walls: dark board-and-batten with a white plaster band above 2.2 m
    const wall = (x0, x1, za, zb, hole) => {
      const isX = Math.abs(zb - za) < 0.3;
      if (!hole) { box(M.woodDark, x0, x1, y, y + 2.2, za, zb, { tile: 2.2 }); box(M.plaster, x0, x1, y + 2.2, y + h, za, zb); return; }
      const [a, b2, top] = hole; // opening from a..b2 (along the wall), up to height top
      if (isX) {
        box(M.woodDark, x0, a, y, y + 2.2, za, zb, { tile: 2.2 }); box(M.woodDark, b2, x1, y, y + 2.2, za, zb, { tile: 2.2 });
        box(M.plaster, x0, x1, y + 2.2, y + h, za, zb); if (top < 2.2) box(M.woodDark, a, b2, y + top, y + 2.2, za, zb, { tile: 2.2 });
      } else {
        box(M.woodDark, x0, x1, y, y + 2.2, za, a, { tile: 2.2 }); box(M.woodDark, x0, x1, y, y + 2.2, b2, zb, { tile: 2.2 });
        box(M.plaster, x0, x1, y + 2.2, y + h, za, zb); if (top < 2.2) box(M.woodDark, x0, x1, y + top, y + 2.2, a, b2, { tile: 2.2 });
      }
    };
    const doorA = midx - 1.0; const doorB = midx + 1.0; // platform-side doorway
    wall(bx0, bx1, z0, z0 + 0.15, [doorA, doorB, 2.05]);
    wall(bx0, bx1, z1 - 0.15, z1, [midx - 0.9, midx + 0.9, 2.05]); // forecourt-side doorway
    wall(bx0, bx0 + 0.15, z0, z1); wall(bx1 - 0.15, bx1, z0, z1);
    // windows on the platform wall
    for (const wx of [bx0 + 1.3, bx1 - 1.3]) {
      box(M.alu, wx - 0.75, wx + 0.75, y + 0.95, y + 1.95, z0 - 0.02, z0 + 0.18, { cast: false });
      const gl = box(M.glass, wx - 0.68, wx + 0.68, y + 1.0, y + 1.9, z0 + 0.05, z0 + 0.1, { cast: false }); gl.renderOrder = 2;
      box(std(0xd9d2bf), wx - 0.68, wx + 0.68, y + 1.0, y + 1.9, z0 + 0.14, z0 + 0.15, { cast: false }); // paper screen inside
      spots.push({ pos: new THREE.Vector3(wx, y + 0.96, z0 + 0.32), tag: 'on the waiting-room windowsill' });
      box(M.woodLight, wx - 0.8, wx + 0.8, y + 0.92, y + 0.96, z0 + 0.15, z0 + 0.4, { cast: false });
    }
    // sliding doors (aluminium + glass), open
    for (const [za, zb, a] of [[z0 - 0.04, z0 + 0.19, doorA], [z1 - 0.19, z1 + 0.04, midx - 0.9]]) {
      box(M.alu, a - 0.05, a + 0.02, y, y + 2.05, za, zb, { cast: false });
      for (const dx of [-0.95, -0.02]) { box(M.alu, a + dx - 0.9, a + dx, y + 1.98, y + 2.05, za + 0.03, zb - 0.03, { cast: false }); box(M.alu, a + dx - 0.9, a + dx - 0.85, y, y + 2.05, za + 0.03, zb - 0.03, { cast: false }); const gg = box(M.glass, a + dx - 0.85, a + dx - 0.05, y + 0.1, y + 1.95, za + 0.08, zb - 0.08, { cast: false }); gg.renderOrder = 2; }
    }
    box(M.woodDark, bx0 - 0.1, bx1 + 0.1, y + h, y + h + 0.12, z0 - 0.1, z1 + 0.1);
    // gabled roof (two tin slopes) with deep eaves
    const span = (z1 - z0) / 2 + 0.9; const pitch = 0.42; const len = bx1 - bx0 + 1.4;
    for (const s of [-1, 1]) {
      const geo = boxUV(new THREE.BoxGeometry(len, 0.08, span / Math.cos(pitch)), 1.2);
      const r = new THREE.Mesh(geo, M.roof); r.position.set(midx, y + h + 0.12 + Math.tan(pitch) * span / 2, (z0 + z1) / 2 + s * span / 2); r.rotation.x = s * pitch; r.castShadow = r.receiveShadow = true; group.add(r);
    }
    // gable ends
    for (const gx of [bx0 + 0.02, bx1 - 0.02]) {
      const tri = new THREE.Shape(); tri.moveTo(-(z1 - z0) / 2, 0); tri.lineTo((z1 - z0) / 2, 0); tri.lineTo(0, Math.tan(pitch) * (z1 - z0) / 2); tri.lineTo(-(z1 - z0) / 2, 0);
      const g2 = new THREE.Mesh(new THREE.ShapeGeometry(tri), M.plaster); g2.rotation.y = Math.PI / 2; g2.position.set(gx, y + h + 0.12, (z0 + z1) / 2); group.add(g2);
      const g3 = g2.clone(); g3.rotation.y = -Math.PI / 2; group.add(g3);
    }
    // ceiling + fluorescent tubes + light
    box(std(0xf0ece2), bx0 + 0.15, bx1 - 0.15, y + h - 0.05, y + h - 0.02, z0 + 0.15, z1 - 0.15, { cast: false });
    for (const lx of [midx - 1.6, midx + 1.6]) box(M.lamp, lx - 0.6, lx + 0.6, y + h - 0.1, y + h - 0.05, 7.9, 8.1, { cast: false });
    const pl = new THREE.PointLight(0xfff4e8, 6, 12, 1.4); pl.position.set(midx, y + h - 0.4, 8); group.add(pl); lights.push({ light: pl, day: 3, night: 9 });
    // nameboard: traditional vertical wooden board by the door + horizontal board over it
    const nb = T.textBoard([{ t: `${cfg.ja}駅`, size: 92, color: '#1b1b1b' }], { w: 640, h: 150, bg: '#f4efe2', border: '#3b2a1a' });
    plane(new THREE.MeshStandardMaterial({ map: nb }), 2.6, 0.6, midx, y + 2.55, z0 - 0.03, Math.PI);
    plane(new THREE.MeshStandardMaterial({ map: nb }), 2.6, 0.6, midx, y + 2.55, z1 + 0.03, 0);
    const vb = T.textBoard([{ t: `${cfg.ja}驛`, size: 92 }], { w: 140, h: 560, bg: '#5a4128', fg: '#f2e6c8', vertical: true });
    plane(new THREE.MeshStandardMaterial({ map: vb }), 0.32, 1.3, midx + 1.35, y + 1.25, z1 + 0.04, 0);
    // interior
    box(M.woodLight, bx0 + 0.4, bx0 + 0.85, y, y + 0.45, z0 + 0.8, z1 - 0.8, { tile: 1 }); // bench along the west wall
    box(M.woodLight, bx0 + 0.15, bx0 + 0.25, y + 0.45, y + 0.95, z0 + 0.8, z1 - 0.8, { tile: 1 });
    block(bx0, bx0 + 0.9, z0 + 0.7, z1 - 0.7);
    spots.push({ pos: new THREE.Vector3(bx0 + 0.62, y + 0.05, (z0 + z1) / 2 + 1.2), tag: 'under the waiting-room bench' });
    // route map board on the east wall (the "map" interaction)
    mapPos = new THREE.Vector3(bx1 - 0.17, y + 1.55, 8.1); mapRot = -Math.PI / 2;
    // ticket-proof machine + bins + clock + posters + timetable
    box(M.white, bx1 - 0.75, bx1 - 0.2, y, y + 1.35, z0 + 0.5, z0 + 1.1, { round: 0.04 }); block(bx1 - 0.8, bx1, z0 + 0.4, z0 + 1.2);
    plane(new THREE.MeshStandardMaterial({ map: T.textBoard([{ t: '乗車駅証明書', size: 34, color: '#123' }, { t: '発行機', size: 34, color: '#123' }], { w: 256, h: 128, bg: '#dfe8ee' }) }), 0.5, 0.25, bx1 - 0.765, y + 1.15, z0 + 0.8, -Math.PI / 2);
    plane(new THREE.MeshStandardMaterial({ color: 0x223344, emissive: 0x3a7ab0, emissiveIntensity: 0.7 }), 0.25, 0.18, bx1 - 0.765, y + 0.88, z0 + 0.8, -Math.PI / 2);
    for (const [i, col] of [[0, 0x2f6fb0], [1, 0x2f8a45], [2, 0xc9a12b]]) { box(std(col, { roughness: 0.5 }), bx0 + 1.2 + i * 0.5, bx0 + 1.6 + i * 0.5, y, y + 0.8, z1 - 0.6, z1 - 0.25, { round: 0.04 }); }
    block(bx0 + 1.1, bx0 + 2.7, z1 - 0.7, z1);
    spots.push({ pos: new THREE.Vector3(bx0 + 2.95, y + 0.05, z1 - 0.45), tag: 'beside the recycling bins' });
    const clock = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 32), new THREE.MeshStandardMaterial({ map: T.textBoard([{ t: '12', size: 30, color: '#222', dy: -40 }], { w: 128, h: 128, bg: '#fff' }) }));
    clock.rotation.x = Math.PI / 2; clock.position.set(midx, y + 2.45, z1 - 0.18); group.add(clock);
    for (let i = 0; i < 3; i++) plane(new THREE.MeshStandardMaterial({ map: T.poster(cfg.id + 'p' + i, ['紅葉', '温泉', '雪国'][i], ['Autumn colours', 'Onsen', 'Snow country'][i]) }), 0.5, 0.7, bx0 + 1.4 + i * 0.75, y + 1.5, z1 - 0.17, Math.PI);
    plane(new THREE.MeshStandardMaterial({ map: T.timetable(cfg, line, cfg.id) }), 0.7, 0.98, midx + 2.6, y + 1.5, z0 + 0.17, 0);
    interact.push({ pos: new THREE.Vector3(midx + 2.6, y + 1.5, z0 + 0.2), r: 2.2, label: 'Read the timetable', kind: 'timetable' });
    spots.push({ pos: new THREE.Vector3(midx + 2.6, y + 0.05, z0 + 0.45), tag: 'under the timetable' });
    zone(bx0 + 0.3, bx1 - 0.3, 4.9, z1 - 0.3, y);
    // building walls as obstacles (with doorways)
    block(bx0, doorA, z0, z0 + 0.2); block(doorB, bx1, z0, z0 + 0.2);
    block(bx0, midx - 0.9, z1 - 0.2, z1); block(midx + 0.9, bx1, z1 - 0.2, z1);
    block(bx0 - 0.1, bx0 + 0.2, z0, z1); block(bx1 - 0.2, bx1 + 0.1, z0, z1);
    // steps down from the forecourt door
    for (let k = 0; k < 3; k++) box(M.conc, midx - 1.3, midx + 1.3, 0, PY - k * 0.32, z1 + k * 0.4, z1 + k * 0.4 + 0.4, { tile: 2 });
    zone(midx - 1.2, midx + 1.2, z1 - 0.35, z1 + 1.25, PY, 0.05, 'z');
  } else {
    // prefab waiting room on the platform (aluminium + glass)
    const sx0 = cfg.shelter.x0; const sx1 = cfg.shelter.x1; const z0 = 3.3; const z1 = 5.05; const y = PY; const h = 2.4;
    const posts = [[sx0, z0], [sx1, z0], [sx0, z1], [sx1, z1]];
    for (const [px, pz] of posts) box(M.alu, px - 0.05, px + 0.05, y, y + h, pz - 0.05, pz + 0.05);
    box(M.alu, sx0, sx1, y + h - 0.08, y + h, z0 - 0.05, z1 + 0.05);
    const roof = box(M.roof, sx0 - 0.35, sx1 + 0.35, y + h, y + h + 0.08, z0 - 0.6, z1 + 0.25, { tile: 1.2 }); roof.rotation.x = -0.06;
    // glass back, sides and front with a sliding door gap
    const glassWall = (x0, x1, za, zb) => { const g = box(M.glass, x0, x1, y + 0.15, y + h - 0.1, za, zb, { cast: false }); g.renderOrder = 2; box(M.alu, x0, x1, y, y + 0.15, za, zb); };
    glassWall(sx0, sx1, z1 - 0.03, z1 + 0.03); glassWall(sx0 - 0.03, sx0 + 0.03, z0, z1); glassWall(sx1 - 0.03, sx1 + 0.03, z0, z1);
    const gap0 = (sx0 + sx1) / 2 - 0.5; const gap1 = gap0 + 1.0;
    glassWall(sx0, gap0, z0 - 0.03, z0 + 0.03); glassWall(gap1, sx1, z0 - 0.03, z0 + 0.03);
    box(M.woodLight, sx0 + 0.2, sx1 - 0.2, y + 0.42, y + 0.47, z1 - 0.5, z1 - 0.1, { tile: 1 });
    for (const lx of [sx0 + 0.3, sx1 - 0.3]) box(M.darkSteel, lx - 0.03, lx + 0.03, y, y + 0.42, z1 - 0.45, z1 - 0.15);
    spots.push({ pos: new THREE.Vector3((sx0 + sx1) / 2 + 0.6, y + 0.05, z1 - 0.3), tag: 'under the waiting-room bench' });
    box(M.lamp, (sx0 + sx1) / 2 - 0.6, (sx0 + sx1) / 2 + 0.6, y + h - 0.14, y + h - 0.09, 4.1, 4.25, { cast: false });
    const pl = new THREE.PointLight(0xfff4e8, 4, 8, 1.5); pl.position.set((sx0 + sx1) / 2, y + h - 0.4, 4.2); group.add(pl); lights.push({ light: pl, day: 0, night: 7 });
    block(sx0 - 0.1, gap0, z0 - 0.1, z0 + 0.1); block(gap1, sx1 + 0.1, z0 - 0.1, z0 + 0.1);
    block(sx0 - 0.1, sx0 + 0.1, z0, z1); block(sx1 - 0.1, sx1 + 0.1, z0, z1); block(sx0, sx1, z1 - 0.55, z1 + 0.2);
    mapPos = new THREE.Vector3(sx0 + 0.07, y + 1.5, (z0 + z1) / 2 + 0.1); mapRot = Math.PI / 2;
    plane(new THREE.MeshStandardMaterial({ map: T.timetable(cfg, line, cfg.id) }), 0.5, 0.7, sx1 - 0.07, y + 1.45, 4.2, -Math.PI / 2);
    interact.push({ pos: new THREE.Vector3(sx1 - 0.1, y + 1.45, 4.2), r: 1.8, label: 'Read the timetable', kind: 'timetable' });
  }
  // the route-map board: opens the Japan map
  {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 680; const g = c.getContext('2d');
    g.fillStyle = '#f4f1e6'; g.fillRect(0, 0, 1024, 680); g.fillStyle = '#1b1b1b'; g.font = `700 54px ${T.JP}`; g.textAlign = 'left'; g.fillText('路線図', 40, 80);
    g.font = `500 28px ${T.JP}`; g.fillStyle = '#555'; g.fillText('Route map · 全国', 40, 122);
    // a stylised Japan silhouette made of dots (the real map opens on interaction)
    const pts = [[880, 140], [860, 190], [820, 260], [790, 330], [760, 380], [700, 420], [640, 440], [580, 470], [520, 500], [470, 520], [420, 540], [380, 560], [330, 580], [300, 610], [270, 630]];
    g.strokeStyle = line.color; g.lineWidth = 14; g.lineCap = 'round'; g.beginPath(); pts.forEach(([x, y2], i) => (i ? g.lineTo(x, y2) : g.moveTo(x, y2))); g.stroke();
    g.fillStyle = '#d62828'; g.beginPath(); g.arc(700, 420, 16, 0, 7); g.fill();
    g.fillStyle = '#d62828'; g.font = `700 30px ${T.JP}`; g.fillText('現在地 You are here', 560, 400);
    g.fillStyle = '#333'; g.font = `500 26px ${T.JP}`; g.fillText('[E] 地図を開く  Open the map', 40, 650);
    const m = new THREE.MeshStandardMaterial({ map: T.tex(c), emissive: 0xffffff, emissiveMap: T.tex(c), emissiveIntensity: 0.12 });
    const board = plane(m, 1.5, 1.0, mapPos.x, mapPos.y, mapPos.z, mapRot);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 0.05), M.woodDark); frame.position.copy(board.position); frame.rotation.y = mapRot; frame.translateZ(-0.03); group.add(frame);
    interact.push({ pos: mapPos.clone(), r: 2.4, label: 'Open the route map', kind: 'map' });
  }

  // ---------- station name signs ----------
  // The face seen from the track side has north (+x) on its left, so the neighbours swap sides there.
  const signMat = new THREE.MeshStandardMaterial({ map: T.stationSign({ ...cfg, prev: cfg.next, next: cfg.prev }, line), roughness: 0.4 });
  const signMatBack = new THREE.MeshStandardMaterial({ map: T.stationSign(cfg, line), roughness: 0.4 });
  for (const sx of cfg.signs) {
    const z = 4.75; const yb = PY + 1.15; const w = 2.7; const h = w * 560 / 1536;
    box(M.darkSteel, sx - w / 2 - 0.06, sx + w / 2 + 0.06, yb - 0.06, yb + h + 0.06, z - 0.04, z + 0.04);
    plane(signMat, w, h, sx, yb + h / 2, z - 0.045, Math.PI);
    plane(signMatBack, w, h, sx, yb + h / 2, z + 0.045, 0);
    for (const d of [-w / 2 + 0.15, w / 2 - 0.15]) box(M.darkSteel, sx + d - 0.04, sx + d + 0.04, PY, yb, z - 0.04, z + 0.04);
    block(sx - w / 2, sx + w / 2, z - 0.15, z + 0.15);
    interact.push({ pos: new THREE.Vector3(sx, yb + h / 2, z), r: 2.6, label: 'Read the station sign', kind: 'sign' });
    spots.push({ pos: new THREE.Vector3(sx + w / 2 + 0.35, PY + 0.05, z - 0.25), tag: 'at the foot of the station sign' });
  }

  // ---------- platform furniture ----------
  for (const bxp of cfg.benches) {
    // blue plastic bucket seats on a steel frame
    box(M.darkSteel, bxp - 1.0, bxp + 1.0, PY + 0.38, PY + 0.42, 4.45, 4.55);
    for (const lx of [bxp - 0.85, bxp + 0.85]) box(M.darkSteel, lx - 0.03, lx + 0.03, PY, PY + 0.4, 4.4, 4.6);
    for (let i = 0; i < 4; i++) {
      const x = bxp - 0.75 + i * 0.5; const seat = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.06, 0.42, 2, 0.03), M.blueSeat); seat.position.set(x, PY + 0.45, 4.42); seat.castShadow = true; group.add(seat);
      const back = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.42, 0.05, 2, 0.02), M.blueSeat); back.position.set(x, PY + 0.7, 4.63); back.rotation.x = -0.12; back.castShadow = true; group.add(back);
    }
    block(bxp - 1.05, bxp + 1.05, 4.1, 4.75);
    spots.push({ pos: new THREE.Vector3(bxp + 0.3, PY + 0.05, 4.5), tag: 'under a platform bench' });
  }
  // lamp posts
  for (let x = -H + 4; x < H - 2; x += 10) {
    if (cfg.signs.some((s) => Math.abs(s - x) < 1.8) || cfg.benches.some((b2) => Math.abs(b2 - x) < 1.4)) continue;
    box(M.steelWhite, x - 0.05, x + 0.05, PY, PY + 3.6, 4.9, 5.0, { round: 0.02 });
    box(M.steelWhite, x - 0.04, x + 0.04, PY + 3.52, PY + 3.6, 3.7, 5.0);
    box(M.steelWhite, x - 0.16, x + 0.16, PY + 3.44, PY + 3.54, 3.55, 4.0, { round: 0.02 });
    box(M.lamp, x - 0.12, x + 0.12, PY + 3.42, PY + 3.44, 3.6, 3.95, { cast: false });
  }
  // kilometre post, speed sign, a signal past the platform end
  box(M.white, H + 6, H + 6.15, 0.3, 1.0, -2.4, -2.25);
  plane(new THREE.MeshStandardMaterial({ map: T.textBoard([{ t: cfg.kmPost, size: 70, color: '#111' }], { w: 128, h: 256, bg: '#fff', vertical: true }) }), 0.14, 0.62, H + 6.075, 0.68, -2.24, 0);
  box(M.darkSteel, H + 14, H + 14.12, 0, 4.0, -2.6, -2.48); box(M.black, H + 13.85, H + 14.27, 3.2, 4.2, -2.72, -2.48, { round: 0.05 });
  const sig = new THREE.Mesh(new THREE.CircleGeometry(0.09, 16), new THREE.MeshStandardMaterial({ color: 0x33ff77, emissive: 0x22ff66, emissiveIntensity: 3 })); sig.position.set(H + 14.06, 3.95, -2.73); sig.rotation.y = Math.PI; group.add(sig);
  // warning sign on the platform end fence
  plane(new THREE.MeshStandardMaterial({ map: T.textBoard([{ t: '危険', size: 64, color: '#fff' }, { t: '線路内立入禁止', size: 34, color: '#fff' }], { w: 256, h: 192, bg: '#c8191e' }) }), 0.6, 0.45, -H + 0.16, PY + 0.85, 3.4, Math.PI / 2);
  spots.push({ pos: new THREE.Vector3(-H + 0.7, PY + 0.05, 4.4), tag: 'at the far end of the platform' });

  // ---------- forecourt (enclosed) ----------
  const F = cfg.forecourt; // {x0,x1,z0,z1}
  box(M.gravel, F.x0, F.x1, 0, 0.04, F.z0, F.z1, { cast: false, tile: 3 });
  zone(F.x0 + 0.3, F.x1 - 0.3, F.z0 + 0.3, F.z1 - 0.3, 0.04);
  if (cfg.ramp) { // ramp from the platform end down to the forecourt
    const R = cfg.ramp; const len = R.x1 - R.x0;
    const geo = boxUV(new THREE.BoxGeometry(Math.hypot(len, PY), 0.25, R.z1 - R.z0), 2);
    const ramp = new THREE.Mesh(geo, M.conc); ramp.position.set((R.x0 + R.x1) / 2, PY / 2 - 0.1, (R.z0 + R.z1) / 2); ramp.rotation.z = -Math.atan2(PY, len); ramp.receiveShadow = true; group.add(ramp);
    zone(R.x0, R.x1, R.z0 + 0.3, R.z1 - 0.3, PY, 0.04);
    for (const z of [R.z0, R.z1]) { const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, Math.hypot(len, PY), 8), M.steelWhite); rail.rotation.z = Math.PI / 2 - Math.atan2(PY, len); rail.position.set((R.x0 + R.x1) / 2, PY / 2 + 0.85, z); group.add(rail); for (let k = 0; k <= 3; k++) { const xx = R.x0 + (k / 3) * len; const yb = PY * (1 - k / 3); box(M.steelWhite, xx - 0.03, xx + 0.03, yb, yb + 0.88, z - 0.03, z + 0.03, { cast: false }); } }
    block(R.x0 - 0.2, R.x1, R.z0 - 0.25, R.z0 + 0.05);
    box(M.steelWhite, H - 0.04, H + 0.04, PY, PY + 1.1, 1.7, R.z0); block(H - 0.1, H + 0.3, 1.5, R.z0);
  }
  // fence + hedge around the forecourt, and the closed gate
  const G = cfg.gate; // {x, z, w, axis}
  for (const seg of cfg.fences) {
    if (seg.hedge) hedge(seg.x0, seg.x1, seg.z0, seg.z1);
    else if (seg.z0 === seg.z1) { pipeFence(seg.x0, seg.x1, seg.z0, seg.y || 0, 1.2, 1.5, M.darkSteel); block(seg.x0, seg.x1, seg.z0 - 0.2, seg.z0 + 0.2); }
    else { pipeFenceZ(seg.x0, seg.z0, seg.z1, seg.y || 0, 1.2, 1.5, M.darkSteel); block(seg.x0 - 0.2, seg.x0 + 0.2, seg.z0, seg.z1); }
  }
  {
    const gx = G.x; const gz = G.z; const w = G.w;
    for (const d of [-w / 2, w / 2]) box(M.darkSteel, gx + d - 0.08, gx + d + 0.08, 0, 1.5, gz - 0.08, gz + 0.08);
    const gate = new THREE.Group(); group.add(gate);
    for (let i = 0; i <= 10; i++) box(M.darkSteel, gx - w / 2 + 0.1 + i * (w - 0.2) / 10 - 0.015, gx - w / 2 + 0.1 + i * (w - 0.2) / 10 + 0.015, 0.1, 1.3, gz - 0.015, gz + 0.015, { parent: gate, cast: false });
    for (const yy of [0.15, 1.25]) box(M.darkSteel, gx - w / 2, gx + w / 2, yy - 0.03, yy + 0.03, gz - 0.03, gz + 0.03, { parent: gate, cast: false });
    block(gx - w / 2, gx + w / 2, gz - 0.25, gz + 0.25);
    plane(new THREE.MeshStandardMaterial({ map: T.textBoard([{ t: '関係者以外', size: 40, color: '#fff' }, { t: '立入禁止', size: 40, color: '#fff' }], { w: 256, h: 160, bg: '#1f4f8f' }) }), 0.6, 0.38, gx, 0.85, gz - 0.04, Math.PI);
    interact.push({ pos: new THREE.Vector3(gx, 1.0, gz), r: 2.4, label: 'Leave the station?', kind: 'gate' });
  }
  // post box (the "ask the hider" interaction)
  {
    const P = cfg.postbox; const g = new THREE.Group(); g.position.set(P.x, 0.04, P.z); g.rotation.y = P.rot || 0; group.add(g);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.29, 1.15, 32), M.red); body.position.y = 0.72; g.add(body);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.33, 0.14, 32), std(0x222222)); base.position.y = 0.07; g.add(base);
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.29, 0.06, 32), M.red); lip.position.y = 1.32; g.add(lip);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.3, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.red); cap.position.y = 1.34; cap.scale.y = 0.75; g.add(cap);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 8), M.red); knob.position.y = 1.57; g.add(knob);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.06), M.black); slot.position.set(0, 1.12, 0.26); g.add(slot);
    for (const [y, a] of [[1.12, 0]]) { const s2 = new THREE.Mesh(new THREE.CylinderGeometry(0.276, 0.276, 0.1, 32, 1, true, -0.6, 1.2), M.red); s2.position.y = y + 0.07; s2.rotation.y = a; g.add(s2); }
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.34), new THREE.MeshStandardMaterial({ map: T.textBoard([{ t: '〒', size: 120, color: '#c8191e', dy: 10 }, { t: '郵便', size: 54, color: '#c8191e' }], { w: 256, h: 300, bg: '#f6f2ea' }), roughness: 0.4 }));
    plate.position.set(0, 0.78, 0.296); g.add(plate);
    const times = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.16), new THREE.MeshStandardMaterial({ map: T.textBoard([{ t: '取集時刻', size: 30, color: '#222' }, { t: '10:30 15:00', size: 24, color: '#222' }], { w: 200, h: 160, bg: '#fff' }) }));
    times.position.set(0, 1.0, 0.3); g.add(times);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    block(P.x - 0.4, P.x + 0.4, P.z - 0.4, P.z + 0.4);
    interact.push({ pos: new THREE.Vector3(P.x, 1.0, P.z), r: 2.2, label: 'Post a question to the hider', kind: 'post' });
    spots.push({ pos: new THREE.Vector3(P.x + 0.55, 0.06, P.z - 0.1), tag: 'beside the post box' });
  }
  // vending machine
  {
    const V = cfg.vending; const g = new THREE.Group(); g.position.set(V.x, 0.04, V.z); g.rotation.y = V.rot || 0; group.add(g);
    const color = '#d8dde2';
    const body = new THREE.Mesh(new RoundedBoxGeometry(1.0, 1.83, 0.75, 3, 0.04), std(0x2766b0, { roughness: 0.35, metalness: 0.2 })); body.position.y = 0.915; g.add(body);
    const ft = T.vendingFront('#2766b0', 'vend' + cfg.id);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 1.78), new THREE.MeshStandardMaterial({ map: ft, emissive: 0xffffff, emissiveMap: ft, emissiveIntensity: 0.45, roughness: 0.25 })); front.position.set(0, 0.915, 0.376); g.add(front);
    const glassF = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.82), M.glass); glassF.position.set(0, 1.35, 0.39); g.add(glassF);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const vl = new THREE.PointLight(0xd8ecff, 2, 3.5, 2); vl.position.set(0, 1.2, 0.8); g.add(vl); lights.push({ light: vl, day: 0.6, night: 3 });
    const wp = g.localToWorld(new THREE.Vector3(0, 0, 0));
    const hw = Math.abs(Math.sin(V.rot || 0)) > 0.5 ? [0.45, 0.6] : [0.6, 0.45];
    block(V.x - hw[0], V.x + hw[0], V.z - hw[1], V.z + hw[1]);
    interact.push({ pos: g.localToWorld(new THREE.Vector3(0, 1.1, 0.4)), r: 2.0, label: 'Buy a drink', kind: 'vending' });
    spots.push({ pos: g.localToWorld(new THREE.Vector3(0.75, 0.06, -0.1)), tag: 'behind the vending machine' });
    void color; void wp;
  }
  // bike shelter with bicycles
  if (cfg.bikes) {
    const Bk = cfg.bikes; const x0 = Bk.x0; const x1 = Bk.x1; const z0 = Bk.z0; const z1 = Bk.z0 + 1.8;
    for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) box(M.steel, px - 0.04, px + 0.04, 0, 2.2, pz - 0.04, pz + 0.04);
    const r = box(M.roof, x0 - 0.2, x1 + 0.2, 2.2, 2.25, z0 - 0.3, z1 + 0.2, { tile: 1.2 }); r.rotation.x = 0.06;
    for (let i = 0; i < Bk.n; i++) { const b2 = bike(rng); b2.position.set(x0 + 0.5 + i * 0.75, 0.04, (z0 + z1) / 2); b2.rotation.y = Math.PI / 2 + rng.range(-0.1, 0.1); group.add(b2); }
    block(x0 - 0.1, x1 + 0.1, z0 - 0.1, z1 + 0.1);
    spots.push({ pos: new THREE.Vector3(x1 + 0.4, 0.06, z0 + 0.9), tag: 'in the bike shelter' });
  }
  // planters
  for (const p of cfg.planters || []) {
    box(M.concDark, p.x - 0.5, p.x + 0.5, 0.04, 0.5, p.z - 0.3, p.z + 0.3, { tile: 1 });
    for (let i = 0; i < 12; i++) { const f = new THREE.Mesh(new THREE.SphereGeometry(rng.range(0.07, 0.12), 8, 6), std(new THREE.Color().setHSL(rng.pick([0.95, 0.08, 0.13, 0.85]), 0.7, 0.55))); f.position.set(p.x + rng.range(-0.4, 0.4), 0.55 + rng.range(0, 0.15), p.z + rng.range(-0.22, 0.22)); group.add(f); }
    block(p.x - 0.55, p.x + 0.55, p.z - 0.35, p.z + 0.35);
  }
  // level crossing outside the fence (visible, bells ring when a train comes)
  const crossing = [];
  if (cfg.crossing) {
    const cx = cfg.crossing.x;
    box(M.asphalt, cx - 2.8, cx + 2.8, 0, 0.4, -14, 30, { tile: 3, cast: false });
    box(M.black, cx - 2.8, cx + 2.8, 0.4, 0.62, -0.7, 0.7, { cast: false });
    for (const [px, pz, face] of [[cx - 3.4, -2.6, 1], [cx + 3.4, 2.6, -1]]) {
      const yb = std(0x111111); const yl = std(0xf2c81b);
      for (let k = 0; k < 6; k++) box(k % 2 ? yb : yl, px - 0.07, px + 0.07, k * 0.45, k * 0.45 + 0.45, pz - 0.07, pz + 0.07);
      const xs = new THREE.Group(); for (const rr of [0.62, -0.62]) { const bar = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.17, 0.04), yl); bar.rotation.z = rr; xs.add(bar); } xs.position.set(px, 3.25, pz); group.add(xs);
      const pair = [];
      for (const dx of [-0.36, 0.36]) {
        const lm = new THREE.MeshStandardMaterial({ color: 0x441010, emissive: 0xff2020, emissiveIntensity: 0 });
        for (const side of [1, -1]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 20), lm); l.rotation.x = Math.PI / 2; l.position.set(px + dx, 2.5, pz + 0.12 * side); group.add(l); }
        box(M.black, px + dx - 0.21, px + dx + 0.21, 2.3, 2.72, pz - 0.09, pz + 0.09, { cast: false }); pair.push(lm);
      }
      const arm = new THREE.Group(); arm.position.set(px, 1.0, pz + 0.3 * face);
      for (let k = 0; k < 5; k++) { const sgm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.07, 0.07), k % 2 ? yb : yl); sgm.position.x = face * (0.3 + k * 0.55); arm.add(sgm); }
      arm.rotation.z = face * 1.45; group.add(arm);
      crossing.push({ lamps: pair, arm, face });
    }
  }

  // ---------- environment: valley, river, forest, grass ----------
  const env = environment(group, cfg, rng, M);

  // ---------- NPC: one quiet local on a bench, for scale ----------
  if (cfg.npc) { const p = person(rng, { coat: '#6b5a48' }); p.position.set(cfg.npc.x, PY, cfg.npc.z); p.rotation.y = cfg.npc.rot; group.add(p); block(cfg.npc.x - 0.3, cfg.npc.x + 0.3, cfg.npc.z - 0.3, cfg.npc.z + 0.3); }

  const heightAt = (x, z) => {
    let best = null;
    for (const zn of zones) {
      if (x < zn.x0 || x > zn.x1 || z < zn.z0 || z > zn.z1) continue;
      let y = zn.y0; if (zn.y1 !== zn.y0) { const t = zn.axis === 'x' ? (x - zn.x0) / (zn.x1 - zn.x0) : (z - zn.z0) / (zn.z1 - zn.z0); y = zn.y0 + (zn.y1 - zn.y0) * t; }
      best = best === null ? y : Math.max(best, y);
    }
    return best;
  };
  const blocked = (x, z, r) => obstacles.some((o) => x > o.x0 - r && x < o.x1 + r && z > o.z0 - r && z < o.z1 + r);
  return { group, heightAt, blocked, interact, spots, lamps, lights, crossing, env, anim, spawn: cfg.spawn, boardX: cfg.boardX };
}

// ---------- environment ----------
function smooth(a, b, x) { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); }
export function makeTerrainFn(seed) {
  const rng = new RNG('terrain' + seed);
  const oct = Array.from({ length: 5 }, (_, i) => ({ fx: rng.range(0.6, 1.4) * 0.004 * 2 ** i, fz: rng.range(0.6, 1.4) * 0.004 * 2 ** i, px: rng.range(0, 100), pz: rng.range(0, 100), a: 1 / 2 ** i }));
  const n = (x, z) => oct.reduce((s, o) => s + o.a * Math.sin(x * o.fx + o.px + Math.sin(z * o.fz * 0.7 + o.pz)) * Math.cos(z * o.fz + o.pz * 1.3), 0);
  return (x, z) => {
    // valley: river on the -z side, mountains rising on both sides
    const flat = 1 - smooth(0, 1, Math.max(0, (Math.abs(z - 9) - 22) / 14));
    let h;
    if (z > 9) h = Math.pow(Math.max(0, z - 31), 1.25) * 0.55 + n(x, z) * 18 * smooth(30, 120, z);
    else {
      const riverZ = -36; const d = z - riverZ;
      h = d > 0 ? -7 * smooth(26, 8, d) : -7 + Math.pow(Math.max(0, -d - 12), 1.3) * 0.7;
      h += n(x, z) * 16 * smooth(-60, -160, z);
    }
    return h * (1 - flat) + (flat ? 0 : 0);
  };
}

function environment(group, cfg, rng, M) {
  const hf = makeTerrainFn(cfg.terrainSeed);
  const SIZE = 1600; const SEG = 220;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position; const colors = new Float32Array(p.count * 3); const col = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i); const z = p.getZ(i); const h = hf(x, z); p.setY(i, h - 0.02);
  }
  geo.computeVertexNormals(); const nrm = geo.attributes.normal;
  const grass = new THREE.Color('#8a8a45'); const forest = new THREE.Color('#5d4a2c'); const forest2 = new THREE.Color('#3e4a2c'); const rock = new THREE.Color('#6f6a62'); const snow = new THREE.Color('#f2f4f6');
  for (let i = 0; i < p.count; i++) {
    const h = p.getY(i); const slope = 1 - nrm.getY(i); const x = p.getX(i); const z = p.getZ(i);
    col.copy(grass).lerp(rng.chance(0.5) ? forest : forest2, smooth(2, 30, Math.abs(h)) * 0.9);
    col.lerp(rock, smooth(0.25, 0.6, slope));
    col.lerp(snow, smooth(170, 260, h + Math.sin(x * 0.02) * 20 + Math.cos(z * 0.03) * 15));
    if (h < -5.5) col.lerp(new THREE.Color('#8f8a7e'), 0.8); // river gravel
    colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const dTex = T.tex(T.groundDetail(), { repeat: [SIZE / 6, SIZE / 6] });
  const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: dTex, roughness: 1 }));
  terrain.receiveShadow = true; group.add(terrain);

  // river
  const water = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, 16), new THREE.MeshPhysicalMaterial({ color: 0x3f7c80, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.88, envMapIntensity: 1.2 }));
  water.rotation.x = -Math.PI / 2; water.position.set(0, -6.3, -36); group.add(water);
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), std(0x9a958a, { roughness: 1, flatShading: true }), 260); const d = new THREE.Object3D();
  for (let i = 0; i < 260; i++) { const x = rng.range(-300, 300); const z = -36 + rng.range(-12, 12); d.position.set(x, hf(x, z) + 0.1, z); d.scale.set(rng.range(0.3, 1.6), rng.range(0.2, 0.9), rng.range(0.3, 1.4)); d.rotation.set(rng.next(), rng.next() * 6, rng.next()); d.updateMatrix(); rocks.setMatrixAt(i, d.matrix); }
  rocks.castShadow = rocks.receiveShadow = true; group.add(rocks);

  // trees: cedars and autumn broadleaf, placed on the slopes
  const cedarGeo = (() => {
    const parts = [new THREE.CylinderGeometry(0.12, 0.22, 3, 6).translate(0, 1.5, 0)];
    for (let k = 0; k < 5; k++) parts.push(new THREE.ConeGeometry(1.5 - k * 0.24, 2.6, 8).translate(0, 2.6 + k * 1.35, 0));
    return mergeGeometries(parts.map((g2) => g2.toNonIndexed()));
  })();
  const leafGeo = (() => {
    const parts = [new THREE.CylinderGeometry(0.12, 0.2, 3, 6).translate(0, 1.5, 0)];
    for (const [x, y, z, r] of [[0, 3.6, 0, 1.6], [0.9, 3.1, 0.3, 1.1], [-0.8, 3.2, -0.4, 1.15], [0.2, 4.5, -0.2, 1.05]]) parts.push(new THREE.IcosahedronGeometry(r, 1).translate(x, y, z));
    return mergeGeometries(parts.map((g2) => g2.toNonIndexed()));
  })();
  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: false, roughness: 0.9, flatShading: true });
  const N = 4200; const cedars = new THREE.InstancedMesh(cedarGeo, treeMat, N); const leafy = new THREE.InstancedMesh(leafGeo, treeMat, N);
  let nc = 0; let nl = 0; const tcol = new THREE.Color();
  const autumn = ['#c8532a', '#d9822b', '#e0a83a', '#b8402a', '#9a6a2a', '#c99a3a', '#7a8a3a'];
  for (let i = 0; i < 26000 && (nc < N || nl < N); i++) {
    const a = rng.next() * Math.PI * 2; const r = 30 + Math.pow(rng.next(), 0.7) * 520; const x = Math.cos(a) * r * 1.4; const z = Math.sin(a) * r;
    if (z > -8 && z < 34 && Math.abs(x) < 120) continue; // keep the station surroundings open
    if (Math.abs(z) < 7) continue; // railway corridor
    if (Math.abs(z - cfg.roadZ - 3) < 9) continue; // road
    if (z < -26 && z > -46) continue; // river
    const h = hf(x, z); if (h > 230) continue;
    const s = rng.range(0.8, 1.7) * (1 + Math.min(r, 300) / 400);
    d.position.set(x, h - 0.2, z); d.scale.set(s, s * rng.range(0.85, 1.25), s); d.rotation.set(0, rng.next() * 6.28, 0); d.updateMatrix();
    const cedar = rng.chance(h > 80 ? 0.65 : 0.4);
    if (cedar && nc < N) { cedars.setMatrixAt(nc, d.matrix); cedars.setColorAt(nc, tcol.set(rng.pick(['#2c4a2e', '#334f30', '#28432b']))); nc++; }
    else if (!cedar && nl < N) { leafy.setMatrixAt(nl, d.matrix); leafy.setColorAt(nl, tcol.set(rng.pick(autumn)).offsetHSL(0, 0, rng.range(-0.05, 0.05))); nl++; }
  }
  cedars.count = nc; leafy.count = nl; cedars.castShadow = leafy.castShadow = true; cedars.receiveShadow = leafy.receiveShadow = true;
  group.add(cedars, leafy);
  // a few feature trees near the station
  for (const t of cfg.featureTrees || []) { const m = new THREE.Mesh(leafGeo, new THREE.MeshStandardMaterial({ color: t.color, roughness: 0.9, flatShading: true })); m.position.set(t.x, 0, t.z); m.scale.setScalar(t.s); m.castShadow = true; group.add(m); }

  // wind-blown grass blades around the station (instanced, animated in the vertex shader)
  const blade = new THREE.BufferGeometry();
  const bv = new Float32Array([-0.03, 0, 0, 0.03, 0, 0, -0.02, 0.25, 0, 0.02, 0.25, 0, 0, 0.5, 0]);
  blade.setAttribute('position', new THREE.BufferAttribute(bv, 3)); blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]); blade.computeVertexNormals();
  const grassMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
  const wind = { value: 0 };
  grassMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = wind;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
      float sway = sin(uTime * 1.7 + ip.x * 0.35 + ip.z * 0.2) * 0.5 + sin(uTime * 3.1 + ip.x * 1.3) * 0.2;
      transformed.x += sway * position.y * position.y * 0.9; transformed.z += sway * position.y * position.y * 0.4;`);
  };
  const GN = 26000; const grassMesh = new THREE.InstancedMesh(blade, grassMat, GN); let gn = 0;
  for (let i = 0; i < GN * 3 && gn < GN; i++) {
    const x = rng.range(-90, 90); const z = rng.range(-22, 40);
    if (z > -3.2 && z < 5.4 && x > -cfg.platformLength / 2 - 4 && x < cfg.platformLength / 2 + 1) continue;
    if (Math.abs(z) < 2.6) continue;
    if (cfg.noGrass.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1)) continue;
    const h = hf(x, z); if (h < -5) continue;
    const s = rng.range(0.6, 1.5);
    d.position.set(x, h, z); d.scale.set(s, s * rng.range(0.7, 1.6), s); d.rotation.set(0, rng.next() * 6.28, rng.range(-0.2, 0.2)); d.updateMatrix(); grassMesh.setMatrixAt(gn, d.matrix);
    grassMesh.setColorAt(gn, tcol.set(rng.pick(['#9a9a4a', '#b0a050', '#7f8a3e', '#c2a85a', '#8c9a48']))); gn++;
  }
  grassMesh.count = gn; grassMesh.receiveShadow = true; group.add(grassMesh);

  // road, utility poles and wires beyond the forecourt
  box2(group, M.asphalt, -800, 800, 0, 0.05, cfg.roadZ, cfg.roadZ + 6);
  const poleZ = cfg.roadZ + 7; const poleX = [];
  for (let x = -240; x <= 240; x += 32) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 9.5, 10), std(0x8d877c)); pole.position.set(x, hf(x, poleZ) + 4.75, poleZ); pole.castShadow = true; group.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.9), std(0x5a5550)); arm.position.set(x, hf(x, poleZ) + 8.7, poleZ); group.add(arm);
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.8, 12), std(0x7c8288, { metalness: 0.5 })); tr.position.set(x + 0.4, hf(x, poleZ) + 7.6, poleZ); if (x % 64 === 0) group.add(tr);
    poleX.push(x);
  }
  const wire = new THREE.LineBasicMaterial({ color: 0x151515, transparent: true, opacity: 0.85 });
  for (let i = 0; i < poleX.length - 1; i++) for (const off of [-0.85, 0, 0.85]) {
    const pts = []; for (let k = 0; k <= 16; k++) { const t = k / 16; const x = poleX[i] + 32 * t; pts.push(new THREE.Vector3(x, hf(x, poleZ) + 8.75 - Math.sin(Math.PI * t) * 0.8, poleZ + off)); }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wire));
  }
  // a parked kei truck by the road
  if (cfg.truck) { const tk = keiTruck(); tk.position.set(cfg.truck.x, 0.05, cfg.roadZ + 3); tk.rotation.y = cfg.truck.rot; group.add(tk); }
  // distant houses along the road
  for (let i = 0; i < 7; i++) {
    const x = rng.range(-200, 200); if (Math.abs(x) < 70) continue; const z = cfg.roadZ + rng.range(10, 24); const y = hf(x, z);
    const w = rng.range(7, 10); const dd = rng.range(6, 8); const h = rng.range(3.2, 5);
    const hm = new THREE.Mesh(boxUV(new THREE.BoxGeometry(w, h, dd), 2.2), M.woodDark); hm.position.set(x, y + h / 2, z); hm.castShadow = hm.receiveShadow = true; group.add(hm);
    for (const s of [-1, 1]) { const r = new THREE.Mesh(new THREE.BoxGeometry(w + 1, 0.1, dd / 2 / Math.cos(0.5) + 0.6), M.roof); r.position.set(x, y + h + Math.tan(0.5) * dd / 4, z + s * dd / 4); r.rotation.x = s * 0.5; r.castShadow = true; group.add(r); }
  }
  return { wind, hf };
}
function box2(group, m, x0, x1, y0, y1, z0, z1) { const mesh = new THREE.Mesh(boxUV(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), 3, [(x0 + x1) / 2, 0, (z0 + z1) / 2]), m); mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); mesh.receiveShadow = true; group.add(mesh); return mesh; }

export function person(rng, o = {}) {
  const g = new THREE.Group();
  const coat = std(o.coat || '#555'); const pants = std(o.pants || '#2b2f3a'); const skin = std(o.skin || '#e8b993');
  const add = (geo, m, x, y, z) => { const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.castShadow = true; g.add(mesh); return mesh; };
  add(new THREE.CapsuleGeometry(0.16, 0.45, 4, 10), coat, 0, 0.85, 0);
  add(new THREE.CapsuleGeometry(0.07, 0.35, 4, 8), pants, -0.09, 0.42, 0.18).rotation.x = Math.PI / 2;
  add(new THREE.CapsuleGeometry(0.07, 0.35, 4, 8), pants, 0.09, 0.42, 0.18).rotation.x = Math.PI / 2;
  add(new THREE.CapsuleGeometry(0.065, 0.4, 4, 8), pants, -0.09, 0.2, 0.38);
  add(new THREE.CapsuleGeometry(0.065, 0.4, 4, 8), pants, 0.09, 0.2, 0.38);
  add(new THREE.SphereGeometry(0.12, 16, 12), skin, 0, 1.32, 0);
  add(new THREE.CylinderGeometry(0.13, 0.15, 0.08, 16), std('#3a3a3a'), 0, 1.43, 0);
  g.position.y = -0.0;
  return g;
}

function bike(rng) {
  const g = new THREE.Group(); const frame = std(new THREE.Color().setHSL(rng.next(), 0.5, 0.45), { metalness: 0.5, roughness: 0.4 }); const tyre = std(0x161616);
  for (const x of [-0.5, 0.5]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.03, 8, 28), tyre); w.position.set(x, 0.34, 0); g.add(w); const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.1, 8), std(0xaaaaaa, { metalness: 0.9 })); hub.rotation.x = Math.PI / 2; hub.position.set(x, 0.34, 0); g.add(hub); }
  const tube = (a, b2) => { const v = new THREE.Vector3().subVectors(b2, a); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, v.length(), 6), frame); m.position.copy(a).addScaledVector(v, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()); g.add(m); };
  const P = (x, y) => new THREE.Vector3(x, y, 0);
  tube(P(-0.5, 0.34), P(-0.1, 0.34)); tube(P(-0.1, 0.34), P(-0.18, 0.78)); tube(P(-0.18, 0.72), P(0.38, 0.7)); tube(P(-0.1, 0.34), P(0.38, 0.7)); tube(P(0.5, 0.34), P(0.38, 0.9)); tube(P(-0.5, 0.34), P(-0.18, 0.72));
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 6), std(0x999999, { metalness: 0.9 })); bar.rotation.x = Math.PI / 2; bar.position.set(0.38, 0.92, 0); g.add(bar);
  const seat = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.05, 0.12, 2, 0.02), std(0x222222)); seat.position.set(-0.18, 0.8, 0); g.add(seat);
  const basket = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.34), new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.8, roughness: 0.4, wireframe: true })); basket.position.set(0.6, 0.86, 0); g.add(basket);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

function keiTruck() {
  const g = new THREE.Group(); const white = std(0xeeeeea, { roughness: 0.35, metalness: 0.2 });
  const cab = new THREE.Mesh(new RoundedBoxGeometry(1.4, 1.35, 1.45, 3, 0.12), white); cab.position.set(1.1, 1.05, 0); g.add(cab);
  const win = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.55, 1.3), std(0x223038, { roughness: 0.1, metalness: 0.6 })); win.position.set(1.8, 1.35, 0); g.add(win);
  const bed = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.35, 1.45), white); bed.position.set(-0.6, 0.7, 0); g.add(bed);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.1, 1.45), std(0x777777)); floor.position.set(-0.6, 0.55, 0); g.add(floor);
  for (const [x, z] of [[1.2, 0.62], [1.2, -0.62], [-1.0, 0.62], [-1.0, -0.62]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.18, 18), std(0x111111)); w.rotation.x = Math.PI / 2; w.position.set(x, 0.26, z); g.add(w); }
  const crates = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, 0.5), std(0x2f6fb0)); crates.position.set(-0.9, 0.95, 0.2); g.add(crates);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
