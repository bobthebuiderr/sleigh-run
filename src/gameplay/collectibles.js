/* ================= collectibles: presents & power-ups =================
 * Pooled present meshes (48, with glow sprites) and power-up groups (6),
 * their spawn shapes (gift lines, storm-charged variants, power-ups), and the
 * per-frame pickup loop: spin, storm pulse, magnet pull, bob, broadphase over
 * BOTH grabber bodies (ship + reindeer lead — LRN-20261215-001) and the exact
 * sweep grab test.
 * Moved verbatim from the original single-file implementation. */
import * as THREE from 'three';
import { rand, clamp } from '../core/utils.js';
import { glowTex } from '../effects/textures.js';
import { giftGeos, starGeo, powerGeos, powerMats } from './geometries.js';
import { GIFT_TYPES, POWER_TYPES, PRESENT_POOL, POWER_POOL } from '../core/config.js';

export function createCollectibles(game) {
  const coll = { lastPowerZ: -900 };

  const presents = [];
  for (let i = 0; i < PRESENT_POOL; i++) {
    const m = new THREE.Mesh(giftGeos[0], game.materials.giftMat);
    m.visible = false;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffe28a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    glow.scale.set(6, 6, 1); glow.visible = false;
    m.add(glow);
    game.scene.add(m);
    presents.push({ mesh: m, glow, active: false, type: 0, baseY: 0, phase: 0 });
  }
  coll.list = presents;

  const powers = [];
  for (let i = 0; i < POWER_POOL; i++) {
    const grp = new THREE.Group(); grp.visible = false;
    const mesh = new THREE.Mesh(powerGeos[0], powerMats[0]);
    grp.add(mesh);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    glow.scale.set(7, 7, 1); grp.add(glow);
    game.scene.add(grp);
    powers.push({ grp, mesh, glow, active: false, type: 0, phase: rand(0, 6) });
  }
  coll.powerList = powers;

  coll.allocPresent = function () { for (const p of presents) if (!p.active) return p; return null; };
  coll.allocPower = function () { for (const w of powers) if (!w.active) return w; return null; };

  function pickGiftType() {
    let r = Math.random(), acc = 0;
    for (let i = 0; i < GIFT_TYPES.length; i++) { acc += GIFT_TYPES[i].w; if (r < acc) return i; }
    return 0;
  }
  coll.pickGiftType = pickGiftType;

  function pickPowerType() {
    let r = Math.random(), acc = 0;
    for (let i = 0; i < POWER_TYPES.length; i++) { acc += POWER_TYPES[i].w; if (r < acc) return i; }
    return 0;
  }
  coll.pickPowerType = pickPowerType;

  coll.setPresent = function (p, t, x, y, z, storm) {
    p.type = t; p.storm = !!storm; p.baseY = y; p.phase = rand(0, 6);
    const gt = GIFT_TYPES[t];
    if (gt.star) { p.mesh.geometry = starGeo; p.mesh.material = game.materials.starMat; }
    else { p.mesh.geometry = giftGeos[t]; p.mesh.material = game.materials.giftMat; }
    /* F10: storm-charged gifts carry a pulsing cyan glow */
    if (p.storm) { p.glow.material.color.setHex(0x9fd8ff); p.glow.visible = true; }
    else { p.glow.material.color.setHex(0xffe28a); p.glow.scale.set(6, 6, 1); p.glow.visible = !!gt.star; }
    p.mesh.position.set(x, y, z);
    p.mesh.rotation.set(0, rand(0, 6), 0);
    p.mesh.visible = true; p.active = true;
  };

  coll.spawnGiftLine = function (z) {
    const x0 = rand(-32, 32), n = 6 + ((Math.random() * 4) | 0), arc = (Math.random() < 0.5 ? -1 : 1);
    for (let i = 0; i < n; i++) {
      const p = coll.allocPresent(); if (!p) return;
      const x = clamp(x0 + Math.sin(i * 0.6) * 13 * arc, -42, 42);
      const zz = z - i * 10;
      let y = Math.max(rand(14, 58), game.terrain.heightAt(x, zz) + 8);
      coll.setPresent(p, pickGiftType(), x, y, zz);
    }
  };

  coll.spawnPower = function (z) {
    const pw = coll.allocPower(); if (!pw) return;
    coll.lastPowerZ = z;
    const t = pickPowerType();
    pw.type = t;
    pw.mesh.geometry = powerGeos[t];
    pw.mesh.material = powerMats[t];
    pw.glow.material.color.setHex(POWER_TYPES[t].color);
    const x = rand(-36, 36);
    const y = Math.max(rand(14, 60), game.terrain.heightAt(x, z) + 8);
    pw.grp.position.set(x, y, z);
    pw.grp.visible = true; pw.active = true;
  };

  coll.recycleBehind = function (shipZ) {
    const lim = shipZ + 70;
    for (const p of presents) if (p.active && p.mesh.position.z > lim) { p.active = false; p.mesh.visible = false; }
    for (const w of powers) if (w.active && w.grp.position.z > lim) { w.active = false; w.grp.visible = false; }
  };

  coll.clearAll = function () {
    for (const p of presents) { p.active = false; p.mesh.visible = false; }
    for (const w of powers) { w.active = false; w.grp.visible = false; }
  };

  /* Per-frame present loop (from update()). attract mode skips grabs. */
  coll.updatePresents = function (dt, ts, gameT, attract, px, py, pz) {
    const state = game.state, lead = game.sleigh.lead;
    for (const p of presents) {
      if (!p.active) continue;
      p.mesh.rotation.y += 1.6 * dt * ts;
      if (p.storm) {   // F10: pulsing cyan glow on storm-charged gifts
        const ss = 6.6 + Math.sin(gameT * 7 + p.phase) * 1.3;
        p.glow.scale.set(ss, ss, 1);
        p.glow.material.opacity = 0.72 + 0.28 * Math.sin(gameT * 9 + p.phase);
      }
      let magnetized = false;
      if (state.magnetT > 0 && !attract) {
        const dx = px - p.mesh.position.x, dy = py - p.mesh.position.y, dz = pz - p.mesh.position.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 5625) {
          const d = Math.sqrt(d2) || 1;
          const pull = (26 + 55 * (1 - d / 75)) * dt;
          p.mesh.position.x += dx / d * pull;
          p.mesh.position.y += dy / d * pull;
          p.mesh.position.z += dz / d * pull;
          magnetized = true;
        }
      }
      if (!magnetized) p.mesh.position.y = p.baseY + Math.sin(gameT * 2 + p.phase) * 0.8;
      if (attract) continue;
      const dx = p.mesh.position.x - px, dy = p.mesh.position.y - py, dz = p.mesh.position.z - pz;
      /* broadphase must cover BOTH grabbers: the sleigh AND the reindeer team,
         which flies 35-95 units ahead at speed — otherwise deer grabs never run */
      const ldx = p.mesh.position.x - lead.x, ldy = p.mesh.position.y - (lead.y + 1.5), ldz = p.mesh.position.z - lead.z;
      if (dx * dx + dy * dy + dz * dz > 121 && ldx * ldx + ldy * ldy + ldz * ldz > 144) continue;
      const gr = 1.0 + (GIFT_TYPES[p.type].size || 1.2) * 0.55;  // gift body + grab slack
      /* AUDIT FIX (2026-12-20, N16): sample the grab sweep in 0.25 steps — at
         worst-case dt=0.05 + boost the old t=1/0.5 samples sat ~7 u apart while
         the capture window is ~3.1 u, so a present could be skipped between
         samples at 20 fps. */
      let grabbed = false;
      for (const t of [1, 0.75, 0.5, 0.25]) {
        if (game.colliders.shipGrabHit(p.mesh.position.x, p.mesh.position.y, p.mesh.position.z, gr, t)) { grabbed = true; break; }
      }
      if (grabbed) game.scoring.collectPresent(p);
    }
  };

  /* Per-frame power-up loop (from update()). F7/D4: the magnet pulls power-ups too. */
  coll.updatePowers = function (dt, gameT, attract, px, py, pz) {
    const state = game.state, lead = game.sleigh.lead;
    for (const w of powers) {
      if (!w.active) continue;
      w.grp.rotation.y += 1.2 * dt;
      w.grp.scale.setScalar(1 + 0.14 * Math.sin(gameT * 3 + w.phase));
      if (state.magnetT > 0 && !attract) {
        const mdx = px - w.grp.position.x, mdy = py - w.grp.position.y, mdz = pz - w.grp.position.z;
        const md2 = mdx * mdx + mdy * mdy + mdz * mdz;
        if (md2 < 5625) {
          const md = Math.sqrt(md2) || 1;
          const pull = (26 + 55 * (1 - md / 75)) * dt;
          w.grp.position.x += mdx / md * pull;
          w.grp.position.y += mdy / md * pull;
          w.grp.position.z += mdz / md * pull;
        }
      }
      if (attract) continue;
      const dx = w.grp.position.x - px, dy = w.grp.position.y - py, dz = w.grp.position.z - pz;
      const ldx = w.grp.position.x - lead.x, ldy = w.grp.position.y - (lead.y + 1.5), ldz = w.grp.position.z - lead.z;
      if (dx * dx + dy * dy + dz * dz > 144 && ldx * ldx + ldy * ldy + ldz * ldz > 169) continue;
      /* AUDIT FIX (2026-12-20, N16): 0.25-step grab sweep sampling (see updatePresents) */
      let grabbed = false;
      for (const t of [1, 0.75, 0.5, 0.25]) {
        if (game.colliders.shipGrabHit(w.grp.position.x, w.grp.position.y, w.grp.position.z, 1.5, t)) { grabbed = true; break; }
      }
      if (grabbed) {
        w.active = false; w.grp.visible = false;
        game.powerups.apply(w.type);
      }
    }
  };

  return coll;
}
