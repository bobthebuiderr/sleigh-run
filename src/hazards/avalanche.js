/* ================= avalanche system =================
 * The game's defining feature: mountain-triggered and side-terrain avalanches
 * with size/flow variety, a fair multi-stage warning phase, environmental
 * interaction (knocked-down hazards, runout deposits, resting debris), and
 * readable damage/escape feedback.
 *
 * The cloud is a real avalanche, not a handful of tumbling rocks: a dense slab
 * of snow races down the slope inside a turbulent, billowing cloud. Every flow
 * runs a four-phase lifecycle inside the existing pooled engine:
 *
 *   0 RELEASE   the slab cracks off near the ridge and starts to accelerate;
 *               tail puffs stay ROOTED at the release point so the snow reads
 *               as still connected to the mountain slope.
 *   1 FLOW      initial acceleration pays off: the head outruns its tail, a
 *               DENSE leading edge forms, the body is wide and thick, a powder
 *               crown lifts above it and a trailing plume hangs behind.
 *   2 RUNOUT    the head hits the valley floor, fans out wide, decelerates
 *               gradually, and starts DROPPING SNOW DEPOSITS (temporary
 *               snowdrifts) where the flow slows.
 *   3 SETTLE    the mass slows to a crawl, puffs flatten into the snow, the
 *               whole cloud fades, and the last deposit is laid down.
 *
 * Variety: AVA_SIZES (small/medium/large) scale the release area, flow width,
 * powder volume, boulder load, runout reach and danger envelope; AVA_FLOWS
 * (steady/fast/longrun) scale acceleration, top speed, run time and decay.
 * Both are rolled per trigger and stored on the cloud — the pooled cloud
 * engine (CLOUD_N flow heads, one InstancedMesh of puffs, PUFF_CAP) is
 * unchanged, and every new effect below is a fixed-size pool.
 *
 * DO NOT simplify this system — the pooled/InstancedMesh design is the
 * performance-conscious behaviour of the original. */
import * as THREE from 'three';
import { rand, lerp } from '../core/utils.js';
import { PUFF_CAP, CLOUD_N, BOULDER_POOL, LOSTGIFT_POOL, GIFT_TYPES, AVA_SIZES, AVA_FLOWS, AVA_WARN, DEPOSIT_CAP, WARNSNOW_N } from '../core/config.js';
import { giftGeos, starGeo, mountainGeo } from '../gameplay/geometries.js';
import { SH_SPH_N, SH_OBB_N, DE_OBB_N } from '../physics/shipColliders.js';
import { sphObbHit } from '../physics/primitives.js';
import { glowTex, circleTex } from '../effects/textures.js';

export function createAvalanche(game) {
  const ava = {};

  /* ---- boulder pool ---- */
  const boulderGeo = new THREE.IcosahedronGeometry(1, 1);
  const boulderMat = new THREE.MeshPhongMaterial({ color: 0xeef6ff, flatShading: true, shininess: 16, emissive: 0x0b1624 });
  const boulders = [];
  for (let i = 0; i < BOULDER_POOL; i++) {
    const m = new THREE.Mesh(boulderGeo, boulderMat);
    m.visible = false; game.scene.add(m);
    boulders.push({ mesh: m, active: false, delay: 0, r: 2, vx: 0, vy: 0, vz: 0, spinX: 0, spinY: 0, spinZ: 0, t: 0,
      bounce: 0, rest: false, restT: 0, debrisLife: 3, baseS: 1 });
  }
  ava.boulders = boulders;
  function allocBoulder() { for (const b of boulders) if (!b.active) return b; return null; }
  ava.allocBoulder = allocBoulder;

  /* ---- lost-presents pool (the five most recent gifts, tumbling) ---- */
  const lostGifts = [];
  for (let i = 0; i < LOSTGIFT_POOL; i++) {
    const m = new THREE.Mesh(giftGeos[0], game.materials.giftMat);
    m.visible = false;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffe28a, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    glow.scale.set(4.5, 4.5, 1);
    m.add(glow);
    game.scene.add(m);
    lostGifts.push({ mesh: m, glow, active: false, delay: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, t: 0,
      bounced: false, rest: false, restT: 0, baseS: 1 });
  }
  ava.lostGifts = lostGifts;

  /* ---- powder cloud: pooled flow heads + one InstancedMesh of puffs ---- */
  const puffGeo = new THREE.IcosahedronGeometry(1, 1);
  const puffMat = new THREE.MeshPhongMaterial({ color: 0xffffff, flatShading: true, shininess: 0, emissive: 0x2b3a58 });
  const puffMesh = new THREE.InstancedMesh(puffGeo, puffMat, PUFF_CAP);
  puffMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  puffMesh.frustumCulled = false;
  puffMesh.count = 0;
  game.scene.add(puffMesh);
  ava.puffMesh = puffMesh;

  const clouds = [];
  for (let i = 0; i < CLOUD_N; i++) clouds.push({
    active: false, t: 0, speed: 0, maxV: 0, acc: 0, hx: 0, hy: 0, hz: 0, dx: 0, dy: 0, dz: 0, px: 0, py: 0, pz: 0, n: 0,
    puffs: [], runout: false,
    /* lifecycle + variety state (see header) */
    phase: 0, life: 6, releaseDur: 0.7, decelM: 1, harmless: false, settleT: 0,
    sizeId: 'medium', flowId: 'steady', width: 1, plumeK: 1, dangerR: 10.5, fog: 0.5, bed: 0.75, depositR: 6.5,
    ox0: 0, oy0: 0, oz0: 0, depT: 0, knockT: 0,
  });
  ava.clouds = clouds;

  /* ---- runout deposits: temporary snowdrifts (fixed pool, visual only) ----
   * Deposits never touch terrain.heightAt, so chunk recycling, tree seating,
   * village flattening and every collider stay exactly as they were; the pool
   * is a fixed InstancedMesh, so memory is bounded and nothing allocates. */
  const depGeo = new THREE.IcosahedronGeometry(1, 1);
  const depMat = new THREE.MeshPhongMaterial({ color: 0xf3f8ff, flatShading: true, shininess: 4, emissive: 0x141f33 });
  const depMesh = new THREE.InstancedMesh(depGeo, depMat, DEPOSIT_CAP);
  depMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  depMesh.frustumCulled = false;
  depMesh.count = 0;
  game.scene.add(depMesh);
  ava.depMesh = depMesh;
  const deposits = [];
  for (let i = 0; i < DEPOSIT_CAP; i++) deposits.push({ active: false, x: 0, y: 0, z: 0, s: 0, target: 0, t: 0, hold: 0, fade: 1.6 });
  function allocDeposit() { for (const d of deposits) if (!d.active) return d; return null; }
  ava.spawnDeposit = function (x, y, z, r) {
    const d = allocDeposit(); if (!d) return null;
    d.active = true; d.x = x; d.z = z; d.y = game.terrain.heightAt(x, z) - 0.4;
    d.target = r; d.s = r * 0.25; d.t = 0; d.hold = rand(5, 9); d.fade = 1.6;
    return d;
  };
  ava.updateDeposits = function (dt) {
    let idx = 0;
    for (const d of deposits) {
      if (!d.active) continue;
      d.t += dt;
      if (d.t < 0.5) d.s = lerp(d.s, d.target, Math.min(1, dt * 6));   // grow as snow piles up
      else if (d.t > 0.5 + d.hold) {                                     // temporary: melt away
        d.s -= dt * (d.target / d.fade);
        if (d.s <= 0.05) { d.active = false; continue; }
      }
      const sy = d.s * 0.32;                                             // flat drift shape
      _pe.set(0, d.t * 0.05, 0); _pq.setFromEuler(_pe);
      _pv.set(d.x, d.y + sy * 0.5, d.z); _ps.set(d.s, Math.max(0.05, sy), d.s * 0.85);
      _pm.compose(_pv, _pq, _ps);
      depMesh.setMatrixAt(idx++, _pm);
    }
    depMesh.count = idx;
    depMesh.instanceMatrix.needsUpdate = true;
  };

  /* ---- warning snowfall: snow shaking loose off the mountain during the
   * rumbling phase (fixed pool of Points, no allocation). Purely visual —
   * the fair-warning tell that precedes the release. */
  const wPos = new Float32Array(WARNSNOW_N * 3);
  const wGeo = new THREE.BufferGeometry();
  wGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
  wGeo.setDrawRange(0, 0);
  const wMat = new THREE.PointsMaterial({ color: 0xf5f9ff, size: 1.7, map: circleTex, transparent: true, opacity: 0.9, depthWrite: false });
  const wPts = new THREE.Points(wGeo, wMat);
  wPts.frustumCulled = false;
  game.scene.add(wPts);
  ava.wPts = wPts;
  const wsnow = [];
  for (let i = 0; i < WARNSNOW_N; i++) wsnow.push({ active: false, x: 0, y: 0, z: 0, vy: 0, ph: 0, t: 0, life: 1 });
  let wsnowCursor = 0;
  function emitWarnSnow(x, y, z) {
    for (let k = 0; k < WARNSNOW_N; k++) {
      const i = (wsnowCursor + k) % WARNSNOW_N;
      const s = wsnow[i];
      if (s.active) continue;
      wsnowCursor = (i + 1) % WARNSNOW_N;
      s.active = true; s.x = x + rand(-3, 3); s.y = y + rand(-2, 2); s.z = z + rand(-3, 3);
      s.vy = -rand(7, 13); s.ph = rand(0, 6.28); s.t = 0; s.life = rand(0.9, 1.6);
      return;
    }
  }
  ava.updateWarnSnow = function (dt, gameT) {
    let n = 0;
    for (const s of wsnow) {
      if (!s.active) continue;
      s.t += dt;
      s.vy -= 6 * dt;
      s.y += s.vy * dt;
      s.x += Math.sin(gameT * 2 + s.ph) * 1.4 * dt;
      const h = game.terrain.heightAt(s.x, s.z);
      if (s.t > s.life || s.y < h) { s.active = false; continue; }
      wPos[n * 3] = s.x; wPos[n * 3 + 1] = s.y; wPos[n * 3 + 2] = s.z;
      n++;
    }
    wGeo.setDrawRange(0, n);
    wGeo.attributes.position.needsUpdate = true;
  };

  const _pm = new THREE.Matrix4(), _pq = new THREE.Quaternion(), _pe = new THREE.Euler(), _pv = new THREE.Vector3(), _ps = new THREE.Vector3();

  /* ---- profile rolling: one size + one flow per trigger, difficulty-biased.
   * Late-run releases lean bigger and faster; early runs stay readable. */
  function rollProfiles() {
    const d = game.difficulty();
    let tot = 0;
    const ws = AVA_SIZES.map(s => {
      const w = s.id === 'large' ? s.w * (1 + 0.9 * d) : (s.id === 'small' ? s.w * (1 - 0.45 * d) : s.w);
      tot += w; return w;
    });
    let r = Math.random() * tot, size = AVA_SIZES[1];
    for (let i = 0; i < AVA_SIZES.length; i++) { r -= ws[i]; if (r <= 0) { size = AVA_SIZES[i]; break; } }
    tot = 0;
    const wf = AVA_FLOWS.map(f => {
      const w = f.id === 'fast' ? f.w * (1 + 0.6 * d) : f.w;
      tot += w; return w;
    });
    r = Math.random() * tot;
    let flow = AVA_FLOWS[0];
    for (let i = 0; i < AVA_FLOWS.length; i++) { r -= wf[i]; if (r <= 0) { flow = AVA_FLOWS[i]; break; } }
    return { size, flow };
  }
  ava.rollProfiles = rollProfiles;   // exposed for tests

  /* Avalanche flow: a narrow release zone at the TOP of the slope, then many
     varied chunks that fall downslope hugging the terrain, stretch as the
     front runs ahead, widen into a fan at the run-out, and settle/fade.
     A powder plume hangs above the flow. Debris blocks tumble inside the mass.
     `opt` carries the rolled size/flow profiles and the harmless flag
     (preliminary warning slides must never hurt the player).
     hug: 1 = cone fall-line (mountain obstacles are NOT in heightAt, so terrain
     snapping would drop the flow to the valley floor instantly), 0 = terrain snap */
  ava.spawnCloud = function (ox, oy, oz, dirX, dirY, dirZ, n, v0, acc, maxV, hug, opt) {
    let c = null;
    for (const k of clouds) if (!k.active) { c = k; break; }
    if (!c) return null;
    const L = Math.sqrt(dirX * dirX + dirY * dirY + dirZ * dirZ) || 1;
    c.dx = dirX / L; c.dy = dirY / L; c.dz = dirZ / L;
    c.hug = hug === 1 ? 1 : 0;
    c.ox0 = ox; c.oy0 = oy; c.oz0 = oz;
    let qx = -c.dz, qz = c.dx;                       // horizontal perpendicular for the lateral fan
    const ql = Math.sqrt(qx * qx + qz * qz) || 1;
    c.px = qx / ql; c.pz = qz / ql;
    /* legacy positional call (no opt): plain cloud, old 6 s life, harmless=false.
       Test harnesses (CTEST/probe) drive spawnCloud directly with v0=acc=0. */
    const size = (opt && opt.size) || null;
    const flow = (opt && opt.flow) || null;
    c.harmless = !!(opt && opt.harmless);
    c.sizeId = size ? size.id : 'medium';
    c.flowId = flow ? flow.id : 'steady';
    c.width = size ? size.width : 1;
    c.plumeK = size ? size.plume : 1;
    c.dangerR = size ? size.dangerR : 10.5;
    c.fog = size ? size.fog : 0.5;
    c.bed = size ? size.bed : 0.75;
    c.depositR = size ? size.depositR : 6.5;
    c.life = (opt && opt.life) || (size ? size.life : 6) * (flow ? flow.lifeM : 1);
    c.releaseDur = size ? 0.45 + size.n / 420 : 0.7;
    c.decelM = flow ? flow.decelM : 1;
    c.active = true; c.t = 0; c.runout = false; c.n = n;
    c.phase = 0;
    c.hx = ox; c.hy = oy; c.hz = oz;
    c.speed = v0; c.acc = acc * (flow ? flow.accM : 1); c.maxV = maxV * (flow ? flow.maxVM : 1);
    c.depT = 0.3; c.knockT = 0;
    c.puffs.length = 0;
    for (let i = 0; i < n; i++) {
      const hf = n > 1 ? i / (n - 1) : 0;                   // 0 = flow front, 1 = release tail
      /* role 0 = fine body snow, 1 = lobe, 2 = occasional larger block near the front,
         3 = ROOTED tail slab (stays joined to the mountain at the release point) */
      const rooted = hf > 0.86 && !c.harmless;
      const role = rooted ? 3 : ((i % 7 === 0 && hf < 0.4) ? 2 : ((i % 3 === 0) ? 1 : 0));
      /* powder crown: 1/3 of the body for medium/large, a thinner 1/4 for small
         flows — the crown VOLUME scales with the rolled size */
      const plume = !rooted && (i % 3 === 0) && (c.plumeK >= 1 || i % 4 !== 3);
      const edge = !rooted && hf < 0.08;                    // the leading edge group
      let size2 = role === 2 ? rand(4.2, 6.2) : role === 1 ? rand(3.2, 5.0) : role === 3 ? rand(3.4, 5.2) : rand(2.3, 4.0);
      if (plume) size2 *= 1.25 * (0.8 + 0.4 * c.plumeK);    // crown puffs are the biggest
      if (edge) size2 *= 1.15;                              // the front reads as a bulge
      c.puffs.push({
        s: rooted ? rand(0, 3) : rand(0, 6),                // distance travelled along the fall path
        sk: rooted ? rand(0.04, 0.1) : edge ? rand(1.08, 1.22) : lerp(1.08, 0.5, hf) * rand(0.92, 1.08),
        off: plume ? rand(4, 8) : rand(1.0, 2.8),           // sit ON the snow surface, not buried in it
        lift: plume ? rand(6, 13) * (0.7 + 0.5 * c.plumeK) : rand(0, 0.5),
        spread: (Math.random() < 0.5 ? -1 : 1) * rand(1.0, 4.6) * (role === 2 ? 1.5 : 1) * (rooted ? 0.7 : 1) * c.width,
        size: size2,
        ja: rand(0.3, 0.8), jf: rand(1.1, 2.6), jp: rand(0, 6.28),
        sx: rand(-0.8, 0.8), sy: rand(-0.8, 0.8), sz: rand(-0.8, 0.8),
        rooted, role, plume, edge,
        rootS: rooted ? rand(2, 14) : 0,                    // rooted band depth below the release
        lag: plume ? rand(0.55, 0.85) : 1,                  // powder crown trails the head
      });
    }
    return c;
  };

  /* hazard envelope helper: swept ship samples vs the flow's danger spheres.
     Radii grow with the flow age so the envelope tracks the widening,
     thickening cloud instead of a fixed small sphere. */
  function cloudHazard(c) {
    const state = game.state;
    const ship = game.sleigh.shipGroup.position;
    const hR = c.dangerR + 5 * Math.min(1, c.t / 1.6) + (c.runout ? 6 : 0);
    for (let s = 0; s < 3; s++) {
      const t = s === 0 ? 1 : (s === 1 ? 0.5 : 0);
      const sx = game.shipPX + (ship.x - game.shipPX) * t, sy = game.shipPY + (ship.y - game.shipPY) * t, sz = game.shipPZ + (ship.z - game.shipPZ) * t;
      const ax = sx - c.hx, ay = sy - c.hy, az = sz - c.hz;
      if (ax * ax + ay * ay + az * az < hR * hR) { ava.hit('flow'); return; }
      const mx = sx - (c.hx - c.dx * 22), my = sy - (c.hy - c.dy * 22), mz = sz - (c.hz - c.dz * 22);
      const mR = hR * 0.75;
      if (mx * mx + my * my + mz * mz < mR * mR) { ava.hit('flow'); return; }
      if (c.runout) {
        const fx = sx - c.hx, fz = sz - c.hz, fR = hR + 5;
        if (fx * fx + fz * fz < fR * fR && sy < game.terrain.heightAt(c.hx, c.hz) + 13) { ava.hit('flow'); return; }
      }
    }
  }

  ava.updateClouds = function (dt, ts) {
    const d = dt * ts;
    let idx = 0;
    let bedPull = 0;
    ava.visibility.fogPull = 0;
    for (const c of clouds) {
      if (!c.active) continue;
      c.t += d;
      if (c.t >= c.life) { c.active = false; continue; }
      /* ---- phase machine: release -> flow -> runout -> settle ---- */
      if (c.phase === 0 && c.t >= c.releaseDur) c.phase = 1;
      c.speed = Math.min(c.speed + c.acc * d, c.maxV);
      if (c.phase === 3) c.speed *= Math.exp(-d * 3.0);   // the mass stalls as it settles
      c.hx += c.dx * c.speed * d; c.hy += c.dy * c.speed * d; c.hz += c.dz * c.speed * d;
      const floor = game.terrain.heightAt(c.hx, c.hz) + 2.2;
      if (c.hy < floor) {
        c.hy = floor;
        if (!c.runout) { c.runout = true; c.phase = 2; }
        /* runout: gradual deceleration (flow profile scales the decay rate) */
        c.speed *= Math.exp(-d * 2.0 * c.decelM);
        /* dropping snow where the flow slows: temporary drifts pile up */
        if (!c.harmless) {
          c.depT -= d;
          if (c.depT <= 0) { ava.spawnDeposit(c.hx, c.hy, c.hz, c.depositR * rand(0.6, 1.05)); c.depT = rand(0.28, 0.5); }
        }
      }
      if (c.phase === 2 && (c.speed < 9 || c.t > c.life * 0.72)) {
        c.phase = 3; c.settleT = c.t;
        if (!c.harmless) ava.spawnDeposit(c.hx, c.hy, c.hz, c.depositR * 1.15);   // the final toe of the flow
      }
      /* hazard envelope: the flowing mass itself hurts the sleigh — front,
         mid-body and the run-out fan all count. Preliminary warning slides
         are harmless by design. */
      if (!c.harmless && game.state.mode === 'playing') cloudHazard(c);
      /* environmental interaction: the flow knocks loose hanging icicles,
         peak debris and ledge pines within reach (existing faller mechanics —
         recycled obstacles simply fall and shatter as before) */
      if (!c.harmless && c.phase >= 1) {
        c.knockT -= d;
        if (c.knockT <= 0) {
          c.knockT = 0.12;
          for (const o of game.obstacles.list) {
            if (!o.active || !o.fall || o.fall.st !== 0) continue;
            const kdx = o.mesh.position.x - c.hx, kdz = o.mesh.position.z - c.hz;
            if (kdx * kdx + kdz * kdz < 400 && Math.abs(o.mesh.position.y - c.hy) < 34) {
              o.fall.st = 1; o.fall.vy = -5;
            }
          }
        }
      }
      const fade = c.t > c.life - 1.6 ? Math.max(0, (c.life - c.t) / 1.6) : 1;
      const settle = c.phase === 3 ? Math.min(1, Math.max(0, (c.t - c.settleT) / 1.2)) : 0;
      /* audio bed + fog pull: nearest active flow drives the environment */
      {
        const ship = game.sleigh.shipGroup.position;
        const ddx = ship.x - c.hx, ddy = ship.y - c.hy, ddz = ship.z - c.hz;
        const dist = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
        const near = Math.max(0, 1 - dist / 160);
        const pull = c.fog * near * fade * (c.harmless ? 0.3 : 1);
        if (pull > ava.visibility.fogPull) ava.visibility.fogPull = pull;
        const bed = c.bed * near * fade;
        if (bed > bedPull) bedPull = bed;
      }
      for (const p of c.puffs) {
        if (idx >= PUFF_CAP) break;
        p.s += c.speed * p.sk * p.lag * d;                  // fall along the slope path (crown trails)
        /* fan widens downslope + run-out; large profiles fan wider */
        const fanW = (0.9 + 0.55 * c.width) * (1 + (0.9 + 0.5 * c.width) * Math.min(1, p.s / 60)) + (c.runout ? 1.4 * c.width : 0) + (c.phase === 3 ? settle * 1.5 * c.width : 0);
        let px, pz, lineY;
        if (p.rooted) {
          /* the slab stays JOINED to the mountain: tail puffs creep a little
             down the fall line from the release point and wobble in place */
          const rs = p.rootS + p.s * 0.2;
          px = c.ox0 + c.dx * rs + c.px * p.spread * (0.6 + fanW * 0.4) + Math.sin(game.gameT * p.jf + p.jp) * p.ja * 0.6;
          pz = c.oz0 + c.dz * rs + c.pz * p.spread * (0.6 + fanW * 0.4) + Math.sin(game.gameT * p.jf * 1.15 + p.jp * 0.6) * p.ja * 0.6;
          lineY = c.hug === 1 ? c.oy0 + c.dy * rs : game.terrain.heightAt(px, pz);
        } else {
          px = c.hx + c.px * p.spread * fanW + Math.sin(game.gameT * p.jf + p.jp) * p.ja;
          pz = c.hz + c.pz * p.spread * fanW + Math.sin(game.gameT * p.jf * 1.15 + p.jp * 0.6) * p.ja;
          /* cone flows ride the fall line from the release down to the floor;
             terrain flows snap to the snow surface — either way top -> bottom */
          lineY = c.hug === 1 ? c.oy0 + c.dy * p.s : game.terrain.heightAt(px, pz);
        }
        const ground = game.terrain.heightAt(px, pz);
        const liftK = c.phase === 3 ? (1 - settle * 0.85) : Math.min(c.t, 4) * 0.45;
        const py = Math.max(lineY, ground) + p.off * (c.phase === 3 ? (1 - settle * 0.7) : 1)
                   + p.lift * liftK + Math.sin(game.gameT * p.jf * 0.8 + p.jp * 1.7) * p.ja * 0.5;
        /* settle phase: puffs flatten into the snow as the mass stalls */
        const sq = c.phase === 3 ? lerp(1, 0.3, settle) : 0.8;
        const s = p.size * fade * (1 + 0.6 * Math.min(1, c.t / 2.2)) * (c.phase === 3 ? lerp(1, 1.25, settle) : 1);
        if (s <= 0.05) continue;
        _pe.set(c.t * p.sx + p.jp, c.t * p.sy, c.t * p.sz); _pq.setFromEuler(_pe);
        _pv.set(px, py, pz); _ps.set(s, s * sq, s);
        _pm.compose(_pv, _pq, _ps);
        puffMesh.setMatrixAt(idx++, _pm);
      }
    }
    puffMesh.count = idx;
    puffMesh.instanceMatrix.needsUpdate = true;
    ava.visibility.dust = Math.min(0.22, bedPull * 0.25);
    /* the rumbling warning itself also thickens the air a little */
    if (ava.visibility.warnBed > 0) ava.visibility.fogPull = Math.max(ava.visibility.fogPull, ava.visibility.warnBed * 0.3);
    if (game.audio.setAvaBed) game.audio.setAvaBed(Math.max(bedPull, ava.visibility.warnBed));
  };

  /* The five most recent presents burst out of the sleigh on EVERY side: staggered
     in a cascade, launched radially with an upward pop, tumbling as they arc onto
     the snow below, bouncing once with a powder puff, then settling and fading. */
  ava.spawnLostGifts = function (types) {
    const n = types.length;
    let i = 0;
    for (const g of lostGifts) {
      if (i >= n) break;
      if (g.active) continue;
      const ti = types[i];
      const gt = GIFT_TYPES[ti];
      if (gt.star) { g.mesh.geometry = starGeo; g.mesh.material = game.materials.starMat; }
      else { g.mesh.geometry = giftGeos[ti]; g.mesh.material = game.materials.giftMat; }
      const a = (i / n) * Math.PI * 2 + rand(-0.45, 0.45);   // spread around the full circle
      const rr = rand(3.0, 6.0);
      g.active = true; g.t = 0; g.delay = i * 0.06; g.bounced = false; g.rest = false; g.restT = 0;
      g.baseS = rand(0.85, 1.05);
      g.mesh.visible = g.delay <= 0; g.glow.visible = g.delay <= 0;   // i=0 has delay 0: must show at once
      g.mesh.scale.setScalar(g.baseS);
      g.mesh.position.set(game.sleigh.shipGroup.position.x + Math.cos(a) * rr,
        game.sleigh.shipGroup.position.y + rand(2.5, 4.5),
        game.sleigh.shipGroup.position.z + Math.sin(a) * rr * 0.85 + 1.6);
      const sp = rand(9, 16);
      g.vx = Math.cos(a) * sp;
      g.vz = Math.sin(a) * sp * 0.7 + rand(4, 9);          // drift behind the fleeing sleigh
      g.vy = rand(7, 11);
      g.rx = rand(-9, 9); g.ry = rand(-9, 9); g.rz = rand(-9, 9);
      g.mesh.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
      i++;
    }
  };

  ava.updateLostGifts = function (dt) {
    for (const g of lostGifts) {
      if (!g.active) continue;
      if (g.delay > 0) { g.delay -= dt; if (g.delay > 0) continue; g.mesh.visible = true; g.glow.visible = true; }
      g.t += dt;
      if (g.rest) {
        const s = Math.max(0, 1 - (g.t - g.restT) / 0.7);
        g.mesh.scale.setScalar(g.baseS * s);
        if (s <= 0) { g.active = false; g.mesh.visible = false; }
        continue;
      }
      g.vy -= 16 * dt;
      const drag = Math.pow(0.985, dt * 60);
      g.vx *= drag; g.vz *= drag;
      const m = g.mesh.position;
      m.x += g.vx * dt; m.y += g.vy * dt; m.z += g.vz * dt;
      g.mesh.rotation.x += g.rx * dt; g.mesh.rotation.y += g.ry * dt; g.mesh.rotation.z += g.rz * dt;
      const h = game.terrain.heightAt(m.x, m.z);
      if (m.y <= h + 0.45 && g.vy < 0) {
        if (!g.bounced) {
          g.bounced = true;
          game.fx.burstAt(m, 0xf5f8ff, 12, 6.5);             // powder puff on impact
          g.vy = -g.vy * 0.34; g.vx *= 0.55; g.vz *= 0.55;
          g.rx *= 0.45; g.ry *= 0.45; g.rz *= 0.45;
          m.y = h + 0.45;
        } else {
          g.rest = true; g.restT = g.t; m.y = h + 0.4;      // settle into the snow
          g.rx = 0; g.ry = 0; g.rz = 0;
        }
      }
      if (g.t > 5 || m.y < h - 3) { g.active = false; g.mesh.visible = false; }
    }
  };

  /* ---- shared trigger plumbing: profile roll, boulder load, storm gifts ---- */
  const warnZone = { active: false, x: 0, y: 0, z: 0, dirX: 0, dirZ: 0 };
  ava.warnZone = warnZone;
  ava.visibility = { fogPull: 0, dust: 0, warnBed: 0 };

  function launchBoulders(ox, oy, oz, baseA, size, count) {
    for (let i = 0; i < count; i++) {
      const b = allocBoulder(); if (!b) break;
      const a = baseA + rand(-0.7, 0.7);
      const r = rand(size.bR0, size.bR1);
      b.r = r; b.baseS = 1;
      b.mesh.scale.setScalar(r);
      b.mesh.position.set(ox + Math.cos(a) * rand(2, 8), oy + rand(-2, 4), oz + Math.sin(a) * rand(2, 8));
      b.mesh.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
      const va = a + rand(-0.35, 0.35), sp = rand(26, 44) * (0.85 + 0.3 * size.width);
      b.vx = Math.cos(va) * sp; b.vz = Math.sin(va) * sp; b.vy = -rand(8, 16);
      b.spinX = rand(-5, 5); b.spinY = rand(-5, 5); b.spinZ = rand(-5, 5);
      b.delay = i * rand(0.05, 0.16); b.t = 0; b.active = true;
      b.bounce = 0; b.rest = false; b.restT = 0; b.debrisLife = 2.5 + r * 1.2;   // big boulders linger as debris
      b.mesh.visible = b.delay <= 0;
      game.state.avaRolled++;
    }
  }

  /* F10: storm-charged presents scatter along the FLOW PATH — the risk pays,
     and the payout sits where the debris field will be, not at random. */
  function scatterStormGifts(ox, oy, oz, dirX, dirZ, size) {
    const L = Math.sqrt(dirX * dirX + dirZ * dirZ) || 1;
    const fx = dirX / L, fz = dirZ / L;
    const qx = -fz, qz = fx;
    for (let i = 0; i < size.gifts; i++) {
      const p = game.collectibles.allocPresent(); if (!p) break;
      const dist = rand(16, 55) * (0.7 + 0.5 * size.width);
      const lat = rand(-1, 1) * 14 * size.width;
      const sx = ox + fx * dist + qx * lat, sz = oz + fz * dist + qz * lat;
      const sy = Math.max(rand(14, 40), game.terrain.heightAt(sx, sz) + 9);
      game.collectibles.setPresent(p, game.collectibles.pickGiftType(), sx, sy, sz, true);
    }
  }

  function sizeToast(size, flow) {
    let t;
    if (size.id === 'small') t = '❄️ A small avalanche breaks loose!';
    else if (size.id === 'large') t = '❄️ LARGE AVALANCHE! The whole flank lets go!';
    else t = '❄️ AVALANCHE!';
    if (flow.id === 'fast') t += ' It races down fast!';
    else if (flow.id === 'longrun') t += ' And it keeps coming…';
    return t;
  }

  /* snow boulders shed from the flank facing the sleigh, staggered in time,
     inside a thick billowing powder cloud that fans out down the slope.
     Triggers demand real speed (boost or high world speed) but settle into a
     steady cadence so boosted runs see frequent, readable events. */
  ava.trigger = function (o) {
    const state = game.state;
    state.avNearT = 0;
    state.avNeed = rand(2.2, 3.8);    // exposure need — boosted runs trigger often
    state.avCooldown = rand(8, 13);   // cooldown between releases
    state.avaSpawned++; state.avWarned = false;
    warnZone.active = false;
    state.avWarnLvl = 0;
    const { size, flow } = rollProfiles();
    state.avaLastSize = size.id; state.avaLastFlow = flow.id;
    const cy = o.mesh.position.y;
    const dx = game.sleigh.shipGroup.position.x - o.mesh.position.x, dz = game.sleigh.shipGroup.position.z - o.mesh.position.z;
    const baseA = Math.atan2(dz, dx);
    /* release zone at the TOP of the flank (near the ridge), flow falls to the bottom;
       the release AREA scales with the rolled size */
    const oy = cy + rand(26, 40);
    const sr = (0.36 * (50 - (oy - cy)) + 2) * (0.75 + 0.45 * size.width);
    const rx = o.mesh.position.x + Math.cos(baseA) * sr, rz = o.mesh.position.z + Math.sin(baseA) * sr;
    const ddx = Math.cos(baseA) * 0.55, ddz = Math.sin(baseA) * 0.55;
    ava.spawnCloud(rx, oy, rz, ddx, -1.9, ddz,
      size.n + ((Math.random() * (size.n * 0.25)) | 0), size.v0, size.acc, size.maxV, 1, { size, flow });
    launchBoulders(rx, oy, rz, baseA, size, size.bMin + ((Math.random() * (size.bMax - size.bMin + 1)) | 0));
    scatterStormGifts(rx, oy, rz, ddx, ddz, size);
    game.audio.sfx.ava(0.8 + 0.4 * size.width);
    game.feedback.toast(sizeToast(size, flow));
    state.shake = Math.max(state.shake, 0.35 + 0.25 * size.width);
  };

  /* the big side mountains let go too: a slab slides off a steep terrain flank,
     fans across the valley floor and tumbles debris downslope.
     `forceSize` (2026-12-21 environment pass) lets the environmental-event
     system pin a size profile (e.g. a fair, bounded "small avalanche") instead
     of rolling one; omitted keeps the original weighted roll. */
  ava.triggerSide = function (px, pz, forceSize) {
    const state = game.state;
    state.avNearT = 0;
    state.avNeed = rand(2.2, 3.8);
    state.avCooldown = rand(9, 15);
    state.avaSpawned++; state.avWarned = false;
    warnZone.active = false;
    state.avWarnLvl = 0;
    let size, flow;
    if (forceSize) {
      size = AVA_SIZES.find(s => s.id === forceSize) || AVA_SIZES[0];
      flow = AVA_FLOWS[0];
    } else ({ size, flow } = rollProfiles());
    state.avaLastSize = size.id; state.avaLastFlow = flow.id;
    const sgn = px >= 0 ? 1 : -1;
    /* release AHEAD of the sleigh so the flow sweeps the lane in front of it
       (2026-12-19: release on the new wall face, 48-72 out, not over the ridge) */
    const ox = sgn * rand(48, 72), oz = pz - rand(30, 110);
    /* release high on the flank — the slab NEVER starts at the bottom of the slope */
    const oy = game.terrain.heightAt(ox, oz) + rand(6, 18);
    const e = 6;
    const gx = (game.terrain.heightAt(ox + e, oz) - game.terrain.heightAt(ox - e, oz)) / (2 * e);
    const gz = (game.terrain.heightAt(ox, oz + e) - game.terrain.heightAt(ox, oz - e)) / (2 * e);
    /* steepest descent, biased toward the valley so the flow sweeps the flight lane;
       fast enough that the flow hugs the slope and races down it */
    const dx = -gx - sgn * 0.25, dy = -2.4, dz = -gz;
    ava.spawnCloud(ox, oy, oz, dx, dy, dz,
      size.n + ((Math.random() * (size.n * 0.25)) | 0), size.v0, size.acc, size.maxV, 0, { size, flow });
    const L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    launchBoulders(ox, oy + rand(0, 4), oz, Math.atan2(dz, dx), size, size.bMin + ((Math.random() * (size.bMax - size.bMin + 1)) | 0));
    scatterStormGifts(ox, oy, oz, dx / L, dz / L, size);
    game.audio.sfx.ava(0.8 + 0.4 * size.width);
    game.feedback.toast(sizeToast(size, flow));
    state.shake = Math.max(state.shake, 0.35 + 0.25 * size.width);
  };

  ava.updateBoulders = function (dt, ts, attract) {
    const state = game.state;
    const col = game.colliders;
    const ghost = state.ghostT > 0;
    for (const b of boulders) {
      if (!b.active) continue;
      if (b.delay > 0) { b.delay -= dt; if (b.delay > 0) continue; b.mesh.visible = true; }
      b.t += dt;
      /* resting debris: a boulder that spent its energy sits in the snow,
         then sinks/fades away — lingering debris, bounded by the pool */
      if (b.rest) {
        b.restT += dt;
        const k = Math.max(0, 1 - b.restT / b.debrisLife);
        b.mesh.scale.setScalar(b.r * (0.35 + 0.65 * k));
        b.mesh.position.y -= dt * 0.35 * (1 - k);          // settling into the drift
        if (k <= 0.02) { b.active = false; b.mesh.visible = false; }
        continue;
      }
      b.vy -= 24 * dt * ts;
      const p = b.mesh.position;
      const x0 = p.x, y0 = p.y, z0 = p.z;
      const x1 = x0 + b.vx * dt * ts, y1 = y0 + b.vy * dt * ts, z1 = z0 + b.vz * dt * ts;
      let hit = false;
      if (!ghost && !attract) {
        /* sweep BOTH bodies: the boulder along its own path AND the ship's
           hitboxes along their frame displacement, so fast motion never tunnels */
        for (let s = 2; s >= 0 && !hit; s--) {
          const t = s / 2;
          const bx = x0 + (x1 - x0) * t, by = y0 + (y1 - y0) * t, bz = z0 + (z1 - z0) * t;
          for (let i = 0; i < SH_SPH_N; i++) {
            const sx = col.shSphPrev[i * 4] + (col.shSphCur[i * 4] - col.shSphPrev[i * 4]) * t;
            const sy = col.shSphPrev[i * 4 + 1] + (col.shSphCur[i * 4 + 1] - col.shSphPrev[i * 4 + 1]) * t;
            const sz = col.shSphPrev[i * 4 + 2] + (col.shSphCur[i * 4 + 2] - col.shSphPrev[i * 4 + 2]) * t;
            const dx = bx - sx, dy = by - sy, dz = bz - sz;
            const rr = b.r + col.shSphCur[i * 4 + 3];
            if (dx * dx + dy * dy + dz * dz <= rr * rr) { hit = true; break; }
          }
          if (!hit) for (let i = 0; i < SH_OBB_N; i++) {
            const bb = i * 9;
            const cx = col.shObbPrev[i * 3] + (col.shObbCur[i * 3] - col.shObbPrev[i * 3]) * t;
            const cy = col.shObbPrev[i * 3 + 1] + (col.shObbCur[i * 3 + 1] - col.shObbPrev[i * 3 + 1]) * t;
            const cz = col.shObbPrev[i * 3 + 2] + (col.shObbCur[i * 3 + 2] - col.shObbPrev[i * 3 + 2]) * t;
            if (sphObbHit(bx, by, bz, b.r, cx, cy, cz,
              col.shObbAxes[bb], col.shObbAxes[bb + 1], col.shObbAxes[bb + 2], col.shObbAxes[bb + 3], col.shObbAxes[bb + 4], col.shObbAxes[bb + 5],
              col.shObbAxes[bb + 6], col.shObbAxes[bb + 7], col.shObbAxes[bb + 8],
              col.shipObbDefs[i].hx, col.shipObbDefs[i].hy, col.shipObbDefs[i].hz)) { hit = true; break; }
          }
          if (!hit) for (let idx = 0; idx < 2 * DE_OBB_N; idx++) {
            const ab = idx * 9, hb = idx * 3;
            const cx = col.deObbPrev[idx * 3] + (col.deObbCur[idx * 3] - col.deObbPrev[idx * 3]) * t;
            const cy = col.deObbPrev[idx * 3 + 1] + (col.deObbCur[idx * 3 + 1] - col.deObbPrev[idx * 3 + 1]) * t;
            const cz = col.deObbPrev[idx * 3 + 2] + (col.deObbCur[idx * 3 + 2] - col.deObbPrev[idx * 3 + 2]) * t;
            if (sphObbHit(bx, by, bz, b.r, cx, cy, cz,
              col.deObbAxes[ab], col.deObbAxes[ab + 1], col.deObbAxes[ab + 2], col.deObbAxes[ab + 3], col.deObbAxes[ab + 4], col.deObbAxes[ab + 5],
              col.deObbAxes[ab + 6], col.deObbAxes[ab + 7], col.deObbAxes[ab + 8],
              col.deObbHalf[hb], col.deObbHalf[hb + 1], col.deObbHalf[hb + 2])) { hit = true; break; }
          }
        }
      }
      p.set(x1, y1, z1);
      b.mesh.rotation.x += b.spinX * dt * ts; b.mesh.rotation.y += b.spinY * dt * ts; b.mesh.rotation.z += b.spinZ * dt * ts;
      if (hit) {
        ava.hit('boulder');
        game.fx.burstAt(p, 0xeef5ff, 18, 10);
        b.active = false; b.mesh.visible = false;
        continue;
      }
      const h = game.terrain.heightAt(p.x, p.z);
      if (p.y < h + b.r * 0.45) {
        /* terrain interaction: a fast boulder BOUNCES once (kicking up powder),
           then spends its energy and rests as lingering debris */
        const impact = Math.abs(b.vy) + Math.abs(b.vx) + Math.abs(b.vz);
        /* boulder impact audio (2026-12-23): a deep thud scaled by impact
           energy — throttled inside the audio module so a whole volley of
           boulders never stacks into a wall of noise */
        game.audio.sfx.boulderThud(impact / 45);
        if (b.bounce < 1 && impact > 15) {
          b.bounce++;
          p.y = h + b.r * 0.45;
          b.vy = -b.vy * 0.32; b.vx *= 0.55; b.vz *= 0.55;
          b.spinX *= 0.5; b.spinY *= 0.5; b.spinZ *= 0.5;
          game.fx.burstAt(p, 0xeef5ff, 10, 8);
        } else {
          b.rest = true; b.restT = 0;
          p.y = h + b.r * 0.3;
          ava.spawnDeposit(p.x, p.y, p.z, b.r * 1.7);       // the debris sits in its own drift
          game.fx.burstAt(p, 0xeef5ff, 8, 6);
        }
        continue;
      }
      if (b.t > 9 || p.z > game.sleigh.shipGroup.position.z + 50) {
        if (p.y < h + b.r * 0.45) game.fx.burstAt(p, 0xeef5ff, 14, 9);
        b.active = false; b.mesh.visible = false;
      }
    }
  };

  ava.hit = function avalancheHit(source) {
    const state = game.state;
    source = source || 'flow';
    /* AUDIT FIX (2026-12-20, N3): mark the episode dirty on ANY contact, BEFORE the
       immunity/god early-returns — ghost or invulnerable flight through the flow
       used to keep the episode "clean" and still collect the +100 escape bonus,
       contradicting "any contact voids it". God mode stays exempt so debug/CTEST
       runs are unaffected. */
    if (state.mode === 'playing' && !game.godMode) state.avaEpHit = true;
    if (game.godMode) return;
    if (state.mode !== 'playing') return;
    if (state.invulnT > 0 || state.ghostT > 0) return;
    state.avaEpHit = true;   // touched the flow: shield or hearts, the episode is no longer clean
    const ship = game.sleigh.shipGroup.position;
    if (state.shieldT > 0) {
      state.shieldT = 0; state.invulnT = 1.0;
      game.audio.sfx.shield(); game.fx.burstAt(ship, 0xffd75e, 30, 12);
      state.shake = Math.max(state.shake, 0.5);
      game.feedback.toast(source === 'boulder' ? '🛡️ shield deflected the boulder!' : '🛡️ shield absorbed the avalanche!');
      return;
    }
    const lost = game.scoring.loseRecentGifts(5);
    state.avaHits++;
    state.lives--; state.invulnT = 2.5;
    state.shake = Math.max(state.shake, source === 'boulder' ? 1.0 : 1.2);
    game.feedback.flash(); game.audio.sfx.crash();
    game.fx.burstAt(ship, 0xf5f8ff, 34, 13);
    /* readable damage feedback: world popup + heart pop + source-specific toast */
    game.feedback.popup(ship, '−1 ♥', '#ff6a5e');
    game.feedback.heartPop();
    let msg = source === 'boulder' ? '🪨 STRUCK BY AVALANCHE DEBRIS! −1❤' : '❄️ CAUGHT IN THE FLOW! −1❤';
    if (lost.types.length) {
      msg += ' · ' + lost.types.length + ' presents lost (−' + lost.points + ')';
      game.feedback.popup(ship, '−' + lost.points + ' ❄', '#9fd8ff');
      ava.spawnLostGifts(lost.types);
    }
    game.feedback.toast(msg);
    if (state.lives <= 0) game.gameOver();
  };

  /* avalanche: exposure near a mountain flank — or hugging a steep side-mountain
     face — while flying fast. Called from the game update loop (non-attract).
     The warning phase escalates in three levels so the player always gets a
     fair, readable chance to react before the slab lets go. */
  ava.updateExposure = function (dt, px, py, pz) {
    const state = game.state;
    /* the rumble bed follows the current warning level every frame */
    ava.visibility.warnBed = state.avWarnLvl >= 2 ? 0.25 + 0.15 * state.avWarnLvl : 0;
    if (state.avCooldown > 0) state.avCooldown -= dt;
    if (state.avForce) {
      let m = null;
      for (const o of game.obstacles.list) if (o.active && o.mesh.geometry === mountainGeo) { m = o; break; }
      if (m) { ava.trigger(m); state.avForce = false; }
    } else {
      let near = false, mo = null, fromAhead = false;
      for (const o of game.obstacles.list) {
        if (!o.active || o.mesh.geometry !== mountainGeo) continue;
        const dx = px - o.mesh.position.x, dz = pz - o.mesh.position.z;
        if (dx * dx + dz * dz < 2304 && py < o.mesh.position.y + 44) { near = true; mo = o; break; }
        /* exposure also builds while the flank is still AHEAD of the sleigh
           (forward = -z), so the slab lets go in front and the fan sweeps the
           lane before the player arrives, instead of trailing behind it */
        if (!near && dz > 25 && dz < 200 && dx * dx < 3600 && py < o.mesh.position.y + 60) { near = true; mo = o; fromAhead = true; break; }
      }
      /* the side terrain mountains can let go too: close to a steep flank
         (2026-12-19: sample the new wall ramp 50→62 instead of the old 66→78) */
      let sideNear = false;
      if (!near && Math.abs(px) > 34) {
        const sgn = px >= 0 ? 1 : -1;
        const fh = game.terrain.heightAt(sgn * 56, pz);
        if (py < fh + 45) {
          const e = 6;
          const gx = (game.terrain.heightAt(sgn * 62, pz) - game.terrain.heightAt(sgn * 50, pz)) / 12;
          const gz = (game.terrain.heightAt(sgn * 56, pz + e) - game.terrain.heightAt(sgn * 56, pz - e)) / (2 * e);
          if (gx * gx + gz * gz > 0.42) sideNear = true;
        }
      }
      /* the snow only lets go at REAL speed: boost, or a high world speed that
         ramps in over the run. Slow cruising never triggers an avalanche. */
      const fast = state.boosting || state.worldSpeed >= lerp(96, 150, game.difficulty());
      if ((near || sideNear) && fast && state.avCooldown <= 0) {
        /* slow exposure build: rate scales with world speed so exposure-per-pass
           stays speed-independent, but the need is long — avalanches stay rare */
        state.avNearT += dt * state.worldSpeed * (fromAhead ? 0.030 : 0.020) * (state.boosting ? 1.35 : 1);
        const prog = state.avNearT / state.avNeed;
        /* ---- escalating warning: three levels, each with its own tell ---- */
        let lvl = 0;
        if (prog >= AVA_WARN.lvl3) lvl = 3;
        else if (prog >= AVA_WARN.lvl2) lvl = 2;
        else if (prog >= AVA_WARN.lvl1) lvl = 1;
        if (lvl !== state.avWarnLvl) {
          const up = lvl > state.avWarnLvl;
          state.avWarnLvl = lvl;
          state.avWarned = lvl >= 1;
          if (up && lvl >= 1) {
            /* remember WHERE the rumble is coming from for the tells:
               warnZone.dir points FROM the ship TO the hazard source */
            if (mo) {
              warnZone.active = true;
              warnZone.x = mo.mesh.position.x; warnZone.y = mo.mesh.position.y + 30; warnZone.z = mo.mesh.position.z;
              warnZone.dirX = mo.mesh.position.x - px; warnZone.dirZ = mo.mesh.position.z - pz;
            } else if (sideNear) {
              const sgn = px >= 0 ? 1 : -1;
              warnZone.active = true;
              warnZone.x = sgn * 58; warnZone.y = game.terrain.heightAt(sgn * 58, pz) + 12; warnZone.z = pz;
              warnZone.dirX = sgn; warnZone.dirZ = 0;
            }
            game.audio.sfx.rumble(lvl);
            if (lvl === 1) {
              game.feedback.toast('❄️ the mountainside rumbles…');
            } else if (lvl === 2) {
              /* directional warning + snow shaking loose + a harmless
                 preliminary slide so the player reads the direction */
              let side;
              if (fromAhead) side = 'ahead';
              else if (mo) side = (mo.mesh.position.x - px > 12) ? 'to your right' : (mo.mesh.position.x - px < -12) ? 'to your left' : 'above you';
              else side = (px >= 0) ? 'to your right' : 'to your left';
              game.feedback.toast('❄️ the mountainside ' + side + ' rumbles… snow is shaking loose!');
              if (mo) game.feedback.popup({ x: warnZone.x, y: warnZone.y, z: warnZone.z }, '❄', '#cfe8ff');
              /* the preliminary slide falls the SAME way the real slab will:
                 downslope, from the source toward the flight lane */
              const L = Math.sqrt(warnZone.dirX * warnZone.dirX + warnZone.dirZ * warnZone.dirZ) || 1;
              const pdx = -warnZone.dirX / L, pdz = -warnZone.dirZ / L;
              const pre = ava.spawnCloud(warnZone.x, warnZone.y + 14, warnZone.z, pdx, -1.6, pdz,
                26, 26, 40, 70, mo ? 1 : 0, {
                  size: { id: 'small', width: 0.5, plume: 0.5, n: 26, dangerR: 8.5, fog: 0.32, bed: 0.55, depositR: 4.5, life: 3.4 },
                  flow: { id: 'steady', accM: 1, maxVM: 1, lifeM: 1, decelM: 1 },
                  harmless: true, life: 3.4,
                });
              if (!pre) { /* pool full: the rumble + snowfall still tell the story */ }
            } else if (lvl === 3) {
              game.audio.sfx.rumble(3);
              game.feedback.toast('❄️ THE MOUNTAIN IS BREAKING APART — MOVE!');
            }
          }
        }
        /* warning snowfall: snow shakes loose off the flank while rumbling */
        if (lvl >= 2 && warnZone.active) {
          const rate = lvl === 3 ? 5 : 3;
          for (let i = 0; i < rate; i++) if (Math.random() < 0.75) emitWarnSnow(warnZone.x + rand(-10, 10), warnZone.y + rand(6, 20), warnZone.z + rand(-10, 10));
        }
        if (state.avNearT >= state.avNeed) { if (mo) ava.trigger(mo); else ava.triggerSide(px, pz); }
      } else if (state.avNearT > 0) {
        state.avNearT = Math.max(0, state.avNearT - dt * 1.5);
        if (state.avNearT === 0) { state.avWarned = false; state.avWarnLvl = 0; warnZone.active = false; ava.visibility.warnBed = 0; }
      } else if (state.avWarnLvl !== 0) {
        state.avWarnLvl = 0; warnZone.active = false; ava.visibility.warnBed = 0;
      }
    }
  };

  ava.reset = function () {
    for (const b of boulders) { b.active = false; b.mesh.visible = false; b.rest = false; b.bounce = 0; }
    for (const g of lostGifts) { g.active = false; g.mesh.visible = false; }
    for (const c of clouds) { c.active = false; }
    for (const d of deposits) d.active = false;
    for (const s of wsnow) s.active = false;
    wGeo.setDrawRange(0, 0);
    puffMesh.count = 0;
    depMesh.count = 0;
    warnZone.active = false;
    ava.visibility.fogPull = 0; ava.visibility.dust = 0; ava.visibility.warnBed = 0;
    if (game.audio.setAvaBed) game.audio.setAvaBed(0);
  };

  return ava;
}