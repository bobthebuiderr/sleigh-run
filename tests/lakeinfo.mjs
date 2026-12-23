/* Debug helper: print every frozen-lake pan in a z-range with the terrain heights
 * the ice shader cares about (depressed floor at the centre, shore height just
 * outside the pan), so the ?cam / ?look inspection hooks in main.js can frame a
 * lake basin for headless screenshots.
 * Run: node tests/lakeinfo.mjs [zMin] [zMax]   (defaults -2500 200) */
import * as THREE from 'three';
import { createMaterials } from '../src/world/materials.js';
import { createTerrain } from '../src/world/terrain.js';

const zMin = parseInt(process.argv[2] || '-2500', 10);
const zMax = parseInt(process.argv[3] || '200', 10);
const game = { scene: new THREE.Scene(), materials: createMaterials() };
const terrain = createTerrain(game);
const pans = terrain.lakePansInZ(zMin, zMax);
console.log('pans=' + pans.length);
for (const p of pans) {
  const floorY = terrain.heightAt(p.x, p.z);
  let rim = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    rim += terrain.heightAt(p.x + Math.cos(a) * p.r * 1.22, p.z + Math.sin(a) * p.r * 1.22);
  }
  rim /= 8;
  console.log('pan x=' + p.x.toFixed(1) + ' z=' + p.z.toFixed(1) + ' r=' + p.r.toFixed(1) +
    ' depth=' + p.depth.toFixed(2) + ' floorY=' + floorY.toFixed(2) + ' rimY=' + rim.toFixed(2));
}