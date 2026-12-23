/* ================= environmental detail props =================
 * 2026-12-21 environment pass: the per-chunk instanced detail layer — snow-
 * covered rocks, ice formations, fallen trees, snowbanks, mountain caves and
 * snow-covered bridges. Everything is a low-poly merge of the game's existing
 * palette primitives, instanced per chunk (bounded caps, rebuilt with the
 * chunk, never re-randomised per frame) so hillside variety costs a handful of
 * draw calls. None of these carry colliders — they are visual detail, exactly
 * like the original hillside trees, so collision behaviour is untouched.
 *
 * Shared geometries are module singletons (built once, reused by every chunk —
 * "object reuse"); the rare props (caves, bridges) are merged per chunk into
 * ONE disposable geometry (mergeGeos with c:null preserves the baked per-part
 * colors) so chunk recycling can dispose it safely without touching the
 * shared singletons. Placement reads terrain.heightAt / inTown / lakeAt, so
 * props seat on the same height source everything else uses. */
import * as THREE from 'three';
import { rand } from '../core/utils.js';
import { mtx, mergeGeos } from '../core/threeUtils.js';
import { fallenGeo } from './pines.js';
import { CHUNK_L } from '../core/config.js';

/* ---- shared geometry singletons ---- */

/* snow-covered rock: a grey boulder with a snow cap and a companion chunk */
export const rockGeo = mergeGeos([
  { g: (() => { const g = new THREE.IcosahedronGeometry(1, 0); g.scale(1, 0.72, 0.9); return g; })(), c: 0x66758c },
  { g: (() => { const g = new THREE.IcosahedronGeometry(0.8, 0); g.scale(1.05, 0.5, 0.95); return g; })(), c: 0xeef5ff, m: mtx(0.05, 0.55, 0) },
  { g: new THREE.IcosahedronGeometry(0.45, 0), c: 0x5c6a80, m: mtx(1.1, -0.1, 0.5) },
]);

/* ice formation: a cluster of pale-blue spikes seated on a shard base */
export const iceGeo = mergeGeos([
  /* 2026-12-21 lake pass: spikes tuned to the new blue ice palette */
  { g: (() => { const g = new THREE.OctahedronGeometry(0.7, 0); g.scale(0.55, 1.9, 0.55); return g; })(), c: 0x7fc9f4, m: mtx(0, 1.1, 0, 0.12, 0, 0.1) },
  { g: (() => { const g = new THREE.OctahedronGeometry(0.55, 0); g.scale(0.5, 1.5, 0.5); return g; })(), c: 0xa8dcfa, m: mtx(0.9, 0.8, 0.3, -0.15, 0, -0.22) },
  { g: (() => { const g = new THREE.OctahedronGeometry(0.5, 0); g.scale(0.5, 1.3, 0.5); return g; })(), c: 0xa8dcfa, m: mtx(-0.8, 0.7, -0.4, 0.1, 0, 0.2) },
  { g: (() => { const g = new THREE.OctahedronGeometry(0.9, 0); g.scale(0.85, 0.5, 0.85); return g; })(), c: 0xe8f6ff, m: mtx(0, 0.1, 0) },
]);

/* snowbank: a wind-carved mound with a smaller companion drift */
export const driftGeo = mergeGeos([
  { g: (() => { const g = new THREE.IcosahedronGeometry(1, 1); g.scale(1.7, 0.45, 1.15); return g; })(), c: 0xf2f8ff },
  { g: (() => { const g = new THREE.IcosahedronGeometry(0.55, 0); g.scale(1.6, 0.5, 1.1); return g; })(), c: 0xe8f1fb, m: mtx(1.5, -0.1, 0.4) },
]);

/* mountain cave: a dark tunnel mouth sunk into a flank, ringed by a snow arch
 * and a drifted snow shelf; the opening faces local +Z (rotation.y aims it at
 * the valley when placed on a flank) */
export const caveGeo = mergeGeos([
  { g: new THREE.CylinderGeometry(2.3, 2.7, 6, 8), c: 0x141d30, m: mtx(0, 0, 0, Math.PI / 2, 0, 0) },
  { g: new THREE.TorusGeometry(2.5, 0.55, 5, 12, Math.PI), c: 0xeef5ff, m: mtx(0, 0.2, 2.6) },
  { g: new THREE.BoxGeometry(6.4, 0.7, 3.4), c: 0xeef5ff, m: mtx(0, -2.2, 1.4) },
  { g: new THREE.IcosahedronGeometry(1.4, 0), c: 0xdfe9f5, m: mtx(3.1, -1.8, 2.2) },
  { g: new THREE.IcosahedronGeometry(1.2, 0), c: 0xdfe9f5, m: mtx(-3.0, -1.9, 2.0) },
]);

/* snow-covered bridge: a wooden deck with snow-topped rails and ice piers —
 * spans frozen lakes and streams on the valley floor */
export const bridgeGeo = mergeGeos([
  { g: new THREE.BoxGeometry(9, 0.5, 3.2), c: 0x6e5140, m: mtx(0, 0, 0) },
  { g: new THREE.BoxGeometry(9.2, 0.28, 3.4), c: 0xf2f8ff, m: mtx(0, 0.38, 0) },
  { g: new THREE.BoxGeometry(9, 0.3, 0.22), c: 0x6e5140, m: mtx(0, 0.85, 1.5) },
  { g: new THREE.BoxGeometry(9, 0.3, 0.22), c: 0x6e5140, m: mtx(0, 0.85, -1.5) },
  { g: new THREE.BoxGeometry(9.1, 0.16, 0.3), c: 0xeef5ff, m: mtx(0, 1.05, 1.5) },
  { g: new THREE.BoxGeometry(9.1, 0.16, 0.3), c: 0xeef5ff, m: mtx(0, 1.05, -1.5) },
  { g: new THREE.CylinderGeometry(0.45, 0.65, 3.2, 6), c: 0x9fd8ff, m: mtx(3.2, -1.7, 0) },
  { g: new THREE.CylinderGeometry(0.45, 0.65, 3.2, 6), c: 0x9fd8ff, m: mtx(-3.2, -1.7, 0) },
]);

/* instanced caps (bounded pools — the same discipline as the tree InstancedMesh) */
export const PROP_CAPS = { rock: 64, ice: 48, fallen: 20, drift: 80 };

/* build the per-chunk instanced meshes + rare-prop holder; added to the scene
 * once and recycled with the chunk (counts reset on every rebuild) */
export function buildChunkProps(game) {
  const rockIM = new THREE.InstancedMesh(rockGeo, game.materials.townSolidMat, PROP_CAPS.rock);
  const iceIM = new THREE.InstancedMesh(iceGeo, game.materials.townSolidMat, PROP_CAPS.ice);
  const fallIM = new THREE.InstancedMesh(fallenGeo, game.materials.townSolidMat, PROP_CAPS.fallen);
  const driftIM = new THREE.InstancedMesh(driftGeo, game.materials.townSolidMat, PROP_CAPS.drift);
  for (const im of [rockIM, iceIM, fallIM, driftIM]) {
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.count = 0;
    /* frustum-culled via instance-aware bounding spheres (recomputed per rebuild) */
    im.frustumCulled = true;
    game.scene.add(im);
  }
  return { rockIM, iceIM, fallIM, driftIM, rareMesh: null };
}

const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s3 = new THREE.Vector3();
const HALF_L = CHUNK_L / 2;

/* fill one chunk's props from the terrain height source. Rejection sampling
 * keeps rocks/ice/fallen/drifts out of villages and off lake ice; the forest
 * density noise lives in terrain.js (tree seating) so clearings and dense
 * stands alternate along the lane. */
export function placeProps(ch, terrain, game) {
  const props = ch.props;
  const { rockIM, iceIM, fallIM, driftIM } = props;
  const zb = ch.zBase;

  function seat(im, cap, x, z, h, yOff, sc, ry, sx, sy, sz) {
    if (im.count >= cap) return;
    e.set(0, ry, 0); q.setFromEuler(e);
    v.set(x, h + yOff, z);
    s3.set(sx === undefined ? sc : sx, sy === undefined ? sc : sy, sz === undefined ? sc : sz);
    m4.compose(v, q, s3);
    im.setMatrixAt(im.count++, m4);
  }

  /* snow-covered rocks: flanks and valley edges, never on a village or lake */
  for (let i = 0; i < 90 && rockIM.count < PROP_CAPS.rock; i++) {
    const x = rand(-155, 155), z = zb + rand(-HALF_L, HALF_L);
    const h = terrain.heightAt(x, z);
    if (h < 3 || h > 95 || terrain.inTown(x, z) || terrain.lakeAt(x, z) > 0.15) continue;
    seat(rockIM, PROP_CAPS.rock, x, z, h, -0.25, rand(0.7, 2.4), rand(0, Math.PI * 2), rand(0.8, 1.5), rand(0.7, 1.2), rand(0.8, 1.4));
  }
  /* ice formations: frozen-lake rims and high rocky flanks */
  for (let i = 0; i < 70 && iceIM.count < PROP_CAPS.ice; i++) {
    const x = rand(-150, 150), z = zb + rand(-HALF_L, HALF_L);
    const h = terrain.heightAt(x, z);
    const lake = terrain.lakeAt(x, z);
    if (terrain.inTown(x, z)) continue;
    /* lake pass v6: the ice sheet sits mid-basin, so spikes seat on the dry shore
     * ring (mask < ~0.45 at the shallowest waterline), never under the ice line */
    const nearLake = lake > 0.12 && lake < 0.42;
    const rocky = h > 55;
    if (!nearLake && !rocky) continue;
    seat(iceIM, PROP_CAPS.ice, x, z, h, -0.2, rand(0.7, 1.8), rand(0, Math.PI * 2));
  }
  /* fallen trees: sparse, valley floor and lower flanks */
  for (let i = 0; i < 40 && fallIM.count < PROP_CAPS.fallen; i++) {
    const x = rand(-150, 150), z = zb + rand(-HALF_L, HALF_L);
    const h = terrain.heightAt(x, z);
    /* LAKE FIX (2026-12-22, user): fallen trunks never seat on lake ice — the
     * 0.05 mask keeps them on the shore snow, clear of the waterline */
    if (h < 2 || h > 45 || terrain.inTown(x, z) || terrain.lakeAt(x, z) > 0.05) continue;
    /* GROUNDING FIX (2026-12-22): sink the fallen trunk so its underside is
     * buried on slopes (the old +0.1 seat could leave it hovering downhill) */
    seat(fallIM, PROP_CAPS.fallen, x, z, h, -0.15, rand(0.7, 1.5), rand(0, Math.PI * 2));
  }
  /* snowbanks: strongest along the valley edges where the wind deposits snow */
  for (let i = 0; i < 120 && driftIM.count < PROP_CAPS.drift; i++) {
    const x = rand(-150, 150), z = zb + rand(-HALF_L, HALF_L);
    const h = terrain.heightAt(x, z);
    if (h > 35 || terrain.inTown(x, z) || terrain.lakeAt(x, z) > 0.2) continue;
    const edge = Math.abs(x) > 20 ? 1 : 0.45;
    if (Math.random() > edge) continue;
    seat(driftIM, PROP_CAPS.drift, x, z, h, -0.35, rand(0.9, 2.6), rand(0, Math.PI * 2), rand(1, 2.2), rand(0.7, 1.1), rand(1, 1.8));
  }

  /* rare props: mountain caves on the flanks + snow-covered bridges over lakes.
     Merged per chunk into one disposable geometry; the shared singletons are
     never disposed (c:null merge preserves their baked colors). */
  const rare = [];
  for (let i = 0; i < 4; i++) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = side * rand(62, 108), z = zb + rand(-HALF_L, HALF_L);
    const h = terrain.heightAt(x, z);
    if (h < 20 || h > 95 || Math.random() > 0.5) continue;      // caves are rare
    const ry = side > 0 ? -Math.PI / 2 : Math.PI / 2;           // mouth faces the valley
    const sc = rand(0.9, 1.5);
    e.set(0, ry, 0); q.setFromEuler(e);
    rare.push({ g: caveGeo, c: null, m: new THREE.Matrix4().compose(v.set(x, h + 1.2 * sc, z), q, s3.set(sc, sc, sc)) });
  }
  for (let i = 0; i < 3; i++) {
    const x = rand(-20, 20), z = zb + rand(-HALF_L, HALF_L);
    if (terrain.lakeAt(x, z) < 0.55 || terrain.inTown(x, z)) continue;   // bridge a real lake
    const h = terrain.heightAt(x, z);
    e.set(0, rand(0, Math.PI), 0); q.setFromEuler(e);
    const sc = rand(0.9, 1.3);
    rare.push({ g: bridgeGeo, c: null, m: new THREE.Matrix4().compose(v.set(x, h + 1.4, z), q, s3.set(sc, sc, sc)) });
  }
  if (props.rareMesh) {
    game.scene.remove(props.rareMesh);
    props.rareMesh.geometry.dispose();
    props.rareMesh = null;
  }
  if (rare.length) {
    const mesh = new THREE.Mesh(mergeGeos(rare), game.materials.townSolidMat);
    game.scene.add(mesh);
    props.rareMesh = mesh;
  }
  for (const im of [rockIM, iceIM, fallIM, driftIM]) {
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
  }
}
