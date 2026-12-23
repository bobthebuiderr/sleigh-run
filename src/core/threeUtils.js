/* ================= three.js geometry helpers =================
 * Matrix/merge utilities shared by every geometry builder.
 * Moved verbatim from the original single-file implementation. */
import * as THREE from 'three';

export function mtx(x, y, z, rx, ry, rz, s) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0));
  const v = (s === undefined) ? 1 : s;
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(v, v, v));
}

/* merge a list of {g: geometry, c: color, m?: matrix} into one vertex-colored geometry (flat shaded).
 * `c: null` preserves the source geometry's existing color attribute (used by
 * the environment-pass prop merges, which carry baked per-part colors). */
export function mergeGeos(items) {
  const pos = [], col = [];
  const c = new THREE.Color();
  for (const it of items) {
    let g = it.g.clone();
    if (it.m) g.applyMatrix4(it.m);
    if (g.index) g = g.toNonIndexed();
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i++) pos.push(p[i]);
    const n = g.attributes.position.count;
    if (it.cFn) {
      for (let i = 0; i < n; i++) { const rgb = it.cFn(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); col.push(rgb[0], rgb[1], rgb[2]); }
    } else if (it.c === null) {
      const src = g.attributes.color;
      if (src) { for (let i = 0; i < n; i++) col.push(src.getX(i), src.getY(i), src.getZ(i)); }
      else { for (let i = 0; i < n; i++) col.push(1, 1, 1); }
    } else {
      c.set(it.c);
      for (let i = 0; i < n; i++) col.push(c.r, c.g, c.b);
    }
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  /* Flat-shaded materials derive lighting normals per-fragment, so merged
   * geometries never needed a normal attribute — but the blizzard snow shader
   * reads the vertex `normal` to find up-facing surfaces. computeVertexNormals
   * on the non-indexed soup yields per-face (flat) normals, which is exactly
   * what the snow shader wants and is invisible to flat-shaded lighting. */
  geo.computeVertexNormals();
  return geo;
}

/* Dispose a group's geometries when it is recycled. Sprites (shared halo
 * material) and meshes flagged `userData.sharedGeo` (module-singleton
 * geometries, e.g. the windmill sail crosses) are skipped so shared buffers
 * are never disposed out from under other villages. */
export function disposeGroup(g) { g.traverse(o => { if (o.geometry && !o.isSprite && !o.userData.sharedGeo) o.geometry.dispose(); }); }
