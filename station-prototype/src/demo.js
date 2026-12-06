// The two stations built for this demo: real neighbours on the JR Ōito Line (大糸線), plus the
// layout flags the rural-halt rules need. Everything else comes from the main game's data.
export const LINE = { id: 466, ja: '大糸線', en: 'Ōito Line', op: 'JR West', color: '#0072bc', wait: 30 };

export const STATIONS = {
  1613: {
    id: 1613, ja: '北小谷', kana: 'きたおたり', roman: 'Kita-Otari', town: '長野県北安曇郡小谷村',
    prev: { ja: '中土', roman: 'Nakatsuchi' }, next: { ja: '平岩', roman: 'Hiraiwa' }, southDir: '南小谷', northDir: '糸魚川', kmPost: '80.6',
    platformLength: 46, terrainSeed: 'kitaotari', roofColor: '#6e3326', roadZ: 26,
    building: { x0: 2, x1: 11 },
    forecourt: { x0: -8, x1: 18, z0: 11.9, z1: 22 },
    fences: [
      { hedge: true, x0: -8.6, x1: -8, z0: 11.9, z1: 22 },
      { x0: 18, x1: 18, z0: 11.9, z1: 22 },
      { x0: -8, x1: 2.4, z0: 22, z1: 22 }, { x0: 5.6, x1: 18, z0: 22, z1: 22 },
      { x0: -8, x1: 2, z0: 11.9, z1: 11.9 }, { x0: 11, x1: 18, z0: 11.9, z1: 11.9 },
    ],
    gate: { x: 4, z: 22, w: 3.2 },
    postbox: { x: -1.5, z: 13.6, rot: Math.PI },
    vending: { x: 14.6, z: 12.6, rot: 0 },
    bikes: { x0: -7.2, x1: -3.6, z0: 19.4, n: 4 },
    planters: [{ x: 9.5, z: 21.3 }, { x: -1.0, z: 21.3 }],
    benches: [-12, 17], signs: [-4, -19],
    npc: { x: -15.5, z: 3.6, rot: Math.PI * 0.85 },
    featureTrees: [{ x: -13, z: 16, color: '#c8402a', s: 1.4 }, { x: 22, z: 15, color: '#e0a83a', s: 1.2 }, { x: -16, z: 8, color: '#d9822b', s: 1.1 }],
    truck: { x: -18, rot: 0.05 },
    noGrass: [{ x0: -9, x1: 19, z0: 5, z1: 22.6 }, { x0: -900, x1: 900, z0: 25.6, z1: 32.4 }],
    spawn: { x: -8, z: 2.7, yaw: -Math.PI / 2 - 0.35 },
    boardX: -6,
  },
  1578: {
    id: 1578, ja: '平岩', kana: 'ひらいわ', roman: 'Hiraiwa', town: '新潟県糸魚川市',
    prev: { ja: '北小谷', roman: 'Kita-Otari' }, next: { ja: '小滝', roman: 'Kotaki' }, southDir: '南小谷', northDir: '糸魚川', kmPost: '88.2',
    platformLength: 40, terrainSeed: 'hiraiwa', roofColor: '#3d5466', roadZ: 22,
    shelter: { x0: -6, x1: -1.5 },
    ramp: { x0: 20, x1: 27, z0: 3.2, z1: 4.9 },
    forecourt: { x0: 26, x1: 40, z0: 3.0, z1: 16 },
    fences: [
      { x0: 27, x1: 40, z0: 3.0, z1: 3.0 },
      { x0: 40, x1: 40, z0: 3.0, z1: 16 },
      { x0: 26, x1: 30, z0: 16, z1: 16 }, { x0: 33, x1: 40, z0: 16, z1: 16 },
      { hedge: true, x0: 25.4, x1: 26, z0: 5.2, z1: 16 },
    ],
    gate: { x: 31.5, z: 16, w: 3 },
    postbox: { x: 28.2, z: 11.5, rot: -Math.PI / 2 },
    vending: { x: 39.2, z: 7.5, rot: -Math.PI / 2 },
    bikes: { x0: 34.6, x1: 38.6, z0: 13.6, n: 3 },
    planters: [{ x: 37, z: 3.7 }],
    crossing: { x: 46 },
    benches: [3, -17], signs: [8, -12],
    featureTrees: [{ x: 22, z: 12, color: '#c8532a', s: 1.3 }, { x: 44, z: 20, color: '#e0a83a', s: 1.2 }],
    truck: null,
    noGrass: [{ x0: 19, x1: 40.6, z0: 2.6, z1: 16.6 }, { x0: -900, x1: 900, z0: 21.6, z1: 28.4 }, { x0: 43, x1: 49, z0: -20, z1: 30 }],
    spawn: { x: 10, z: 2.7, yaw: Math.PI / 2 + 0.3 },
    boardX: 10,
  },
};

// Ride between them (from the main game's line data: 7.6 km, about 6.4 min on board)
export const RIDE = { km: 7.6, minutes: 7 };
