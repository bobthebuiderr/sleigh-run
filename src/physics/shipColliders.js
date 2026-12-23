/* ================= ship & reindeer hitboxes =================
 * Oriented boxes for the body panels, spheres for the round parts — each one
 * mirrors a visual part of the models. Local coordinates; the world transform
 * is refreshed every frame, and positions are sub-stepped for fast motion.
 * Moved verbatim from the original single-file implementation.
 *
 * One instance per Game (created in core/game.js after the player system);
 * everything else (obstacle narrow phase, village check, grab tests) reads
 * these buffers through the instance. */
import * as THREE from 'three';
import { sphObbHit, distPointREV } from './primitives.js';

export const SH_OBB_N = 5, SH_SPH_N = 6, DE_OBB_N = 2;

const shipObbDefs = [
  { x: 0, y: 1.9, z: 0.3, hx: 2.1, hy: 0.75, hz: 2.6, rx: 0, ry: 0, rz: 0 },       // main hull
  { x: 0, y: 3.7, z: 2.8, hx: 2.15, hy: 1.15, hz: 0.25, rx: -0.22, ry: 0, rz: 0 }, // back rest + rail
  { x: 0, y: 3.8, z: 1.0, hx: 0.8, hy: 1.0, hz: 0.6, rx: 0, ry: 0, rz: 0 },      // seat block / Santa torso (1.2x)
  { x: -2.1, y: 0.15, z: 0.4, hx: 0.15, hy: 0.125, hz: 3.2, rx: 0, ry: 0, rz: 0 }, // left runner
  { x: 2.1, y: 0.15, z: 0.4, hx: 0.15, hy: 0.125, hz: 3.2, rx: 0, ry: 0, rz: 0 },  // right runner
];
const shipSphDefs = [
  { x: 0, y: 5.1, z: 0.78, r: 0.6 },      // Santa head (faceted, seated, 1.2x)
  { x: 0, y: 4.58, z: 0.6, r: 0.66 },     // beard
  { x: 0, y: 5.9, z: 0.78, r: 0.9 },      // hat + pom
  { x: 0, y: 3.75, z: 2.85, r: 1.05 },   // gift sack (rear of cabin)
  { x: -2.1, y: 1.2, z: -3.7, r: 1.1 }, // left runner curl
  { x: 2.1, y: 1.2, z: -3.7, r: 1.1 },  // right runner curl
];
/* deer boxes: half extents pre-scaled by the 0.9 team scale, centers stay local.
   AUDIT FIX (2026-12-20, M6): the old boxes did not hug the ANIMATED parts — at full
   gallop (effort 1.35) hooves reach z≈±1.93 local (legs swing ±0.675 rad on 1.65-u
   legs) and body pitch (±0.3) lifts the barrel end to y≈2.55; head nod swings the
   snout ~0.9 local forward and the antler tips sit ~0.35 above the old head top even
   at rest. Enlarged to the measured excursions (visual-confirm recommended). */
const deerObbDefs = [
  { x: 0, y: 1.15, z: 0, hx: 0.75, hy: 1.45, hz: 1.7 },        // body + legs (covers gallop hooves + pitch)
  { x: 0, y: 3.2, z: -2.0, hx: 0.63, hy: 1.7, hz: 1.3 },       // head + neck + antler rack (covers nod swing)
];

export function createShipColliders(game) {
  const col = {
    shipObbDefs, shipSphDefs, deerObbDefs,
    shObbCur: new Float32Array(SH_OBB_N * 3), shObbPrev: new Float32Array(SH_OBB_N * 3),
    shObbAxes: new Float32Array(SH_OBB_N * 9),
    shSphCur: new Float32Array(SH_SPH_N * 4), shSphPrev: new Float32Array(SH_SPH_N * 4),
    deObbCur: new Float32Array(2 * DE_OBB_N * 3), deObbPrev: new Float32Array(2 * DE_OBB_N * 3),
    deObbAxes: new Float32Array(2 * DE_OBB_N * 9),
    deObbHalf: new Float32Array(2 * DE_OBB_N * 3),
  };
  for (let i = 0; i < 2 * DE_OBB_N; i++) {
    const d = deerObbDefs[i % DE_OBB_N];
    col.deObbHalf[i * 3] = d.hx; col.deObbHalf[i * 3 + 1] = d.hy; col.deObbHalf[i * 3 + 2] = d.hz;
  }
  const shObbLocAxes = new Float32Array(SH_OBB_N * 9);
  {
    const e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3();
    for (let i = 0; i < SH_OBB_N; i++) {
      const d = shipObbDefs[i];
      e.set(d.rx, d.ry, d.rz); q.setFromEuler(e);
      v.set(1, 0, 0).applyQuaternion(q); shObbLocAxes[i * 9] = v.x; shObbLocAxes[i * 9 + 1] = v.y; shObbLocAxes[i * 9 + 2] = v.z;
      v.set(0, 1, 0).applyQuaternion(q); shObbLocAxes[i * 9 + 3] = v.x; shObbLocAxes[i * 9 + 4] = v.y; shObbLocAxes[i * 9 + 5] = v.z;
      v.set(0, 0, 1).applyQuaternion(q); shObbLocAxes[i * 9 + 6] = v.x; shObbLocAxes[i * 9 + 7] = v.y; shObbLocAxes[i * 9 + 8] = v.z;
    }
  }

  const _sv = new THREE.Vector3();
  col.refresh = function refreshShipColliders() {
    const shipGroup = game.sleigh.shipGroup, deer = game.sleigh.deer;
    shipGroup.updateMatrixWorld();
    const M = shipGroup.matrixWorld, q = shipGroup.quaternion;
    for (let i = 0; i < SH_OBB_N; i++) {
      const d = shipObbDefs[i];
      _sv.set(d.x, d.y, d.z).applyMatrix4(M);
      col.shObbCur[i * 3] = _sv.x; col.shObbCur[i * 3 + 1] = _sv.y; col.shObbCur[i * 3 + 2] = _sv.z;
      for (let a = 0; a < 3; a++) {
        _sv.set(shObbLocAxes[i * 9 + a * 3], shObbLocAxes[i * 9 + a * 3 + 1], shObbLocAxes[i * 9 + a * 3 + 2]).applyQuaternion(q);
        col.shObbAxes[i * 9 + a * 3] = _sv.x; col.shObbAxes[i * 9 + a * 3 + 1] = _sv.y; col.shObbAxes[i * 9 + a * 3 + 2] = _sv.z;
      }
    }
    for (let i = 0; i < SH_SPH_N; i++) {
      const d = shipSphDefs[i];
      _sv.set(d.x, d.y, d.z).applyMatrix4(M);
      col.shSphCur[i * 4] = _sv.x; col.shSphCur[i * 4 + 1] = _sv.y; col.shSphCur[i * 4 + 2] = _sv.z; col.shSphCur[i * 4 + 3] = d.r;
    }
    for (let di = 0; di < 2; di++) {
      const obj = deer[di].obj;
      obj.updateMatrixWorld();
      const M2 = obj.matrixWorld, q2 = obj.quaternion;
      for (let j = 0; j < DE_OBB_N; j++) {
        const idx = di * DE_OBB_N + j;
        const d = deerObbDefs[j];
        _sv.set(d.x, d.y, d.z).applyMatrix4(M2);
        col.deObbCur[idx * 3] = _sv.x; col.deObbCur[idx * 3 + 1] = _sv.y; col.deObbCur[idx * 3 + 2] = _sv.z;
        for (let a = 0; a < 3; a++) {
          _sv.set(a === 0 ? 1 : 0, a === 1 ? 1 : 0, a === 2 ? 1 : 0).applyQuaternion(q2);
          col.deObbAxes[idx * 9 + a * 3] = _sv.x; col.deObbAxes[idx * 9 + a * 3 + 1] = _sv.y; col.deObbAxes[idx * 9 + a * 3 + 2] = _sv.z;
        }
      }
    }
  };

  /* world-space scratch for one obstacle's hulls (rebuilt when it is near the ship) */
  const wsSph = new Float32Array(96 * 4);
  const wsRev = new Float32Array(96 * 8);
  /* AUDIT FIX (2026-12-20, N15): 320 silently truncated the mountain variant's
     collider chain (~408 spheres: main cone + two peaks + 35 flank pines), dropping
     the last ~8 pines from OBB coverage. 448 covers the largest variant. */
  const wsChain = new Float32Array(448 * 4);
  let wsNSph = 0, wsNRev = 0, wsNChain = 0;
  const _wv = new THREE.Vector3();

  function prepareObstacle(o) {
    wsNSph = 0; wsNRev = 0; wsNChain = 0;
    o.mesh.updateMatrixWorld();
    const M = o.mesh.matrixWorld;
    const sol = o.solids;
    for (let i = 0; i < sol.length; i++) {
      const s = sol[i];
      if (s.t === 0) {
        if (wsNSph < 96) {
          _wv.set(s.x, s.y, s.z).applyMatrix4(M);
          wsSph[wsNSph * 4] = _wv.x; wsSph[wsNSph * 4 + 1] = _wv.y; wsSph[wsNSph * 4 + 2] = _wv.z; wsSph[wsNSph * 4 + 3] = s.r; wsNSph++;
        }
      } else if (wsNRev < 96) {
        _wv.set(s.x0, s.y0, s.z0).applyMatrix4(M);
        wsRev[wsNRev * 8] = _wv.x; wsRev[wsNRev * 8 + 1] = _wv.y; wsRev[wsNRev * 8 + 2] = _wv.z; wsRev[wsNRev * 8 + 3] = s.r0;
        _wv.set(s.x1, s.y1, s.z1).applyMatrix4(M);
        wsRev[wsNRev * 8 + 4] = _wv.x; wsRev[wsNRev * 8 + 5] = _wv.y; wsRev[wsNRev * 8 + 6] = _wv.z; wsRev[wsNRev * 8 + 7] = s.r1;
        wsNRev++;
      }
    }
    const ch = o.chain;
    for (let i = 0; i < ch.length && wsNChain < 448; i += 4) {
      _wv.set(ch[i], ch[i + 1], ch[i + 2]).applyMatrix4(M);
      wsChain[wsNChain * 4] = _wv.x; wsChain[wsNChain * 4 + 1] = _wv.y; wsChain[wsNChain * 4 + 2] = _wv.z; wsChain[wsNChain * 4 + 3] = ch[i + 3]; wsNChain++;
    }
  }

  /* narrow phase: sub-stepped sweep of the ship/reindeer hitboxes vs one obstacle.
     mask bit 0 = sleigh, bit 1 = left reindeer, bit 2 = right reindeer. */
  col.collideObstacle = function collideObstacle(o, mask, subN) {
    prepareObstacle(o);
    for (let s = subN; s >= 0; s--) {
      const t = s / subN;
      if (mask & 1) {
        for (let i = 0; i < SH_SPH_N; i++) {
          const sx = col.shSphPrev[i * 4] + (col.shSphCur[i * 4] - col.shSphPrev[i * 4]) * t;
          const sy = col.shSphPrev[i * 4 + 1] + (col.shSphCur[i * 4 + 1] - col.shSphPrev[i * 4 + 1]) * t;
          const sz = col.shSphPrev[i * 4 + 2] + (col.shSphCur[i * 4 + 2] - col.shSphPrev[i * 4 + 2]) * t;
          const sr = col.shSphCur[i * 4 + 3];
          for (let j = 0; j < wsNSph; j++) {
            const dx = sx - wsSph[j * 4], dy = sy - wsSph[j * 4 + 1], dz = sz - wsSph[j * 4 + 2];
            const rr = sr + wsSph[j * 4 + 3];
            if (dx * dx + dy * dy + dz * dz <= rr * rr) return true;
          }
          for (let j = 0; j < wsNRev; j++) {
            const b = j * 8;
            if (distPointREV(sx, sy, sz, wsRev[b], wsRev[b + 1], wsRev[b + 2], wsRev[b + 3], wsRev[b + 4], wsRev[b + 5], wsRev[b + 6], wsRev[b + 7]) <= sr) return true;
          }
        }
        for (let i = 0; i < SH_OBB_N; i++) {
          const cx = col.shObbPrev[i * 3] + (col.shObbCur[i * 3] - col.shObbPrev[i * 3]) * t;
          const cy = col.shObbPrev[i * 3 + 1] + (col.shObbCur[i * 3 + 1] - col.shObbPrev[i * 3 + 1]) * t;
          const cz = col.shObbPrev[i * 3 + 2] + (col.shObbCur[i * 3 + 2] - col.shObbPrev[i * 3 + 2]) * t;
          const b = i * 9;
          const a0x = col.shObbAxes[b], a0y = col.shObbAxes[b + 1], a0z = col.shObbAxes[b + 2];
          const a1x = col.shObbAxes[b + 3], a1y = col.shObbAxes[b + 4], a1z = col.shObbAxes[b + 5];
          const a2x = col.shObbAxes[b + 6], a2y = col.shObbAxes[b + 7], a2z = col.shObbAxes[b + 8];
          const hx = shipObbDefs[i].hx, hy = shipObbDefs[i].hy, hz = shipObbDefs[i].hz;
          for (let j = 0; j < wsNChain; j++) {
            if (sphObbHit(wsChain[j * 4], wsChain[j * 4 + 1], wsChain[j * 4 + 2], wsChain[j * 4 + 3], cx, cy, cz, a0x, a0y, a0z, a1x, a1y, a1z, a2x, a2y, a2z, hx, hy, hz)) return true;
          }
          for (let j = 0; j < wsNSph; j++) {
            if (sphObbHit(wsSph[j * 4], wsSph[j * 4 + 1], wsSph[j * 4 + 2], wsSph[j * 4 + 3], cx, cy, cz, a0x, a0y, a0z, a1x, a1y, a1z, a2x, a2y, a2z, hx, hy, hz)) return true;
          }
        }
      }
      if (mask & 6) {
        for (let di = 0; di < 2; di++) {
          if (!((mask >> (di + 1)) & 1)) continue;
          for (let j = 0; j < DE_OBB_N; j++) {
            const idx = di * DE_OBB_N + j;
            const cx = col.deObbPrev[idx * 3] + (col.deObbCur[idx * 3] - col.deObbPrev[idx * 3]) * t;
            const cy = col.deObbPrev[idx * 3 + 1] + (col.deObbCur[idx * 3 + 1] - col.deObbPrev[idx * 3 + 1]) * t;
            const cz = col.deObbPrev[idx * 3 + 2] + (col.deObbCur[idx * 3 + 2] - col.deObbPrev[idx * 3 + 2]) * t;
            const ab = idx * 9, hb = idx * 3;
            const a0x = col.deObbAxes[ab], a0y = col.deObbAxes[ab + 1], a0z = col.deObbAxes[ab + 2];
            const a1x = col.deObbAxes[ab + 3], a1y = col.deObbAxes[ab + 4], a1z = col.deObbAxes[ab + 5];
            const a2x = col.deObbAxes[ab + 6], a2y = col.deObbAxes[ab + 7], a2z = col.deObbAxes[ab + 8];
            const hx = col.deObbHalf[hb], hy = col.deObbHalf[hb + 1], hz = col.deObbHalf[hb + 2];
            for (let k = 0; k < wsNChain; k++) {
              if (sphObbHit(wsChain[k * 4], wsChain[k * 4 + 1], wsChain[k * 4 + 2], wsChain[k * 4 + 3], cx, cy, cz, a0x, a0y, a0z, a1x, a1y, a1z, a2x, a2y, a2z, hx, hy, hz)) return true;
            }
            for (let k = 0; k < wsNSph; k++) {
              if (sphObbHit(wsSph[k * 4], wsSph[k * 4 + 1], wsSph[k * 4 + 2], wsSph[k * 4 + 3], cx, cy, cz, a0x, a0y, a0z, a1x, a1y, a1z, a2x, a2y, a2z, hx, hy, hz)) return true;
            }
          }
        }
      }
    }
    return false;
  };

  /* Exact grab test for presents & power-ups: the gift/power sphere is tested
     against every ship and reindeer hitbox (spheres + oriented boxes), sampled at
     the current position and the mid-frame sweep position so fast flight cannot
     skip a pickup. */
  col.shipGrabHit = function shipGrabHit(x, y, z, r, t) {
    for (let i = 0; i < SH_SPH_N; i++) {
      const sx = col.shSphPrev[i * 4] + (col.shSphCur[i * 4] - col.shSphPrev[i * 4]) * t;
      const sy = col.shSphPrev[i * 4 + 1] + (col.shSphCur[i * 4 + 1] - col.shSphPrev[i * 4 + 1]) * t;
      const sz = col.shSphPrev[i * 4 + 2] + (col.shSphCur[i * 4 + 2] - col.shSphPrev[i * 4 + 2]) * t;
      const dx = x - sx, dy = y - sy, dz = z - sz;
      const rr = r + col.shSphCur[i * 4 + 3];
      if (dx * dx + dy * dy + dz * dz <= rr * rr) return true;
    }
    for (let i = 0; i < SH_OBB_N; i++) {
      const b = i * 9;
      const cx = col.shObbPrev[i * 3] + (col.shObbCur[i * 3] - col.shObbPrev[i * 3]) * t;
      const cy = col.shObbPrev[i * 3 + 1] + (col.shObbCur[i * 3 + 1] - col.shObbPrev[i * 3 + 1]) * t;
      const cz = col.shObbPrev[i * 3 + 2] + (col.shObbCur[i * 3 + 2] - col.shObbPrev[i * 3 + 2]) * t;
      if (sphObbHit(x, y, z, r, cx, cy, cz,
        col.shObbAxes[b], col.shObbAxes[b + 1], col.shObbAxes[b + 2], col.shObbAxes[b + 3], col.shObbAxes[b + 4], col.shObbAxes[b + 5],
        col.shObbAxes[b + 6], col.shObbAxes[b + 7], col.shObbAxes[b + 8],
        shipObbDefs[i].hx, shipObbDefs[i].hy, shipObbDefs[i].hz)) return true;
    }
    for (let idx = 0; idx < 2 * DE_OBB_N; idx++) {
      const ab = idx * 9, hb = idx * 3;
      const cx = col.deObbPrev[idx * 3] + (col.deObbCur[idx * 3] - col.deObbPrev[idx * 3]) * t;
      const cy = col.deObbPrev[idx * 3 + 1] + (col.deObbCur[idx * 3 + 1] - col.deObbPrev[idx * 3 + 1]) * t;
      const cz = col.deObbPrev[idx * 3 + 2] + (col.deObbCur[idx * 3 + 2] - col.deObbPrev[idx * 3 + 2]) * t;
      if (sphObbHit(x, y, z, r * 0.8, cx, cy, cz,
        col.deObbAxes[ab], col.deObbAxes[ab + 1], col.deObbAxes[ab + 2], col.deObbAxes[ab + 3], col.deObbAxes[ab + 4], col.deObbAxes[ab + 5],
        col.deObbAxes[ab + 6], col.deObbAxes[ab + 7], col.deObbAxes[ab + 8],
        col.deObbHalf[hb], col.deObbHalf[hb + 1], col.deObbHalf[hb + 2])) return true;
    }
    return false;
  };

  /* Village colliders: sphere stacks hugging each house/church body, tested
     against the same ship & reindeer hitboxes as obstacles, sub-stepped. */
  col.townCollideCheck = function townCollideCheck(coll, subN) {
    for (let s = subN; s >= 0; s--) {
      const t = s / subN;
      for (let i = 0; i < SH_SPH_N; i++) {
        const sx = col.shSphPrev[i * 4] + (col.shSphCur[i * 4] - col.shSphPrev[i * 4]) * t;
        const sy = col.shSphPrev[i * 4 + 1] + (col.shSphCur[i * 4 + 1] - col.shSphPrev[i * 4 + 1]) * t;
        const sz = col.shSphPrev[i * 4 + 2] + (col.shSphCur[i * 4 + 2] - col.shSphPrev[i * 4 + 2]) * t;
        for (let j = 0; j < coll.length; j++) {
          const c = coll[j];
          const dx = sx - c.x, dy = sy - c.y, dz = sz - c.z;
          const rr = c.r + col.shSphCur[i * 4 + 3];
          if (dx * dx + dy * dy + dz * dz <= rr * rr) return true;
        }
      }
      for (let i = 0; i < SH_OBB_N; i++) {
        const b = i * 9;
        const cx = col.shObbPrev[i * 3] + (col.shObbCur[i * 3] - col.shObbPrev[i * 3]) * t;
        const cy = col.shObbPrev[i * 3 + 1] + (col.shObbCur[i * 3 + 1] - col.shObbPrev[i * 3 + 1]) * t;
        const cz = col.shObbPrev[i * 3 + 2] + (col.shObbCur[i * 3 + 2] - col.shObbPrev[i * 3 + 2]) * t;
        for (let j = 0; j < coll.length; j++) {
          const c = coll[j];
          if (sphObbHit(c.x, c.y, c.z, c.r, cx, cy, cz,
            col.shObbAxes[b], col.shObbAxes[b + 1], col.shObbAxes[b + 2], col.shObbAxes[b + 3], col.shObbAxes[b + 4], col.shObbAxes[b + 5],
            col.shObbAxes[b + 6], col.shObbAxes[b + 7], col.shObbAxes[b + 8],
            shipObbDefs[i].hx, shipObbDefs[i].hy, shipObbDefs[i].hz)) return true;
        }
      }
      for (let idx = 0; idx < 2 * DE_OBB_N; idx++) {
        const ab = idx * 9, hb = idx * 3;
        const cx = col.deObbPrev[idx * 3] + (col.deObbCur[idx * 3] - col.deObbPrev[idx * 3]) * t;
        const cy = col.deObbPrev[idx * 3 + 1] + (col.deObbCur[idx * 3 + 1] - col.deObbPrev[idx * 3 + 1]) * t;
        const cz = col.deObbPrev[idx * 3 + 2] + (col.deObbCur[idx * 3 + 2] - col.deObbPrev[idx * 3 + 2]) * t;
        for (let j = 0; j < coll.length; j++) {
          const c = coll[j];
          if (sphObbHit(c.x, c.y, c.z, c.r, cx, cy, cz,
            col.deObbAxes[ab], col.deObbAxes[ab + 1], col.deObbAxes[ab + 2], col.deObbAxes[ab + 3], col.deObbAxes[ab + 4], col.deObbAxes[ab + 5],
            col.deObbAxes[ab + 6], col.deObbAxes[ab + 7], col.deObbAxes[ab + 8],
            col.deObbHalf[hb], col.deObbHalf[hb + 1], col.deObbHalf[hb + 2])) return true;
        }
      }
    }
    return false;
  };

  return col;
}
