/* ================= environmental events =================
 * 2026-12-21 environment pass: occasional run-breakers so long flights stop
 * reading as one repeated ramp. Every event runs a FAIR lifecycle:
 *
 *   WARN   (def.warn seconds)  toast + persistent HUD chip + an audio tell
 *                              (gust / creak / crack / rumble / chime) so the
 *                              player can read what is coming and where;
 *   ACTIVE the effect lands (hazard volley, weather push, visual feature);
 *   END    full teardown — pools reset, weather rotation resumes, chip clears.
 *
 * Fairness rules: events only start after a 20 s + minD*220 s elapsed gate,
 * never repeat back-to-back, never spawn inside villages, and every hazard
 * volley keeps a guaranteed gap (icicles/trees/ice-bridge leave a clear lane
 * column; the dense-forest wall leaves a flyable corridor; the avalanche uses
 * the avalanche system's own escalating warning and cooldown). The dense
 * forest is purely visual (hillside trees never carry colliders), so it can
 * never trap the sleigh.
 *
 * All pools are bounded (one 200-instance InstancedMesh, the obstacle pool,
 * the weather state machine) — nothing allocates per frame.
 *
 * Event roster (see EVENTS in config.js):
 *   blizzard    forces the blizzard regime for the duration
 *   crosswind   a strong directional push on the team + wind-driven snow
 *   icicles     a staggered falling-icicle volley with a clear gap column
 *   trees       a toppling-pine cascade from one flank, clear on the other
 *   avalanche   a bounded small flow via the avalanche system (forceSize)
 *   frozenlake  cosmetic: shimmer over a frozen lake ahead (no danger)
 *   icebridge   three ice slabs across the lane that break and fall on approach
 *   denseforest a visual pine wall ahead with a fair corridor
 *   pass        frames a terrain notch with two ice markers (wide gap) */
import * as THREE from 'three';
import { rand, clamp, noise2 } from '../core/utils.js';
import { EVENTS, WEATHER } from '../core/config.js';
import { treeGeos } from './pines.js';

/* the terrain notch field (same formula as terrain.heightAt's ridge notch) —
 * events look ahead for mountain passes without importing the terrain module */
function notchAt(x, z) { return noise2(x * 0.0045 + 17.7, z * 0.0045 + 6.3); }

export function createEvents(game) {
  const ev = {
    active: null,
    cooldown: rand(28, 42),
    lastId: '',
    forceId: null,    // ?event=<id> debug hook: force the next roll
    pushX: 0,         // crosswind lateral push, read by game.update
  };

  /* dense-forest visual wall: one instanced pine mesh, idle at count 0 */
  const forestIM = new THREE.InstancedMesh(treeGeos[0], game.materials.treeMat, 200);
  forestIM.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  forestIM.count = 0;
  forestIM.frustumCulled = true;   // instance-aware sphere recomputed on placement
  game.scene.add(forestIM);
  ev.forestIM = forestIM;

  ev.reset = function () {
    ev.active = null;
    ev.cooldown = rand(28, 42);
    ev.lastId = '';
    ev.pushX = 0;
    forestIM.count = 0;
    game.state.eventLabel = '';
  };

  function rollEvent() {
    const state = game.state;
    let pool = EVENTS.filter(e => state.elapsed >= 20 + e.minD * 220 && e.id !== ev.lastId);
    if (ev.forceId) {
      const f = EVENTS.find(e => e.id === ev.forceId);
      if (f) pool = [f];
    }
    if (!pool.length) return null;
    let tot = 0;
    for (const e of pool) tot += e.w;
    let r = Math.random() * tot;
    for (const e of pool) { r -= e.w; if (r <= 0) return e; }
    return pool[pool.length - 1];
  }

  function startWarn(def) {
    ev.active = {
      def, t: -def.warn, dur: rand(def.dur[0], def.dur[1]), phase: 0,
      dir: Math.random() < 0.5 ? -1 : 1, gapX: rand(-22, 22), data: null,
    };
    game.state.eventLabel = def.label;
    game.feedback.toast('⚠ ' + def.label + ' — brace!');
    /* audio tell per event family */
    if (def.id === 'blizzard' || def.id === 'crosswind') game.audio.sfx.gust();
    else if (def.id === 'icicles' || def.id === 'trees') game.audio.sfx.creak();
    else if (def.id === 'icebridge') game.audio.sfx.crack();
    else if (def.id === 'avalanche') game.audio.sfx.rumble(2);
    else game.audio.sfx.chime();
  }

  function beginActive(a) {
    const d = a.def.id;
    const pz = game.sleigh.shipGroup.position.z;
    const px = game.sleigh.shipGroup.position.x;
    if (d === 'blizzard') {
      game.weather.weatherTarget = WEATHER[2];
      game.weather.weatherTimer = Math.max(game.weather.weatherTimer, a.dur + 4);
    } else if (d === 'avalanche') {
      game.avalanche.triggerSide(px >= 0 ? 42 : -42, pz - rand(60, 120), 'small');
    } else if (d === 'icicles') {
      const n = 6;
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * 12;
        const x = clamp(a.gapX + off, -44, 44);
        if (Math.abs(x - a.gapX) < 10) continue;                 // keep the gap column clear
        if (game.terrain.nearTown(x, pz - 150, 10)) continue;
        game.obstacles.spawnFallIcicle(pz - 120 - i * 26 + rand(-8, 8), x);
      }
    } else if (d === 'trees') {
      for (let i = 0; i < 5; i++) {
        const x = a.dir * rand(22, 40);
        if (game.terrain.nearTown(x, pz - 140, 14)) continue;
        game.obstacles.spawnFallTree(pz - 110 - i * 30 + rand(-10, 10), x);
      }
    } else if (d === 'icebridge') {
      for (let i = 0; i < 3; i++) {
        const x = clamp(a.gapX + (i - 1) * 16, -44, 44);
        if (Math.abs(x - a.gapX) < 9) continue;                  // the bridge has a break gap
        const ob = game.obstacles.alloc(); if (!ob) break;
        game.obstacles.setObShape(ob, 10);
        ob.mesh.position.set(x, rand(26, 40), pz - 130 - i * 18);
        ob.baseX = ob.mesh.position.x; ob.baseY = ob.mesh.position.y;
        ob.swayAmp = 0; ob.spin.set(0, 0, 0); ob.swayPh = rand(0, 6);
        ob.mesh.rotation.set(0, 0, rand(-0.3, 0.3));
        ob.fall = { st: 0, vy: 0, triggerDist: 46, topple: 0 };
        ob.mesh.visible = true; ob.active = true;
      }
      game.audio.sfx.crack();
    } else if (d === 'denseforest') {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s3 = new THREE.Vector3();
      let n = 0;
      for (let i = 0; i < 400 && n < 200; i++) {
        const x = rand(-52, 52), z = pz - rand(60, 320);
        if (Math.abs(x - a.gapX) < 11) continue;                 // the fair corridor
        const h = game.terrain.heightAt(x, z);
        /* LAKE FIX (2026-12-22, user): the dense-forest wall seeded at h>=3 could
         * drop pines onto shallow lake pans / ice; exclude lake masks entirely */
        if (h < 3 || h > 70 || game.terrain.inTown(x, z) || game.terrain.lakeAt(x, z) > 0.05) continue;
        /* GROUNDING FIX (2026-12-22): seat on the lowest ground around the trunk
         * footprint so forest-wall trees never float over the downhill side */
        const hm = Math.min(h, game.terrain.heightAt(x + 2, z), game.terrain.heightAt(x - 2, z), game.terrain.heightAt(x, z + 2), game.terrain.heightAt(x, z - 2));
        e.set(0, rand(0, 6.28), 0); q.setFromEuler(e);
        const sc = rand(0.8, 1.6);
        v.set(x, hm - 0.35, z); s3.set(sc, sc, sc);
        m.compose(v, q, s3);
        forestIM.setMatrixAt(n++, m);
      }
      forestIM.count = n;
      forestIM.instanceMatrix.needsUpdate = true;
      forestIM.computeBoundingSphere();
      a.data = { trees: n };
    } else if (d === 'pass') {
      /* look ahead for the widest terrain notch and frame it with two ice
       * markers — the gap is the notch itself, so it is always flyable */
      let bestZ = null, bestSx = 1, bestV = -1;
      for (let z = pz - 120; z > pz - 520; z -= 20) {
        for (const sx of [-1, 1]) {
          const v = notchAt(sx * 55, z);
          if (v > bestV) { bestV = v; bestZ = z; bestSx = sx; }
        }
      }
      if (bestZ == null || bestV < 0.6) bestZ = pz - 300;
      const h = game.terrain.heightAt(bestSx * 40, bestZ);
      for (const sx of [-1, 1]) {
        const ob = game.obstacles.alloc(); if (!ob) break;
        game.obstacles.setObShape(ob, 10);
        const x = sx * (Math.abs(bestSx * 40) - 14);
        ob.mesh.position.set(x, h + rand(20, 30), bestZ);
        ob.baseX = x; ob.baseY = ob.mesh.position.y;
        ob.swayAmp = 0; ob.spin.set(0, 0, 0); ob.swayPh = 0;
        ob.mesh.rotation.set(0, 0, 0);
        ob.mesh.visible = true; ob.active = true;
      }
      a.data = { passZ: bestZ };
    } else if (d === 'frozenlake') {
      /* locate a frozen lake ahead for the cosmetic shimmer */
      let best = null;
      for (let z = pz - 80; z > pz - 520; z -= 12) {
        for (let x = -20; x <= 20; x += 6) {
          if (game.terrain.lakeAt(x, z) > 0.62) { best = { x, z }; break; }
        }
        if (best) break;
      }
      a.data = { lake: best };
    }
  }

  function endEvent(a) {
    const id = a.def.id;
    if (id === 'denseforest') forestIM.count = 0;
    if (id === 'blizzard') game.weather.weatherTimer = rand(2, 6);   // rotation resumes
    if (id === 'crosswind') ev.pushX = 0;
    ev.lastId = id;
    ev.cooldown = rand(40, 70);
    ev.active = null;
    game.state.eventLabel = '';
  }

  ev.update = function (dt) {
    const state = game.state;
    if (state.mode !== 'playing') return;
    /* ?event=<id> debug hook: fire that event immediately (tests/screenshots) */
    if (ev.forceId && !ev.active) {
      const f = EVENTS.find(e => e.id === ev.forceId);
      if (f) { ev.forceId = null; startWarn(f); }
    }
    if (!ev.active) {
      ev.cooldown -= dt;
      if (ev.cooldown <= 0) {
        ev.cooldown = rand(40, 70);
        const def = rollEvent();
        if (def) startWarn(def);
      }
      return;
    }
    const a = ev.active;
    a.t += dt;
    if (a.t < 0) return;                                   // warning phase: tells already fired
    if (a.phase === 0) { a.phase = 1; beginActive(a); }
    if (a.def.id === 'crosswind') {
      const ramp = clamp(a.t / 1.5, 0, 1);
      ev.pushX = a.dir * (9 + 5 * Math.sin(game.gameT * 0.6)) * ramp;
    } else if (a.def.id === 'frozenlake' && a.data && a.data.lake) {
      const L = a.data.lake;
      const h = game.terrain.heightAt(L.x, L.z);
      for (let i = 0; i < 2; i++) {
        game.fx.trailSys.emit(L.x + rand(-14, 14), h + rand(0.5, 2.5), L.z + rand(-20, 20),
          rand(-1, 1), rand(0.5, 1.5), rand(-1, 1), 0.72, 0.88, 1.0, rand(0.5, 0.9));
      }
    }
    if (a.t >= a.dur) endEvent(a);
  };

  return ev;
}