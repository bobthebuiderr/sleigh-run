/* ================= collision primitives =================
 * Exact convex-primitive distance tests and the solid-of-revolution /
 * collider-construction helpers. Hitboxes hug the real 3D parts.
 *   Obstacles: exact convex primitives per part — spheres (t:0) or solids of
 *   revolution (t:1, the convex hull of two discs: cone / frustum / cylinder).
 *   Ship & reindeer: oriented boxes + spheres.
 *   sphere-vs-sphere, sphere-vs-solid and sphere-vs-box tests are exact; boxes
 *   vs solids of revolution use a precomputed sphere chain hugging each part
 *   (deviation < 0.15). Fast motion never tunnels: the ship is sub-stepped along
 *   its frame displacement before every narrow-phase test.
 * Moved verbatim from the original single-file implementation. */
import * as THREE from 'three';
import { clamp } from '../core/utils.js';

const REV_POLY = new Float32Array(8);

export function dist2DPoly(px, py, P, n) {
  let sign = 0, inside = true;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x1 = P[2 * i], y1 = P[2 * i + 1], x2 = P[2 * j], y2 = P[2 * j + 1];
    const cr = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
    if (cr > 1e-9) { if (sign < 0) { inside = false; break; } sign = 1; }
    else if (cr < -1e-9) { if (sign > 0) { inside = false; break; } sign = -1; }
  }
  if (inside) return 0;
  let best = 1e18;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x1 = P[2 * i], y1 = P[2 * i + 1], x2 = P[2 * j], y2 = P[2 * j + 1];
    const dx = x2 - x1, dy = y2 - y1;
    const L2 = dx * dx + dy * dy;
    let t = L2 > 0 ? ((px - x1) * dx + (py - y1) * dy) / L2 : 0;
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    const ex = px - (x1 + dx * t), ey = py - (y1 + dy * t);
    const d2 = ex * ex + ey * ey;
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

/* exact distance from a point to a solid of revolution (hull of disc(p0,r0) and disc(p1,r1)) */
export function distPointREV(X, Y, Z, ox, oy, oz, r0, ex, ey, ez, r1) {
  const ax = ex - ox, ay = ey - oy, az = ez - oz;
  const L = Math.sqrt(ax * ax + ay * ay + az * az);
  const dx = X - ox, dy = Y - oy, dz = Z - oz;
  if (L < 1e-9) {
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const rr = Math.max(r0, r1);
    return d <= rr ? 0 : d - rr;
  }
  const ux = ax / L, uy = ay / L, uz = az / L;
  const h = dx * ux + dy * uy + dz * uz;
  const rx = dx - h * ux, ry = dy - h * uy, rz = dz - h * uz;
  const rho = Math.sqrt(rx * rx + ry * ry + rz * rz);
  const P = REV_POLY;
  P[0] = 0; P[1] = 0; P[2] = L; P[3] = 0; P[4] = L; P[5] = r1; P[6] = 0; P[7] = r0;
  return dist2DPoly(h, rho, P, 4);
}

/* sphere-chain decomposition of a solid of revolution (for box hits).
   Caps are inset so the chain never bulges past the flat ends. */
export function addRevSpheres(out, x0, y0, z0, r0, x1, y1, z1, r1) {
  const ax = x1 - x0, ay = y1 - y0, az = z1 - z0;
  const L = Math.sqrt(ax * ax + ay * ay + az * az);
  if (L < 1e-6) { out.push(x0, y0, z0, Math.max(r0, r1)); return; }
  const ux = ax / L, uy = ay / L, uz = az / L;
  const dr = r1 - r0;
  const m = Math.abs(dr) / L;
  const t0 = clamp(0.06 * r0, 0.05, 0.5), t1 = L - clamp(0.06 * r1, 0.05, 0.5);
  if (t1 <= t0) { out.push(x0 + ux * L * 0.5, y0 + uy * L * 0.5, z0 + uz * L * 0.5, (r0 + r1) * 0.5); return; }
  let t = t0;
  for (; ;) {
    const r = r0 + dr * (t / L);
    out.push(x0 + ux * t, y0 + uy * t, z0 + uz * t, r > 0.05 ? r : 0.05);
    if (t >= t1) break;
    const dmax = m < 0.95 ? (2 * r * m / (1 - m * m)) : 3 * r;
    let step = 0.6 * dmax;
    if (step < 0.26) step = 0.26;
    const cap = 2.2 * r + 0.35;
    if (step > cap) step = cap;
    t += step;
    if (t > t1) t = t1;
  }
}

/* exact sphere vs oriented box (world axes a0..a2, half extents h) */
export function sphObbHit(sx, sy, sz, sr, cx, cy, cz, a0x, a0y, a0z, a1x, a1y, a1z, a2x, a2y, a2z, hx, hy, hz) {
  const dx = sx - cx, dy = sy - cy, dz = sz - cz;
  const lx = dx * a0x + dy * a0y + dz * a0z;
  const ly = dx * a1x + dy * a1y + dz * a1z;
  const lz = dx * a2x + dy * a2y + dz * a2z;
  const qx = lx < -hx ? -hx : (lx > hx ? hx : lx);
  const qy = ly < -hy ? -hy : (ly > hy ? hy : ly);
  const qz = lz < -hz ? -hz : (lz > hz ? hz : lz);
  const ex = lx - qx, ey = ly - qy, ez = lz - qz;
  return ex * ex + ey * ey + ez * ez <= sr * sr;
}

/* ---- collider construction helpers (solid descriptor format) ---- */

/* octahedron half-extents (ex,ey,ez), placed/oriented by matrix m -> two cones sharing the equator disc */
export function addBipy(sol, m, ex, ey) {
  const c = new THREE.Vector3(0, 0, 0).applyMatrix4(m);
  const a = new THREE.Vector3(0, ey, 0).applyMatrix4(m);
  const b = new THREE.Vector3(0, -ey, 0).applyMatrix4(m);
  /* AUDIT FIX (2026-12-20, N14): the equator disc was 0.82·ex, but the octahedron's
     equatorial vertices sit AT ex — the old radius under-covered the equatorial band
     by up to ~0.4 world units on scaled variants (equator clips passed through).
     The full half-extent covers the square cross-section exactly. */
  const eq = ex;
  sol.push({ t: 1, x0: c.x, y0: c.y, z0: c.z, r0: eq, x1: a.x, y1: a.y, z1: a.z, r1: 0 });
  sol.push({ t: 1, x0: c.x, y0: c.y, z0: c.z, r0: eq, x1: b.x, y1: b.y, z1: b.z, r1: 0 });
}

/* pine colliders: trunk spheres + one exact cone per visual tier */
export function addPineSolids(sol, x, y, z, sc) {
  sol.push({ t: 0, x, y: y + 0.4 * sc, z, r: 0.52 * sc });
  sol.push({ t: 0, x, y: y + 1.1 * sc, z, r: 0.48 * sc });
  sol.push({ t: 0, x, y: y + 1.9 * sc, z, r: 0.42 * sc });
  sol.push({ t: 1, x0: x, y0: y + 1.1 * sc, z0: z, r0: 2.6 * sc, x1: x, y1: y + 3.7 * sc, z1: z, r1: 0 });
  sol.push({ t: 1, x0: x, y0: y + 2.85 * sc, z0: z, r0: 2.0 * sc, x1: x, y1: y + 5.15 * sc, z1: z, r1: 0 });
  sol.push({ t: 1, x0: x, y0: y + 4.6 * sc, z0: z, r0: 1.4 * sc, x1: x, y1: y + 6.6 * sc, z1: z, r1: 0 });
  sol.push({ t: 1, x0: x, y0: y + 6.3 * sc, z0: z, r0: 0.7 * sc, x1: x, y1: y + 7.3 * sc, z1: z, r1: 0 });
}

export function scaleSolids(sol, s) {
  if (s === 1) return sol;
  for (const p of sol) {
    if (p.t === 0) { p.x *= s; p.y *= s; p.z *= s; p.r *= s; }
    else { p.x0 *= s; p.y0 *= s; p.z0 *= s; p.r0 *= s; p.x1 *= s; p.y1 *= s; p.z1 *= s; p.r1 *= s; }
  }
  return sol;
}

export function computeBound(sol) {
  let b = 0;
  for (const s of sol) {
    if (s.t === 0) b = Math.max(b, Math.sqrt(s.x * s.x + s.y * s.y + s.z * s.z) + s.r);
    else b = Math.max(b, Math.sqrt(s.x0 * s.x0 + s.y0 * s.y0 + s.z0 * s.z0) + s.r0, Math.sqrt(s.x1 * s.x1 + s.y1 * s.y1 + s.z1 * s.z1) + s.r1);
  }
  return b;
}

/* sphere chain used for box-vs-solid hits (flat-wide parts marked noChain are skipped) */
export function buildChain(sol) {
  const pts = [];
  for (const s of sol) {
    if (s.t === 0) pts.push(s.x, s.y, s.z, s.r);
    else if (!s.noChain) addRevSpheres(pts, s.x0, s.y0, s.z0, s.r0, s.x1, s.y1, s.z1, s.r1);
  }
  return new Float32Array(pts);
}

export function makeVariant(v, s) {
  if (s !== 1) { v.geo.scale(s, s, s); scaleSolids(v.solids, s); }
  v.boundR = computeBound(v.solids);
  v.chain = buildChain(v.solids);
  return v;
}
