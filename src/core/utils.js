/* ================= helpers =================
 * Pure math/format utilities — no dependencies, safe to import anywhere.
 * Moved verbatim from the original single-file implementation. */

export const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a, b) => a + Math.random() * (b - a);
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* Move `v` toward `target` by at most `step` — acceleration-limited approach.
 * Unlike lerp this is frame-rate independent in the acceleration sense and lets
 * velocity carry momentum: releasing the input decays at `decel` instead of
 * snapping to zero. Pure function, safe for the Node test suite. */
export function approach(v, target, step) {
  if (v < target) return v + step >= target ? target : v + step;
  if (v > target) return v - step <= target ? target : v - step;
  return target;
}

export function fmtTime(s) { const m = Math.floor(s / 60), ss = Math.floor(s % 60); return m + ':' + String(ss).padStart(2, '0'); }

/* deterministic 2D hash / value noise for terrain & mountain colouring */
export function hash2(x, z) { let n = Math.imul(x, 374761393) + Math.imul(z, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }
export function noise2(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/* ---- terrain-pass noise helpers (2026-12-21 environment pass) ----
 * All deterministic pure functions of their inputs, so chunk recycling stays
 * byte-identical for a given (x, z) and every system that reads heightAt()
 * keeps working unchanged. */

/* fractal Brownian motion: `oct` octaves of noise2, normalised to ~[0,1].
 * Gentle default (3 octaves) keeps heightAt cheap enough for per-vertex use. */
export function fbm2(x, z, oct) {
  let a = 0.5, s = 0, t = 0;
  for (let i = 0; i < (oct || 3); i++) { s += a * noise2(x, z); t += a; x *= 2.03; z *= 2.01; a *= 0.5; }
  return s / t;
}

/* ridged noise: sharp crest lines (ridged multifractal-lite). Returns ~[0,1]
 * with 1 at the crest — the building block of mountain ridgelines. */
export function ridged2(x, z) {
  const n = noise2(x, z);
  const r = 1 - Math.abs(n * 2 - 1);
  return r * r;
}

/* two ridged octaves summed — a ridgeline with sub-peaks, still cheap */
export function ridged2b(x, z) {
  return 0.65 * ridged2(x, z) + 0.35 * ridged2(x * 2.17 + 11.3, z * 2.13 + 7.7);
}

/* hex colour → css string (F2 score popups tint by gift colour) */
export function cssHex(h) { return '#' + ('00000' + (h >>> 0).toString(16)).slice(-6); }
