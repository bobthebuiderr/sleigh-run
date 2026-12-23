/* ================= procedural textures =================
 * Canvas-generated soft-circle / glow sprites and the aurora curtain texture.
 * Created once at module load (single instances, as in the original). */
import * as THREE from 'three';

function makeSoftTex(size, hard) {
  /* headless Node tests import the world modules; there is no document there,
     so fall back to an empty texture (browser behaviour is unchanged) */
  if (typeof document === 'undefined') return new THREE.Texture();
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const x = cv.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(hard, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(cv);
}

export const circleTex = makeSoftTex(32, 0.4);
export const glowTex = makeSoftTex(64, 0.22);

/* NOTE: the old canvas aurora texture (makeAuroraTex) was replaced by the
 * shader-driven aurora curtains in world/sky.js (2026-12-21 environment pass). */
