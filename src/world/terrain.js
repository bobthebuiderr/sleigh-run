/* ================= terrain =================
 * Procedural valley with side mountains, recycled chunks, hillside trees and
 * village placement. heightAt() is the single height source used by the
 * village flattening, tree placement, obstacle seating, avalanche flows and
 * boulder/gift settling.
 *
 * 2026-12-21 environment pass: the height field gained region-varied mountain
 * shapes (height bands, spire-vs-dome spikiness, rotated ridgelines, valley
 * notches, slope character), frozen-lake basins, snowdrift mounds and a
 * guaranteed flank mass so the mountain-crash rule still fires. Every term is
 * a pure function of (x, z) (+ the town list), so chunk recycling, village
 * flattening, obstacle seating and avalanche flows keep working unchanged.
 * The valley-floor contract is preserved: floor stays ≈0-12 inside |x|≈38,
 * the ramp still starts at 38, flanks rise steeply past |x|≈60, villages stay
 * on the flattened valley floor (flatten zone ≤ 48).
 *
 * 2026-12-21 lake pass v3 (user reference): frozen lakes are now dedicated
 * low-poly ice-disc meshes (world/lakes.js) — deep indigo frozen water with a
 * crisp irregular rim and a raised white crack-vein network. The terrain only
 * carves the shallow depression + snow rim; the ice surface itself is the disc,
 * because terrain vertex colour at this resolution could only produce soft blue
 * smudges. Basin descriptors (basinPans) are shared by lakeAt (depression) and
 * the disc meshes, so the ice and the terrain always agree. */
import * as THREE from 'three';
import { rand, smoothstep, noise2, fbm2, hash2, ridged2b, clamp } from '../core/utils.js';
import { disposeGroup } from '../core/threeUtils.js';
import { CHUNK_W, CHUNK_L, SEG_X, SEG_Z, CHUNK_N } from '../core/config.js';
import { treeGeos } from './pines.js';
import { createVillageBuilder } from './village.js';
import { starGeo } from '../gameplay/geometries.js';
import { buildChunkProps, placeProps } from './props.js';
import { createLakeVisuals } from './lakes.js';

/* instanced tree family: classic / stocky / snowy / spire / wind-swept /
 * broad flat-top (bounded caps, six silhouettes) */
const TREE_CAPS = [120, 85, 65, 45, 55, 55];

export function createTerrain(game) {
  /* frozen-lake basin field. One main circular pan per z-cell (+ an optional
   * companion offset along the lane, ~50% of cells) so a lake reads as a
   * natural cluster of distinct round pans. Every pan carries its own DEPTH and
   * SIZE, so a cluster shows clear variation (deep holes beside shallow pans,
   * large beside small). basinPans is the single source of truth: lakeAt /
   * lakeDepthAt (terrain depression) and lakes.js (ice discs) all read it. */
  const LAKE_CELL = 170;
  function basinPans(cz) {
    if (hash2(cz * 2 + 3, 7) < 0.42) return null;             // ~58% of z-cells hold a lake
    const lx = (hash2(cz * 2 + 11, 5) - 0.5) * 14;            // centre hugs the valley floor
    const lz = (cz + 0.3 + 0.4 * hash2(cz * 2 + 13, 17)) * LAKE_CELL;
    const R = 34 + 16 * hash2(cz * 2 + 19, 23);               // main pan radius 34-50 (larger)
    const depth = 0.35 + 0.65 * hash2(cz * 2 + 71, 73);       // per-pan depth 0.35-1.0 (variation)
    const pans = [{ x: lx, z: lz, r: R, depth, seed: cz * 2 + 19 }];
    if (hash2(cz * 2 + 29, 31) < 0.5) {                       // companion pan → cluster
      const R2 = 18 + 12 * hash2(cz * 2 + 37, 41);            // companion radius 18-30
      const depth2 = 0.25 + 0.5 * hash2(cz * 2 + 79, 83);     // companion runs shallower
      const side = hash2(cz * 2 + 43, 47) < 0.5 ? -1 : 1;
      const d = R + R2 + 10 + hash2(cz * 2 + 53, 59) * 14;    // distinct, never merging
      const cx = clamp(lx + (hash2(cz * 2 + 61, 67) - 0.5) * 12, -22, 22);
      pans.push({ x: cx, z: lz + side * d, r: R2, depth: depth2, seed: cz * 2 + 37 });
    }
    return pans;
  }

  /* combined lake field at (x, z): mask (0-1) + the dominant pan's depth.
   * lakeAt / lakeDepthAt are thin wrappers over it; heightAt reads both so the
   * depression is deep where the pan is deep. */
  function lakeField(x, z) {
    const edge = 1 - smoothstep(28, 52, Math.abs(x));
    if (edge <= 0.01) return { mask: 0, depth: 0 };
    const gz = Math.floor(z / LAKE_CELL);
    let m = 0, depth = 0;
    for (let oz = -1; oz <= 1; oz++) {
      const pans = basinPans(gz + oz);
      if (!pans) continue;
      for (const p of pans) {
        const dx = x - p.x, dz = z - p.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        const ang = Math.atan2(dz, dx);
        /* rim wobble: radius modulated slowly by angle — circular with natural
         * variation, seamless. Lake pass v6: the fade band is wide (45% of the
         * radius) so the basin wall is a gentle shore slope — a narrow steep band
         * collapsed to one or two coarse quad rows and read as jagged white
         * shards around the pan; the wide band also lets the flat ice sheet meet
         * the slope cleanly at its waterline */
        const wob = 1 + 0.14 * (noise2(Math.cos(ang) * 1.9 + p.seed, Math.sin(ang) * 1.9 + p.seed * 0.7) - 0.5) * 2;
        const v = smoothstep(p.r * wob * 1.05, p.r * wob * 0.6, dist);
        if (v > m) { m = v; depth = p.depth; }
      }
    }
    return { mask: m * edge, depth };
  }

  const terrain = {
    towns: [],
    townFrontier: -1600,
    forceTown: false,   // debug hook ?town: every chunk past the village frontier rolls a village (spacing floor still applies)
    chunks: [],
    /* all pans whose centre lies in [z0, z1] — lakes.js builds one ice disc per
     * pan; each pan is claimed by exactly one chunk so it is never double-built */
    lakePansInZ: function (z0, z1) {
      const out = [];
      const c0 = Math.floor(z0 / LAKE_CELL), c1 = Math.floor(z1 / LAKE_CELL);
      for (let cz = c0; cz <= c1; cz++) {
        const pans = basinPans(cz);
        if (pans) for (const p of pans) out.push(p);
      }
      return out;
    },
    /* frozen-lake mask + depth: reads the shared basin descriptors so the terrain
     * depression and the ice discs always agree. The |x| mask keeps pans on the
     * flat floor (the crash mass past |x|≈58 is untouched). */
    lakeAt: (x, z) => lakeField(x, z).mask,
    lakeDepthAt: (x, z) => lakeField(x, z).depth,
  };

  /* Villages are ellipses that live on the valley floor: the flatten zone reaches
     at most |x| ≈ 48 (town x ±14, rx up to 34) — just past the 38 ramp start, where
     the ramp still contributes only a few units, so the clamp may notch the village
     rim slightly on the mountain side but never cuts a bite out of the flanks.
     `pad` grows the ellipse for spawn rejection — mountain aprons and flying
     peaks are kept clear of settlements too. */
  terrain.inTownEllipse = function (x, z, t, pad) {
    const ex = (x - t.x) / (t.rx + pad), ez = (z - t.z) / (t.rz + pad);
    return ex * ex + ez * ez < 1;
  };

  /* Region-varied mountain field. Three slow noises pick the character of each
     mountain region: height band (regH), spire-vs-dome spikiness (regS) and the
     ridgeline axis angle (regA). Ridged noise builds crest lines, fbm^sharp
     builds peaks (sharp≈1 rounded domes, sharp≈4 spires), a wide notch noise
     carves valley gaps / mountain passes, and a slope noise makes some flanks
     gentle meadows and others steep cliffs. The +side*14 guaranteed mass keeps
     every flank above the crash threshold past |x|≈58 (mountain-crash rule). */
  terrain.heightAt = function (x, z) {
    const ax = Math.abs(x);
    const side = smoothstep(38, 120, ax);
    const d = noise2(x * 0.025 + 50, z * 0.025 + 50);
    let h = 2 + d * 5;

    /* frozen lakes: a real DEPRESSION carved into the valley floor — the floor
       drops per-pan depth (shallow pan ≈ 2.4, deep hole ≈ -1.8), so the basin
       reads as a genuine hole and the ice disc (lakes.js) sits down inside it. */
    const lf = lakeField(x, z);
    if (lf.mask > 0.01) {
      const floor = 2.4 - lf.depth * 4.2;
      h = h + (floor - h) * lf.mask;
    }

    /* snowdrifts: wind-built mounds, strongest along the valley edges */
    const drift = fbm2(x * 0.021 + 9.4, z * 0.021 + 4.2, 2);
    h += drift * 2.4 * (0.35 + 0.65 * smoothstep(10, 34, ax)) * (1 - lf.mask);

    if (side > 0.001) {
      const regH = noise2(x * 0.0016 + 7.3, z * 0.0016 + 2.9);
      const regS = noise2(x * 0.0011 + 31.7, z * 0.0011 + 11.4);
      const regA = noise2(x * 0.0007 + 55.1, z * 0.0007 + 41.9);
      const band = 16 + regH * 44;                       // 16..60 amplitude band
      const sharp = 1.2 + regS * 2.8;                    // dome → spire
      const ca = Math.cos(regA * Math.PI), sa = Math.sin(regA * Math.PI);
      const ridge = ridged2b((x * ca + z * sa) * 0.0105, (-x * sa + z * ca) * 0.0105);
      const pk = Math.pow(fbm2(x * 0.016 + 3.1, z * 0.016 + 8.7, 3), sharp);
      const notch = smoothstep(0.60, 0.86, noise2(x * 0.0045 + 17.7, z * 0.0045 + 6.3));
      const slopeM = 0.75 + 0.75 * noise2(x * 0.006 + 23.4, z * 0.006 + 61.8);
      h += side * slopeM * (band * (0.45 + 0.75 * ridge * (1 - 0.8 * notch) + 0.6 * pk)) + side * 14;
    }

    for (let i = 0; i < terrain.towns.length; i++) {
      const t = terrain.towns[i];
      if (terrain.inTownEllipse(x, z, t, 0)) h = Math.min(h, 3.5 + d * 2);
    }
    return h;
  };

  terrain.inTown = function (x, z) {
    for (let i = 0; i < terrain.towns.length; i++) {
      if (terrain.inTownEllipse(x, z, terrain.towns[i], 0)) return true;
    }
    return false;
  };

  terrain.nearTown = function (x, z, pad) {
    for (let i = 0; i < terrain.towns.length; i++) {
      if (terrain.inTownEllipse(x, z, terrain.towns[i], pad)) return true;
    }
    return false;
  };

  /* heightAt must exist before the village builder captures it */
  const village = createVillageBuilder({
    scene: game.scene,
    heightAt: terrain.heightAt,
    starGeo,
    townSolidMat: game.materials.townSolidMat,
    townGlowMat: game.materials.townGlowMat,
    townWindowMat: game.materials.townWindowMat,
    towns: () => terrain.towns,
  });
  /* chimney smoke + window flicker, driven from the game loop while a village
   * is near the flight lane (bounded pool — never allocates per frame) */
  terrain.updateVillageFx = function (dt, shipZ, wind, gameT) { village.updateFx(dt, shipZ, wind, gameT); };

  /* frozen-lake ice discs (lakes.js): built per chunk, recycled with it */
  const lakes = createLakeVisuals(game);

  /* chunk ring: CHUNK_N recycled plane meshes + instanced tree family + props */
  for (let i = 0; i < CHUNK_N; i++) {
    const geo = new THREE.PlaneGeometry(CHUNK_W, CHUNK_L, SEG_X, SEG_Z);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, game.materials.terrainMat);
    const treeIMs = treeGeos.map((tg, vi) => {
      const im = new THREE.InstancedMesh(tg, game.materials.treeMat, TREE_CAPS[vi]);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = 0;
      /* frustum-culled via an instance-aware bounding sphere (recomputed on
       * every rebuild): chunks behind the ship stop paying triangle cost */
      im.frustumCulled = true;
      game.scene.add(im);
      return im;
    });
    const props = buildChunkProps(game);
    game.scene.add(mesh);
    terrain.chunks.push({ mesh, treeIMs, props, zBase: 0, townGroup: null, townRecord: null, lakeGroup: null });
  }

  /* tree seating: same rejection rules as the original (h in [10,115], out of
     villages) plus a slow forest-density noise so clearings and dense stands
     alternate along the lane; variant chosen by draw weight */
  function rebuildTrees(ch) {
    for (const im of ch.treeIMs) im.count = 0;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s3 = new THREE.Vector3();
    const tint = new THREE.Color();
    for (let i = 0; i < 300; i++) {
      const x = rand(-160, 160);
      const z = ch.zBase + rand(-CHUNK_L / 2, CHUNK_L / 2);
      const h = terrain.heightAt(x, z);
      /* GROUNDING/LAKE FIX (2026-12-22, user): nothing spawns on frozen lake
       * ice — hillside trees are excluded from lake pans (the shallow rim can
       * still read h>=10, and the ice disc covers the pan regardless) */
      if (h < 10 || h > 115 || terrain.inTown(x, z) || terrain.lakeAt(x, z) > 0.05) continue;
      const forest = noise2(x * 0.004 + 5.5, z * 0.004 + 5.5);
      if (forest < 0.32) continue;                       // natural clearings
      const r = Math.random();
      /* six-silhouette weights: classic dominates, the rest fill the forest */
      const vi = r < 0.30 ? 0 : r < 0.50 ? 1 : r < 0.64 ? 2 : r < 0.76 ? 3 : r < 0.88 ? 4 : 5;
      const im = ch.treeIMs[vi];
      if (im.count >= TREE_CAPS[vi]) continue;
      const sc = rand(0.7, 1.7);
      /* GROUNDING FIX (2026-12-22): seat each tree on the LOWEST ground around
       * its trunk footprint. Terrain quads are ~8u wide, so heightAt at the exact
       * point can sit above the rendered surface on a slope — the old h-0.3 left
       * trees floating over the downhill side. The snow-base mound then buries
       * the seam. */
      const hm = Math.min(h, terrain.heightAt(x + 2, z), terrain.heightAt(x - 2, z), terrain.heightAt(x, z + 2), terrain.heightAt(x, z - 2));
      /* TREE VARIATION (2026-12-22, user): a slight lean breaks the upright
       * rhythm; a per-instance hue/brightness tint stops the forest reading as
       * one repeated saturated green (instanceColor multiplies the vertex colors) */
      e.set(rand(-0.05, 0.05), rand(0, Math.PI * 2), rand(-0.05, 0.05)); q.setFromEuler(e);
      v.set(x, hm - 0.35, z);
      s3.set(sc, sc, sc);
      m.compose(v, q, s3);
      im.setMatrixAt(im.count, m);
      const b = 0.84 + Math.random() * 0.2;             // brightness 0.84-1.04
      const w = Math.random() - 0.5;                    // warm (+) ↔ cool (−)
      tint.setRGB(b * (1 + 0.10 * w), b * (1 - 0.02 * Math.abs(w)), b * (1 - 0.10 * w));
      im.setColorAt(im.count, tint);
      im.count++;
    }
    for (const im of ch.treeIMs) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
    }
  }

  terrain.rebuildChunk = function (ch) {
    if (ch.townGroup) { game.scene.remove(ch.townGroup); disposeGroup(ch.townGroup); ch.townGroup = null; }
    const idx = ch.townRecord ? terrain.towns.indexOf(ch.townRecord) : -1;
    if (idx >= 0) terrain.towns.splice(idx, 1);
    ch.townRecord = null;
    if (ch.zBase < terrain.townFrontier && Math.random() < (terrain.forceTown ? 1 : 0.5)) {
      /* valley-only ellipse: rx stays small enough that the flatten zone never
         reaches the mountain ramp, rz gives the village its length along the
         lane. 2026-12-22 village pass: the ellipse was very elongated (rz up to
         140 vs rx ~30), so every layout read as a string of cottages along the
         lane; a shorter/wider ellipse makes each settlement read as a compact
         village like the reference while staying a lane-side settlement. */
      const t = { x: rand(-14, 14), z: ch.zBase, rx: rand(26, 36), rz: rand(75, 110),
        z0: ch.zBase - 120, z1: ch.zBase + 120, colliders: [] };
      terrain.towns.push(t); ch.townRecord = t; terrain.townFrontier = ch.zBase - 1500;
    }
    const g = ch.mesh.geometry;
    const p = g.attributes.position;
    let col = g.attributes.color;
    if (!col) { col = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3); g.setAttribute('color', col); }
    /* 2026-12-22 village-warmth pass: the snow albedo is cooled/darkened a
     * touch so settlement light pools and window glow read against it at
     * distance (the reference's cozy warm-vs-cold contrast) */
    const cSnow = new THREE.Color(0xc9d8ea), cRock = new THREE.Color(0x5c6a80), cLow = new THREE.Color(0xa9bcd6),
      cDrift = new THREE.Color(0xe4edf8), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const wx = p.getX(i), wz = p.getZ(i) + ch.zBase;
      const h = terrain.heightAt(wx, wz);
      p.setY(i, h);
      /* slope from finite differences of the same height source — steep flanks
         shed snow and read as exposed rock, gentle benches stay white */
      const gx = (terrain.heightAt(wx + 3, wz) - terrain.heightAt(wx - 3, wz)) / 6;
      const gz = (terrain.heightAt(wx, wz + 3) - terrain.heightAt(wx, wz - 3)) / 6;
      const slope = Math.sqrt(gx * gx + gz * gz);
      const snowLine = 46 + 24 * noise2(wx * 0.01 + 13.7, wz * 0.01 + 13.7);
      let rockT = smoothstep(snowLine - 9, snowLine + 9, h);
      const slopeT = smoothstep(0.85, 1.5, slope) * smoothstep(16, 42, h);
      if (slopeT > rockT) rockT = slopeT;
      /* ragged snow patches above the line, like the flying-mountain palette */
      if (rockT > 0.05 && rockT < 0.95 && hash2(Math.round(wx * 5.3) + 3, Math.round(h * 2.1) + 7) < 0.3) rockT *= 0.25;
      c.copy(cSnow).lerp(cRock, rockT);
      const lake = terrain.lakeAt(wx, wz);
      /* the ice disc mesh covers the pan; the terrain only tints the shore ring
         faintly cool so the disc rim meets the snow without a hard seam */
      if (h < 8) c.lerp(cLow, 0.35 * (1 - lake));
      if (lake > 0.05 && lake < 0.5 && !terrain.inTown(wx, wz)) c.lerp(new THREE.Color(0x9fc2e4), 0.25 * lake);
      /* wind-loaded drifts read brighter than the surrounding snowfield */
      const drift = fbm2(wx * 0.021 + 9.4, wz * 0.021 + 4.2, 2);
      if (drift > 0.62 && lake < 0.2) c.lerp(cDrift, 0.35);
      /* subtle per-vertex sparkle so snow surfaces stop reading flat */
      const j = 0.955 + 0.09 * hash2(Math.round(wx * 3.7) + 11, Math.round(wz * 3.1) + 5);
      col.setXYZ(i, c.r * j, c.g * j, c.b * j);
    }
    p.needsUpdate = true; col.needsUpdate = true;
    ch.mesh.position.z = ch.zBase;
    rebuildTrees(ch);
    placeProps(ch, terrain, game);
    lakes.placeLakes(ch, terrain);
    if (ch.townRecord) village.buildTown(ch, ch.townRecord);
  };

  /* shipZ is the sleigh's world z (injected so terrain never imports the player) */
  terrain.updateChunks = function (shipZ) {
    let minZ = Infinity;
    for (const ch of terrain.chunks) if (ch.zBase < minZ) minZ = ch.zBase;
    for (const ch of terrain.chunks) {
      if (ch.zBase - CHUNK_L / 2 > shipZ + 220) {
        ch.zBase = minZ - CHUNK_L; minZ = ch.zBase;
        terrain.rebuildChunk(ch);
      }
    }
  };

  /* full world reset (called from Game.reset): fresh chunk ring, no villages */
  terrain.resetWorld = function () {
    for (const ch of terrain.chunks) {
      if (ch.townGroup) { game.scene.remove(ch.townGroup); disposeGroup(ch.townGroup); ch.townGroup = null; }
      if (ch.lakeGroup) { game.scene.remove(ch.lakeGroup); disposeGroup(ch.lakeGroup); ch.lakeGroup = null; }
      ch.townRecord = null;
    }
    terrain.towns.length = 0;
    terrain.townFrontier = -1600;
    village.clearSmoke();
    let i = 0;
    for (const ch of terrain.chunks) { ch.zBase = 300 - i * CHUNK_L; i++; terrain.rebuildChunk(ch); }
  };

  return terrain;
}
