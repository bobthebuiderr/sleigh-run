/* gen-ice-variants.mjs — procedural ice-lake texture generator for sleigh-run.
 *
 * Writes 8 variants to public/textures/ice/ice_00.png … ice_07.png as RGB:
 *   ice colour (bluer palette, radial rosette cell network, mixed small/large
 *   pieces, noise, dust, specks, bubbles). The lake shader derives the crack
 *   groove field from this texture's luminance (brightest pixels = cracks).
 *
 * Deterministic per seed: node tools/gen-ice-variants.mjs [seed0 seed1 ...]
 * (default: 8 fixed seeds). Re-run after tuning parameters. */
import zlib from 'node:zlib';
import fs from 'node:fs/promises';
import path from 'node:path';

const W = 1024, H = 1024;
const S = 512;              // compute scale for the Voronoi fields

function generate(seed) {
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const P = 256;
  const perm = new Uint8Array(P * 2);
  for (let i = 0; i < P; i++) perm[i] = i;
  for (let i = P - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = perm[i]; perm[i] = perm[j]; perm[j] = t;
  }
  for (let i = 0; i < P; i++) perm[P + i] = perm[i];
  const lattice = (a, b) => perm[(perm[a & 255] + b) & 255] / 255;
  const vnoise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return lattice(xi, yi) * (1 - u) * (1 - v) + lattice(xi + 1, yi) * u * (1 - v)
         + lattice(xi, yi + 1) * (1 - u) * v + lattice(xi + 1, yi + 1) * u * v;
  };
  const fbm = (x, y, oct = 5) => {
    let a = 0.5, f = 1, t = 0;
    for (let o = 0; o < oct; o++) { t += a * vnoise(x * f, y * f); f *= 2; a *= 0.5; }
    return t;
  };

  /* ---- rosette sites with variable angular gaps (mixed cell sizes) ---- */
  const cx = S * 0.5 + (rand() - 0.5) * 60;
  const cy = S * 0.5 + (rand() - 0.5) * 60;
  const sx = [], sy = [], cellR = [];
  const addRing = (radius, spacing, phase) => {
    let a = phase;
    const end = phase + Math.PI * 2 - 0.12;
    while (a < end && sx.length < 420) {
      const gap = spacing * (0.5 + 1.7 * rand());
      const rr = radius * (1 + (rand() - 0.5) * 0.3);
      const aa = a + gap * 0.5;
      sx.push(cx + Math.cos(aa) * rr);
      sy.push(cy + Math.sin(aa) * rr);
      cellR.push(rand());
      a += gap;
    }
  };
  let r = 12, phase = rand() * Math.PI * 2;
  addRing(r, 9, phase);                 // fine centre rosette
  r += 17;
  while (r < 385 && sx.length < 420) {
    const spacing = 22 + r * 0.06;
    addRing(r, spacing, phase + (rand() - 0.5) * 0.6);
    r += spacing * 0.8;
  }
  /* fragment sites: chop some regions into smaller pieces */
  let fg = 0;
  while (sx.length < 470 && fg++ < 4000) {
    const x = rand() * S, y = rand() * S;
    let ok = true;
    for (let k = sx.length - 60; k < sx.length && k >= 0; k++) {
      const dx = x - sx[k], dy = y - sy[k];
      if (dx * dx + dy * dy < 13 * 13) { ok = false; break; }
    }
    if (ok) { sx.push(x); sy.push(y); cellR.push(rand()); }
  }
  const NS = sx.length;
  const sxf = new Float32Array(NS), syf = new Float32Array(NS), crf = new Float32Array(NS);
  for (let k = 0; k < NS; k++) { sxf[k] = sx[k]; syf[k] = sy[k]; crf[k] = cellR[k]; }

  /* ---- Voronoi on lightly-warped coords: colour + crack height fields ---- */
  const edgeF = new Float32Array(S * S);     // visible crack mask (colour)
  const colRF = new Float32Array(S * S);
  const colGF = new Float32Array(S * S);
  const colBF = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const wx = x + 12 * (fbm(x / 70 + 11, y / 70 + 11, 4) - 0.5);
      const wy = y + 12 * (fbm(x / 70 + 51, y / 70 + 51, 4) - 0.5);
      let d1 = 1e18, d2 = 1e18, i1 = 0;
      for (let k = 0; k < NS; k++) {
        const dx = wx - sxf[k], dy = wy - syf[k];
        const d = dx * dx + dy * dy;
        if (d < d1) { d2 = d1; d1 = d; i1 = k; }
        else if (d < d2) { d2 = d; }
      }
      const edge = Math.sqrt(d2) - Math.sqrt(d1);
      /* thick snow-filled cracks (like the reference): wide enough that the
       * crack core keeps high luminance after mipming at gameplay distance,
       * so the shader's groove thresholds and parallax get a real signal */
      const tC = 2.6 + 2.6 * fbm(x / 45 + 9, y / 45 + 9, 3);
      let core = Math.max(0, 1 - edge / tC);
      core = core * core * (3 - 2 * core);
      let halo = Math.max(0, 1 - edge / (tC * 3.2));
      halo = halo * halo * (3 - 2 * halo);
      const fib = 0.5 + 0.5 * vnoise(x / 2.0 + 3, y / 2.0 + 7);
      const brk = fbm(x / 40 + 17, y / 40 + 17, 3);
      const breakMul = brk < 0.36 ? (brk / 0.36) * (brk / 0.36) : 1;
      const haloMod = 0.55 + 0.45 * vnoise(x / 9 + 2, y / 9 + 2);
      edgeF[y * S + x] = Math.max(core * 0.95, halo * 0.55 * haloMod) * fib
        * (0.55 + 0.45 * fbm(x / 16 + 5, y / 16 + 5, 3)) * breakMul;
      /* bluer palette, more noise in the cell tone */
      const cellMix = Math.min(1, Math.max(0,
        0.18 + 0.62 * Math.pow(crf[i1], 1.25)
        + 0.3 * (fbm(x / 60, y / 60, 4) - 0.5)
        + 0.22 * (fbm(x / 26 + 3, y / 26 + 3, 4) - 0.5)));
      let cr = 28 + (70 - 28) * cellMix;
      let cg = 68 + (115 - 68) * cellMix;
      let cb = 128 + (175 - 128) * cellMix;
      const d = fbm(x / 50 + 90, y / 50 + 90, 4);
      const dk = Math.max(0, 0.40 - d) * 2;
      cr *= 1 - dk * 0.35; cg *= 1 - dk * 0.3; cb *= 1 - dk * 0.25;
      const i = y * S + x;
      colRF[i] = cr; colGF[i] = cg; colBF[i] = cb;
    }
  }

  const up = (src) => {
    const dst = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      const fy = y * 0.5 - 0.25;
      const y0 = Math.max(0, Math.min(S - 1, Math.floor(fy))), y1 = Math.max(0, Math.min(S - 1, y0 + 1));
      const wy = Math.min(1, Math.max(0, fy - y0));
      for (let x = 0; x < W; x++) {
        const fx = x * 0.5 - 0.25;
        const x0 = Math.max(0, Math.min(S - 1, Math.floor(fx))), x1 = Math.max(0, Math.min(S - 1, x0 + 1));
        const wx = Math.min(1, Math.max(0, fx - x0));
        const a = src[y0 * S + x0], b = src[y0 * S + x1], c = src[y1 * S + x0], d = src[y1 * S + x1];
        dst[y * W + x] = (a * (1 - wx) + b * wx) * (1 - wy) + (c * (1 - wx) + d * wx) * wy;
      }
    }
    return dst;
  };
  const edgeFull = up(edgeF);
  const colRFull = up(colRF);
  const colGFull = up(colGF);
  const colBFull = up(colBF);

  /* ---- sparse tapered fissure accents ---- */
  const accent = new Float32Array(W * H);
  const stampAcc = (x0, y0, x1, y1, width, strength, soft) => {
    if (strength <= 0.01) return;
    const dx = x1 - x0, dy = y1 - y0;
    const steps = Math.max(2, Math.ceil(Math.hypot(dx, dy) * 1.5));
    const r2 = Math.ceil(width);
    for (let q = 0; q <= steps; q++) {
      const t = q / steps;
      const px = x0 + dx * t, py = y0 + dy * t;
      for (let oy = -r2; oy <= r2; oy++) {
        for (let ox = -r2; ox <= r2; ox++) {
          const d = Math.hypot(ox, oy);
          if (d > width) continue;
          const xi = Math.round(px) + ox, yi = Math.round(py) + oy;
          if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue;
          let fall = 1 - d / width;
          if (soft) fall = fall * fall * (3 - 2 * fall);
          const i = yi * W + xi;
          const v = strength * fall;
          if (v > accent[i]) accent[i] = v;
        }
      }
    }
  };
  for (let i = 0; i < 3; i++) {
    let x = rand() * W, y = rand() * H, a = rand() * Math.PI * 2;
    const len = 320 + rand() * 280;
    const steps = Math.floor(len / 7);
    const w = 1.4 + rand() * 0.9;
    for (let q = 0; q < steps; q++) {
      const t = (q + 0.5) / steps;
      const taper = Math.min(1, t * 5, (1 - t) * 5);
      const brk = 0.35 + 0.65 * vnoise(t * 10 + i * 37, i * 11);
      const sm = taper * brk;
      a += (rand() - 0.5) * 0.26;
      const nx = x + Math.cos(a) * (len / steps), ny = y + Math.sin(a) * (len / steps);
      stampAcc(x, y, nx, ny, w * 3.5, 0.18 * sm, true);
      stampAcc(x, y, nx, ny, w, 0.8 * sm, false);
      x = nx; y = ny;
    }
  }

  /* ---- bubbles ---- */
  const bub = new Float32Array(W * H);
  const stampDot = (x, y, r3, strength) => {
    const ri = Math.ceil(r3);
    for (let oy = -ri; oy <= ri; oy++) {
      for (let ox = -ri; ox <= ri; ox++) {
        const d = Math.hypot(ox, oy);
        if (d > r3) continue;
        const xi = Math.round(x) + ox, yi = Math.round(y) + oy;
        if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue;
        const fall = 1 - d / (r3 + 0.001);
        const i = yi * W + xi;
        if (strength * fall * fall > bub[i]) bub[i] = strength * fall * fall;
      }
    }
  };
  for (let c = 0; c < 6; c++) {
    const bx = rand() * W, by = rand() * H, cnt = 10 + Math.floor(rand() * 16);
    for (let k = 0; k < cnt; k++) {
      const a = rand() * Math.PI * 2, d = rand() * 50;
      stampDot(bx + Math.cos(a) * d, by + Math.sin(a) * d, 0.7 + rand() * 1.5, 0.6 + rand() * 0.25);
    }
  }
  for (let k = 0; k < 140; k++) {
    stampDot(rand() * W, rand() * H, 0.5 + rand() * 1.1, 0.45 + rand() * 0.3);
  }

  /* ---- colour pass (extra noise: grain + two dust scales) ---- */
  const px = Buffer.alloc(W * H * 3);
  const hpx = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let r = colRFull[i], g = colGFull[i], b = colBFull[i];
      const gr = (vnoise(x / 3.5 + 8, y / 3.5 + 8) - 0.5) * 10;
      r += gr; g += gr; b += gr;
      const fp = Math.min(1, Math.max(0, fbm(x / 85 + 31, y / 85 + 31, 4) - 0.56) * 2.6) * 0.5;
      r += (205 - r) * fp; g += (225 - g) * fp; b += (240 - b) * fp;
      const fp2 = Math.min(1, Math.max(0, fbm(x / 30 + 61, y / 30 + 61, 4) - 0.62) * 2.2) * 0.35;
      r += (215 - r) * fp2; g += (232 - g) * fp2; b += (245 - b) * fp2;
      const sp = Math.min(1, Math.max(0, fbm(x / 8 + 7, y / 8 + 7, 3) - 0.64) * 3.4) * 0.6;
      r += (240 - r) * sp; g += (246 - g) * sp; b += (252 - b) * sp;
      const fuzz = 0.85 + 0.35 * fbm(x / 5 + 13, y / 5 + 13, 3);
      const v = Math.min(1, Math.max(edgeFull[i], accent[i]) * fuzz);
      r += (236 - r) * v; g += (243 - g) * v; b += (250 - b) * v;
      const bb = Math.min(1, bub[i]);
      r += (242 - r) * bb; g += (247 - g) * bb; b += (251 - b) * bb;
      const o = i * 3;
      px[o] = Math.min(255, r);
      px[o + 1] = Math.min(255, g);
      px[o + 2] = Math.min(255, b);
    }
  }
  return px;
}

/* ---- PNG encoder (RGBA8) ---- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/* encodePNG(px, ch): ch=3 -> RGB (colortype 2) */
function encodePNG(px, ch) {
  const stride = 1 + W * ch;
  const raw = Buffer.alloc(H * stride);
  for (let y = 0; y < H; y++) {
    raw[y * stride] = 0;
    px.copy(raw, y * stride + 1, y * W * ch, (y + 1) * W * ch);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const seeds = process.argv.slice(2).length
  ? process.argv.slice(2).map(Number)
  : [24680, 13579, 97531, 42424, 88888, 31415, 27182, 16180];
const outDir = path.resolve('public/textures/ice');
await fs.mkdir(outDir, { recursive: true });
for (let i = 0; i < seeds.length; i++) {
  const stem = 'ice_' + String(i).padStart(2, '0');
  const px = generate(seeds[i]);
  await fs.writeFile(path.join(outDir, stem + '.png'), encodePNG(px, 3));
  console.log('wrote', stem + '.png', '(seed ' + seeds[i] + ')');
}
