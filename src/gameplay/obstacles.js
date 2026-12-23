/* ================= obstacle pool & spawning =================
 * Pooled obstacle meshes (64), the flying-variant picker, and every obstacle
 * spawn shape: fly clusters, peaks seated on terrain, gate walls, shard
 * swarms, pine ridges and the big avalanche-prone mountain. Village rejection
 * keeps settlements clear (B4).
 * Moved verbatim from the original single-file implementation. */
import * as THREE from 'three';
import { rand, clamp } from '../core/utils.js';
import { obVariants, ridgeVariant, mtnVariant, mountainGeo } from './geometries.js';
import { OBSTACLE_POOL } from '../core/config.js';

export function createObstacles(game) {
  const obstacles = [];
  for (let i = 0; i < OBSTACLE_POOL; i++) {
    const m = new THREE.Mesh(obVariants[0].geo, game.materials.obMat);
    m.visible = false; game.scene.add(m);
    obstacles.push({ mesh: m, active: false, solids: null, chain: null, boundR: 4,
      swayAmp: 0, swaySpd: 0, swayPh: 0, baseX: 0, baseY: 0, spin: new THREE.Vector3(),
      fall: null });
  }

  const ob = {
    list: obstacles,
    gates: [],   // F7: gate planes tracked for the glide bonus
  };

  ob.alloc = function () {
    for (const o of obstacles) if (!o.active) { o.ccDone = false; o.gate = null; o.fall = null; return o; }   // F3 latch + F7 gate link + faller reset per spawn
    return null;
  };

  function setObShape(o, vi) {
    const v = obVariants[vi];
    o.mesh.geometry = v.geo;
    o.solids = v.solids; o.chain = v.chain; o.boundR = v.boundR;
    /* variant obstacles (flying hazards, fallers, mounds) use the plain material;
     * the terrain-seeded mountain/ridge set obSnowMat directly below */
    o.mesh.material = game.materials.obMat;
  }
  ob.setObShape = setObShape;

  function pickFlyVariant() {
    const r = Math.random();
    if (r < 0.24) return 0;   // ice cluster
    if (r < 0.46) return 1;   // snow rock
    if (r < 0.66) return 2;   // icicles
    if (r < 0.82) return 3;   // crystals
    if (r < 0.92) return 5;   // shard spinner
    return 6;             // snowball
  }
  ob.pickFlyVariant = pickFlyVariant;

  ob.spawn = function (z, n) {
    const gapX = rand(-40, 40);
    const d = game.difficulty();
    for (let i = 0; i < n; i++) {
      const o = ob.alloc(); if (!o) return;
      let x, y, vi;
      if (Math.random() < 0.22) {
        vi = 4;
        let okX = false;
        /* LAKE FIX (2026-12-22, user): a seated peak is a terrain feature — it
         * never spawns on a village or on frozen lake ice */
        for (let a = 0; a < 6 && !okX; a++) { x = rand(-40, 40); if (!game.terrain.nearTown(x, z, 16) && game.terrain.lakeAt(x, z) < 0.2) okX = true; }
        if (!okX) { o.active = false; continue; }
        /* GROUNDING FIX (2026-12-22): the peak used to spawn at heightAt+8+rand(0,18),
         * so its base (cone sits at -8) hovered 0-18u above the snow on most draws.
         * Seat it on the LOWEST ground around its 12u footprint, sunk 1.5u, so the
         * base is embedded on every side — a peak is a terrain feature, not a flyer. */
        const gMin = Math.min(game.terrain.heightAt(x, z), game.terrain.heightAt(x - 5, z), game.terrain.heightAt(x + 5, z), game.terrain.heightAt(x, z - 5), game.terrain.heightAt(x, z + 5));
        y = gMin + 8 - 1.5;
      } else {
        vi = pickFlyVariant();
        x = clamp(gapX + (Math.random() < 0.5 ? -1 : 1) * rand(14, 42), -44, 44);
        y = rand(12, 68);
        if (game.terrain.nearTown(x, z, 8)) y = Math.max(y, 26);   // never embed fly obstacles in a village (church+star top ≈24)
        if (Math.abs(x) > 36) y = Math.max(y, game.terrain.heightAt(x, z) + 8);
      }
      setObShape(o, vi);
      o.mesh.position.set(x, y, z);
      o.baseX = x; o.baseY = y;
      o.swayAmp = 0; o.swaySpd = 0; o.swayPh = 0;
      if (vi === 4) { o.mesh.rotation.set(0, rand(0, 6), 0); o.spin.set(0, 0.15, 0); }
      else {
        o.mesh.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
        if (vi === 5) o.spin.set(rand(-1.4, 1.4), rand(-1.6, 1.6), rand(-1.4, 1.4));
        else o.spin.set(rand(-0.6, 0.6), rand(-0.8, 0.8), rand(-0.6, 0.6));
      }
      if (Math.random() < 0.3 + 0.2 * d) {
        o.swayAmp = rand(4, 11) * (0.5 + 0.5 * d);
        o.swaySpd = rand(0.5, 1.4);
        o.swayPh = rand(0, 6);
      }
      o.mesh.visible = true; o.active = true;
    }
  };

  ob.spawnGate = function (z) {
    const gapX = rand(-35, 35);
    /* F7: remember the gate so a perfect glide through it can refill boost */
    const gate = { z: z, gapX: gapX, hit: false, done: false };
    ob.gates.push(gate);
    for (let i = 0; i < 5; i++) {
      const o = ob.alloc(); if (!o) return;
      o.gate = gate;
      const off = 13 + i * 13;
      const x = clamp(gapX + ((i % 2) ? -off : off), -44, 44);
      const vi = pickFlyVariant();
      setObShape(o, vi);
      let gy = rand(16, 60);
      if (game.terrain.nearTown(x, z, 8)) gy = Math.max(gy, 26);
      o.mesh.position.set(x, gy, z + rand(-8, 8));
      o.baseX = o.mesh.position.x; o.baseY = o.mesh.position.y;
      o.swayAmp = 0; o.swaySpd = 0; o.swayPh = 0;
      o.mesh.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
      if (vi === 5) o.spin.set(rand(-1.4, 1.4), rand(-1.6, 1.6), rand(-1.4, 1.4));
      else o.spin.set(rand(-0.5, 0.5), rand(-0.6, 0.6), rand(-0.5, 0.5));
      o.mesh.visible = true; o.active = true;
    }
  };

  /* wall of spinning shard mines / snowballs with a single safe gap */
  ob.spawnSwarm = function (z) {
    const gapX = rand(-36, 36);
    const y = rand(16, 54);
    for (let off = -52; off <= 52; off += 13) {
      if (Math.abs(off) < 9) continue;
      const o = ob.alloc(); if (!o) return;
      const x = clamp(gapX + off, -44, 44);
      const vi = Math.random() < 0.5 ? 5 : 6;
      setObShape(o, vi);
      let sy = y + rand(-4, 4);
      if (game.terrain.nearTown(x, z, 8)) sy = Math.max(sy, 26);
      o.mesh.position.set(x, sy, z + rand(-10, 10));
      o.baseX = o.mesh.position.x; o.baseY = o.mesh.position.y;
      o.swayAmp = 0; o.swaySpd = 0; o.swayPh = 0;
      o.mesh.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
      if (vi === 5) o.spin.set(rand(-1.4, 1.4), rand(-1.6, 1.6), rand(-1.4, 1.4));
      else o.spin.set(rand(-0.6, 0.6), rand(-0.8, 0.8), rand(-0.6, 0.6));
      o.mesh.visible = true; o.active = true;
    }
  };

  ob.spawnRidge = function (z, forceX) {
    const o = ob.alloc(); if (!o) return;
    const mid = Math.random() < 0.35;
    const side = Math.random() < 0.5 ? -1 : 1;
    let x = mid ? rand(-12, 12) : side * rand(22, 40);
    if (forceX != null) x = forceX;
    /* LAKE FIX (2026-12-22, user): the giant-pine ridge is terrain-seated — never
     * on a village or frozen lake ice */
    let ok = !game.terrain.nearTown(x, z, 14) && game.terrain.lakeAt(x, z) < 0.2;
    for (let t = 0; t < 6 && !ok; t++) { x = rand(-40, 40); ok = !game.terrain.nearTown(x, z, 14) && game.terrain.lakeAt(x, z) < 0.2; }
    if (!ok) return;
    const g = Math.min(game.terrain.heightAt(x, z), game.terrain.heightAt(x - 2, z), game.terrain.heightAt(x + 2, z), game.terrain.heightAt(x, z - 2), game.terrain.heightAt(x, z + 2));
    o.mesh.geometry = ridgeVariant.geo;
    o.solids = ridgeVariant.solids; o.chain = ridgeVariant.chain; o.boundR = ridgeVariant.boundR;
    o.mesh.material = game.materials.obSnowMat;   // ridge pines gather blizzard snow
    o.mesh.position.set(x, g - 2, z);
    o.baseX = x; o.baseY = g - 2;
    o.swayAmp = 0; o.swaySpd = 0; o.swayPh = 0;
    o.mesh.rotation.set(0, rand(0, 6), 0);
    o.spin.set(0, 0, 0);
    o.mesh.visible = true; o.active = true;
  };

  ob.spawnMountain = function (z, forceX) {
    let x = 0, ok = false;
    for (let tries = 0; tries < 6 && !ok; tries++) {
      const mid = Math.random() < 0.3;
      const side = Math.random() < 0.5 ? -1 : 1;
      x = mid ? rand(-8, 8) : side * rand(16, 34);
      if (forceX != null) x = forceX;
      /* LAKE FIX (2026-12-22, user): keep the wide snowy apron clear of villages
       * AND frozen lake ice (a mountain rising out of a lake pan reads wrong) */
      if (!game.terrain.nearTown(x, z, 60) && game.terrain.lakeAt(x, z) < 0.3) ok = true;
    }
    if (!ok) return;
    const o = ob.alloc(); if (!o) return;
    const g = Math.min(game.terrain.heightAt(x, z), game.terrain.heightAt(x - 3, z), game.terrain.heightAt(x + 3, z), game.terrain.heightAt(x, z - 3), game.terrain.heightAt(x, z + 3));
    o.mesh.geometry = mountainGeo;
    o.solids = mtnVariant.solids; o.chain = mtnVariant.chain; o.boundR = mtnVariant.boundR;
    o.mesh.material = game.materials.obSnowMat;   // mountain pines + up-facing rock gather blizzard snow
    o.mesh.position.set(x, g + 44, z);
    o.baseX = x; o.baseY = g + 44;
    o.swayAmp = 0; o.swaySpd = 0; o.swayPh = 0;
    o.mesh.rotation.set(0, rand(0, 6), 0);
    o.spin.set(0, 0, 0);
    o.mesh.visible = true; o.active = true;
    /* gameplay pass: at higher difficulty, rock debris perches on the upper
       flank and breaks loose as the sleigh passes (faller, 40 u trigger) */
    const d = game.difficulty();
    if (d > 0.25 && Math.random() < 0.3 + 0.4 * d) {
      const a = rand(0, Math.PI * 2);
      const rr = rand(8, 18);
      ob.spawnDebris(z + Math.sin(a) * rr, x + Math.cos(a) * rr, g + 44 + rand(18, 34));
    }
  };

  /* ---- gameplay-pass hazards ----
   * Every one of these keeps a guaranteed escape route: falling hazards release
   * only when the sleigh is ~40+ units away (visible tell, time to react),
   * passages always leave a gap ≥16 u wide, and ground mounds are climbable. */

  /* Falling icicle: hangs above the lane; the column beneath it is the danger.
     Releases when the ship closes to triggerDist — long enough to read. */
  ob.spawnFallIcicle = function (z, forceX) {
    const o = ob.alloc(); if (!o) return;
    let x = forceX != null ? forceX : rand(-30, 30);
    if (game.terrain.nearTown(x, z, 10)) x = clamp(x + (x >= 0 ? 20 : -20), -44, 44);
    const d = game.difficulty();
    const y = rand(34, 60) + d * 6;
    setObShape(o, 7);
    o.mesh.position.set(x, y, z);
    o.baseX = x; o.baseY = y;
    o.swayAmp = 0; o.swaySpd = 0; o.swayPh = rand(0, 6); o.spin.set(0, 0, 0);
    o.mesh.rotation.set(0, rand(0, 6), 0);
    o.fall = { st: 0, vy: 0, triggerDist: 44, topple: 0 };
    o.mesh.visible = true; o.active = true;
    return o;
  };

  /* Falling tree: a giant pine leaning off a ledge near the flank; it topples
     TOWARD the lane when the ship is close. The pre-lean is the tell. */
  ob.spawnFallTree = function (z, forceX) {
    const o = ob.alloc(); if (!o) return;
    const side = forceX != null ? (forceX >= 0 ? 1 : -1) : (Math.random() < 0.5 ? -1 : 1);
    let x = forceX != null ? forceX : side * rand(20, 42);
    if (game.terrain.nearTown(x, z, 14)) x = side * rand(28, 40);
    /* LAKE FIX (2026-12-22, user): a rooted pine never stands on lake ice — push
     * it outward onto the snow if the draw landed on a pan */
    if (game.terrain.lakeAt(x, z) > 0.15) x = side * rand(44, 56);
    /* GROUNDING FIX (2026-12-22): the falling tree used to spawn at
     * max(g+1.5, rand(16,52)) — on valley-side draws that left the whole pine
     * floating 10-45u in mid-air with nothing under it. It is now rooted in the
     * snow (base sunk 0.3u below the lowest surrounding ground) and keeps its
     * pre-lean tell + topple-toward-the-lane behaviour exactly as before. */
    const g = Math.min(game.terrain.heightAt(x, z), game.terrain.heightAt(x - 2, z), game.terrain.heightAt(x + 2, z), game.terrain.heightAt(x, z - 2), game.terrain.heightAt(x, z + 2));
    const y = g - 0.3;
    setObShape(o, 8);
    o.mesh.position.set(x, y, z);
    o.baseX = x; o.baseY = y;
    o.swayAmp = 0; o.swaySpd = 0; o.swayPh = rand(0, 6); o.spin.set(0, 0, 0);
    /* AUDIT FIX (2026-12-20, M2): the old lean=-side combined with the random
       y-yaw made the world topple direction ~50/50 random (the y-rotation mixes
       the z-lean: crown world-X = -cos(ry)·sin(rz)·h). The pine is rotationally
       symmetric so the yaw is dropped; with lean=side the crown tips toward x=0
       — for a +x tree, rotation.z>0 swings the top toward -x (the lane). */
    const lean = side;                        // topple direction: toward the lane
    o.mesh.rotation.set(0, 0, lean * 0.14);
    o.fall = { st: 0, vy: 0, triggerDist: 48, topple: lean * 2.2, lean0: lean * 0.14 };
    o.mesh.visible = true; o.active = true;
    return o;
  };

  /* Roaming snowball: a big ball that sweeps wide across the lane. The sweep
     amplitude/density scale with difficulty; the phase is randomised so two
     sweeps never sync into an unbroken wall. */
  ob.spawnSweepBall = function (z, forceX) {
    const o = ob.alloc(); if (!o) return;
    const d = game.difficulty();
    const x = forceX != null ? forceX : rand(-20, 20);
    const y = rand(16, 54);
    setObShape(o, 9);
    o.mesh.position.set(x, y, z);
    o.baseX = x; o.baseY = y;
    o.swayAmp = rand(18, 30) * (0.7 + 0.5 * d);
    o.swaySpd = rand(0.7, 1.4);
    o.swayPh = rand(0, 6);
    o.spin.set(rand(-1.2, 1.2), rand(-1.4, 1.4), rand(-1.2, 1.2));
    o.mesh.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
    o.mesh.visible = true; o.active = true;
    return o;
  };

  /* Narrow passage: two ice walls with a guaranteed gap (≥16 u). The gap centre
     is never near the lane edge, so there is always a clean line through. Walls
     are centred on the cruise band (they span ~22-52 u) so they actually gate
     the lane — diving low or climbing high remain honest escape routes. */
  ob.spawnPassage = function (z, forceX) {
    const gapX = forceX != null ? forceX : rand(-30, 30);
    const gapHalf = 8 + rand(0, 2);           // 16-20 u wide gap
    const y = rand(28, 46);
    for (const s of [-1, 1]) {
      const o = ob.alloc(); if (!o) return;
      const x = clamp(gapX + s * (gapHalf + 1.6), -44, 44);
      setObShape(o, 10);
      let wy = y + rand(-3, 3);
      if (game.terrain.nearTown(x, z, 10)) wy = Math.max(wy, 26);
      o.mesh.position.set(x, wy, z + rand(-4, 4));
      o.baseX = x; o.baseY = wy;
      o.swayAmp = 0; o.swaySpd = 0; o.swayPh = rand(0, 6); o.spin.set(0, 0, 0);
      o.mesh.rotation.set(0, rand(-0.2, 0.2), 0);
      o.mesh.visible = true; o.active = true;
    }
    return true;
  };

  /* Large snowdrift: a mound seated on the valley floor — climb over it.
     Kept out of villages and away from the steep flanks. */
  ob.spawnDrift = function (z, forceX) {
    const o = ob.alloc(); if (!o) return;
    let x = forceX != null ? forceX : rand(-28, 28);
    /* LAKE FIX (2026-12-22, user): a snowdrift mounds on the valley floor — never
     * on a village or frozen lake ice */
    let ok = !game.terrain.nearTown(x, z, 16) && game.terrain.lakeAt(x, z) < 0.2;
    for (let t = 0; t < 6 && !ok; t++) { x = rand(-28, 28); ok = !game.terrain.nearTown(x, z, 16) && game.terrain.lakeAt(x, z) < 0.2; }
    if (!ok) return;
    const g = game.terrain.heightAt(x, z);
    setObShape(o, 11);
    o.mesh.position.set(x, g + 1.2, z);
    o.baseX = x; o.baseY = g + 1.2;
    o.swayAmp = 0; o.swaySpd = 0; o.swayPh = rand(0, 6); o.spin.set(0, 0, 0);
    o.mesh.rotation.set(0, rand(0, 6), 0);
    o.mesh.visible = true; o.active = true;
    return o;
  };

  /* Peak debris: a rock chunk seated on a mountain's upper flank; it breaks
     loose when the sleigh passes close. Seeded by spawnMountain. */
  ob.spawnDebris = function (z, x, y) {
    const o = ob.alloc(); if (!o) return;
    setObShape(o, 12);
    o.mesh.position.set(x, y, z);
    o.baseX = x; o.baseY = y;
    o.swayAmp = 0; o.swaySpd = 0; o.swayPh = rand(0, 6); o.spin.set(0, 0, 0);
    o.mesh.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
    o.fall = { st: 0, vy: 0, triggerDist: 40, topple: 0 };
    o.mesh.visible = true; o.active = true;
    return o;
  };

  ob.recycleBehind = function (shipZ) {
    const lim = shipZ + 70;
    for (const o of obstacles) if (o.active && o.mesh.position.z > lim) {
      /* 2026-12-23 polish pass: an obstacle that passes behind the ship without
         a hit counts as AVOIDED — the game-over screen reports it. Only live
         runs count (menu attract frames and debug pre-sim never score it). */
      if (game.state.mode === 'playing') game.state.obAvoided = (game.state.obAvoided || 0) + 1;
      o.active = false; o.mesh.visible = false; o.fall = null;
    }
  };

  ob.clearAll = function () {
    for (const o of obstacles) { o.active = false; o.mesh.visible = false; o.solids = null; o.chain = null; o.swayAmp = 0; o.ccDone = false; o.gate = null; o.fall = null; }
  };

  return ob;
}
