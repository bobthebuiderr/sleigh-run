/* ================= frozen-lake ice sheets =================
 * 2026-12-21 lake pass v6 (user: flat ice line in the hole): the pan used to
 * conform to the terrain, so the ice texture sank to the bottom of the basin and
 * the hole walls read as bare snow — the texture only ever showed at the bottom
 * of the hole. The ice is now a FLAT horizontal sheet held at its own level
 * inside the depression, a distance above the lake floor and below the snow rim,
 * so a pan reads as a hole with a straight line of ice across it:
 *  - top sheet: flat ring-fan at ice level (centre + 0.55r + 0.82r + rim r) with
 *    planar UVs, radial aDepth darkening and the recessed-crack shader from
 *    materials.js (parallax grooves, groove-wall normals, water under cracks);
 *  - ice edge wall: from the rim ring down to the ground (buried 0.25 below the
 *    terrain), closing any slit where the jittered rim sits above the bowl slope;
 *    where the rim ring is buried the wall hides inside the terrain and the
 *    visible waterline self-adjusts to where the ice plane meets the bowl;
 *  - waterline: the sheet edge is buried in the wide, gentle shore slope where
 *    the ice plane meets the bowl, so the pan blends into the snow with no hard
 *    sticker edge and no skirt shards;
 * 2026-12-22 remnant pass (user: weird blue chunks outside the lake): an uncapped
 * ice level could sit ABOVE low patches of the shore noise, so the flat sheet's
 * rim ring floated over those dips and terminated against rising snow as dark
 * sliver chunks ringing the basin. The level is now capped by the lowest ground
 * sampled on rings just outside the sheet footprint, so every rim/wall vertex
 * sits below the local snow: the sheet is buried wherever the snow is higher and
 * the visible waterline is always where the ice plane meets the bowl.
 * ice level = max(floor + 0.6, min(floor + clamp(0.55 * (rim - floor), 1.3, 2.6),
 *               rim - 0.9, minGround - 0.6)):
 * always a distance above the bottom and below the rim, so the basin reads as a
 * genuine hole with ice sitting inside it (frozen water, not a puddle on the
 * floor). Each basin (from terrain.lakePansInZ — the same descriptors lakeAt
 * uses for the terrain depression) gets one sheet; discs are built per chunk and
 * recycled with it (geometries disposed on rebuild); the shared materials are
 * never disposed. No colliders — pure visual. */
import * as THREE from 'three';
import { hash2, clamp } from '../core/utils.js';
import { CHUNK_L } from '../core/config.js';

const SEG = 14;                                  // rim segments per pan
const ICE_IN = new THREE.Color(0x35487e);        // muted grey-indigo ice skin
const ICE_MID = new THREE.Color(0x2a3a68);       // deeper grey-indigo band
const ICE_RIM = new THREE.Color(0xb8c8e8);       // pale frozen-edge band
const ICE_WALL = new THREE.Color(0x8fa6c9);      // pale blue ice edge below the line

/* build one pan: returns { disc } (shader ice with variant texture + UVs).
 * Exported for the standalone preview harness in tests/. */
export function buildPan(pan, terrain, discMat) {
  const seed = pan.seed;
  const cx = pan.x, cz = pan.z;

  /* shore height sampled just outside the pan fade zone (mask ≈ 0 there) and the
   * depressed floor at the centre (mask ≈ 1): the ice sheet is set between them */
  let rimSum = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    rimSum += terrain.heightAt(cx + Math.cos(a) * pan.r * 1.22, cz + Math.sin(a) * pan.r * 1.22);
  }
  const rimY = rimSum / 8;
  const floorY = terrain.heightAt(cx, cz);
  /* lowest ground just outside the sheet footprint (rim jitter reaches 1.13r):
   * capping the ice level below it keeps the whole rim ring and wall buried in
   * the snow wherever the shore noise dips, instead of floating over it */
  let minGround = Infinity;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    for (let f = 0; f < 3; f++) {
      const rr = pan.r * (1.18 + 0.12 * f);
      const g = terrain.heightAt(cx + ca * rr, cz + sa * rr);
      if (g < minGround) minGround = g;
    }
  }
  const iceY = Math.max(floorY + 0.6, Math.min(
    floorY + clamp((rimY - floorY) * 0.55, 1.3, 2.6),
    rimY - 0.9,
    minGround - 0.6));

  /* rings: flat sheet at ice level (centre, 0.55r, 0.82r, rim r). No skirt: the
   * sheet edge is buried in the shore slope at the waterline (or closed by the
   * wall where the jitter exposes it), so a skirt ramp from ice level up to the
   * full shore height only produced tilted sliver shards around the rim */
  const fracs = [0.55, 0.82, 1.0];
  const rings = [];
  for (let ri = 0; ri < fracs.length; ri++) {
    const ring = [];
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const jr = 1 + (hash2(seed * 2 + i, 13 + ri * 7) - 0.5) * (ri >= 2 ? 0.26 : 0.16);
      const ja = (hash2(seed * 2 + i, 29 + ri * 7) - 0.5) * 0.09;
      const rr = pan.r * fracs[ri] * jr;
      const aa = a + ja;
      const vx = cx + Math.cos(aa) * rr;
      const vz = cz + Math.sin(aa) * rr;
      ring.push([vx, iceY, vz]);
    }
    rings.push(ring);
  }
  /* wall bottom: same (x, z) as the rim ring, buried below the ground so the ice
   * edge closes into the bowl without a slit or a floating rim. Buried 0.9 (not
   * 0.25): the terrain mesh is ~8 u per quad, so its chord dips ~0.3-0.5 below
   * the true surface near the shore — a shallow bury exposed the wall top as a
   * pale sliver ring around the basin (2026-12-22 remnant pass) */
  const wall = rings[2].map(v => [v[0], terrain.heightAt(v[0], v[2]) - 0.9, v[2]]);
  const centre = [cx, iceY, cz];

  /* planar UVs spanning the pan rim-to-rim; aTexScale = metres per UV so
   * the shader converts the height field to world metres per pan */
  const texM = pan.r * 2.2;
  const dPos = [], dCol = [], dDepth = [], dUV = [];
  const c = new THREE.Color();
  const STEEL = new THREE.Color(0x5a7a9a);
  function facetColor(base, salt) {
    c.copy(base);
    const j = 0.9 + 0.2 * hash2(Math.round(salt * 7.7) + 3, Math.round(salt * 3.1) + 5);
    c.multiplyScalar(j);
    if (hash2(Math.round(salt * 5.3) + 11, Math.round(salt * 2.7) + 13) < 0.22) c.lerp(STEEL, 0.25);
    return c;
  }
  /* depth at a vertex: 0 at the rim → 1 at the centre (the "hole" is deepest) */
  function depthAt(v) {
    const dx = v[0] - cx, dz = v[2] - cz;
    return Math.max(0, Math.min(1, 1 - Math.sqrt(dx * dx + dz * dz) / (pan.r * 1.05)));
  }
  function pushTri(p0, p1, p2, base, salt, depths) {
    dPos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    const fc = facetColor(base, salt);
    for (let k = 0; k < 3; k++) dCol.push(fc.r, fc.g, fc.b);
    if (depths) dDepth.push(depths[0], depths[1], depths[2]);
    else dDepth.push(depthAt(p0), depthAt(p1), depthAt(p2));
    for (let k = 0; k < 3; k++) {
      const p = [p0, p1, p2][k];
      dUV.push((p[0] - cx) / texM + 0.5, (p[2] - cz) / texM + 0.5);
    }
  }

  /* flat sheet: centre fan + two bands, all at ice level */
  for (let i = 0; i < SEG; i++) {
    const i2 = (i + 1) % SEG;
    pushTri(centre, rings[0][i], rings[0][i2], ICE_IN, seed + i);
  }
  for (let i = 0; i < SEG; i++) {
    const i2 = (i + 1) % SEG;
    pushTri(rings[0][i], rings[1][i], rings[1][i2], ICE_MID, seed + i + 50);
    pushTri(rings[0][i], rings[1][i2], rings[0][i2], ICE_MID, seed + i + 100);
  }
  for (let i = 0; i < SEG; i++) {
    const i2 = (i + 1) % SEG;
    pushTri(rings[1][i], rings[2][i], rings[2][i2], ICE_RIM, seed + i + 150);
    pushTri(rings[1][i], rings[2][i2], rings[1][i2], ICE_RIM, seed + i + 200);
  }
  /* ice edge wall: rim ring down into the bowl (pale at the waterline, darker
   * with depth); buried segments hide inside the terrain on their own */
  for (let i = 0; i < SEG; i++) {
    const i2 = (i + 1) % SEG;
    pushTri(rings[2][i], wall[i], wall[i2], ICE_WALL, seed + i + 350, [0.18, 0.7, 0.7]);
    pushTri(rings[2][i], wall[i2], rings[2][i2], ICE_WALL, seed + i + 400, [0.18, 0.7, 0.18]);
  }

  const dGeo = new THREE.BufferGeometry();
  dGeo.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
  dGeo.setAttribute('color', new THREE.Float32BufferAttribute(dCol, 3));
  dGeo.setAttribute('aDepth', new THREE.Float32BufferAttribute(dDepth, 1));
  dGeo.setAttribute('uv', new THREE.Float32BufferAttribute(dUV, 2));
  dGeo.setAttribute('aTexScale', new THREE.Float32BufferAttribute(new Array(dPos.length / 3).fill(texM), 1));
  const disc = new THREE.Mesh(dGeo, discMat);
  disc.frustumCulled = true;

  return { disc };
}

export function createLakeVisuals(game) {
  return {
    placeLakes(ch, terrain) {
      if (ch.lakeGroup) {
        game.scene.remove(ch.lakeGroup);
        ch.lakeGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); });
        ch.lakeGroup = null;
      }
      const z0 = ch.zBase - CHUNK_L / 2, z1 = ch.zBase + CHUNK_L / 2;
      const pans = terrain.lakePansInZ(z0, z1);
      if (!pans.length) return;
      const group = new THREE.Group();
      const mats = game.materials.lakeMats;
      for (const pan of pans) {
        if (terrain.inTown(pan.x, pan.z)) continue;
        /* per-pan variant: seed picks one of the generated ice textures */
        const discMat = mats[Math.abs(pan.seed) % mats.length];
        const { disc } = buildPan(pan, terrain, discMat);
        group.add(disc);
      }
      if (group.children.length) {
        game.scene.add(group);
        ch.lakeGroup = group;
      }
    },
  };
}
