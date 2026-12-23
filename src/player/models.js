/* ================= sleigh & reindeer models =================
 * Vertex-colored low-poly geometry builders for the sleigh team.
 *
 * 2026-12-20 art pass v4: clean, non-overlapping sculpted royal sleigh:
 *  - zero coplanar Z-fighting: central prow, floor, and rear wall fit cleanly
 *    between the extruded side walls;
 *  - smooth extruded curved front prow + scrolled hood + olive-green bolster;
 *  - subdivided buffalo-plaid seat & backrest (crisp per-vertex checks, no
 *    muddled corner interpolation);
 *  - continuous walnut-wood runners with rear C-curls, sweeping front arms,
 *    running boards, arched struts, front hitch crossbar, and copper baubles;
 *  - champagne-brass double balustrade + crisp warm-gold relief scrollwork
 *    and rear floral rosette medallion;
 *  - Santa + swaying gift sack + colorful wrapped presents.
 *
 * Hitbox anchors preserved (shipColliders.js). */
import * as THREE from 'three';
import { mtx, mergeGeos } from '../core/threeUtils.js';

const RED = 0xc4161e, DARK_RED = 0x8a0d14, GOLD = 0xe5b254, GOLD_PALE = 0xf5d6a4,
      BRASS = 0xd9a875, BRASS_LT = 0xf2d1a7, COPPER = 0xc95e48,
      WOOD = 0x5e3a1d, WOOD_DK = 0x402511, WOOD_LT = 0x784c28,
      GREEN = 0x1f6338, GREEN_DK = 0x144224,
      ROLL_GREEN = 0x2f7347, ROLL_SHEEN = 0x8f7c54,
      PLUM = 0x7a1f30, PLUM_DK = 0x2b141a, PLUM_DEEP = 0x170a0d,
      SKIN = 0xf2c9a0, WHITE = 0xf5f7fa, BLACK = 0x2b2b30;

/* crisp burgundy & charcoal buffalo plaid (requires subdivided box geometry) */
function plaidCFn(x, y, z) {
  const c = new THREE.Color();
  const s = 0.34;
  const cx = Math.floor((x + 10) / s) % 2;
  const cy = Math.floor((y + 10) / s) % 2;
  const cz = Math.floor((z + 10) / s) % 2;
  const dark = (cx + cy + cz) % 2;
  if (cx === 0 && (cy === 0 || cz === 0)) c.set(PLUM_DEEP);
  else if (dark) c.set(PLUM_DK);
  else c.set(PLUM);
  return [c.r, c.g, c.b];
}

/* Extrude a 2D shape defined in (-z, y) along the X axis centered at xPos */
function extrudeZY(shape, depth, xPos, curveSegments = 12) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments });
  g.translate(0, 0, -depth / 2);
  g.rotateY(Math.PI / 2);
  g.translate(xPos, 0, 0);
  return g;
}

/* Smooth flat-ribbon 2D shape from a centerline of [z, y] points */
function ribbonShapeZY(pts, halfThick) {
  const left = [], right = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let dz = next[0] - prev[0];
    let dy = next[1] - prev[1];
    const len = Math.hypot(dz, dy) || 1;
    dz /= len; dy /= len;
    const nz = -dy, ny = dz;
    left.push([p[0] + nz * halfThick, p[1] + ny * halfThick]);
    right.push([p[0] - nz * halfThick, p[1] - ny * halfThick]);
  }
  const s = new THREE.Shape();
  s.moveTo(-left[0][0], left[0][1]);
  for (let i = 1; i < left.length; i++) s.lineTo(-left[i][0], left[i][1]);
  for (let i = right.length - 1; i >= 0; i--) s.lineTo(-right[i][0], right[i][1]);
  s.closePath();
  return s;
}

/* Tube along a 3D CatmullRomCurve3 */
function tube3D(pts, radius, tubularSegs = 22, radialSegs = 7) {
  const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], p[2])));
  return new THREE.TubeGeometry(curve, tubularSegs, radius, radialSegs, false);
}

/* Cylinder limb from point a to point b (arrays) */
function limb(a, b, r0, r1, col, seg = 7) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  const mat = new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
  return { g: new THREE.CylinderGeometry(r1, r0, len, seg), c: col, m: mat };
}

/* Flat spiral curl in the Z/Y plane at x = fx (acanthus scroll terminal) */
function curlTube(fx, cz, cy, r0, turns, dir, a0) {
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12, a = a0 + dir * t * turns * Math.PI * 2, r = r0 * (1 - 0.72 * t);
    pts.push([fx, cy + Math.sin(a) * r, cz + Math.cos(a) * r]);
  }
  return tube3D(pts, 0.022, 14, 5);
}

/* Wrapped present box with non-overlapping crossed ribbon + bow */
function addPresent(it, x, y, z, w, h, d, ry, boxCol, ribCol) {
  it.push({ g: new THREE.BoxGeometry(w, h, d), c: boxCol, m: mtx(x, y, z, 0, ry, 0) });
  it.push({ g: new THREE.BoxGeometry(w + 0.03, h + 0.03, d * 0.2), c: ribCol, m: mtx(x, y, z, 0, ry, 0) });
  it.push({ g: new THREE.BoxGeometry(w * 0.2, h + 0.035, d + 0.03), c: ribCol, m: mtx(x, y, z, 0, ry, 0) });
  const r = Math.min(w, d) * 0.17;
  it.push({ g: new THREE.TorusGeometry(r, 0.04, 5, 8), c: ribCol, m: mtx(x, y + h / 2 + 0.08, z, 0.35, ry + 0.45, 0) });
  it.push({ g: new THREE.TorusGeometry(r, 0.04, 5, 8), c: ribCol, m: mtx(x, y + h / 2 + 0.08, z, -0.35, ry - 0.45, 0) });
}

export function buildSleighGeo() {
  const it = [];

  /* ---- 1. Continuous curved walnut-wood runners + rear C-curl + sweeping front arm ---- */
  const runnerPts = [
    [3.88, 1.02], [4.18, 1.12], [4.52, 0.94], [4.62, 0.56], [4.38, 0.24], [3.95, 0.16],
    [2.5, 0.16], [0.5, 0.16], [-1.5, 0.16], [-3.1, 0.16],
    [-3.85, 0.28], [-4.38, 0.68], [-4.52, 1.24], [-4.22, 1.78],
    [-3.65, 2.22], [-3.05, 2.68], [-2.72, 3.28], [-2.68, 3.82],
    [-2.92, 4.18], [-3.34, 4.16], [-3.58, 3.92],
  ];
  const runnerShape = ribbonShapeZY(runnerPts, 0.11);

  for (const sx of [-1, 1]) {
    const rx = sx * 2.1;
    it.push({ g: extrudeZY(runnerShape, 0.2, rx, 8), c: WOOD });
    it.push({ g: new THREE.BoxGeometry(0.4, 0.13, 5.65), c: WOOD_LT, m: mtx(rx, 1.18, 0.25) });

    for (const sz of [-1.7, 0.35, 2.25]) {
      it.push({ g: new THREE.TorusGeometry(0.54, 0.08, 6, 12, Math.PI), c: WOOD_DK, m: mtx(rx, 0.24, sz, 0, Math.PI / 2, 0) });
      it.push({ g: new THREE.BoxGeometry(0.16, 0.9, 0.15), c: WOOD, m: mtx(rx, 0.68, sz) });
    }

    /* hanging copper bauble on front wooden arm tip */
    it.push({ g: new THREE.CylinderGeometry(0.025, 0.025, 0.42, 6), c: BRASS, m: mtx(rx, 3.68, -3.56) });
    it.push({ g: new THREE.CylinderGeometry(0.08, 0.1, 0.1, 8), c: BRASS, m: mtx(rx, 3.45, -3.56) });
    it.push({ g: new THREE.SphereGeometry(0.28, 10, 8), c: COPPER, m: mtx(rx, 3.22, -3.56) });
  }

  for (const sz of [-1.7, 0.35, 2.25]) {
    it.push({ g: new THREE.BoxGeometry(4.0, 0.13, 0.2), c: WOOD_DK, m: mtx(0, 1.11, sz) });
  }

  /* front wooden hitch crossbar with brass rings & studs */
  it.push({ g: new THREE.BoxGeometry(4.52, 0.14, 0.42), c: WOOD_LT, m: mtx(0, 1.94, -3.96, 0.56, 0, 0) });
  for (const hx of [-1.45, 1.45]) {
    it.push({ g: new THREE.TorusGeometry(0.14, 0.035, 6, 12), c: BRASS_LT, m: mtx(hx, 2.1, -4.02) });
  }
  for (let i = -3; i <= 3; i++) {
    it.push({ g: new THREE.SphereGeometry(0.045, 6, 5), c: BRASS, m: mtx(i * 0.55, 2.02, -3.96) });
  }

  /* ---- 2. Sculpted crimson hull + green interior (clean non-overlapping fit) ---- */
  const hullSideShape = new THREE.Shape();
  hullSideShape.moveTo(-2.7, 1.25);
  hullSideShape.lineTo(2.45, 1.25);
  hullSideShape.quadraticCurveTo(2.85, 1.35, 2.82, 2.05);
  hullSideShape.quadraticCurveTo(2.76, 3.05, 2.52, 3.85);
  hullSideShape.quadraticCurveTo(2.68, 4.48, 3.12, 4.46);
  hullSideShape.quadraticCurveTo(3.42, 4.4, 3.36, 4.02);
  hullSideShape.quadraticCurveTo(3.15, 3.85, 2.75, 4.05);
  hullSideShape.quadraticCurveTo(2.32, 4.05, 2.22, 3.35);
  hullSideShape.lineTo(2.15, 1.72);
  hullSideShape.quadraticCurveTo(2.1, 1.48, 1.8, 1.48);
  hullSideShape.lineTo(0.28, 1.48);
  hullSideShape.quadraticCurveTo(-0.08, 1.5, -0.25, 1.88);
  hullSideShape.lineTo(-0.62, 3.22);
  hullSideShape.quadraticCurveTo(-0.72, 3.45, -0.95, 3.45);
  hullSideShape.lineTo(-2.35, 3.45);
  hullSideShape.lineTo(-3.48, 4.28);
  hullSideShape.lineTo(-3.62, 4.18);
  hullSideShape.quadraticCurveTo(-3.12, 2.45, -2.7, 1.25);
  hullSideShape.closePath();

  /* green inner cabin lining: strictly inset inside hullSideShape on Y and Z
     so green NEVER pokes through or intersects the red outer shell */
  const innerSideShape = new THREE.Shape();
  innerSideShape.moveTo(-2.52, 1.46);
  innerSideShape.lineTo(1.98, 1.46);
  innerSideShape.lineTo(1.98, 3.48);
  innerSideShape.lineTo(1.90, 3.48);
  innerSideShape.lineTo(1.90, 1.58);
  innerSideShape.lineTo(0.20, 1.58);
  innerSideShape.lineTo(-0.62, 3.28);
  innerSideShape.lineTo(-2.30, 3.28);
  innerSideShape.lineTo(-3.26, 4.04);
  innerSideShape.lineTo(-2.52, 1.46);
  innerSideShape.closePath();

  /* side walls occupy x in [1.71..1.93] and [-1.93..-1.71];
     inner green lining occupies [1.62..1.68] and [-1.68..-1.62] */
  for (const sx of [-1, 1]) {
    it.push({ g: extrudeZY(hullSideShape, 0.22, sx * 1.82, 14), c: RED });
    it.push({ g: extrudeZY(innerSideShape, 0.06, sx * 1.65, 10), c: GREEN });
  }

  /* central hull floor (strictly between side walls; green floor sits cleanly above red base) */
  it.push({ g: new THREE.BoxGeometry(3.4, 0.14, 5.05), c: DARK_RED, m: mtx(0, 1.32, -0.08) });
  it.push({ g: new THREE.BoxGeometry(3.22, 0.08, 4.56), c: GREEN_DK, m: mtx(0, 1.46, 0.02) });

  /* slanted rear wall (flush with +0.28 rad rear slope; green lining cleanly inset) */
  const rearTilt = 0.28;
  it.push({ g: new THREE.BoxGeometry(3.42, 3.04, 0.18), c: RED, m: mtx(0, 2.74, 3.13, rearTilt, 0, 0) });
  it.push({ g: new THREE.BoxGeometry(3.22, 2.76, 0.06), c: GREEN, m: mtx(0, 2.78, 2.94, rearTilt, 0, 0) });

  /* smooth continuous extruded front prow (outer red + strictly inset inner green dashboard) */
  const prowOuterPts = [
    [-2.45, 1.32], [-2.74, 1.56], [-2.82, 2.15], [-2.74, 2.92], [-2.56, 3.72], [-2.74, 4.32], [-3.18, 4.38],
  ];
  const prowInnerPts = [
    [-2.14, 1.52], [-2.28, 1.85], [-2.32, 2.48], [-2.26, 3.15], [-2.18, 3.68],
  ];
  it.push({ g: extrudeZY(ribbonShapeZY(prowOuterPts, 0.09), 3.42, 0, 12), c: RED });
  it.push({ g: extrudeZY(ribbonShapeZY(prowInnerPts, 0.04), 3.22, 0, 10), c: GREEN });

  /* rolled front bolster nested cleanly inside the scrolled red hood */
  it.push({ g: new THREE.CylinderGeometry(0.41, 0.41, 3.36, 14), c: ROLL_SHEEN, m: mtx(0, 4.0, -2.92, 0, 0, Math.PI / 2) });
  for (const sx of [-1, 1]) {
    it.push({ g: new THREE.CylinderGeometry(0.43, 0.43, 0.14, 14), c: ROLL_GREEN, m: mtx(sx * 1.66, 4.0, -2.92, 0, 0, Math.PI / 2) });
  }

  /* ---- 3. Champagne-brass rear & side balustrade with ball finials ---- */
  const railPts = [
    [-1.82, 3.82, 0.65], [-1.82, 3.82, 2.32], [-1.82, 4.62, 3.55],
    [0, 4.68, 3.66],
    [1.82, 4.62, 3.55], [1.82, 3.82, 2.32], [1.82, 3.82, 0.65],
  ];
  it.push({ g: tube3D(railPts, 0.065, 30, 7), c: BRASS_LT });
  const railLowPts = [
    [-1.82, 3.52, 0.72], [-1.82, 3.52, 2.32], [-1.82, 4.32, 3.5],
    [0, 4.38, 3.6],
    [1.82, 4.32, 3.5], [1.82, 3.52, 2.32], [1.82, 3.52, 0.72],
  ];
  it.push({ g: tube3D(railLowPts, 0.04, 26, 6), c: BRASS });

  for (const sx of [-1, 1]) {
    it.push({ g: new THREE.SphereGeometry(0.15, 8, 6), c: BRASS_LT, m: mtx(sx * 1.82, 3.82, 0.6) });
    for (const bz of [0.95, 1.55, 2.15]) {
      it.push({ g: new THREE.CylinderGeometry(0.035, 0.045, 0.4, 6), c: BRASS, m: mtx(sx * 1.82, 3.62, bz) });
    }
    it.push({ g: new THREE.CylinderGeometry(0.035, 0.045, 0.42, 6), c: BRASS, m: mtx(sx * 1.82, 4.02, 2.9, 0.25, 0, 0) });
  }
  for (let b = 0; b < 5; b++) {
    const bx = -1.35 + b * 0.675;
    it.push({ g: new THREE.CylinderGeometry(0.035, 0.045, 0.42, 6), c: BRASS, m: mtx(bx, 4.46, 3.58, 0.25, 0, 0) });
  }

  /* ---- 4. Delicate warm-gold baroque filigree (slender flush flourishes, no clunky rings) ---- */
  for (const sx of [-1, 1]) {
    const fx = sx * 1.945;
    /* upper & lower baroque scroll borders on the main red side panel (Image 3) */
    for (const [fy, dir] of [[3.02, -1], [1.72, 1]]) {
      /* central shell fan + slender sweeping S-scroll curves */
      it.push({ g: new THREE.SphereGeometry(0.08, 6, 5), c: GOLD_PALE, m: mtx(fx, fy, 1.55) });
      for (const s of [-1, 1]) {
        const sPts = [
          [fx, fy, 1.55 + s * 0.12],
          [fx, fy + dir * 0.08, 1.55 + s * 0.45],
          [fx, fy - dir * 0.06, 1.55 + s * 0.78],
          [fx, fy + dir * 0.14, 1.55 + s * 0.95],
        ];
        it.push({ g: tube3D(sPts, 0.024, 10, 5), c: BRASS_LT });
      }
    }
    /* slender rear-side flourish */
    it.push({ g: tube3D([[fx, 2.32, 2.86], [fx, 2.62, 2.94], [fx, 2.92, 2.88]], 0.022, 8, 5), c: BRASS });
    /* slender front-lower flourish */
    it.push({ g: tube3D([[fx, 1.66, -2.28], [fx, 1.88, -2.42], [fx, 2.12, -2.34]], 0.022, 8, 5), c: BRASS });
  }

  /* dark walnut top-rim trim along the side-panel edge (reference) + extra scroll curls */
  for (const sx of [-1, 1]) {
    const fx = sx * 1.84;
    it.push({ g: tube3D([[fx, 3.47, 0.95], [fx, 3.47, 2.3], [fx, 3.86, 2.95], [fx, 4.27, 3.44]], 0.07, 24, 6), c: WOOD_DK });
    it.push({ g: tube3D([[fx, 3.47, 0.95], [fx, 3.44, 0.7], [fx, 3.1, 0.6], [fx, 2.2, 0.32], [fx, 1.62, 0.08]], 0.065, 20, 6), c: WOOD_DK });
    for (const [fy, dir] of [[3.02, -1], [1.72, 1]]) {
      for (const s of [-1, 1]) {
        it.push({ g: curlTube(sx * 1.945, 1.55 + s * 0.95, fy + dir * 0.14 - dir * 0.1, 0.15, 1.25, s * dir, dir > 0 ? Math.PI : 0), c: BRASS_LT });
      }
    }
  }

  /* front prow symmetrical slender acanthus flourishes (Image 4) */
  for (const sx of [-1, 1]) {
    const upperFront = [
      [sx * 0.18, 3.24, -2.74],
      [sx * 0.56, 3.16, -2.76],
      [sx * 0.76, 2.82, -2.83],
      [sx * 0.62, 2.52, -2.88],
    ];
    const lowerFront = [
      [sx * 0.16, 1.98, -2.90],
      [sx * 0.48, 2.08, -2.90],
      [sx * 0.64, 1.86, -2.88],
    ];
    it.push({ g: tube3D(upperFront, 0.028, 10, 5), c: BRASS_LT });
    it.push({ g: tube3D(lowerFront, 0.025, 8, 5), c: BRASS });
  }

  /* rear wall circular floral rosette medallion (flush with +0.28 rad slanted back) */
  it.push({ g: new THREE.CylinderGeometry(0.68, 0.68, 0.06, 16), c: BRASS, m: mtx(0, 2.74, 3.26, Math.PI / 2 + rearTilt, 0, 0) });
  for (let p = 0; p < 12; p++) {
    const a = (p / 12) * Math.PI * 2;
    it.push({ g: new THREE.SphereGeometry(0.13, 6, 5), c: BRASS_LT, m: mtx(Math.cos(a) * 0.45, 2.74 + Math.sin(a) * 0.43, 3.29 + Math.sin(a) * 0.12) });
  }
  it.push({ g: new THREE.SphereGeometry(0.19, 7, 6), c: RED, m: mtx(0, 2.74, 3.31) });
  it.push({ g: new THREE.BoxGeometry(1.4, 0.07, 0.06), c: BRASS, m: mtx(0, 3.72, 3.54, rearTilt, 0, 0) });
  it.push({ g: new THREE.BoxGeometry(1.4, 0.07, 0.06), c: BRASS, m: mtx(0, 1.78, 2.98, rearTilt, 0, 0) });

  /* ---- 5. Crisp subdivided burgundy buffalo-plaid seat & backrest ---- */
  it.push({ g: new THREE.BoxGeometry(3.2, 1.08, 1.62, 12, 5, 6), c: PLUM_DK, m: mtx(0, 2.02, 1.5), cFn: plaidCFn });
  it.push({ g: new THREE.BoxGeometry(3.24, 0.46, 1.72, 12, 3, 7), c: PLUM, m: mtx(0, 2.76, 1.48), cFn: plaidCFn });
  it.push({ g: new THREE.BoxGeometry(3.2, 0.7, 0.44, 12, 4, 2), c: PLUM, m: mtx(0, 3.2, 2.52, 0.26, 0, 0), cFn: plaidCFn });

  /* ---- 6. Festive wrapped presents tucked in the sleigh ---- */
  addPresent(it, 1.15, 3.35, 1.68, 0.66, 0.66, 0.66, 0.25, 0x2e8b57, 0xffd75e);
  addPresent(it, 1.12, 3.9, 1.82, 0.46, 0.42, 0.46, -0.35, 0x3b82e2, 0xf5f7fa);
  addPresent(it, 1.05, 1.84, -0.95, 0.7, 0.6, 0.66, 0.4, 0xd6336c, 0xffd75e);
  addPresent(it, -1.02, 1.82, -1.05, 0.62, 0.54, 0.62, -0.3, 0x7950f2, 0xf5f7fa);

  return mergeGeos(it);
}

/* Seated Santa, faceted low-poly (reference low-poly style), local to
 * shipGroup. Returned as ONE merged geometry so sleigh.js can scale the whole
 * figure 1.2x around the seat pivot (mesh.scale + position compensation).
 * Head/beard/hat anchors mirror shipSphDefs in shipColliders.js. */
export function buildSantaGeo() {
  const it = [];
  const SANTA_RED = 0xe03131, LEATHER = 0x6b4a2f, BEARD = 0xf5f0e6;
  /* torso + placket + hem: brighter coat red survives night lighting */
  it.push({ g: new THREE.CylinderGeometry(0.6, 0.8, 1.2, 7), c: SANTA_RED, m: mtx(0, 3.95, 1.25, 0.1, 0, 0) });
  it.push({ g: new THREE.BoxGeometry(0.26, 1.05, 0.1), c: BEARD, m: mtx(0, 3.95, 0.52, 0.1, 0, 0) });
  it.push({ g: new THREE.CylinderGeometry(0.85, 0.95, 0.3, 7), c: SANTA_RED, m: mtx(0, 3.2, 1.3, 0.1, 0, 0) });
  /* belt band + gold buckle + keeper, all readable at play distance */
  it.push({ g: new THREE.CylinderGeometry(0.84, 0.84, 0.26, 7), c: LEATHER, m: mtx(0, 3.42, 1.25, 0.1, 0, 0) });
  /* buckle pushed proud of the belt face so the rail never occludes it */
  it.push({ g: new THREE.BoxGeometry(0.5, 0.42, 0.16), c: 0xffd75e, m: mtx(0, 3.42, 0.36, 0.1, 0, 0) });
  it.push({ g: new THREE.BoxGeometry(0.24, 0.2, 0.18), c: DARK_RED, m: mtx(0, 3.42, 0.34, 0.1, 0, 0) });
  /* DRIVING pose: arms reach forward from the shoulders to mittens gripping
   * the reins just ahead of the belly; leather rein grips are tied to the
   * hands (sleigh.js anchors the rein lines to these same points). */
  for (const sx of [-1, 1]) {
    const sh = [sx * 0.74, 3.9, 1.2], el = [sx * 0.8, 3.62, 0.8], hd = [sx * 0.48, 3.72, 0.3];
    it.push(limb(sh, el, 0.24, 0.2, SANTA_RED));
    it.push(limb(el, hd, 0.2, 0.18, SANTA_RED));
    it.push({ g: new THREE.IcosahedronGeometry(0.22, 0), c: SANTA_RED, m: mtx(sx * 0.8, 3.62, 0.8) });
    it.push({ g: new THREE.CylinderGeometry(0.22, 0.22, 0.16, 7), c: BEARD, m: mtx(hd[0], hd[1], hd[2] + 0.14, 1.2, 0, 0) });
    it.push({ g: new THREE.IcosahedronGeometry(0.26, 0), c: 0x8a5a33, m: mtx(hd[0], hd[1], hd[2] - 0.04) });
    it.push({ g: new THREE.CylinderGeometry(0.05, 0.05, 0.5, 6), c: LEATHER, m: mtx(hd[0], hd[1], hd[2] - 0.05, 0, 0, Math.PI / 2) });
  }
  /* seated legs + boots */
  for (const sx of [-1, 1]) {
    it.push({ g: new THREE.CylinderGeometry(0.24, 0.22, 0.85, 6), c: SANTA_RED, m: mtx(sx * 0.36, 3.25, 0.75, Math.PI / 2 - 0.15, 0, 0) });
    it.push({ g: new THREE.BoxGeometry(0.36, 0.34, 0.55), c: BLACK, m: mtx(sx * 0.36, 2.95, 0.32) });
  }
  /* head + flattened beard plate + chin + mustache (white reads at distance) */
  it.push({ g: new THREE.IcosahedronGeometry(0.42, 0), c: SKIN, m: mtx(0, 4.78, 1.1) });
  const beardG = new THREE.IcosahedronGeometry(0.55, 0); beardG.scale(1, 1.15, 0.85);
  it.push({ g: beardG, c: BEARD, m: mtx(0, 4.35, 0.95) });
  it.push({ g: new THREE.ConeGeometry(0.36, 0.55, 6), c: BEARD, m: mtx(0, 3.95, 0.9, Math.PI, 0, 0) });
  it.push({ g: new THREE.IcosahedronGeometry(0.22, 0), c: BEARD, m: mtx(0.17, 4.55, 0.7) });
  it.push({ g: new THREE.IcosahedronGeometry(0.22, 0), c: BEARD, m: mtx(-0.17, 4.55, 0.7) });
  /* face: eyes, brows, rosy nose + cheeks, looking ahead at the road */
  it.push({ g: new THREE.IcosahedronGeometry(0.1, 0), c: 0xe8707a, m: mtx(0, 4.68, 0.64) });
  for (const sx of [-1, 1]) {
    it.push({ g: new THREE.BoxGeometry(0.1, 0.09, 0.05), c: 0x14161c, m: mtx(sx * 0.17, 4.82, 0.7) });
    it.push({ g: new THREE.BoxGeometry(0.2, 0.06, 0.07), c: BEARD, m: mtx(sx * 0.17, 4.94, 0.69, 0, 0, sx * -0.2) });
    it.push({ g: new THREE.IcosahedronGeometry(0.09, 0), c: 0xe9858a, m: mtx(sx * 0.27, 4.7, 0.7) });
  }
  /* hat: thick white brim ring separated from the cone, bent tip + big pom */
  it.push({ g: new THREE.CylinderGeometry(0.52, 0.56, 0.26, 7), c: BEARD, m: mtx(0, 5.0, 1.12, 0.12, 0, 0) });
  it.push({ g: new THREE.ConeGeometry(0.46, 0.85, 7), c: SANTA_RED, m: mtx(0, 5.45, 1.18, 0.18, 0, 0) });
  it.push({ g: new THREE.ConeGeometry(0.24, 0.5, 6), c: SANTA_RED, m: mtx(0.22, 5.88, 1.02, 0.3, 0, -0.7) });
  it.push({ g: new THREE.IcosahedronGeometry(0.24, 0), c: BEARD, m: mtx(0.42, 5.98, 0.9) });
  return mergeGeos(it);
}

/* Gift sack + presents peeking out, centred on the sack so the mesh can sway
 * around its own centre (the sack sphere hitbox sits at the same point). */
export function buildSackGeo() {
  const CLOTH = 0x9c4b48, CLOTH_DK = 0x6e2c2e, RIBBON = 0xd8352a, TRIM = 0xe8b04a,
        GREEN_G = 0x5f9a6a, RED_G = 0xd8352a, WHITE_G = 0xf5f1e8, ROPE = 0xc9a56a;
  /* squat, round-bellied sack (lathe profile r,y) with a wide gathered mouth */
  const prof = [[0.001, -0.85], [0.62, -0.8], [1.08, -0.52], [1.3, -0.06], [1.2, 0.36], [0.92, 0.62], [0.78, 0.74]];
  const R = y => {
    for (let i = 1; i < prof.length; i++) if (y <= prof[i][1]) {
      const t = (y - prof[i - 1][1]) / (prof[i][1] - prof[i - 1][1]);
      return prof[i - 1][0] + t * (prof[i][0] - prof[i - 1][0]);
    }
    return prof[prof.length - 1][0];
  };
  const it = [{ g: new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p[0], p[1])), 14), c: CLOTH }];
  /* crinkled ruffle at the mouth + dark inner lining */
  const ruf = new THREE.CylinderGeometry(0.98, 0.8, 0.34, 14, 1, true);
  const rp = ruf.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const k = (i % 28 < 14 ? i % 14 : 0);
    if (rp.getY(i) > 0) { const f = 1 + 0.12 * ((Math.round(Math.atan2(rp.getZ(i), rp.getX(i)) * 14 / Math.PI)) % 2 ? 1 : -1); rp.setXYZ(i, rp.getX(i) * f, rp.getY(i) + 0.05 * (f - 1) * 4, rp.getZ(i) * f); }
  }
  it.push({ g: ruf, c: CLOTH_DK, m: mtx(0, 0.86, 0) });
  it.push({ g: new THREE.CylinderGeometry(0.8, 0.8, 0.04, 14), c: 0x2a1214, m: mtx(0, 0.82, 0) });
  /* copper eyelets */
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.3;
    it.push({ g: new THREE.TorusGeometry(0.06, 0.02, 4, 6), c: 0xc77a3a, m: mtx(Math.cos(a) * 0.86, 0.7, Math.sin(a) * 0.86, 0, -a + Math.PI / 2, 0) }); }
  /* braided rope around the neck with a tassel */
  it.push({ g: new THREE.TorusGeometry(0.84, 0.07, 5, 14), c: ROPE, m: mtx(0, 0.66, 0, Math.PI / 2, 0, 0) });
  it.push({ g: new THREE.CylinderGeometry(0.05, 0.05, 0.5, 5), c: ROPE, m: mtx(-0.88, 0.45, 0.3, 0.1, 0, 0.15) });
  it.push({ g: new THREE.ConeGeometry(0.14, 0.34, 6), c: 0xd9b878, m: mtx(-0.9, 0.08, 0.32, Math.PI, 0, 0.15) });
  /* two crossed red ribbons with gold edging, wrapped over the rear (+z) face */
  const band = (sgn) => {
    const pts = [], gold = [];
    for (let i = -6; i <= 6; i++) {
      const t = i / 6, y = -0.05 + sgn * t * 0.55, ph = t * 1.05, r = R(y) * 1.04;
      pts.push([Math.sin(ph) * r, y, Math.cos(ph) * r]);
      const y2 = y + 0.13, r2 = R(y2) * 1.045;
      gold.push([Math.sin(ph) * r2, y2, Math.cos(ph) * r2]);
    }
    it.push({ g: tube3D(pts, 0.1, 22, 4), c: RIBBON });
    it.push({ g: tube3D(gold, 0.022, 22, 4), c: TRIM });
  };
  band(1); band(-1);
  /* hanging green stockings + red bauble at the ribbon crossing */
  for (const [sx, sy] of [[-0.22, -0.28], [0.18, -0.34]]) {
    it.push({ g: new THREE.BoxGeometry(0.2, 0.28, 0.06), c: GREEN_G, m: mtx(sx, sy, R(sy) * 1.07, 0.08, 0, sx * 0.4) });
    it.push({ g: new THREE.BoxGeometry(0.22, 0.08, 0.08), c: WHITE_G, m: mtx(sx, sy + 0.16, R(sy) * 1.08, 0.08, 0, sx * 0.4) });
    it.push({ g: new THREE.BoxGeometry(0.1, 0.1, 0.07), c: GREEN_G, m: mtx(sx + 0.07, sy - 0.17, R(sy) * 1.08 + 0.01, 0.08, 0, 0) });
  }
  it.push({ g: new THREE.IcosahedronGeometry(0.07, 0), c: 0xd8352a, m: mtx(0.55, -0.15, R(-0.15) * 0.93) });
  /* gifts in the mouth: green/red with crossed ribbons + bows */
  const gift = (x, y, z, w, h, d, ry, col, rib) => {
    const M = mtx(x, y, z, 0.12, ry, 0.1);
    it.push({ g: new THREE.BoxGeometry(w, h, d), c: col, m: M });
    it.push({ g: new THREE.BoxGeometry(w * 0.2, h + 0.03, d + 0.03), c: rib, m: M });
    it.push({ g: new THREE.BoxGeometry(w + 0.03, h + 0.03, d * 0.2), c: rib, m: M });
    for (const s of [-1, 1]) it.push({ g: new THREE.TorusGeometry(Math.min(w, d) * 0.17, 0.035, 5, 8), c: rib, m: mtx(x, y + h / 2 + 0.07, z, 0.35 * s, ry + 0.5 * s, 0) });
  };
  gift(0.38, 1.12, 0.12, 0.7, 0.62, 0.66, 0.4, 0x7fb084, RED_G);
  gift(-0.4, 1.02, -0.05, 0.62, 0.52, 0.6, -0.3, RED_G, 0x7fb084);
  gift(0.02, 1.0, 0.48, 0.5, 0.44, 0.5, 0.9, 0x3b82e2, WHITE_G);
  /* striped candy cane */
  const cane = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    cane.push(t < 0.7 ? [-0.5, 0.9 + t * 1.5 / 0.7 * 0.7, -0.35] : (() => { const a = (t - 0.7) / 0.3 * Math.PI; return [-0.5 + 0.26 - Math.cos(a) * 0.26, 1.95 + Math.sin(a) * 0.26, -0.35]; })());
  }
  for (let i = 0; i < cane.length - 1; i++) {
    const seg = tube3D([cane[i], cane[i + 1]], 0.065, 2, 6);
    it.push({ g: seg, c: i % 2 ? WHITE_G : RED_G });
  }
  const geo = mergeGeos(it);
  /* squash to cabin proportions and drop the pivot to the sack base */
  geo.translate(0, 0.85, 0);
  geo.scale(0.64, 0.64, 0.46);
  return geo;
}

/* Reindeer parts: faceted low-poly body / head / leg geometry.
 * Body centred; head pivots at the neck base (headGroup in sleigh.js);
 * legs share one geometry with the HIP at the origin so rotation.x swings
 * from the hip. Antlers sweep UP and BACK with forward-pointing tines.
 * deerObbDefs in shipColliders.js cover body (y1.15) and head+antlers (y3.1). */
export function buildReindeerParts() {
  const brown = 0x7a5230, dark = 0x5b3d22, bone = 0xc9a06a, hoof = 0x2b1d12,
        harness = 0x5a3a22, eye = 0x1a1208;
  /* torso: fuller barrel (Y squeezed, belly raised) — powerful puller, not a
     sagging sack */
  const bodyG = new THREE.IcosahedronGeometry(0.95, 0); bodyG.scale(0.78, 0.66, 1.5); bodyG.translate(0, 0.12, 0);
  const body = mergeGeos([
    { g: bodyG, c: brown },
    { g: new THREE.IcosahedronGeometry(0.4, 0), c: harness, m: mtx(0, 0.3, -1.05) },   // chest harness, not a scarf
    { g: new THREE.IcosahedronGeometry(0.24, 0), c: brown, m: mtx(0, 0.5, 1.42) },
  ]);
  const headItems = [
    { g: new THREE.CylinderGeometry(0.3, 0.36, 0.95, 6), c: brown, m: mtx(0, 0.3, -0.2, -0.5, 0, 0) },
    { g: new THREE.IcosahedronGeometry(0.46, 0), c: dark, m: mtx(0, 0.85, -0.62) },
    { g: new THREE.CylinderGeometry(0.22, 0.32, 0.62, 5), c: dark, m: mtx(0, 0.72, -1.16, -1.35, 0, 0) },
    { g: new THREE.IcosahedronGeometry(0.16, 0), c: hoof, m: mtx(0, 0.62, -1.46) },
    { g: new THREE.ConeGeometry(0.16, 0.44, 4), c: dark, m: mtx(0.34, 1.18, -0.5, 0.25, 0, -0.5) },
    { g: new THREE.ConeGeometry(0.16, 0.44, 4), c: dark, m: mtx(-0.34, 1.18, -0.5, 0.25, 0, 0.5) },
    /* eyes: sclera plate behind a dark pupil so they read on a dark head */
    { g: new THREE.BoxGeometry(0.16, 0.14, 0.06), c: 0xd9c3a3, m: mtx(0.33, 0.98, -0.82) },
    { g: new THREE.BoxGeometry(0.16, 0.14, 0.06), c: 0xd9c3a3, m: mtx(-0.33, 0.98, -0.82) },
    { g: new THREE.BoxGeometry(0.09, 0.09, 0.08), c: eye, m: mtx(0.34, 0.98, -0.86) },
    { g: new THREE.BoxGeometry(0.09, 0.09, 0.08), c: eye, m: mtx(-0.34, 0.98, -0.86) },
  ];
  /* antlers: bone-coloured faceted beams sweeping ~40° up-and-back with tines —
     thick enough to read, never wire-thin */
  for (const sx of [-1, 1]) {
    headItems.push({ g: new THREE.CylinderGeometry(0.1, 0.12, 0.75, 5), c: bone, m: mtx(sx * 0.28, 1.32, -0.6, -0.4, 0, sx * 0.5) });
    headItems.push({ g: new THREE.CylinderGeometry(0.085, 0.1, 0.7, 5), c: bone, m: mtx(sx * 0.5, 1.82, -0.8, -0.6, 0, sx * 0.3) });
    headItems.push({ g: new THREE.CylinderGeometry(0.07, 0.085, 0.6, 5), c: bone, m: mtx(sx * 0.64, 2.24, -1.0, -0.75, 0, sx * 0.15) });
    headItems.push({ g: new THREE.CylinderGeometry(0.065, 0.075, 0.55, 4), c: bone, m: mtx(sx * 0.42, 1.5, -0.95, 0.8, 0, sx * -0.2) });
    headItems.push({ g: new THREE.CylinderGeometry(0.055, 0.065, 0.5, 4), c: bone, m: mtx(sx * 0.56, 1.95, -0.55, 0.85, 0, sx * -0.12) });
  }
  const head = mergeGeos(headItems);
  /* legs: thick faceted cylinders + dark hoof cones */
  const legCyl = new THREE.CylinderGeometry(0.19, 0.15, 1.5, 5);
  legCyl.translate(0, -0.75, 0);
  const hoofG = new THREE.ConeGeometry(0.17, 0.3, 5);
  hoofG.translate(0, -1.5, 0);
  const legGeo = mergeGeos([{ g: legCyl, c: dark }, { g: hoofG, c: hoof }]);
  return { body, head, legGeo };
}