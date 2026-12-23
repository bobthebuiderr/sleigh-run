/* ================= cached geometries & obstacle variants =================
 * Star/heart shapes, gift & power-up geometry/materials, and every obstacle
 * variant (visual geometry + exact collider solids + sphere chain + bound
 * radius). All built once per Game — the variants are shared by the obstacle
 * pool, the avalanche system and the debug hooks, exactly as in the original.
 * Ported verbatim from the original single-file implementation. */
import * as THREE from 'three';
import { rand, clamp, hash2, smoothstep } from '../core/utils.js';
import { mtx, mergeGeos } from '../core/threeUtils.js';
import { pineParts } from '../world/pines.js';
import { addBipy, addPineSolids, makeVariant } from '../physics/primitives.js';
import { GIFT_TYPES, POWER_TYPES } from '../core/config.js';

/* ================= cached shapes ================= */
export const starGeo = (function () {
  const s = new THREE.Shape();
  const N = 5, outer = 1.3, inner = 0.58;
  for (let i = 0; i < N * 2; i++) {
    const r = (i % 2) ? inner : outer;
    const a = i / (N * 2) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i) s.lineTo(x, y); else s.moveTo(x, y);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.4, bevelEnabled: true, bevelSize: 0.14, bevelThickness: 0.14, bevelSegments: 2 });
  g.center();
  return g;
})();

export const heartGeo = (function () {
  const s = new THREE.Shape();
  s.moveTo(0, -1);
  s.bezierCurveTo(1.3, 0.35, 0.85, 1.35, 0, 0.65);
  s.bezierCurveTo(-0.85, 1.35, -1.3, 0.35, 0, -1);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.45, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.07, bevelSegments: 2 });
  g.center(); g.scale(1.25, 1.25, 1.25);
  return g;
})();

/* ---- flying obstacle variants: exact convex primitives per part ---- */
function buildIceCluster() {
  const it = [], sol = [];
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    const g = new THREE.OctahedronGeometry(1, 0); g.scale(0.6, 1.7, 0.6);
    const m = mtx(Math.cos(a) * 2.1, rand(-1, 1), Math.sin(a) * 2.1, rand(0, 3), rand(0, 3), rand(0, 3));
    it.push({ g, c: (i % 2) ? 0x9fd8ff : 0xcfeaff, m });
    addBipy(sol, m, 0.6, 1.7);
  }
  const g2 = new THREE.OctahedronGeometry(1.7, 0); g2.scale(0.8, 1.4, 0.8);
  const m2 = mtx(0, 0, 0, 0.3, 0.7, 0);
  it.push({ g: g2, c: 0xe8f6ff, m: m2 });
  addBipy(sol, m2, 1.36, 2.38);
  return { geo: mergeGeos(it), solids: sol };
}
function buildSnowRock() {
  const g = new THREE.IcosahedronGeometry(3, 0); g.scale(1, 0.75, 1);
  const g2 = new THREE.IcosahedronGeometry(1.4, 0);
  const sol = [
    { t: 0, x: 0, y: 0, z: 0, r: 2.95 },
    { t: 0, x: 1.8, y: 1.4, z: 0.6, r: 1.42 },
  ];
  return { geo: mergeGeos([{ g, c: 0xdfe9f5 }, { g: g2, c: 0xc7d6e8, m: mtx(1.8, 1.4, 0.6) }]), solids: sol };
}
function buildIcicles() {
  const it = [], sol = [];
  for (let i = 0; i < 5; i++) {
    const h = rand(2.2, 3.4);
    const g = new THREE.ConeGeometry(0.55, h, 5);
    const m = mtx(rand(-1.6, 1.6), rand(-0.6, 0.6), rand(-1.6, 1.6), Math.PI, 0, rand(-0.2, 0.2));
    it.push({ g, c: 0xbfe6ff, m });
    const base = new THREE.Vector3(0, -h / 2, 0).applyMatrix4(m);
    const apex = new THREE.Vector3(0, h / 2, 0).applyMatrix4(m);
    sol.push({ t: 1, x0: base.x, y0: base.y, z0: base.z, r0: 0.55, x1: apex.x, y1: apex.y, z1: apex.z, r1: 0 });
  }
  return { geo: mergeGeos(it), solids: sol };
}
function buildCrystals() {
  const it = [], sol = [];
  for (let i = 0; i < 4; i++) {
    const g = new THREE.OctahedronGeometry(1, 0); g.scale(0.5, 2.6, 0.5);
    const a = i / 4 * Math.PI * 2;
    const m = mtx(Math.cos(a) * 1.4, 0, Math.sin(a) * 1.4, rand(-0.4, 0.4), 0, rand(-0.4, 0.4));
    it.push({ g, c: 0x7fe3ef, m });
    addBipy(sol, m, 0.5, 2.6);
  }
  return { geo: mergeGeos(it), solids: sol };
}
function buildPeak() {
  const it = [], sol = [];
  it.push({ g: new THREE.ConeGeometry(6, 16, 7), c: 0x8fa3bd, m: mtx(0, 0, 0, 0, rand(0, 3), 0) });
  sol.push({ t: 1, x0: 0, y0: -8, z0: 0, r0: 6, x1: 0, y1: 8, z1: 0, r1: 0 });
  /* GROUNDING FIX (2026-12-22): a wide flat snow apron at the base hides the
   * cone/ground seam where the peak is seated (it spawns sunk 1.5u into the
   * lowest surrounding ground, so the apron reads as drifted snow around it) */
  it.push({ g: (() => { const g = new THREE.IcosahedronGeometry(7.5, 0); g.scale(1, 0.22, 1); return g; })(), c: 0xdfe9f5, m: mtx(0, -7.6, 0) });
  it.push({ g: new THREE.ConeGeometry(3.5, 9, 6), c: 0x7d90ab, m: mtx(4.5, -3.5, 2, 0, 0, 0) });
  sol.push({ t: 1, x0: 4.5, y0: -8, z0: 2, r0: 3.5, x1: 4.5, y1: 1, z1: 2, r1: 0 });
  it.push({ g: new THREE.ConeGeometry(3.4, 6.5, 7), c: 0xeef5ff, m: mtx(0, 5.2, 0) });
  sol.push({ t: 1, x0: 0, y0: 1.95, z0: 0, r0: 3.4, x1: 0, y1: 8.45, z1: 0, r1: 0 });
  it.push({ g: new THREE.ConeGeometry(2.1, 4, 6), c: 0xeef5ff, m: mtx(4.5, -0.5, 2, 0, 0, 0) });
  sol.push({ t: 1, x0: 4.5, y0: -2.5, z0: 2, r0: 2.1, x1: 4.5, y1: 1.5, z1: 2, r1: 0 });
  return { geo: mergeGeos(it), solids: sol };
}
/* flying obstacles: spinning shard mine + snowball cluster */
function buildShardSpinner() {
  const it = [], sol = [];
  it.push({ g: new THREE.IcosahedronGeometry(1.15, 0), c: 0x9fd8ff });
  sol.push({ t: 0, x: 0, y: 0, z: 0, r: 1.2 });
  const dirs = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]];
  const up = new THREE.Vector3(0, 1, 0);
  for (const d of dirs) {
    const dv = new THREE.Vector3(d[0], d[1], d[2]);
    const q = new THREE.Quaternion().setFromUnitVectors(up, dv);
    const h = 2.7;
    const g = new THREE.ConeGeometry(0.34, h, 5);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(d[0] * 1.9, d[1] * 1.9, d[2] * 1.9), q, new THREE.Vector3(1, 1, 1));
    it.push({ g, c: 0xcfeaff, m });
    sol.push({ t: 1, x0: d[0] * 0.55, y0: d[1] * 0.55, z0: d[2] * 0.55, r0: 0.34, x1: d[0] * 3.25, y1: d[1] * 3.25, z1: d[2] * 3.25, r1: 0 });
  }
  return { geo: mergeGeos(it), solids: sol };
}
function buildSnowball() {
  const it = [], sol = [];
  it.push({ g: new THREE.IcosahedronGeometry(1.7, 1), c: 0xf5f8ff });
  sol.push({ t: 0, x: 0, y: 0, z: 0, r: 1.72 });
  it.push({ g: new THREE.IcosahedronGeometry(1.05, 0), c: 0xe8f1fb, m: mtx(1.75, 0.95, 0.45) });
  sol.push({ t: 0, x: 1.75, y: 0.95, z: 0.45, r: 1.07 });
  it.push({ g: new THREE.IcosahedronGeometry(0.85, 0), c: 0xdfe9f5, m: mtx(-1.55, -0.75, -0.95) });
  sol.push({ t: 0, x: -1.55, y: -0.75, z: -0.95, r: 0.87 });
  it.push({ g: new THREE.IcosahedronGeometry(0.6, 0), c: 0xeef5ff, m: mtx(0.4, -1.7, 1.1) });
  sol.push({ t: 0, x: 0.4, y: -1.7, z: 1.1, r: 0.62 });
  return { geo: mergeGeos(it), solids: sol };
}

/* ================= gameplay-pass obstacle variants =================
 * Each new hazard carries exact convex colliders like the originals, so the
 * collision system needs no changes — only spawn logic and per-obstacle
 * behaviour (fall / topple / sweep) are added in obstacles.js + game.js. */

/* 7: falling icicle — a big ice spike that hangs from above and drops when the
 *    sleigh closes in. Collider: one tapered column + the snow cap sphere. */
function buildFallIcicle() {
  const it = [], sol = [];
  const h = 5.2;
  it.push({ g: new THREE.ConeGeometry(1.0, h, 6), c: 0xbfe6ff, m: mtx(0, 0, 0, Math.PI, 0, 0) });
  it.push({ g: new THREE.OctahedronGeometry(0.85, 0), c: 0xe8f6ff, m: mtx(0, h / 2 - 0.3, 0) });
  sol.push({ t: 1, x0: 0, y0: h / 2, z0: 0, r0: 1.0, x1: 0, y1: -h / 2, z1: 0, r1: 0 });
  sol.push({ t: 0, x: 0, y: h / 2 - 0.3, z: 0, r: 0.8 });
  return { geo: mergeGeos(it), solids: sol };
}

/* 8: falling tree — a giant pine that topples off a ledge toward the lane.
 *    Base at the origin so rotation topples it around its roots; colliders are
 *    the pine's exact solids (they tilt with the mesh). */
function buildFallTree() {
  const it = [], sol = [];
  const sc = 2.0;
  pineParts(it, 0, 0, 0, sc);
  addPineSolids(sol, 0, 0, 0, sc);
  return { geo: mergeGeos(it), solids: sol };
}

/* 9: big roaming snowball — a single dense ball that sweeps wide across the lane */
function buildBigSnowball() {
  const it = [], sol = [];
  it.push({ g: new THREE.IcosahedronGeometry(2.1, 1), c: 0xf5f8ff });
  sol.push({ t: 0, x: 0, y: 0, z: 0, r: 2.12 });
  it.push({ g: new THREE.IcosahedronGeometry(0.9, 0), c: 0xe8f1fb, m: mtx(1.9, 1.2, 0.5) });
  sol.push({ t: 0, x: 1.9, y: 1.2, z: 0.5, r: 0.92 });
  it.push({ g: new THREE.IcosahedronGeometry(0.7, 0), c: 0xdfe9f5, m: mtx(-1.7, -1.0, -0.8) });
  sol.push({ t: 0, x: -1.7, y: -1.0, z: -0.8, r: 0.72 });
  return { geo: mergeGeos(it), solids: sol };
}

/* 10: ice wall — a tall ice slab for narrow passages. The collider column is
 *    slightly narrower than the visual slab: forgiving, arcade-fair. */
function buildIceWall() {
  const it = [], sol = [];
  it.push({ g: new THREE.BoxGeometry(2.6, 11, 1.8), c: 0x9fd8ff });
  it.push({ g: new THREE.OctahedronGeometry(1.1, 0), c: 0xcfeaff, m: mtx(0, 5.8, 0, 0.3, 0.7, 0) });
  it.push({ g: new THREE.OctahedronGeometry(0.8, 0), c: 0x7fe3ef, m: mtx(1.1, -2.5, 0.6, 0.5, 0.2, 0.4) });
  it.push({ g: new THREE.OctahedronGeometry(0.7, 0), c: 0x7fe3ef, m: mtx(-1.2, 1.5, -0.5, -0.4, 0.9, 0.2) });
  sol.push({ t: 1, x0: 0, y0: -5.5, z0: 0, r0: 1.15, x1: 0, y1: 5.5, z1: 0, r1: 0.95 });
  sol.push({ t: 0, x: 0, y: 5.8, z: 0, r: 0.95 });
  return { geo: mergeGeos(it), solids: sol };
}

/* 11: snowdrift — a big mound on the valley floor; climb over it */
function buildSnowDrift() {
  const it = [], sol = [];
  const m = new THREE.IcosahedronGeometry(6, 1); m.scale(1, 0.5, 1);
  it.push({ g: m, c: 0xeef5ff });
  sol.push({ t: 1, x0: 0, y0: -1.5, z0: 0, r0: 5.2, x1: 0, y1: 1.6, z1: 0, r1: 1.6 });
  it.push({ g: new THREE.IcosahedronGeometry(2.4, 0), c: 0xdfe9f5, m: mtx(4.5, -0.6, 2.5) });
  sol.push({ t: 0, x: 4.5, y: -0.6, z: 2.5, r: 2.0 });
  it.push({ g: new THREE.IcosahedronGeometry(2.0, 0), c: 0xe8f1fb, m: mtx(-4.2, -0.8, -2.8) });
  sol.push({ t: 0, x: -4.2, y: -0.8, z: -2.8, r: 1.7 });
  return { geo: mergeGeos(it), solids: sol };
}

/* 12: falling debris — a rock chunk that breaks off a peak and drops */
function buildDebris() {
  const it = [], sol = [];
  it.push({ g: new THREE.IcosahedronGeometry(1.6, 0), c: 0x8fa3bd, m: mtx(0, 0, 0, 0.4, 0.8, 0.2) });
  sol.push({ t: 0, x: 0, y: 0, z: 0, r: 1.62 });
  it.push({ g: new THREE.IcosahedronGeometry(0.9, 0), c: 0x7d90ab, m: mtx(1.4, -0.5, 0.6) });
  sol.push({ t: 0, x: 1.4, y: -0.5, z: 0.6, r: 0.92 });
  it.push({ g: new THREE.IcosahedronGeometry(0.7, 0), c: 0x9fb0c5, m: mtx(-1.1, 0.7, -0.7) });
  sol.push({ t: 0, x: -1.1, y: 0.7, z: -0.7, r: 0.72 });
  return { geo: mergeGeos(it), solids: sol };
}

export const obVariants = [
  makeVariant(buildIceCluster(), 1.5),
  makeVariant(buildSnowRock(), 1.6),
  makeVariant(buildIcicles(), 1.5),
  makeVariant(buildCrystals(), 1.5),
  makeVariant(buildPeak(), 1),
  makeVariant(buildShardSpinner(), 1),
  makeVariant(buildSnowball(), 1),
  makeVariant(buildFallIcicle(), 1),    // 7  hanging/falling icicle
  makeVariant(buildFallTree(), 1),      // 8  toppling pine
  makeVariant(buildBigSnowball(), 1),   // 9  sweeping snowball
  makeVariant(buildIceWall(), 1),       // 10 passage wall
  makeVariant(buildSnowDrift(), 1),     // 11 ground mound
  makeVariant(buildDebris(), 1),        // 12 peak debris
];

/* ================= pine ridge (giant pines on a snow-rock base) ================= */
function buildRidge() {
  // giant pines — same species as the hillside trees, much bigger, seated in a
  // snow-rock base so the cluster is planted in the terrain, never floating
  const it = [], sol = [];
  const m1 = new THREE.IcosahedronGeometry(16, 0); m1.scale(1, 0.30, 1);
  it.push({ g: m1, c: 0xdfe9f5, m: mtx(0, -0.8, 0) });
  sol.push({ t: 0, x: 0, y: -0.8, z: 0, r: 6 });
  sol.push({ t: 0, x: 8.5, y: -0.8, z: 0, r: 6 });
  sol.push({ t: 0, x: -8.5, y: -0.8, z: 0, r: 6 });
  sol.push({ t: 0, x: 0, y: -0.8, z: 8.5, r: 6 });
  sol.push({ t: 0, x: 0, y: -0.8, z: -8.5, r: 6 });
  const m2 = new THREE.IcosahedronGeometry(11, 0); m2.scale(1, 0.36, 1);
  it.push({ g: m2, c: 0xe8f1fb, m: mtx(-9, -0.6, 5) });
  it.push({ g: m2, c: 0xd6e2f0, m: mtx(9, -0.6, -5) });
  sol.push({ t: 0, x: -9, y: -0.6, z: 5, r: 4.5 });
  sol.push({ t: 0, x: -3.5, y: -0.6, z: 5, r: 4.5 });
  sol.push({ t: 0, x: -14.5, y: -0.6, z: 5, r: 4.5 });
  sol.push({ t: 0, x: 9, y: -0.6, z: -5, r: 4.5 });
  sol.push({ t: 0, x: 14.5, y: -0.6, z: -5, r: 4.5 });
  sol.push({ t: 0, x: 3.5, y: -0.6, z: -5, r: 4.5 });
  pineParts(it, 0, 0.5, 0, 4.4);
  pineParts(it, -11, 0.2, 5, 3.5);
  pineParts(it, 11, 0.2, -5, 3.2);
  addPineSolids(sol, 0, 0.5, 0, 4.4);
  addPineSolids(sol, -11, 0.2, 5, 3.5);
  addPineSolids(sol, 11, 0.2, -5, 3.2);
  return { geo: mergeGeos(it), solids: sol };
}
export const ridgeVariant = makeVariant(buildRidge(), 1);
export const ridgeGeo = ridgeVariant.geo;

/* ================= big side-flying mountain ================= */
function buildMountain() {
  // matches the side terrain: bright snowy flanks, rock above a ragged snowline,
  // small pines dotted on the slopes, snowy apron hugging the ground
  const it = [], sol = [];
  const C_SNOW = new THREE.Color(0xe2ecf8), C_ROCK = new THREE.Color(0x5c6a80), C_LOW = new THREE.Color(0xbccde4), tmp = new THREE.Color();
  function rocky(yOff, H) {
    return function (x, y, z) {
      const y01 = clamp((y - yOff + H / 2) / H, 0, 1);
      const line = 0.36 + (hash2(Math.round(x * 3.1), Math.round(z * 3.7)) - 0.5) * 0.20;
      const t = smoothstep(line - 0.09, line + 0.09, y01);
      tmp.copy(C_SNOW).lerp(C_ROCK, t);
      // streaky snow patches above the snowline, like the hillside snow-rock mix
      const patch = hash2(Math.round(x * 5.3) + 3, Math.round(y * 2.1) + 7);
      if (t > 0.05 && t < 0.95 && patch < 0.30) tmp.copy(C_SNOW);
      if (y01 < 0.12) tmp.lerp(C_LOW, 0.35);
      const j = 0.84 + 0.30 * hash2(Math.round(x * 7.7) + 11, Math.round(z * 7.3) + 5);
      return [tmp.r * j, tmp.g * j, tmp.b * j];
    };
  }
  const H = 100, R = 36;
  it.push({ g: new THREE.ConeGeometry(R, H, 11, 6), c: 0xffffff, m: mtx(0, 0, 0), cFn: rocky(0, H) });
  sol.push({ t: 1, x0: 0, y0: -50, z0: 0, r0: 36, x1: 0, y1: 50, z1: 0, r1: 0 });
  // snowy apron: wide flare at the base so the rim meets the ground everywhere
  it.push({ g: new THREE.CylinderGeometry(30, 56, 14, 12), c: 0xe2ecf8, m: mtx(0, -45, 0), cFn: rocky(-45, 14) });
  // flat-wide frustum: exact solid test for spheres, excluded from the box chain
  sol.push({ t: 1, x0: 0, y0: -38, z0: 0, r0: 30, x1: 0, y1: -52, z1: 0, r1: 56, noChain: true });
  // secondary peaks
  it.push({ g: new THREE.ConeGeometry(16, 52, 8, 4), c: 0xffffff, m: mtx(20, -27, 10), cFn: rocky(-27, 52) });
  sol.push({ t: 1, x0: 20, y0: -53, z0: 10, r0: 16, x1: 20, y1: -1, z1: 10, r1: 0 });
  it.push({ g: new THREE.ConeGeometry(13, 42, 7, 4), c: 0xffffff, m: mtx(-21, -29, -9), cFn: rocky(-29, 42) });
  sol.push({ t: 1, x0: -21, y0: -50, z0: -9, r0: 13, x1: -21, y1: -8, z1: -9, r1: 0 });
  // small pines on the main flank (same scale as the hillside trees), planted on the surface
  for (let i = 0; i < 30; i++) {
    const y01 = 0.06 + 0.56 * (i / 30) + rand(0, 0.03);
    const a = rand(0, Math.PI * 2);
    const r = R * (1 - y01) + 0.3;
    const px = Math.cos(a) * r, pz = Math.sin(a) * r, py = -H / 2 + y01 * H - 0.6, sc = rand(0.8, 1.6);
    pineParts(it, px, py, pz, sc);
    sol.push({ t: 0, x: px, y: py + 0.5 * sc, z: pz, r: 0.5 * sc });
    sol.push({ t: 1, x0: px, y0: py + 1.1 * sc, z0: pz, r0: 2.6 * sc, x1: px, y1: py + 7.3 * sc, z1: pz, r1: 0 });
  }
  // a few pines on the secondary peak
  for (let i = 0; i < 5; i++) {
    const y01 = 0.12 + 0.35 * (i / 5);
    const a = rand(0, Math.PI * 2);
    const r = 16 * (1 - y01) + 0.3;
    const px = 20 + Math.cos(a) * r, pz = 10 + Math.sin(a) * r, py = -53 + y01 * 52 - 0.5, sc = rand(0.8, 1.4);
    pineParts(it, px, py, pz, sc);
    sol.push({ t: 0, x: px, y: py + 0.5 * sc, z: pz, r: 0.5 * sc });
    sol.push({ t: 1, x0: px, y0: py + 1.1 * sc, z0: pz, r0: 2.6 * sc, x1: px, y1: py + 7.3 * sc, z1: pz, r1: 0 });
  }
  return { geo: mergeGeos(it), solids: sol };
}
export const mtnVariant = makeVariant(buildMountain(), 1);
export const mountainGeo = mtnVariant.geo;

/* ================= gift & power-up geometry ================= */
/* Presents (2026-12-19 art pass): wrapped boxes get a lid, four ribbon faces,
 * a top cross and a two-loop bow; ornaments get a cap, a hang loop and an
 * equator band; the star keeps its extruded silhouette with a soft bevel. */
export const giftGeos = [];
for (let i = 0; i < 4; i++) {
  const t = GIFT_TYPES[i];
  if (t.ornament) {
    giftGeos[i] = mergeGeos([
      { g: new THREE.SphereGeometry(t.size, 10, 8), c: t.color },
      { g: new THREE.TorusGeometry(t.size * 0.98, t.size * 0.09, 6, 14), c: t.cap, m: mtx(0, 0, 0, Math.PI / 2, 0, 0) },
      { g: new THREE.CylinderGeometry(t.size * 0.3, t.size * 0.3, t.size * 0.3, 8), c: t.cap, m: mtx(0, t.size * 1.02, 0) },
      { g: new THREE.TorusGeometry(t.size * 0.16, t.size * 0.05, 5, 8), c: t.cap, m: mtx(0, t.size * 1.28, 0) },
    ]);
  } else {
    const s = t.size, b = t.box, r = t.rib, th = 0.14;
    giftGeos[i] = mergeGeos([
      { g: new THREE.BoxGeometry(s, s, s), c: b },
      { g: new THREE.BoxGeometry(s * 1.1, th * 1.3, s * 1.1), c: b, m: mtx(0, s / 2 + th * 0.65, 0) },   // lid
      { g: new THREE.BoxGeometry(s * 1.12, th, s * 0.3), c: r, m: mtx(0, s / 2 + th * 1.3 + th / 2, 0) }, // top cross X
      { g: new THREE.BoxGeometry(s * 0.3, th, s * 1.12), c: r, m: mtx(0, s / 2 + th * 1.3 + th / 2, 0) }, // top cross Z
      { g: new THREE.BoxGeometry(s * 0.32, s * 1.02, 0.1), c: r, m: mtx(0, 0, s / 2 + 0.05) },
      { g: new THREE.BoxGeometry(s * 0.32, s * 1.02, 0.1), c: r, m: mtx(0, 0, -s / 2 - 0.05) },
      { g: new THREE.BoxGeometry(0.1, s * 1.02, s * 0.32), c: r, m: mtx(s / 2 + 0.05, 0, 0) },
      { g: new THREE.BoxGeometry(0.1, s * 1.02, s * 0.32), c: r, m: mtx(-s / 2 - 0.05, 0, 0) },
      /* bow: two flattened tetra loops (survive at gameplay distance) + knot */
      { g: (() => { const t = new THREE.TetrahedronGeometry(s * 0.4); t.scale(1, 0.55, 0.75); return t; })(), c: r, m: mtx(s * 0.18, s / 2 + s * 0.28, 0, 0.3, 0.4, 0.5) },
      { g: (() => { const t = new THREE.TetrahedronGeometry(s * 0.4); t.scale(1, 0.55, 0.75); return t; })(), c: r, m: mtx(-s * 0.18, s / 2 + s * 0.28, 0, 0.3, -0.4, -0.5) },
      { g: new THREE.SphereGeometry(s * 0.11, 6, 5), c: r, m: mtx(0, s / 2 + s * 0.24, 0) },
    ]);
  }
}

export const powerGeos = [
  new THREE.TorusGeometry(1.3, 0.42, 8, 18),
  new THREE.IcosahedronGeometry(1.4, 0),
  new THREE.TorusKnotGeometry(1.0, 0.32, 48, 8),
  heartGeo,
  new THREE.DodecahedronGeometry(1.5, 0),
  new THREE.SphereGeometry(1.3, 10, 8),
  starGeo,
];

export const powerMats = POWER_TYPES.map(p => {
  const e = new THREE.Color(p.color).multiplyScalar(0.45);
  return new THREE.MeshPhongMaterial({ color: p.color, emissive: e, flatShading: true, shininess: 60 });
});
