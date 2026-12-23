/* ================= sleigh & reindeer team =================
 * The ship group (sleigh + Santa + gift sack + shield bubble + magnet ring),
 * the two reindeer (Rudolph leads with a glowing nose), the trace lines between
 * team and sleigh, and the per-frame team animation / power-up visuals.
 * Gameplay improvement pass: the team now visibly WORKS — a gallop cycle whose
 * stride rate follows airspeed, body bob and pitch, head nods and glances into
 * turns, a swaying gift sack, and curved reins that tighten when the team pulls
 * away and sag when it eases. Silhouettes and hitbox anchors are unchanged. */
import * as THREE from 'three';
import { lerp, clamp } from '../core/utils.js';
import { glowTex } from '../effects/textures.js';
import { buildSleighGeo, buildSackGeo, buildSantaGeo, buildReindeerParts } from './models.js';
import { FLIGHT } from '../core/config.js';

const REIN_PTS = 6;   // polyline samples per rein (quadratic sag curve)

export function createSleigh(game) {
  const sleigh = {
    /* the reindeer team leads: input moves them first, the sleigh trails behind */
    lead: new THREE.Vector3(0, 46, -15),
    /* visual state */
    gallopPhase: 0,
    sk: { th: 0, w: 0, ph: 0, wp: 0, y: 0, wy: 0, pvx: 0, pvy: 0, pws: 0, ax: 0, ay: 0, az: 0, init: false },
  };

  const shipGroup = new THREE.Group();
  game.scene.add(shipGroup);
  sleigh.shipGroup = shipGroup;

  const sleighMesh = new THREE.Mesh(buildSleighGeo(), game.materials.sleighMat);
  shipGroup.add(sleighMesh);
  sleigh.sleighMesh = sleighMesh;

  /* gift sack: its own mesh (was merged into the sleigh) so it sways with the
     flight; parked at the cabin's left rear so Santa owns the silhouette.
     The sack sphere hitbox anchor follows the mesh. */
  const SACK_Y = 2.98;
  const sackMesh = new THREE.Mesh(buildSackGeo(), game.materials.sleighMat);
  sackMesh.position.set(0, SACK_Y, 2.85);
  shipGroup.add(sackMesh);
  sleigh.sackMesh = sackMesh;

  /* Santa: its own mesh scaled 1.2x around the seat pivot (0, 3.2, 1.2) so the
     hero figure reads at the play camera; position compensates the scale */
  const santaMesh = new THREE.Mesh(buildSantaGeo(), game.materials.sleighMat);
  santaMesh.scale.setScalar(1.2);
  santaMesh.position.set(0, 3.2 * (1 - 1.2), 1.2 * (1 - 1.2) - 0.3);
  shipGroup.add(santaMesh);
  sleigh.santaMesh = santaMesh;

  const shieldMesh = new THREE.Mesh(
    new THREE.SphereGeometry(5.4, 14, 10),
    new THREE.MeshPhongMaterial({ color: 0xffd75e, emissive: 0x7a5c14, transparent: true, opacity: 0.22, shininess: 80 })
  );
  shieldMesh.visible = false;
  shipGroup.add(shieldMesh);
  sleigh.shieldMesh = shieldMesh;

  const magnetRing = new THREE.Mesh(
    new THREE.TorusGeometry(4.8, 0.12, 6, 24),
    new THREE.MeshBasicMaterial({ color: 0x59d7ff, transparent: true, opacity: 0.5 })
  );
  magnetRing.rotation.x = Math.PI / 2;
  magnetRing.visible = false;
  shipGroup.add(magnetRing);
  sleigh.magnetRing = magnetRing;

  /* ghost-flight translucent materials */
  const sleighGhostMat = new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 12, transparent: true, opacity: 0.45, emissive: 0x0d1830, depthWrite: false });
  const deerGhostMat = new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 4, transparent: true, opacity: 0.45, depthWrite: false });
  sleigh.sleighGhostMat = sleighGhostMat;
  sleigh.deerGhostMat = deerGhostMat;
  /* AUDIT FIX (2026-12-20, N28): Rudolph's nose joins the ghost swap — shared normal
     + ghost variants so the nose/glow don't stay solid over a translucent head */
  const deerNoseMat = new THREE.MeshBasicMaterial({ color: 0xff2d2d });
  const noseGhostMat = new THREE.MeshBasicMaterial({ color: 0xff2d2d, transparent: true, opacity: 0.35, depthWrite: false });

  /* ---- reindeer team: body / head / four legs as separate animated parts ---- */
  const deerParts = buildReindeerParts();
  const deer = [
    { obj: null, side: -1, phase: 0 },
    { obj: null, side: 1, phase: 2.1 },
  ];
  const HIP = [[-0.45, -0.9], [0.45, -0.9], [-0.45, 0.95], [0.45, 0.95]];   // FL, FR, RL, RR
  const LEG_OFF = [0, Math.PI, Math.PI, 0];                                  // diagonal pairs

  function buildDeerObj(rudolph) {
    const obj = new THREE.Group();
    const bodyMesh = new THREE.Mesh(deerParts.body, game.materials.deerMat);
    bodyMesh.position.set(0, 1.7, 0);
    obj.add(bodyMesh);
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 2.3, -1.2);                 // neck-base pivot
    const headMesh = new THREE.Mesh(deerParts.head, game.materials.deerMat);
    headGroup.add(headMesh);
    if (rudolph) {
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), deerNoseMat);
      nose.position.set(0, 0.62, -1.58);                  // snout tip (head-local)
      headGroup.add(nose);
      const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff4040, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      gl.scale.set(2.4, 2.4, 1); gl.position.copy(nose.position);
      headGroup.add(gl);
      obj.userData.nose = nose;                          // N28: ghost-swap targets
      obj.userData.glow = gl;
    }
    obj.add(headGroup);
    const legs = [];
    for (const [hx, hz] of HIP) {
      const leg = new THREE.Mesh(deerParts.legGeo, game.materials.deerMat);
      leg.position.set(hx, 1.5, hz);                      // hip pivot
      obj.add(leg);
      legs.push(leg);
    }
    obj.userData.body = bodyMesh;
    obj.userData.head = headGroup;
    obj.userData.legs = legs;
    obj.userData.meshes = [bodyMesh, headMesh].concat(legs);
    return obj;
  }
  deer[0].obj = buildDeerObj(true);
  deer[1].obj = buildDeerObj(false);
  deer[0].obj.scale.setScalar(0.9);
  deer[1].obj.scale.setScalar(0.9);
  game.scene.add(deer[0].obj, deer[1].obj);
  sleigh.deer = deer;

  function makeRein() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(REIN_PTS * 3), 3));
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x6b4a2f }));
    l.frustumCulled = false;
    game.scene.add(l);
    return l;
  }
  const reinL = makeRein(), reinR = makeRein();
  sleigh.reinL = reinL; sleigh.reinR = reinR;

  /* Quadratic sag curve from the deer's harness point to the sleigh's tow point.
     Sag tightens as the team pulls away (long reach) and droops when it eases. */
  const _anchor = new THREE.Vector3();   // scratch: rotated rein tow point (N30)
  function setRein(line, d) {
    const state = game.state;
    const a = line.geometry.attributes.position;
    const x0 = d.obj.position.x + d.side * 0.6, y0 = d.obj.position.y + 1.4, z0 = d.obj.position.z + 1.2;
    /* AUDIT FIX (2026-12-20, N30): the tow point now follows the ship's bank/pitch —
       rotate the local hand offset by the group quaternion (kept in sync with
       .rotation by update()) instead of adding it unrotated. */
    _anchor.set(d.side * 0.58, 3.82, -0.45).applyQuaternion(shipGroup.quaternion);
    const x1 = shipGroup.position.x + _anchor.x, y1 = shipGroup.position.y + _anchor.y, z1 = shipGroup.position.z + _anchor.z;   // Santa's gripped hands
    const dist = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const sag = clamp(0.35 + (14 - dist) * 0.08, 0.12, 0.8);
    const mx = (x0 + x1) / 2 + state.vx * 0.02, my = (y0 + y1) / 2 - sag, mz = (z0 + z1) / 2;
    for (let i = 0; i < REIN_PTS; i++) {
      const t = i / (REIN_PTS - 1), u = 1 - t;
      a.setXYZ(i,
        u * u * x0 + 2 * u * t * mx + t * t * x1,
        u * u * y0 + 2 * u * t * my + t * t * y1,
        u * u * z0 + 2 * u * t * mz + t * t * z1);
    }
    a.needsUpdate = true;
  }

  sleigh.updateDeer = function (dt, gameT) {
    const state = game.state;
    const kb = 1 - Math.exp(-dt * 8);
    /* stride frequency rises with airspeed (and boost) — the team visibly works
       harder when flying fast; amplitude scales with effort too */
    const freq = FLIGHT.gallopBase + state.worldSpeed * FLIGHT.gallopSpeedK + (state.boosting ? 1.5 : 0);
    sleigh.gallopPhase += dt * freq;
    const effort = clamp(0.55 + state.worldSpeed / 160 + (state.boosting ? 0.25 : 0), 0.55, 1.35);
    for (const d of deer) {
      const ud = d.obj.userData;
      const bob = Math.sin(sleigh.gallopPhase + d.phase) * 0.14 * effort;
      d.obj.position.set(sleigh.lead.x + d.side * 3.0, sleigh.lead.y + 1.5 + bob, sleigh.lead.z);
      d.obj.rotation.z = lerp(d.obj.rotation.z, clamp(-state.vx * 0.018 - (state.inX || 0) * 0.10, -0.45, 0.45), kb);
      d.obj.rotation.x = lerp(d.obj.rotation.x, clamp(state.vy * 0.015, -0.35, 0.35), kb);
      /* body: gallop bob is on the group; the body itself pitches with climb/dive */
      ud.body.rotation.x = lerp(ud.body.rotation.x, clamp(state.vy * 0.012, -0.3, 0.3), kb);
      /* head: nods with the stride, lifts when climbing, glances into the turn.
         AUDIT FIX (2026-12-20, M7): the deer face -z, so a POSITIVE rotation.y
         swings the nose toward -x — the old positive gain pointed the heads AWAY
         from the turn. Negated, and at the documented 0.35 gain (inX is bounded
         to [-1,1], so the old 0.28 never reached the clamp ceiling). */
      const nod = Math.sin(sleigh.gallopPhase + d.phase + 0.9) * 0.07 * effort;
      ud.head.rotation.x = lerp(ud.head.rotation.x, clamp(state.vy * 0.02 + nod, -0.35, 0.45), kb);
      ud.head.rotation.y = lerp(ud.head.rotation.y, clamp(-(state.inX || 0) * 0.35, -0.35, 0.35), kb);
      /* legs: diagonal-pair gallop swing from the hips */
      for (let li = 0; li < 4; li++) {
        ud.legs[li].rotation.x = Math.sin(sleigh.gallopPhase + d.phase + LEG_OFF[li]) * 0.5 * effort;
      }
    }
    setRein(reinL, deer[0]); setRein(reinR, deer[1]);
  };

  /* per-frame power-up / invulnerability / ghost visuals (from update()) */
  sleigh.updateVisuals = function (dt, gameT) {
    const state = game.state;
    sleigh.sleighMesh.position.y = Math.sin(gameT * 3) * 0.15;
    /* AUDIT FIX (2026-12-20, N29): Santa rides the sleigh's idle bob — he used to
       stay fixed while the seat moved ±0.15 u, so he floated relative to it */
    santaMesh.position.y = 3.2 * (1 - 1.2) + sleighMesh.position.y;
    /* gift sack: damped spring-mass physics driven by the sleigh's real
       acceleration (inertia): it lags OPPOSITE to acceleration, pitches back
       when the team speeds up, and bounces on vertical acceleration. Pivots
       about its base (geometry origin), resting on the seat. */
    const K = sleigh.sk, h = Math.min(dt, 1 / 30);
    if (!K.init) { K.pvx = state.vx; K.pvy = state.vy; K.pws = state.worldSpeed; K.init = true; }
    if (h > 0) {
      const f = 1 - Math.exp(-dt * 14);
      /* AUDIT FIX (2026-12-20, N12): acceleration is Δv over the TRUE frame time;
         dividing by the capped h overestimated it up to 1.5x on sub-30fps frames
         while the smoothing factor used dt (mixed time bases). h>0 guarantees dt>0. */
      K.ax += (clamp((state.vx - K.pvx) / dt, -90, 90) - K.ax) * f;
      K.ay += (clamp((state.vy - K.pvy) / dt, -90, 90) - K.ay) * f;
      K.az += (clamp((state.worldSpeed - K.pws) / dt, -120, 120) - K.az) * f;
      K.pvx = state.vx; K.pvy = state.vy; K.pws = state.worldSpeed;
      /* roll (x accel), pitch (forward accel), heave (y accel) */
      K.w += (-46 * K.th - 5.5 * K.w + 0.2 * K.ax) * h;           K.th += K.w * h;
      K.wp += (-46 * K.ph - 5.5 * K.wp + 0.0035 * K.az * 46 / 4) * h; K.ph += K.wp * h;
      K.wy += (-90 * K.y - 7 * K.wy - 0.05 * K.ay) * h;           K.y += K.wy * h;
      K.th = clamp(K.th, -0.42, 0.42); K.ph = clamp(K.ph, -0.3, 0.3); K.y = clamp(K.y, -0.16, 0.16);
    }
    const rumble = Math.sin(gameT * 9.3) * 0.012 + Math.sin(gameT * 5.1 + 1) * 0.008;
    sackMesh.rotation.z = K.th + rumble;
    sackMesh.rotation.x = K.ph + Math.sin(gameT * 7.7 + 2) * 0.008;
    sackMesh.position.y = SACK_Y + sleighMesh.position.y + K.y;
    sackMesh.scale.set(1 - K.y * 0.25, 1 + K.y * 0.5, 1 - K.y * 0.25);
    shieldMesh.visible = state.shieldT > 0;
    if (shieldMesh.visible) { const s = 1 + 0.05 * Math.sin(gameT * 6); shieldMesh.scale.setScalar(s); }
    magnetRing.visible = state.magnetT > 0;
    if (magnetRing.visible) magnetRing.rotation.z += dt * 2;
    sleighMesh.visible = (state.invulnT > 0) ? (Math.sin(gameT * 25) > 0) : true;
    santaMesh.visible = sleighMesh.visible;
    const gh = state.ghostT > 0;
    sleighMesh.material = gh ? sleighGhostMat : game.materials.sleighMat;
    sackMesh.material = gh ? sleighGhostMat : game.materials.sleighMat;
    santaMesh.material = gh ? sleighGhostMat : game.materials.sleighMat;
    for (const d of deer) {
      for (const m of d.obj.userData.meshes) m.material = gh ? deerGhostMat : game.materials.deerMat;
      /* N28: Rudolph's nose + glow fade with the rest of the team during ghost flight */
      const ud = d.obj.userData;
      if (ud.nose) { ud.nose.material = gh ? noseGhostMat : deerNoseMat; ud.glow.material.opacity = gh ? 0.3 : 0.9; }
    }
  };

  return sleigh;
}