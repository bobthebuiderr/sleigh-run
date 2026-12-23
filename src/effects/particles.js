/* ================= particles & boost trail =================
 * Fixed-cap ring-buffer particle systems (trail / sparks / fireworks) plus the
 * green aurora ribbon that trails the sleigh while boosting (F11/F5).
 * Moved verbatim from the original single-file implementation.
 *
 * LRN-20261214-007: the ribbon uses NormalBlending with per-vertex alpha —
 * additive trails wash out over the bright snow valley. Do not "simplify". */
import * as THREE from 'three';
import { rand } from '../core/utils.js';
import { FW_COLORS } from '../core/config.js';
import { circleTex } from './textures.js';

export function createParticles(game) {
  const fx = {};

  function makeSys(cap, size, grav, drag) {
    const pos = new Float32Array(cap * 3), col = new Float32Array(cap * 3), base = new Float32Array(cap * 3),
      vel = new Float32Array(cap * 3), life = new Float32Array(cap), maxL = new Float32Array(cap);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({ size, map: circleTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, fog: false });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    game.scene.add(pts);
    let cursor = 0;
    return {
      emit(x, y, z, vx, vy, vz, r, g, b, lifeS) {
        /* reduced particle effects (accessibility, 2026-12-23): every emitter
           thins uniformly — trails, sparks, fireworks and powder all scale
           together, so the setting can never leave one system untouched */
        if (game.settings && game.settings.reduceParticles && Math.random() > 0.45) return;
        const i = cursor; cursor = (cursor + 1) % cap;
        pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
        vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
        base[i * 3] = r; base[i * 3 + 1] = g; base[i * 3 + 2] = b;
        life[i] = lifeS; maxL[i] = lifeS;
        col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
      },
      update(dt) {
        for (let i = 0; i < cap; i++) {
          if (life[i] <= 0) continue;
          life[i] -= dt;
          if (life[i] <= 0) { col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0; continue; }
          vel[i * 3 + 1] -= grav * dt;
          const d = Math.pow(drag, dt * 60);
          vel[i * 3] *= d; vel[i * 3 + 1] *= d; vel[i * 3 + 2] *= d;
          pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
          const f = life[i] / maxL[i];
          col[i * 3] = base[i * 3] * f; col[i * 3 + 1] = base[i * 3 + 1] * f; col[i * 3 + 2] = base[i * 3 + 2] * f;
        }
        geo.attributes.position.needsUpdate = true;
        geo.attributes.color.needsUpdate = true;
      },
      clear() { life.fill(0); col.fill(0); },
    };
  }

  fx.trailSys = makeSys(240, 1.5, 0, 0.98);
  fx.sparkSys = makeSys(260, 2.2, 10, 0.985);
  fx.fireworkSys = makeSys(240, 2.8, 5, 0.985);
  /* low-flight powder: soft, slow-settling puffs kicked off the runners — the
   * convincing "powder wake" of a low pass (2026-12-21 environment pass) */
  fx.powderSys = makeSys(180, 3.0, 2.2, 0.955);
  fx.updateAll = function (dt) {
    fx.trailSys.update(dt); fx.sparkSys.update(dt); fx.fireworkSys.update(dt); fx.powderSys.update(dt);
  };
  fx.clearAll = function () { fx.trailSys.clear(); fx.sparkSys.clear(); fx.fireworkSys.clear(); fx.powderSys.clear(); };

  /* Aurora ribbon: a green streamer of light trailing the sleigh while boosting.
     The world-space path history is re-stitched every frame into a wavy ribbon
     with a bright green edge and teal inner fade; it retracts when boost ends. */
  const AUR_N = 64;
  const aurHist = [];                 // {x,y,z,t} newest first
  let aurPower = 0;
  const aurGeo = new THREE.BufferGeometry();
  const aurPos = new Float32Array(AUR_N * 2 * 3);
  const aurCol = new Float32Array(AUR_N * 2 * 4);
  aurGeo.setAttribute('position', new THREE.BufferAttribute(aurPos, 3));
  aurGeo.setAttribute('color', new THREE.BufferAttribute(aurCol, 4));
  const aurIdx = [];
  for (let i = 0; i < AUR_N - 1; i++) { const a = i * 2; aurIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  aurGeo.setIndex(aurIdx);
  const aurMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.NormalBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const aurMesh = new THREE.Mesh(aurGeo, aurMat);
  aurMesh.frustumCulled = false;
  aurMesh.visible = false;
  game.scene.add(aurMesh);

  fx.clearAurora = function () { aurHist.length = 0; aurPower = 0; aurMesh.visible = false; };

  fx.updateAurora = function (dt, gameT, px, py, pz) {
    const state = game.state;
    const target = state.boosting ? 1 : 0;
    aurPower += (target - aurPower) * Math.min(1, dt * (target > aurPower ? 3.5 : 1.4));
    if (state.boosting) {
      aurHist.unshift({ x: px, y: py, z: pz, t: 0 });
      if (aurHist.length > AUR_N) aurHist.pop();
    } else {
      for (const h of aurHist) h.t += dt;
      while (aurHist.length && aurHist[aurHist.length - 1].t > 1.7) aurHist.pop();
    }
    const n = aurHist.length;
    if (n < 2 || aurPower < 0.02) { aurMesh.visible = false; return; }
    aurMesh.visible = true;
    /* curtain follows the horizontal flight direction, waving as it trails */
    const wz = -Math.max(40, state.worldSpeed);
    let dx = state.vx, dz = wz;
    const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    const qx = -dz, qz = dx;             // horizontal perpendicular
    for (let i = 0; i < AUR_N; i++) {
      const h = aurHist[i < n ? i : n - 1];
      const k = i / AUR_N;
      const fade = Math.pow(1 - k, 1.6) * aurPower * Math.max(0, 1 - h.t / 1.7);
      const shim = 0.55 + 0.45 * Math.sin(gameT * 5.1 + i * 0.55);
      const hw = 3.4 * (1 - 0.55 * k) + 0.6;
      const sway = Math.sin(gameT * 2.3 + i * 0.34) * 1.2 * k;
      const lift = Math.sin(gameT * 3.2 + i * 0.7) * 0.8;
      const yb = h.y - 1.2 + lift;
      aurPos[i * 6] = h.x + qx * (hw + sway); aurPos[i * 6 + 1] = yb; aurPos[i * 6 + 2] = h.z + qz * (hw + sway);
      aurPos[i * 6 + 3] = h.x + qx * (sway - hw * 0.7); aurPos[i * 6 + 4] = yb; aurPos[i * 6 + 5] = h.z + qz * (sway - hw * 0.7);
      const fb = Math.min(0.8, fade * shim * 1.15), ft = Math.min(0.5, fade * shim * 0.6);
      aurCol[i * 8] = 0.2; aurCol[i * 8 + 1] = 0.95; aurCol[i * 8 + 2] = 0.5; aurCol[i * 8 + 3] = fb;   // bright green edge
      aurCol[i * 8 + 4] = 0.1; aurCol[i * 8 + 5] = 0.7; aurCol[i * 8 + 6] = 0.5; aurCol[i * 8 + 7] = ft;  // teal inner fade
    }
    aurGeo.attributes.position.needsUpdate = true;
    aurGeo.attributes.color.needsUpdate = true;
  };

  fx.burstAt = function (p, color, count, speed) {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2), b = rand(-1, 1), s = speed * rand(0.5, 1), q = Math.sqrt(1 - b * b);
      fx.sparkSys.emit(p.x, p.y, p.z, Math.cos(a) * s * q, b * s, Math.sin(a) * s * q, c.r, c.g, c.b, rand(0.35, 0.6));
    }
  };

  fx.fireworksBurst = function (x, y, z, c) {
    for (let i = 0; i < 70; i++) {
      const a = rand(0, Math.PI * 2), b = rand(-1, 1), s = rand(14, 26), q = Math.sqrt(1 - b * b);
      fx.fireworkSys.emit(x, y, z, Math.cos(a) * s * q, b * s + 4, Math.sin(a) * s * q, c[0], c[1], c[2], rand(1.0, 1.6));
    }
  };

  return fx;
}
