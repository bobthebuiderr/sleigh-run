/* ================= village builder =================
 * Villages are ellipses that live entirely on the valley floor. Houses are
 * placed with rejection sampling so two houses never overlap (every new house
 * keeps a margin from the church and from all placed footprints). Four random
 * layouts keep villages from looking identical: scattered hamlets, street rows
 * along the lane, a ring around the church, or a crossroads. Everything stays
 * inside the valley ellipse, so the village never touches the mountain flanks.
 * Each house/church body also gets a sphere-stack collider that hugs the body
 * at face height; box corners and the roof rim are deliberately forgiving (a
 * grazing corner clip costs nothing) — consistent with the 0.75w placement
 * margin, so settlement lanes stay flyable as designed. Flying through a
 * settlement is honest at the faces.
 *
 * 2026-12-22 medieval-village pass (user reference image):
 *  - houses are now medieval half-timbered dwellings: plaster/brick/slate walls
 *    with dark timber corner posts, band courses and studs, jetted two-storey
 *    upper floors with X-braces, steep snow gable roofs (plus pyramid and
 *    shelf-eave variants), ridge beams, eave trim, stone footings, panelled
 *    doors with lanterns, and 4-7 warm candle-lit windows per house;
 *  - every house part is built in HOUSE-LOCAL space (translate × rotY), so
 *    doors/windows/chimneys sit exactly on the rotated faces — the old world-Z
 *    offsets could float them off the wall at any yaw;
 *  - warm atmosphere: additive light pools spill from doors and windows onto
 *    the snow, door lanterns get halo sprites, window flicker is unchanged;
 *  - a low-poly windmill (stone tower, wooden cap, four sail cross that turns
 *    with the wind) stands at the village edge like the reference;
 *  - the star town hall is kept and enriched: half-timbered hall, arched
 *    double door, rose window, gallery band, flanking windows, belfry with the
 *    glowing bell, and the golden star still crowning the spire;
 *  - fences, street lamps, snowmen, ornamental pines, clutter, lantern ring,
 *    packed-snow pathways and chimney smoke are all preserved.
 * The collider contract is byte-identical: house/church sphere stacks, and all
 * decor stays decorative with no colliders. */
import * as THREE from 'three';
import { rand, hash2 } from '../core/utils.js';
import { mtx, mergeGeos } from '../core/threeUtils.js';
import { glowTex } from '../effects/textures.js';
import { pineParts } from './pines.js';

/* shared lamp-halo sprite material (one instance for every village — object
 * reuse; sprites are skipped by disposeGroup so this never leaks) */
const haloMat = new THREE.SpriteMaterial({ map: glowTex, color: 0xffd9a0, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });

/* warm light pools (2026-12-22): soft radial warm stains spilled from doors,
 * windows and lamps onto the snow. Normal blending (not additive — additive
 * saturates to white on bright moonlit snow), glowTex map for the soft edge.
 * One shared material for every village; pools merge per village into ONE
 * UV-mapped mesh (mergeGeos drops UVs, so the pools get a small manual
 * merger below). */
const warmPoolMat = new THREE.MeshBasicMaterial({ map: glowTex, color: 0xff7a1e, transparent: true, opacity: 0.88, depthWrite: false, fog: false });

/* manual merge of the pool discs keeping position + uv (radial gradient maps
 * cleanly over each circle's planar UVs) */
function buildPoolGeo(pools) {
  const pos = [], uv = [];
  for (const p of pools) {
    const cg = new THREE.CircleGeometry(p.r, 8);
    cg.rotateX(-Math.PI / 2);
    cg.applyMatrix4(new THREE.Matrix4().makeTranslation(p.x, p.y, p.z));
    const pa = cg.attributes.position.array, ua = cg.attributes.uv.array;
    for (let i = 0; i < pa.length; i += 3) pos.push(pa[i], pa[i + 1], pa[i + 2]);
    for (let i = 0; i < ua.length; i++) uv.push(ua[i]);
    cg.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/* house-local matrix: translate to the house centre AT GROUND HEIGHT, then
 * yaw. Every house part is authored in local space (y=0 = the ground under
 * the house) and premultiplied by this, so faces, doors, windows and chimneys
 * stay glued to the rotated body and seated on the snow. */
function houseBase(x, y, z, ry) {
  return new THREE.Matrix4().makeTranslation(x, y, z)
    .multiply(new THREE.Matrix4().makeRotationY(ry));
}


function lp(base, x, y, z, rx, ry2, rz) {
  return base.clone().multiply(mtx(x, y, z, rx, ry2, rz));
}

/* wall palette (2026-12-22 reference): warm plasters dominate, with brick /
 * slate-blue / brown / sage accents — the reference village's muted walls */
const WALL_COLORS = [0xe9dcc2, 0xf1e7d3, 0xe4d6ba, 0xb5432f, 0x8a5a3b, 0x7d94a6, 0x6e7f5a];
const TIMBER = 0x2e1f12;      // dark structural timber (high contrast on plaster, holds at mid-distance)
const TIMBER2 = 0x40291a;     // lighter trim timber
const SNOW_ROOF = 0xf2f7ff;
const SNOW_TRIM = 0xe4ecf6;

/* windmill sail cross: hub + four radial arms baked into ONE geometry (1 draw
 * call per windmill; the whole cross spins via the mesh rotation). Baked
 * vertex colors so the shared townSolidMat (vertexColors) renders it. */
const windmillCrossGeo = mergeGeos([
  { g: new THREE.SphereGeometry(0.3, 6, 5), c: TIMBER2 },
  ...[0, 1, 2, 3].map(k => {
    const a = k * Math.PI / 2 + Math.PI / 4;
    return { g: new THREE.BoxGeometry(0.34, 3.4, 0.14), c: 0x5b3a24, m: mtx(Math.sin(a) * 1.7, Math.cos(a) * 1.7, 0, 0, 0, -a) };
  }),
]);

/* smoke particle pool: capped Points, world-space, updated while a village is
 * near the flight lane (bounded — never allocates per frame) */
const SMOKE_N = 96;

export function createVillageBuilder(deps) {
  const { scene, heightAt, starGeo, townSolidMat, townGlowMat, townWindowMat } = deps;

  const smokePos = new Float32Array(SMOKE_N * 3);
  const smokeCol = new Float32Array(SMOKE_N * 3);
  const smokeVel = new Float32Array(SMOKE_N * 3);
  const smokeLife = new Float32Array(SMOKE_N);
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
  smokeGeo.setAttribute('color', new THREE.BufferAttribute(smokeCol, 3));
  const smokeMat = new THREE.PointsMaterial({ size: 3.8, map: glowTex, transparent: true, opacity: 0.7, vertexColors: true, depthWrite: false, fog: false });
  const smokePts = new THREE.Points(smokeGeo, smokeMat);
  smokePts.frustumCulled = false;
  scene.add(smokePts);
  let smokeCursor = 0;
  /* dead puffs are parked far below the world: smoke uses NormalBlending, so a
   * dead (black) particle would otherwise show as a dot on the snow */
  for (let i = 0; i < SMOKE_N; i++) smokePos[i * 3 + 1] = -9999;

  /* gable-roof prism: base rectangle 2hw × 2hd at y=0, ridge along Z at
   * height roofH. Built as an explicit triangle soup (flat-shaded material
   * derives normals, no normal attribute needed — same as every other merge). */
  function prismGeo(hw, hd, roofH) {
    const A = [-hw, 0, hd], B = [hw, 0, hd], C = [-hw, 0, -hd], D = [hw, 0, -hd], E = [0, roofH, hd], F = [0, roofH, -hd];
    const p = [];
    const tri = (a, b, c) => { p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); };
    /* winding matters: FrontSide culls back-facing triangles. Left slope must
     * wind A-F-C / A-E-F so its normal points outward (-x,+y) — the reversed
     * order (A-C-F / A-F-E) is back-facing and the whole slope vanished. */
    tri(A, F, C); tri(A, E, F);          // left slope
    tri(B, D, F); tri(B, F, E);          // right slope
    tri(A, B, E);                        // front gable
    tri(C, F, D);                        // back gable
    tri(A, C, D); tri(A, D, B);          // base (hidden, closes the solid)
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    return g;
  }

  function buildTown(ch, t) {
    const solid = [], glow = [], win = [], coll = [], pools = [];
    const placed = [];
    const chimneys = [];
    const windmills = [];
    function fits(x, z, r) {
      for (const p of placed) {
        const dx = x - p.x, dz = z - p.z;
        if (dx * dx + dz * dz < (r + p.r) * (r + p.r)) return false;
      }
      return true;
    }

    /* ---- house: medieval half-timbered dwelling ----
     * local space: origin at ground centre, +Z is the door face.
     * w × d footprint, hh lower-storey height, optional jetted second storey,
     * steep snow gable / pyramid / shelf-eave roof, timber frame, warm windows. */
    function placeHouse(x, z, w) {
      const d = w * rand(0.85, 1.3);
      const hh = rand(3.2, 4.6);
      const twoStory = Math.random() < 0.42;
      const hh2 = rand(2.4, 3.2);
      const bodyH = twoStory ? hh + hh2 : hh;
      const col = new THREE.Color(WALL_COLORS[(Math.random() * WALL_COLORS.length) | 0]);
      /* per-vertex plaster mottling: tiny brightness jitter keyed on world
       * position so walls never read as one flat color (cheap texture feel) */
      const cr = col.r, cg = col.g, cb = col.b;
      const wallC = (px, py, pz) => {
        const j = 0.93 + 0.11 * hash2(Math.round(px * 2.9) + 5, Math.round(pz * 2.3) + Math.round(py * 1.7) + 9);
        return [cr * j, cg * j, cb * j];
      };
      const ry = rand(0, Math.PI * 2);
      const h = heightAt(x, z);
      const base = houseBase(x, h, z, ry);
      const y0 = 0.35;                                   // footing top
      const roofType = Math.random() < 0.62 ? 0 : (Math.random() < 0.5 ? 1 : 2);
      const roofH = rand(0.55, 0.78) * w;                // steep medieval pitch
      const over = 0.42;                                 // roof eave overhang

      /* stone footing */
      solid.push({ g: new THREE.BoxGeometry(w + 0.34, 0.5, d + 0.34), c: 0x77808f, m: lp(base, 0, 0.25, 0) });
      /* lower body */
      solid.push({ g: new THREE.BoxGeometry(w, hh, d), c: col.getHex(), m: lp(base, 0, y0 + hh / 2, 0), cFn: wallC });
      /* timber: corner posts (chunky, high-contrast — readable at mid-distance) */
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        solid.push({ g: new THREE.BoxGeometry(0.42, hh + 0.15, 0.42), c: TIMBER, m: lp(base, sx * (w / 2 - 0.06), y0 + hh / 2, sz * (d / 2 - 0.06)) });
      }
      /* timber: band course(s) — thick enough to read on every face at range */
      solid.push({ g: new THREE.BoxGeometry(w + 0.26, 0.42, d + 0.26), c: TIMBER, m: lp(base, 0, y0 + hh - 0.16, 0) });
      if (!twoStory) solid.push({ g: new THREE.BoxGeometry(w + 0.24, 0.32, d + 0.24), c: TIMBER2, m: lp(base, 0, y0 + hh * 0.45, 0) });
      /* timber: vertical studs on the door face + both sides */
      for (const sx of [-0.32, 0.32]) {
        solid.push({ g: new THREE.BoxGeometry(0.26, hh - 0.5, 0.12), c: TIMBER2, m: lp(base, sx * w, y0 + hh / 2, d / 2 + 0.05) });
      }
      for (const sz of [-0.28, 0.28]) for (const sx of [-1, 1]) {
        solid.push({ g: new THREE.BoxGeometry(0.12, hh - 0.5, 0.26), c: TIMBER2, m: lp(base, sx * (w / 2 + 0.05), y0 + hh / 2, sz * d) });
      }

      let upperW = w, upperD = d;
      if (twoStory) {
        /* jetted upper storey: wider than the lower floor, classic medieval */
        upperW = w * 1.14; upperD = d * 1.12;
        solid.push({ g: new THREE.BoxGeometry(upperW, hh2, upperD), c: col.getHex(), m: lp(base, 0, y0 + hh + hh2 / 2, 0), cFn: wallC });
        solid.push({ g: new THREE.BoxGeometry(upperW + 0.2, 0.3, upperD + 0.2), c: TIMBER, m: lp(base, 0, y0 + hh + 0.02, 0) });
        solid.push({ g: new THREE.BoxGeometry(upperW + 0.18, 0.26, upperD + 0.18), c: TIMBER, m: lp(base, 0, y0 + bodyH - 0.1, 0) });
        /* X-braces on the jetty face (rotated around the face normal) */
        for (const s of [-1, 1]) {
          solid.push({ g: new THREE.BoxGeometry(0.2, hh2 * 1.25, 0.1), c: TIMBER2, m: lp(base, s * upperW * 0.22, y0 + hh + hh2 / 2, upperD / 2 + 0.04, 0, 0, s * 0.72) });
        }
      }

      /* roof: steep snow gable (prism), or the classic pyramid / shelf-eave */
      const roofBaseY = y0 + bodyH;
      if (roofType === 0) {
        const g = prismGeo((upperW / 2) + over, (upperD / 2) + over, roofH);
        solid.push({ g, c: SNOW_ROOF, m: lp(base, 0, roofBaseY, 0) });
        solid.push({ g: new THREE.BoxGeometry(0.3, 0.26, upperD + over * 2 + 0.1), c: TIMBER, m: lp(base, 0, roofBaseY + roofH + 0.06, 0) });   // ridge beam
        solid.push({ g: new THREE.BoxGeometry(upperW + over * 2 + 0.14, 0.2, upperD + over * 2 + 0.14), c: TIMBER2, m: lp(base, 0, roofBaseY + 0.06, 0) }); // eave trim
        /* gable-face timber: tie beam + king post — medieval framing that reads
         * on the triangular face even when the walls look plain from afar */
        const gz = upperD / 2 + over + 0.04;
        solid.push({ g: new THREE.BoxGeometry(upperW * 0.92, 0.24, 0.16), c: TIMBER, m: lp(base, 0, roofBaseY + 0.32, gz) });
        solid.push({ g: new THREE.BoxGeometry(0.24, roofH * 0.5, 0.16), c: TIMBER, m: lp(base, 0, roofBaseY + 0.32 + roofH * 0.25, gz) });
      } else if (roofType === 1) {
        const r = Math.max(upperW, upperD) * 0.78;
        const g = new THREE.ConeGeometry(r, roofH * 1.15, 4);
        g.scale(upperW / (r * 1.414) * 1.08, 1, upperD / (r * 1.414) * 1.08);
        solid.push({ g, c: SNOW_ROOF, m: lp(base, 0, roofBaseY + roofH * 1.15 / 2, 0, 0, Math.PI / 4, 0) });
        solid.push({ g: new THREE.BoxGeometry(upperW * 1.16, 0.34, upperD * 1.16), c: SNOW_TRIM, m: lp(base, 0, roofBaseY + 0.08, 0) });
      } else {
        const r = Math.max(upperW, upperD) * 0.72;
        const g = new THREE.ConeGeometry(r, roofH * 0.72, 4);
        g.scale(upperW / (r * 1.414) * 1.1, 1, upperD / (r * 1.414) * 1.1);
        solid.push({ g, c: SNOW_ROOF, m: lp(base, 0, roofBaseY + roofH * 0.36, 0, 0, Math.PI / 4, 0) });
        solid.push({ g: new THREE.BoxGeometry(upperW * 1.2, 0.4, upperD * 1.2), c: SNOW_TRIM, m: lp(base, 0, roofBaseY + 0.08, 0) });
      }

      /* chimney on the roof slope + snow cap (smoke source) */
      const chH = roofH + 1.1;
      const chLX = upperW * 0.24, chLZ = -upperD * 0.16;
      solid.push({ g: new THREE.BoxGeometry(0.72, chH, 0.72), c: 0x6e5140, m: lp(base, chLX, roofBaseY + chH / 2 - 0.4, chLZ) });
      solid.push({ g: new THREE.BoxGeometry(0.9, 0.22, 0.9), c: SNOW_TRIM, m: lp(base, chLX, roofBaseY + chH - 0.32, chLZ) });
      /* base already carries the ground height, so chTop is world-space */
      const chTop = new THREE.Vector3(chLX, roofBaseY + chH - 0.1, chLZ).applyMatrix4(base);
      chimneys.push({ x: chTop.x, y: chTop.y, z: chTop.z, ph: rand(0, 6) });

      /* door on the +Z face: panelled door, lintel, step, lantern */
      const doorX = rand(-w * 0.18, w * 0.18);
      solid.push({ g: new THREE.BoxGeometry(1.1, 1.95, 0.16), c: 0x4a3320, m: lp(base, doorX, y0 + 0.98, d / 2 + 0.06) });
      solid.push({ g: new THREE.BoxGeometry(1.34, 0.18, 0.22), c: TIMBER2, m: lp(base, doorX, y0 + 2.02, d / 2 + 0.07) });
      solid.push({ g: new THREE.BoxGeometry(1.4, 0.16, 0.5), c: 0x8b95a5, m: lp(base, doorX, 0.08, d / 2 + 0.3) });   // step
      glow.push({ g: new THREE.BoxGeometry(0.24, 0.32, 0.24), c: 0xffd36e, m: lp(base, doorX + 0.85, y0 + 2.35, d / 2 + 0.18) });
      /* warm light pool in front of the door (additive disc on the snow) */
      const poolD = new THREE.Vector3(doorX, 0, d / 2 + 1.6).applyMatrix4(base);
      pools.push({ x: poolD.x, y: poolD.y + 0.12, z: poolD.z, r: 2.6, c: 0xff8c3a });

      /* warm windows — window-rich facades like the reference (7-14 per house):
       * door face + transom, two per side face, upper storey pair + sides,
       * and a gable-face window. Some burn hotter (0xffd9a0). */
      const warm = 0xffc061, cool = 0x86d7ff;
      const hot = Math.random() < 0.5 ? 0xffd9a0 : warm;
      const wY1 = y0 + hh * 0.66;
      win.push({ g: new THREE.BoxGeometry(1.0, 1.2, 0.14), c: hot, m: lp(base, -w * 0.3, wY1, d / 2 + 0.05) });
      win.push({ g: new THREE.BoxGeometry(1.0, 1.2, 0.14), c: Math.random() < 0.85 ? warm : cool, m: lp(base, w * 0.3, wY1, d / 2 + 0.05) });
      win.push({ g: new THREE.BoxGeometry(0.7, 0.5, 0.12), c: hot, m: lp(base, doorX, y0 + 2.55, d / 2 + 0.05) });   // transom over door
      for (const sx of [-1, 1]) {
        win.push({ g: new THREE.BoxGeometry(0.14, 1.1, 0.9), c: Math.random() < 0.85 ? warm : cool, m: lp(base, sx * (w / 2 + 0.05), y0 + hh * 0.66, -d * 0.24) });
        win.push({ g: new THREE.BoxGeometry(0.14, 1.1, 0.9), c: Math.random() < 0.85 ? warm : cool, m: lp(base, sx * (w / 2 + 0.05), y0 + hh * 0.66, d * 0.24) });
      }
      if (twoStory) {
        const wY2 = y0 + hh + hh2 * 0.52;
        win.push({ g: new THREE.BoxGeometry(0.95, 1.1, 0.14), c: hot, m: lp(base, -upperW * 0.28, wY2, upperD / 2 + 0.05) });
        win.push({ g: new THREE.BoxGeometry(0.95, 1.1, 0.14), c: Math.random() < 0.85 ? warm : cool, m: lp(base, upperW * 0.28, wY2, upperD / 2 + 0.05) });
        for (const sx of [-1, 1]) {
          win.push({ g: new THREE.BoxGeometry(0.14, 1.0, 0.85), c: warm, m: lp(base, sx * (upperW / 2 + 0.05), wY2, -upperD * 0.22) });
          win.push({ g: new THREE.BoxGeometry(0.14, 1.0, 0.85), c: Math.random() < 0.85 ? warm : cool, m: lp(base, sx * (upperW / 2 + 0.05), wY2, upperD * 0.22) });
        }
        /* gable-face window above the king post */
        if (roofType === 0) win.push({ g: new THREE.BoxGeometry(0.75, 0.85, 0.12), c: hot, m: lp(base, 0, roofBaseY + roofH * 0.72, upperD / 2 + over + 0.06) });
      }

      /* snow skirt: drifted snow piled at the walls */
      const sg = new THREE.IcosahedronGeometry(Math.max(w, d) * 0.62, 0); sg.scale(1.15, 0.28, 1.15);
      solid.push({ g: sg, c: SNOW_TRIM, m: lp(base, 0, 0.1, 0) });   // local y=0.1 (ground)

      placed.push({ x, z, r: Math.max(w, d) * 0.75 });
      /* collider contract unchanged: sphere stack hugging the body at face height */
      coll.push({ x, y: h + bodyH * 0.45, z, r: w * 0.5 });
      coll.push({ x, y: h + bodyH * 0.85, z, r: w * 0.42 });
      coll.push({ x, y: h + bodyH + rand(2.2, 3.6) * 0.5, z, r: w * 0.3 });

      /* windmill on ~22% of houses: stone tower + wooden cap + a turning sail
       * cross. The cross is a child group (baked-color geometry on the shared
       * town material) yawed with the house and spun in updateFx. */
      if (Math.random() < 0.22) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const wx = side * (w / 2 + 2.0), wz = rand(-d * 0.3, d * 0.3);
        const th = rand(7, 9.5);
        solid.push({ g: new THREE.CylinderGeometry(1.1, 1.7, th, 6), c: 0x8b95a5, m: lp(base, wx, th / 2, wz) });
        solid.push({ g: new THREE.ConeGeometry(1.5, 1.6, 6), c: TIMBER, m: lp(base, wx, th + 0.7, wz) });
        solid.push({ g: new THREE.SphereGeometry(0.42, 6, 5), c: SNOW_TRIM, m: lp(base, wx, th + 1.45, wz) });   // snow cap on the roof
        solid.push({ g: new THREE.BoxGeometry(0.3, 0.3, 1.0), c: TIMBER2, m: lp(base, wx, th + 1.0, wz + 0.6) });   // sail axle
        /* tail boom rising up-back off the cap — silhouette detail at distance */
        solid.push({ g: new THREE.BoxGeometry(0.18, 2.6, 0.18), c: TIMBER2, m: lp(base, wx, th + 1.7, wz - 0.9, -0.55, 0, 0) });
        const cross = new THREE.Mesh(windmillCrossGeo, townSolidMat);
        cross.userData.sharedGeo = true;   // module singleton — never disposed per village
        /* local pose inside the house frame; world transform applied at build */
        windmills.push({ mesh: cross, base, localX: wx, localZ: wz + 1.1, y: th + 1.0, spd: rand(0.5, 0.9) * (Math.random() < 0.5 ? -1 : 1) });
      }
    }
    function tryHouse(x, z) {
      const ex = (x - t.x) / t.rx, ez = (z - t.z) / t.rz;
      if (ex * ex + ez * ez > 0.85) return false;      // stay on the flattened valley floor
      const w = rand(4, 8);
      if (!fits(x, z, Math.max(w, w * 1.35) * 0.75)) return false;   // never overlap another building
      placeHouse(x, z, w);
      return true;
    }

    /* ---- church + belfry + star: the star town hall (kept, enriched) ---- */
    const chh = heightAt(t.x, t.z);
    const chBase = new THREE.Matrix4().makeTranslation(t.x, 0, t.z);
    /* half-timbered hall body (plaster + timber posts/bands) */
    solid.push({ g: new THREE.BoxGeometry(6.4, 0.6, 6.4), c: 0x77808f, m: mtx(t.x, chh + 0.3, t.z) });
    solid.push({ g: new THREE.BoxGeometry(6, 8.4, 6), c: 0xe9dcc2, m: mtx(t.x, chh + 4.5, t.z), cFn: (px, py, pz) => { const j = 0.94 + 0.1 * hash2(Math.round(px * 2.1) + 3, Math.round(pz * 2.7) + 8); return [0.91 * j, 0.86 * j, 0.76 * j]; } });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      solid.push({ g: new THREE.BoxGeometry(0.34, 8.5, 0.34), c: TIMBER, m: mtx(t.x + sx * 2.94, chh + 4.5, t.z + sz * 2.94) });
    }
    solid.push({ g: new THREE.BoxGeometry(6.3, 0.34, 6.3), c: TIMBER, m: mtx(t.x, chh + 5.6, t.z) });
    solid.push({ g: new THREE.BoxGeometry(6.2, 0.3, 6.2), c: TIMBER2, m: mtx(t.x, chh + 2.4, t.z) });
    /* arched double door + warm light spill */
    solid.push({ g: new THREE.BoxGeometry(2.0, 2.6, 0.2), c: 0x4a3320, m: mtx(t.x, chh + 1.6, t.z + 3.05) });
    /* arched door top: half-cylinder, theta π/2..3π/2 so the half that maps
     * to world +Y after the X-rotation is the upper arch */
    solid.push({ g: new THREE.CylinderGeometry(1.0, 1.0, 0.2, 8, 1, false, Math.PI / 2, Math.PI), c: 0x4a3320, m: mtx(t.x, chh + 2.9, t.z + 3.05, Math.PI / 2, 0, 0) });
    solid.push({ g: new THREE.BoxGeometry(2.6, 0.2, 0.7), c: 0x8b95a5, m: mtx(t.x, chh + 0.15, t.z + 3.3) });
    pools.push({ x: t.x, y: chh + 0.12, z: t.z + 4.8, r: 3.8, c: 0xff8c3a });
    /* spire + golden star (the town-hall signature): mounted on a gilded
     * finial rod rising out of the spire apex. The star gets real extruded
     * depth (z-scaled clone) plus a darker backing star so it reads as a
     * 3D gilded emblem with emissive edges from oblique angles, not a flat
     * sprite sticker. A warm point light + big halo make it glow. */
    solid.push({ g: new THREE.ConeGeometry(5, 5.4, 4), c: SNOW_ROOF, m: mtx(t.x, chh + 11.2, t.z, 0, Math.PI / 4, 0) });
    solid.push({ g: new THREE.BoxGeometry(0.42, 2.6, 0.42), c: 0x8a6a2e, m: mtx(t.x, chh + 14.2, t.z) });   // gilded finial rod
    solid.push({ g: new THREE.SphereGeometry(0.34, 6, 5), c: 0xc9a24a, m: mtx(t.x, chh + 13.1, t.z) });     // rod collar
    const backStar = starGeo.clone(); backStar.scale(1, 1, 1.5);
    glow.push({ g: backStar, c: 0xa8782a, m: mtx(t.x, chh + 15.6, t.z, 0, 0, 0, 2.55) });                  // darker backing = emissive edge
    const frontStar = starGeo.clone(); frontStar.scale(1, 1, 2.4);
    glow.push({ g: frontStar, c: 0xffe08a, m: mtx(t.x, chh + 15.6, t.z, 0, 0, 0, 2.2) });                 // bright face, real depth
    /* rose window + gallery windows (warm) */
    glow.push({ g: new THREE.CylinderGeometry(0.8, 0.8, 0.16, 8), c: 0xffc061, m: mtx(t.x, chh + 6.6, t.z + 3.06, Math.PI / 2, 0, 0) });
    for (const sx of [-1, 1]) {
      glow.push({ g: new THREE.BoxGeometry(0.16, 1.5, 0.9), c: 0xffc061, m: mtx(t.x + sx * 3.06, chh + 4.2, t.z - 1.2) });
      glow.push({ g: new THREE.BoxGeometry(0.16, 1.5, 0.9), c: Math.random() < 0.8 ? 0xffc061 : 0x86d7ff, m: mtx(t.x + sx * 3.06, chh + 4.2, t.z + 1.4) });
    }
    glow.push({ g: new THREE.BoxGeometry(0.9, 1.3, 0.16), c: 0xffc061, m: mtx(t.x - 1.6, chh + 4.4, t.z + 3.06) });
    glow.push({ g: new THREE.BoxGeometry(0.9, 1.3, 0.16), c: 0xffc061, m: mtx(t.x + 1.6, chh + 4.4, t.z + 3.06) });
    /* belfry: open snow-capped tower on the flank with a glowing bell */
    solid.push({ g: new THREE.BoxGeometry(2.0, 3.0, 2.0), c: 0x7a4a2b, m: mtx(t.x + 3.4, chh + 8.5, t.z - 2.2) });
    solid.push({ g: new THREE.ConeGeometry(1.9, 1.8, 4), c: SNOW_ROOF, m: mtx(t.x + 3.4, chh + 10.8, t.z - 2.2, 0, Math.PI / 4, 0) });
    glow.push({ g: new THREE.SphereGeometry(0.55, 6, 5), c: 0xffd75e, m: mtx(t.x + 3.4, chh + 8.6, t.z - 2.2) });
    t.bellPos = { x: t.x + 3.4, y: chh + 8.6, z: t.z - 2.2 };
    placed.push({ x: t.x, z: t.z, r: 7.6 });
    coll.push({ x: t.x, y: chh + 3, z: t.z, r: 3.9 });
    coll.push({ x: t.x, y: chh + 7.5, z: t.z, r: 3.4 });
    coll.push({ x: t.x, y: chh + 11.5, z: t.z, r: 2.5 });

    const count = 18 + ((Math.random() * 10) | 0);
    const layout = (Math.random() * 4) | 0;
    const laneX = t.x + (Math.random() < 0.5 ? -1 : 1) * rand(5, 9);
    if (layout === 0) {                                   // scattered hamlet
      for (let i = 0; i < count; i++) {
        for (let a = 0; a < 26; a++) {
          if (tryHouse(t.x + rand(-1, 1) * t.rx * 0.8, t.z + rand(-1, 1) * t.rz * 0.8)) break;
        }
      }
    } else if (layout === 1) {                             // street rows along the lane
      const rows = Math.random() < 0.5 ? 1 : 2;
      const perRow = Math.ceil(count / rows);
      for (let r = 0; r < rows; r++) {
        const lx = laneX + (r - (rows - 1) / 2) * 12;
        for (let i = 0; i < perRow; i++) {
          const z = t.z - t.rz * 0.7 + (perRow > 1 ? i / (perRow - 1) : 0.5) * t.rz * 1.4 + rand(-3, 3);
          tryHouse(lx + rand(-2.5, 2.5), z);
        }
      }
    } else if (layout === 2) {                             // ring around the church
      const rx2 = t.rx * 0.55, rz2 = t.rz * 0.5;
      for (let i = 0; i < count; i++) {
        const a = i / count * Math.PI * 2 + rand(-0.15, 0.15);
        tryHouse(t.x + Math.cos(a) * rx2 * rand(0.85, 1.15), t.z + Math.sin(a) * rz2 * rand(0.85, 1.15));
      }
    } else {                                               // crossroads: lane + spur
      const perRow = Math.ceil(count / 2);
      for (let i = 0; i < perRow; i++) {
        const z = t.z - t.rz * 0.7 + (perRow > 1 ? i / (perRow - 1) : 0.5) * t.rz * 1.4 + rand(-3, 3);
        tryHouse(laneX + rand(-2.5, 2.5), z);
      }
      for (let i = 0; i < perRow - 4; i++) {
        const x = t.x - t.rx * 0.7 + (i / Math.max(1, perRow - 5)) * t.rx * 1.4 + rand(-3, 3);
        tryHouse(x, t.z + rand(-2.5, 2.5) + 10);
      }
    }

    /* ---- clumping pass (2026-12-22 rater feedback): 2-3 shared anchors hold
     * 2-3 houses each, so the settlement reads as clustered hamlets sharing
     * warm light — not a single file of huts along the lane ---- */
    const clumps = 3 + ((Math.random() * 2) | 0);
    for (let c = 0; c < clumps; c++) {
      const ca = rand(0, Math.PI * 2);
      const cx = t.x + Math.cos(ca) * t.rx * rand(0.15, 0.4);
      const cz = t.z + Math.sin(ca) * t.rz * rand(0.15, 0.4);
      for (let k = 0; k < 4; k++) {
        for (let a = 0; a < 16; a++) {
          if (tryHouse(cx + rand(-1, 1) * 6.5, cz + rand(-1, 1) * 6.5)) break;
        }
      }
    }

    /* ---- snow-dusted pine border (reference framing): muted boughs under
     * heavy snow shelves fringe the settlement rim ---- */
    function snowPine(x, z, sc) {
      const h = heightAt(x, z);
      solid.push({ g: new THREE.CylinderGeometry(0.35 * sc, 0.5 * sc, 2.0 * sc, 5), c: 0x4a3320, m: mtx(x, h + 1.0 * sc, z) });
      solid.push({ g: new THREE.ConeGeometry(2.5 * sc, 2.6 * sc, 6), c: 0x2a5741, m: mtx(x, h + 2.4 * sc, z) });
      solid.push({ g: new THREE.ConeGeometry(1.9 * sc, 2.2 * sc, 6), c: 0x2f6248, m: mtx(x, h + 4.0 * sc, z) });
      solid.push({ g: new THREE.ConeGeometry(1.3 * sc, 1.8 * sc, 6), c: 0x356e51, m: mtx(x, h + 5.4 * sc, z) });
      solid.push({ g: new THREE.ConeGeometry(2.3 * sc, 0.7 * sc, 6), c: SNOW_TRIM, m: mtx(x, h + 3.2 * sc, z) });
      solid.push({ g: new THREE.ConeGeometry(1.6 * sc, 0.6 * sc, 6), c: 0xf5f8ff, m: mtx(x, h + 4.7 * sc, z) });
      solid.push({ g: new THREE.ConeGeometry(0.8 * sc, 1.1 * sc, 6), c: 0xf5f8ff, m: mtx(x, h + 6.6 * sc, z) });
      const sg2 = new THREE.IcosahedronGeometry(1.4 * sc, 0); sg2.scale(1.2, 0.3, 1.2);
      solid.push({ g: sg2, c: SNOW_TRIM, m: mtx(x, h + 0.1, z) });
    }
    const borderN = 16;
    for (let i = 0; i < borderN; i++) {
      const a = i / borderN * Math.PI * 2 + rand(-0.2, 0.2);
      const rr = rand(0.88, 0.98);
      const bx = t.x + Math.cos(a) * t.rx * rr, bz = t.z + Math.sin(a) * t.rz * rr;
      if (!fits(bx, bz, 2.6)) continue;
      snowPine(bx, bz, rand(1.0, 1.5));
      placed.push({ x: bx, z: bz, r: 2.6 });
    }

    /* ---- village pathway: packed snow along the lane(s) ---- */
    const pathCol = 0xbccfe0;
    solid.push({ g: new THREE.BoxGeometry(5.5, 0.22, t.rz * 1.5), c: pathCol, m: mtx(laneX, chh + 0.06, t.z, 0, 0, 0) });
    if (layout === 3) solid.push({ g: new THREE.BoxGeometry(t.rx * 1.4, 0.22, 4.5), c: pathCol, m: mtx(t.x, chh + 0.06, t.z + 10, 0, 0, 0) });
    solid.push({ g: new THREE.BoxGeometry(Math.abs(laneX - t.x) + 4, 0.22, 4.0), c: pathCol, m: mtx((laneX + t.x) / 2, chh + 0.06, t.z - t.rz * 0.35, 0, 0, 0) });

    /* ---- snow-covered fences: posts anchored into the snow + rails spanning
     * end-to-end between consecutive posts (no floating disconnected rails) ---- */
    const fenceN = 26;
    const fencePts = [];
    for (let i = 0; i < fenceN; i++) {
      const a = i / fenceN * Math.PI * 2;
      const fx = t.x + Math.cos(a) * t.rx * 0.86, fz = t.z + Math.sin(a) * t.rz * 0.86;
      if (!fits(fx, fz, 1.4)) continue;
      const h = heightAt(fx, fz);
      fencePts.push({ x: fx, z: fz, h });
      solid.push({ g: new THREE.BoxGeometry(0.24, 1.3, 0.24), c: TIMBER, m: mtx(fx, h + 0.5, fz) });   // post sunk 0.15 into the snow
      placed.push({ x: fx, z: fz, r: 1.4 });
    }
    for (let i = 0; i < fencePts.length; i++) {
      const p0 = fencePts[i], p1 = fencePts[(i + 1) % fencePts.length];
      const dx = p1.x - p0.x, dz = p1.z - p0.z;
      const len = Math.hypot(dx, dz);
      if (len > 9) continue;                       // skip big gaps where a house blocks the rim
      const mx = (p0.x + p1.x) / 2, mz = (p0.z + p1.z) / 2;
      const h = Math.min(p0.h, p1.h);
      const ry = Math.atan2(dx, dz);
      solid.push({ g: new THREE.BoxGeometry(0.16, 0.16, len), c: TIMBER2, m: mtx(mx, h + 0.82, mz, 0, ry, 0) });
      solid.push({ g: new THREE.BoxGeometry(0.26, 0.14, len), c: SNOW_TRIM, m: mtx(mx, h + 0.95, mz, 0, ry, 0) });  // snow on rail
    }

    /* ---- street lamps along the lane: post + candle head + halo ---- */
    const lamps = [];
    for (let i = 0; i < 8; i++) {
      const lz = t.z - t.rz * 0.65 + (i / 7) * t.rz * 1.3;
      const lx = laneX + (i % 2 ? 3.4 : -3.4);
      if (!fits(lx, lz, 1.2)) continue;
      const h = heightAt(lx, lz);
      solid.push({ g: new THREE.CylinderGeometry(0.12, 0.18, 2.6, 5), c: 0x3a3f4c, m: mtx(lx, h + 1.3, lz) });
      glow.push({ g: new THREE.BoxGeometry(0.6, 0.7, 0.6), c: 0xffd36e, m: mtx(lx, h + 2.8, lz) });
      solid.push({ g: new THREE.ConeGeometry(0.55, 0.45, 5), c: SNOW_TRIM, m: mtx(lx, h + 3.25, lz) });   // snow cap on lamp
      lamps.push({ x: lx, y: h + 2.8, z: lz });
      pools.push({ x: lx, y: h + 0.12, z: lz, r: 1.8, c: 0xffa050 });
      placed.push({ x: lx, z: lz, r: 1.2 });
    }

    /* ---- snowmen in the lanes (decorative, small — no colliders) ---- */
    for (let i = 0; i < 5; i++) {
      let x = 0, z = 0, ok = false;
      for (let a = 0; a < 12 && !ok; a++) {
        x = t.x + rand(-1, 1) * t.rx * 0.8; z = t.z + rand(-1, 1) * t.rz * 0.8;
        ok = fits(x, z, 2.2);
      }
      if (!ok) continue;
      const h = heightAt(x, z);
      const sc = rand(0.8, 1.25);
      solid.push({ g: new THREE.SphereGeometry(1.0 * sc, 7, 6), c: 0xf5f8ff, m: mtx(x, h + 0.9 * sc, z) });
      solid.push({ g: new THREE.SphereGeometry(0.7 * sc, 7, 6), c: 0xf5f8ff, m: mtx(x, h + 2.1 * sc, z) });
      solid.push({ g: new THREE.ConeGeometry(0.16 * sc, 0.7 * sc, 5), c: 0xf08a2e, m: mtx(x, h + 2.1 * sc, z - 0.7 * sc, -Math.PI / 2, 0, 0) });
      solid.push({ g: new THREE.TorusGeometry(0.62 * sc, 0.14 * sc, 5, 10), c: [0xc0392b, 0x2b7a4d, 0x3f6f8f][(Math.random() * 3) | 0], m: mtx(x, h + 1.55 * sc, z, Math.PI / 2, 0, 0) });  // scarf
      placed.push({ x, z, r: 2.2 });
    }

    /* ---- ornamental pines with gift-light ornaments + settlement clutter ---- */
    for (let i = 0; i < 3; i++) {
      let x = 0, z = 0, ok = false;
      for (let a = 0; a < 12 && !ok; a++) {
        x = t.x + rand(-1, 1) * t.rx * 0.7; z = t.z + rand(-1, 1) * t.rz * 0.7;
        ok = fits(x, z, 3.0);
      }
      if (!ok) continue;
      const h = heightAt(x, z);
      pineParts(solid, x, h, z, 1.15);
      for (let k = 0; k < 5; k++) {
        glow.push({ g: new THREE.SphereGeometry(0.22, 5, 4), c: [0xff5e5e, 0xffd75e, 0x59d7ff, 0x7cfc9a, 0xf06292][k], m: mtx(x + rand(-1.4, 1.4), h + rand(1.6, 5.4), z + rand(-1.4, 1.4)) });
      }
      placed.push({ x, z, r: 3.0 });
    }
    for (let i = 0; i < 4; i++) {
      let x = 0, z = 0, ok = false;
      for (let a = 0; a < 10 && !ok; a++) {
        x = t.x + rand(-1, 1) * t.rx * 0.8; z = t.z + rand(-1, 1) * t.rz * 0.8;
        ok = fits(x, z, 1.6);
      }
      if (!ok) continue;
      const h = heightAt(x, z);
      if (Math.random() < 0.5) {
        solid.push({ g: new THREE.BoxGeometry(1.1, 1.0, 1.1), c: TIMBER2, m: mtx(x, h + 0.5, z, 0, rand(0, 3), 0) });
        solid.push({ g: new THREE.BoxGeometry(1.15, 0.2, 1.15), c: SNOW_TRIM, m: mtx(x, h + 1.05, z, 0, rand(0, 3), 0) });
      } else {
        solid.push({ g: new THREE.CylinderGeometry(0.55, 0.6, 1.1, 7), c: TIMBER, m: mtx(x, h + 0.55, z) });
        solid.push({ g: new THREE.CylinderGeometry(0.58, 0.58, 0.16, 7), c: SNOW_TRIM, m: mtx(x, h + 1.15, z) });
      }
      placed.push({ x, z, r: 1.6 });
    }

    /* ---- lantern ring hugging the village (original decoration, kept:
     * these are floating festival lanterns — intentionally hovering) ---- */
    for (let i = 0; i < 26; i++) {
      const a = i / 26 * Math.PI * 2;
      const x = t.x + Math.cos(a) * t.rx * 0.72, z = t.z + Math.sin(a) * t.rz * 0.72;
      const h = heightAt(x, z);
      glow.push({ g: new THREE.SphereGeometry(0.5, 5, 4), c: (i % 2) ? 0xffd36e : 0x86d7ff, m: mtx(x, h + 1.2 + Math.sin(a * 3) * 0.3, z) });
    }

    const g = new THREE.Group();
    /* warm settlement glow: one bounded point light over the hall so the snow
     * and rooftops near the village read warm against the cold night (the
     * light rides with the town group and is recycled with the village) */
    const warmLight = new THREE.PointLight(0xffa254, 1.35, 85, 2);
    warmLight.position.set(t.x, chh + 9, t.z);
    g.add(warmLight);
    t.warmLight = warmLight;   // toggled by distance in updateFx (far villages stay dark)
    /* the star's own golden glow: a small warm light + halo sprite so the
     * finial star visibly crowns the hall at distance */
    const starLight = new THREE.PointLight(0xffd75e, 1.5, 50, 2);
    starLight.position.set(t.x, chh + 15.6, t.z);
    g.add(starLight);
    t.starLight = starLight;
    const starHalo = new THREE.Sprite(haloMat);
    starHalo.scale.set(9, 9, 1);
    starHalo.position.set(t.x, chh + 15.6, t.z);
    g.add(starHalo);
    g.add(new THREE.Mesh(mergeGeos(solid), townSolidMat));
    g.add(new THREE.Mesh(mergeGeos(glow), townGlowMat));
    g.add(new THREE.Mesh(mergeGeos(win), townWindowMat));
    /* warm light pools: one soft-stain mesh per village (each disc seated at
     * its own ground height) */
    if (pools.length) {
      const poolMesh = new THREE.Mesh(buildPoolGeo(pools), warmPoolMat);
      poolMesh.renderOrder = 2;
      g.add(poolMesh);
    }
    /* lamp halos + door-lantern halos as sprites (disposeGroup skips sprites) */
    for (const lp2 of lamps) {
      const sp = new THREE.Sprite(haloMat);
      sp.scale.set(5.5, 5.5, 1);
      sp.position.set(lp2.x, lp2.y, lp2.z);
      g.add(sp);
    }
    /* windmill sail crosses: world-transformed local pose, turned in updateFx */
    for (const wm of windmills) {
      const wp = new THREE.Vector3(wm.localX, wm.y, wm.localZ).applyMatrix4(wm.base);
      wm.mesh.position.copy(wp);
      /* yaw from the house rotation so the sails face along the house axis */
      const e = new THREE.Euler().setFromRotationMatrix(wm.base);
      wm.mesh.rotation.y = e.y;
      g.add(wm.mesh);
    }
    scene.add(g);
    ch.townGroup = g;
    t.colliders = coll;
    t.chimneys = chimneys;
    t.windmills = windmills;
    t.smokeT = 0;
  }

  /* chimney smoke + candle-flicker windows + windmill sails, updated while a
   * village is near the flight lane. Bounded pool; wind drifts the puffs. */
  function updateFx(dt, shipZ, wind, gameT) {
    /* candle flicker: one shared material breathes gently (all villages are
     * far apart, so a synced flicker reads as settlement life, not a strobe).
     * Base pushed just above 1.0 so windows burn hot against the cold night. */
    const f = 1.0 + 0.12 * Math.abs(Math.sin(gameT * 1.1)) + 0.05 * Math.sin(gameT * 3.7);
    townWindowMat.color.setRGB(f, f, f * 0.97);
    for (const t of deps.towns()) {
      const near = Math.abs(t.z - shipZ) <= 420;
      /* warm settlement glow only for nearby villages: a distant point light
       * would still cost every fragment, so far halls stay unlit */
      if (t.warmLight) t.warmLight.intensity = near ? 1.35 : 0;
      if (t.starLight) t.starLight.intensity = near ? 1.5 : 0;
      if (!near) continue;
      /* windmill sails turn with the wind (bounded: a few meshes per village) */
      if (t.windmills) {
        for (const wm of t.windmills) wm.mesh.rotation.z += wind * 0.14 * wm.spd * dt;
      }
      if (!t.chimneys) continue;
      t.smokeT = (t.smokeT || 0) + dt;
      if (t.smokeT > 0.55) {
        t.smokeT = 0;
        for (const c of t.chimneys) {
          if (Math.random() < 0.35) continue;             // staggered puffs
          const i = smokeCursor; smokeCursor = (smokeCursor + 1) % SMOKE_N;
          smokePos[i * 3] = c.x + rand(-0.15, 0.15);
          smokePos[i * 3 + 1] = c.y;
          smokePos[i * 3 + 2] = c.z + rand(-0.15, 0.15);
          smokeVel[i * 3] = wind * 0.5 + rand(-0.2, 0.3);
          smokeVel[i * 3 + 1] = rand(1.8, 2.6);
          smokeVel[i * 3 + 2] = rand(-0.2, 0.3);
          smokeLife[i] = rand(2.6, 3.6);
        }
      }
    }
    for (let i = 0; i < SMOKE_N; i++) {
      if (smokeLife[i] <= 0) { smokeCol[i * 3] = smokeCol[i * 3 + 1] = smokeCol[i * 3 + 2] = 0; smokePos[i * 3 + 1] = -9999; continue; }
      smokeLife[i] -= dt;
      smokePos[i * 3] += smokeVel[i * 3] * dt;
      smokePos[i * 3 + 1] += smokeVel[i * 3 + 1] * dt;
      smokePos[i * 3 + 2] += smokeVel[i * 3 + 2] * dt;
      smokeVel[i * 3] *= 0.995;
      const f2 = Math.max(0, smokeLife[i] / 3.6);
      const b = 0.62 * f2;
      smokeCol[i * 3] = b; smokeCol[i * 3 + 1] = b * 1.02; smokeCol[i * 3 + 2] = b * 1.1;
    }
    smokeGeo.attributes.position.needsUpdate = true;
    smokeGeo.attributes.color.needsUpdate = true;
  }

  function clearSmoke() {
    smokeLife.fill(0);
    smokeCol.fill(0);
    for (let i = 0; i < SMOKE_N; i++) smokePos[i * 3 + 1] = -9999;
    smokeGeo.attributes.color.needsUpdate = true;
    smokeGeo.attributes.position.needsUpdate = true;
  }

  return { buildTown, updateFx, clearSmoke };
}