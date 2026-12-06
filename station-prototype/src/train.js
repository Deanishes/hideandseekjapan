// A one-car diesel railcar in the spirit of the rural JR West units: stainless body, blue band,
// two sliding doors per side, a lit interior you can step into.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as T from './textures.js';

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0, ...o });
export const FLOOR_Y = 1.12; // floor height above ground
export const DOOR_X = [-5.7, 5.7];
const LEN = 16.3; const W = 2.72; const HB = 3.75; const Y0 = 0.95;

export function makeTrain(line, dest) {
  const g = new THREE.Group();
  const body = std(0xc9ccce, { roughness: 0.28, metalness: 0.85 });
  const band = std(line.color, { roughness: 0.35, metalness: 0.2 });
  const band2 = std(0x37b5c8, { roughness: 0.35 });
  const dark = std(0x1a1d20, { roughness: 0.4, metalness: 0.4 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x9fb4bf, roughness: 0.03, transparent: true, opacity: 0.28, envMapIntensity: 2, depthWrite: false, side: THREE.DoubleSide });
  const inner = std(0xe9e4d6, { roughness: 0.7 });
  const add = (geo, m, x, y, z, parent = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o; };

  // side walls with window and door holes (extruded shapes), both sides
  const winX = [[-4.6, -2.55], [-2.25, -0.2], [0.1, 2.15], [2.45, 4.5]];
  const sideShape = () => {
    const s = new THREE.Shape(); s.moveTo(-LEN / 2, 0); s.lineTo(LEN / 2, 0); s.lineTo(LEN / 2, HB - 0.35); s.lineTo(-LEN / 2, HB - 0.35); s.lineTo(-LEN / 2, 0);
    for (const [a, b] of winX) { const h = new THREE.Path(); h.moveTo(a, 1.82); h.lineTo(b, 1.82); h.lineTo(b, 2.78); h.lineTo(a, 2.78); h.lineTo(a, 1.82); s.holes.push(h); }
    for (const dx of DOOR_X) { const h = new THREE.Path(); h.moveTo(dx - 0.5, FLOOR_Y - Y0); h.lineTo(dx + 0.5, FLOOR_Y - Y0); h.lineTo(dx + 0.5, 2.95); h.lineTo(dx - 0.5, 2.95); h.lineTo(dx - 0.5, FLOOR_Y - Y0); s.holes.push(h); }
    // small windows by the ends
    for (const dx of [-7.3, 7.0]) { const h = new THREE.Path(); h.moveTo(dx - 0.3, 1.82); h.lineTo(dx + 0.3, 1.82); h.lineTo(dx + 0.3, 2.78); h.lineTo(dx - 0.3, 2.78); h.lineTo(dx - 0.3, 1.82); s.holes.push(h); }
    return s;
  };
  for (const side of [1, -1]) {
    const geo = new THREE.ExtrudeGeometry(sideShape(), { depth: 0.06, bevelEnabled: false });
    const wall = add(geo, body, 0, Y0, side > 0 ? W / 2 - 0.06 : -W / 2);
    const inWall = add(new THREE.ExtrudeGeometry(sideShape(), { depth: 0.02, bevelEnabled: false }), inner, 0, Y0, side > 0 ? W / 2 - 0.1 : -W / 2 + 0.06);
    void wall; void inWall;
    // bands
    add(new THREE.BoxGeometry(LEN, 0.22, 0.02), band, 0, Y0 + 0.62, side * (W / 2 + 0.005));
    add(new THREE.BoxGeometry(LEN, 0.06, 0.02), band2, 0, Y0 + 0.48, side * (W / 2 + 0.005));
    add(new THREE.BoxGeometry(LEN, 0.08, 0.02), band, 0, Y0 + 2.95, side * (W / 2 + 0.005));
    // glazing + frames
    for (const [a, b] of [...winX, [-7.6, -7.0], [6.7, 7.3]]) {
      add(new THREE.BoxGeometry(b - a, 0.96, 0.01), glass, (a + b) / 2, 2.3, side * (W / 2 - 0.08)).renderOrder = 3;
      add(new THREE.BoxGeometry(b - a + 0.06, 0.04, 0.03), dark, (a + b) / 2, 2.3, side * (W / 2 - 0.07));
    }
  }
  // floor, ceiling, ends, roof
  add(new THREE.BoxGeometry(LEN, 0.08, W - 0.1), std(0x6c6f66, { roughness: 0.9 }), 0, FLOOR_Y - 0.04, 0);
  add(new THREE.BoxGeometry(LEN - 0.1, 0.04, W - 0.2), inner, 0, Y0 + HB - 0.6, 0);
  const RR = 4.2; const roofGeo = new THREE.CylinderGeometry(RR, RR, LEN, 40, 1, false, Math.PI / 2 - 0.33, 0.66); roofGeo.rotateZ(Math.PI / 2);
  add(roofGeo, std(0x8c9195, { roughness: 0.6, metalness: 0.4 }), 0, Y0 + HB - 0.35 - RR * Math.cos(0.33), 0);
  add(new THREE.BoxGeometry(2.0, 0.35, 1.0), std(0x7a7f84, { metalness: 0.5 }), -2.5, Y0 + HB - 0.1, 0);
  add(new THREE.BoxGeometry(0.6, 0.45, 0.6), dark, 4.8, Y0 + HB - 0.05, 0.6);
  // ends (cab) with windscreen
  for (const end of [1, -1]) {
    const s = new THREE.Shape(); s.moveTo(-W / 2, 0); s.lineTo(W / 2, 0); s.lineTo(W / 2, HB - 0.35); s.lineTo(-W / 2, HB - 0.35); s.lineTo(-W / 2, 0);
    for (const [a, b] of [[-1.2, -0.15], [0.15, 1.2]]) { const h = new THREE.Path(); h.moveTo(a, 1.75); h.lineTo(b, 1.75); h.lineTo(b, 2.85); h.lineTo(a, 2.85); h.lineTo(a, 1.75); s.holes.push(h); }
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: false }); geo.rotateY(Math.PI / 2);
    add(geo, body, end * LEN / 2 - (end > 0 ? 0.08 : 0), Y0, 0);
    add(new THREE.BoxGeometry(0.04, 1.3, W - 0.2), dark, end * (LEN / 2 + 0.01), Y0 + 2.3, 0); // black mask
    for (const z of [-0.67, 0.67]) add(new THREE.BoxGeometry(0.02, 1.0, 0.98), glass, end * (LEN / 2 + 0.035), Y0 + 2.3, z).renderOrder = 3;
    add(new THREE.BoxGeometry(0.04, 0.22, W), band, end * (LEN / 2 + 0.02), Y0 + 0.62, 0);
    // headlights / taillights
    for (const z of [-0.95, 0.95]) {
      const hl = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: end > 0 ? 0xfff3d0 : 0xff2a1a, emissiveIntensity: end > 0 ? 4 : 2 });
      const l = add(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 20), hl, end * (LEN / 2 + 0.04), Y0 + 1.05, z); l.rotation.z = Math.PI / 2;
    }
    // destination display
    const c = document.createElement('canvas'); c.width = 512; c.height = 128; const cg = c.getContext('2d');
    cg.fillStyle = '#080808'; cg.fillRect(0, 0, 512, 128); cg.fillStyle = '#ffb347'; cg.font = `700 80px ${T.JP}`; cg.textAlign = 'center'; cg.textBaseline = 'middle'; cg.fillText(end > 0 ? dest : 'ワンマン', 256, 68);
    const dt = T.tex(c); const dm = new THREE.MeshStandardMaterial({ map: dt, emissive: 0xffffff, emissiveMap: dt, emissiveIntensity: 1.5 });
    const dp = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.27), dm); dp.position.set(end * (LEN / 2 + 0.05), Y0 + 3.08, 0); dp.rotation.y = end * Math.PI / 2; g.add(dp);
    add(new RoundedBoxGeometry(0.3, 0.5, W - 0.3, 2, 0.08), dark, end * (LEN / 2 + 0.12), Y0 + 0.25, 0); // skirt/coupler
  }
  // underfloor + bogies
  add(new THREE.BoxGeometry(LEN - 5, 0.6, W - 0.6), dark, 0, 0.75, 0);
  for (const bx of [-5.6, 5.6]) {
    add(new THREE.BoxGeometry(2.6, 0.3, 1.5), std(0x26292c, { metalness: 0.5 }), bx, 0.85, 0);
    for (const wx of [-0.95, 0.95]) for (const z of [-0.6, 0.6]) { const w = add(new THREE.CylinderGeometry(0.36, 0.36, 0.1, 24), std(0x3a3d40, { metalness: 0.7, roughness: 0.4 }), bx + wx, 0.96, z); w.rotation.x = Math.PI / 2; }
  }
  // doors (one leaf each, slides toward the car end)
  const doors = [];
  const doorMat = std(0xb8bcbf, { roughness: 0.3, metalness: 0.85 });
  for (const side of [1, -1]) for (const dx of DOOR_X) {
    const d = new THREE.Group(); d.position.set(dx, Y0, side * (W / 2 + 0.01)); g.add(d);
    add(new THREE.BoxGeometry(1.0, 2.95 - (FLOOR_Y - Y0), 0.04), doorMat, 0, (2.95 + FLOOR_Y - Y0) / 2, 0, d);
    add(new THREE.BoxGeometry(0.55, 0.85, 0.05), glass, 0, 2.2, 0, d).renderOrder = 3;
    add(new THREE.BoxGeometry(1.0, 0.18, 0.05), band, 0, 0.62, 0, d);
    doors.push({ obj: d, side, dx, open: Math.sign(dx) * 0.95 });
  }
  // interior: box seats, longitudinal seats by the doors, straps, lights
  const moquette = std(0x3d6a8a, { roughness: 0.95 }); const frame = std(0x8a8f93, { metalness: 0.7, roughness: 0.3 });
  for (const side of [1, -1]) {
    for (let i = 0; i < 4; i++) {
      const cx = -3.5 + i * 2.33;
      for (const f of [-1, 1]) {
        const seat = add(new RoundedBoxGeometry(0.5, 0.12, 0.95, 2, 0.04), moquette, cx + f * 0.55, FLOOR_Y + 0.42, side * 0.75);
        const back = add(new RoundedBoxGeometry(0.1, 0.7, 0.95, 2, 0.04), moquette, cx + f * 0.85, FLOOR_Y + 0.85, side * 0.75);
        void seat; void back;
      }
      add(new THREE.BoxGeometry(1.7, 0.36, 0.08), frame, cx, FLOOR_Y + 0.18, side * 0.75);
    }
  }
  for (let x = -6.6; x <= 6.6; x += 1.1) for (const z of [-0.35, 0.35]) {
    const strap = add(new THREE.TorusGeometry(0.07, 0.012, 6, 16), std(0xf2f2f2), x, Y0 + HB - 0.95, z); strap.rotation.y = Math.PI / 2;
  }
  for (const z of [-0.35, 0.35]) add(new THREE.CylinderGeometry(0.015, 0.015, LEN - 1, 6), frame, 0, Y0 + HB - 0.8, z).rotation.z = Math.PI / 2;
  const lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.9 });
  for (const z of [-0.55, 0.55]) add(new THREE.BoxGeometry(LEN - 2, 0.03, 0.12), lamp, 0, Y0 + HB - 0.63, z);
  const il = new THREE.PointLight(0xfff7ea, 1.6, 9, 1.5); il.position.set(0, Y0 + 2.5, 0); g.add(il);
  const il2 = il.clone(); il2.position.x = -5; g.add(il2); const il3 = il.clone(); il3.position.x = 5; g.add(il3);
  // headlight beam
  const spot = new THREE.SpotLight(0xfff2d0, 60, 80, 0.35, 0.6, 1.2); spot.position.set(LEN / 2, Y0 + 1.1, 0); spot.target.position.set(LEN / 2 + 20, 0, 0); g.add(spot, spot.target);

  g.traverse((o) => { if (o.isMesh && o.material.transparent) o.castShadow = false; });
  const setDoors = (worldPlatformSide, t) => {
    for (const d of doors) {
      const localSide = d.side * (Math.abs(g.rotation.y) > 1 ? -1 : 1);
      const open = localSide === worldPlatformSide ? t : 0;
      d.obj.position.x = d.dx + d.open * open;
    }
  };
  return { group: g, setDoors, length: LEN };
}
