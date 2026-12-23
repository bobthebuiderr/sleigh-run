/* ================= hillside pines =================
 * The pine silhouettes shared by hillside trees, pine ridges and mountain
 * flanks — identical palette everywhere, scalable. Built once (module
 * singleton, as in the original).
 *
 * 2026-12-21 environment pass: the single classic pine became a family of four
 * low-poly variants (classic / stocky / snow-laden / spire) so hillside forests
 * stop reading as one repeated silhouette. `pineParts` keeps its original
 * signature and palette — geometries.js (falling trees, ridges, mountains)
 * still builds on it unchanged. Every variant carries a small snow base mound
 * so trees sit IN the snow instead of on top of it.
 *
 * 2026-12-22 tree-variation pass (user): the family grew to SIX silhouettes
 * (added wind-swept and broad flat-top spruce) so forests read varied from the
 * flight camera, and the bough palette was muted to the calm winter greens the
 * village border uses (the old saturated green clashed with the snow). Per-
 * instance hue/brightness variation and a slight lean are applied at placement
 * (terrain.js) so no two trees read identical. `pineParts` keeps its signature
 * — geometries.js (falling trees, ridges, mountains) still builds on it. */
import * as THREE from 'three';
import { mtx, mergeGeos } from '../core/threeUtils.js';

/* muted winter bough palette (calm greens that sit naturally on snow) */
const PINE_DEEP = 0x2a5741;
const PINE_MID = 0x2f6248;
const PINE_LIGHT = 0x356e51;
const TRUNK = 0x5b3a24;
const TRUNK_DARK = 0x4a2f1d;
const SNOW_CAP = 0xeef5ff;
const SNOW_SHELF = 0xdfe9f5;

/* one pine — identical silhouette & palette to the hillside trees, scalable */
export function pineParts(it, x, y, z, sc) {
  it.push({ g: new THREE.CylinderGeometry(0.35 * sc, 0.5 * sc, 2.2 * sc, 5), c: TRUNK, m: mtx(x, y + 1.1 * sc, z) });
  it.push({ g: new THREE.ConeGeometry(2.6 * sc, 2.6 * sc, 6), c: PINE_DEEP, m: mtx(x, y + 2.4 * sc, z) });
  it.push({ g: new THREE.ConeGeometry(2.0 * sc, 2.3 * sc, 6), c: PINE_MID, m: mtx(x, y + 4.0 * sc, z) });
  it.push({ g: new THREE.ConeGeometry(1.4 * sc, 2.0 * sc, 6), c: PINE_LIGHT, m: mtx(x, y + 5.6 * sc, z) });
  it.push({ g: new THREE.ConeGeometry(0.7 * sc, 1.0 * sc, 6), c: SNOW_CAP, m: mtx(x, y + 6.8 * sc, z) });
}

/* snow base mound under a tree so the trunk meets drifted snow */
function snowBase(it, sc) {
  const g = new THREE.IcosahedronGeometry(1.5 * sc, 0); g.scale(1.25, 0.34, 1.25);
  it.push({ g, c: SNOW_CAP, m: mtx(0, 0.1 * sc, 0) });
}

function buildVariant(build) {
  const it = [];
  build(it);
  return mergeGeos(it);
}

/* A — classic pine (the original silhouette + snow base) */
export const pineClassicGeo = buildVariant(it => {
  pineParts(it, 0, 0, 0, 1);
  snowBase(it, 1);
});

/* B — stocky spruce: wider, shorter tiers, heavier snow load */
export const pineStockyGeo = buildVariant(it => {
  it.push({ g: new THREE.CylinderGeometry(0.45, 0.65, 1.9, 5), c: TRUNK, m: mtx(0, 0.95, 0) });
  it.push({ g: new THREE.ConeGeometry(3.1, 2.4, 6), c: PINE_DEEP, m: mtx(0, 2.3, 0) });
  it.push({ g: new THREE.ConeGeometry(2.5, 2.2, 6), c: PINE_MID, m: mtx(0, 3.9, 0) });
  it.push({ g: new THREE.ConeGeometry(1.7, 1.8, 6), c: PINE_LIGHT, m: mtx(0, 5.3, 0) });
  it.push({ g: new THREE.ConeGeometry(1.0, 1.1, 6), c: SNOW_CAP, m: mtx(0, 6.3, 0) });
  it.push({ g: new THREE.ConeGeometry(2.9, 0.7, 6), c: SNOW_SHELF, m: mtx(0, 3.1, 0) });   // snow shelf
  snowBase(it, 1.1);
});

/* C — snow-laden pine: darker boughs, thicker white tips, half-buried base */
export const pineSnowyGeo = buildVariant(it => {
  it.push({ g: new THREE.CylinderGeometry(0.32, 0.5, 2.0, 5), c: TRUNK_DARK, m: mtx(0, 1.0, 0) });
  it.push({ g: new THREE.ConeGeometry(2.4, 2.5, 6), c: 0x244a38, m: mtx(0, 2.5, 0) });
  it.push({ g: new THREE.ConeGeometry(1.9, 2.2, 6), c: PINE_DEEP, m: mtx(0, 4.1, 0) });
  it.push({ g: new THREE.ConeGeometry(1.3, 1.9, 6), c: PINE_MID, m: mtx(0, 5.5, 0) });
  it.push({ g: new THREE.ConeGeometry(0.8, 1.2, 6), c: 0xf5f8ff, m: mtx(0, 6.7, 0) });
  it.push({ g: new THREE.ConeGeometry(2.2, 0.8, 6), c: SNOW_CAP, m: mtx(0, 3.4, 0) });
  it.push({ g: new THREE.ConeGeometry(1.6, 0.7, 6), c: 0xf5f8ff, m: mtx(0, 4.9, 0) });
  snowBase(it, 1.25);
});

/* D — spire pine: tall, narrow, high-elevation silhouette */
export const pineSpireGeo = buildVariant(it => {
  it.push({ g: new THREE.CylinderGeometry(0.28, 0.45, 2.6, 5), c: TRUNK, m: mtx(0, 1.3, 0) });
  it.push({ g: new THREE.ConeGeometry(1.9, 2.8, 6), c: PINE_DEEP, m: mtx(0, 3.0, 0) });
  it.push({ g: new THREE.ConeGeometry(1.5, 2.5, 6), c: PINE_MID, m: mtx(0, 4.8, 0) });
  it.push({ g: new THREE.ConeGeometry(1.1, 2.3, 6), c: PINE_LIGHT, m: mtx(0, 6.5, 0) });
  it.push({ g: new THREE.ConeGeometry(0.7, 2.0, 6), c: PINE_LIGHT, m: mtx(0, 8.1, 0) });
  it.push({ g: new THREE.ConeGeometry(0.45, 1.1, 6), c: SNOW_CAP, m: mtx(0, 9.4, 0) });
  snowBase(it, 0.9);
});

/* E — wind-swept pine: tiers swept to one side by the prevailing wind, a
 *    permanent lean that breaks the upright rhythm of the forest */
export const pineWindGeo = buildVariant(it => {
  it.push({ g: new THREE.CylinderGeometry(0.3, 0.45, 2.4, 5), c: TRUNK, m: mtx(0.15, 1.2, 0, 0, 0, -0.12) });
  it.push({ g: new THREE.ConeGeometry(2.2, 2.2, 6), c: PINE_DEEP, m: mtx(0.5, 2.6, 0, 0, 0, -0.15) });
  it.push({ g: new THREE.ConeGeometry(1.7, 2.0, 6), c: PINE_MID, m: mtx(0.8, 4.2, 0, 0, 0, -0.18) });
  it.push({ g: new THREE.ConeGeometry(1.2, 1.7, 6), c: PINE_LIGHT, m: mtx(1.0, 5.6, 0, 0, 0, -0.2) });
  it.push({ g: new THREE.ConeGeometry(0.6, 0.9, 6), c: SNOW_CAP, m: mtx(1.15, 6.7, 0, 0, 0, -0.2) });
  it.push({ g: new THREE.ConeGeometry(2.0, 0.6, 6), c: SNOW_SHELF, m: mtx(0.3, 3.2, 0, 0, 0, -0.15) });  // lee-side shelf
  snowBase(it, 1);
});

/* F — broad flat-top spruce: very wide, short tiers and a flat crown — the
 *    opposite silhouette to the spire, filling the mid-forest low story */
export const pineBroadGeo = buildVariant(it => {
  it.push({ g: new THREE.CylinderGeometry(0.4, 0.6, 1.6, 5), c: TRUNK, m: mtx(0, 0.8, 0) });
  it.push({ g: new THREE.ConeGeometry(3.4, 1.8, 7), c: PINE_DEEP, m: mtx(0, 2.0, 0) });
  it.push({ g: new THREE.ConeGeometry(2.8, 1.6, 7), c: PINE_MID, m: mtx(0, 3.3, 0) });
  it.push({ g: new THREE.ConeGeometry(2.0, 1.4, 7), c: PINE_LIGHT, m: mtx(0, 4.5, 0) });
  it.push({ g: new THREE.ConeGeometry(1.2, 1.0, 7), c: PINE_LIGHT, m: mtx(0, 5.5, 0) });
  it.push({ g: new THREE.ConeGeometry(0.6, 0.8, 7), c: SNOW_CAP, m: mtx(0, 6.2, 0) });
  it.push({ g: new THREE.ConeGeometry(3.2, 0.6, 7), c: SNOW_SHELF, m: mtx(0, 2.6, 0) });   // snow shelf
  snowBase(it, 1.15);
});

/* the instanced family, in placement weight order (six silhouettes) */
export const treeGeos = [pineClassicGeo, pineStockyGeo, pineSnowyGeo, pineSpireGeo, pineWindGeo, pineBroadGeo];

/* fallen tree: a weathered trunk lying in the snow with a snow ridge on top
 * and a snapped, splintered end — environmental detail for the valley floor */
export const fallenGeo = buildVariant(it => {
  it.push({ g: new THREE.CylinderGeometry(0.42, 0.55, 7.5, 6), c: TRUNK, m: mtx(0, 0.45, 0, 0, 0, Math.PI / 2) });
  it.push({ g: new THREE.CylinderGeometry(0.30, 0.42, 1.1, 6), c: 0x6e5140, m: mtx(3.9, 0.5, 0, 0, 0, Math.PI / 2 + 0.25) });  // snapped end
  it.push({ g: new THREE.BoxGeometry(6.4, 0.35, 0.8), c: SNOW_CAP, m: mtx(-0.3, 0.85, 0) });                                   // snow ridge
  it.push({ g: new THREE.ConeGeometry(0.9, 1.6, 5), c: PINE_DEEP, m: mtx(-3.2, 0.9, 0.4, 0.4, 0, 1.2) });                       // last bough
  it.push({ g: new THREE.IcosahedronGeometry(1.1, 0), c: SNOW_CAP, m: mtx(-4.1, 0.15, 0) });
});

/* kept for the original single-geo consumers (none remain after the props
 * pass, but the export preserves the module contract) */
export const treeGeo = pineClassicGeo;