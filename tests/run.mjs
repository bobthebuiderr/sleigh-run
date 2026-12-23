/* Node test runner for the pure-logic modules (no DOM, no WebGL):
 * core utils, collision primitives, persistent storage.
 * Run with: npm test  (node tests/run.mjs) */
import { clamp, lerp, smoothstep, fmtTime, hash2, noise2, cssHex, approach } from '../src/core/utils.js';
import { distPointREV, sphObbHit, addRevSpheres, computeBound, buildChain } from '../src/physics/primitives.js';
import { store, loadBest, loadSettings, saveSettings, loadLifetime, saveLifetime } from '../src/core/storage.js';
import { createSpawner } from '../src/gameplay/spawner.js';
import { FLIGHT, POWER_BALANCE, AVA_SIZES, AVA_FLOWS, AVA_WARN, DEPOSIT_CAP, WARNSNOW_N, PUFF_CAP, WEATHER, EVENTS, GROUND_SNOW_N } from '../src/core/config.js';
import * as THREE from 'three';
import { createMaterials } from '../src/world/materials.js';
import { createTerrain } from '../src/world/terrain.js';

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('PASS ' + name); }
  catch (e) { fail++; console.log('FAIL ' + name + ': ' + e.message); }
}
function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + ' expected ' + b + ' got ' + a); }
function near(a, b, eps, msg) { if (Math.abs(a - b) > eps) throw new Error((msg || '') + ' expected ~' + b + ' got ' + a); }
function ok(cond, msg) { if (!cond) throw new Error(msg || 'expected true'); }

/* ---- core utils ---- */
t('clamp', () => { eq(clamp(5, 0, 3), 3); eq(clamp(-2, 0, 3), 0); eq(clamp(2, 0, 3), 2); eq(clamp(1.5, 0, 3), 1.5); });
t('lerp', () => { eq(lerp(0, 10, 0.5), 5); eq(lerp(4, 8, 0), 4); eq(lerp(4, 8, 1), 8); });
t('smoothstep', () => { near(smoothstep(0, 10, 5), 0.5, 1e-9); eq(smoothstep(0, 10, -5), 0); eq(smoothstep(0, 10, 20), 1); });
/* approach: acceleration-limited move toward a target — the momentum core of
 * the flight model. It must NEVER snap to the target while the step is short,
 * and must clamp exactly at the target when the step would overshoot. */
t('approach moves by step, never snaps', () => {
  eq(approach(0, 46, 2.5), 2.5, 'short step toward +target');
  near(approach(46, 0, 1.033), 44.967, 1e-9, 'short step toward 0 (momentum coast)');
  eq(approach(44, 46, 2.5), 46, 'step overshoot clamps to target');
  eq(approach(0.5, 0, 1.033), 0, 'decay clamps at zero');
  eq(approach(46, 46, 2.5), 46, 'already at target');
  /* 30 frames of 2.5-step toward 46 reaches it; 10 frames of 1.033-step decay
   * from 46 leaves ~35.7 — the exact momentum-coast CTEST scenario */
  let v = 0; for (let i = 0; i < 30; i++) v = approach(v, 46, 2.5);
  near(v, 46, 1e-9, 'build-up reaches max');
  for (let i = 0; i < 10; i++) v = approach(v, 0, 62 / 60);
  near(v, 35.667, 0.01, 'coast keeps most of the speed');
});
t('fmtTime', () => { eq(fmtTime(0), '0:00'); eq(fmtTime(65), '1:05'); eq(fmtTime(600), '10:00'); eq(fmtTime(3599), '59:59'); });
t('cssHex', () => { eq(cssHex(0xffd75e), '#ffd75e'); eq(cssHex(0x0a1b2c), '#0a1b2c'); eq(cssHex(0x5), '#000005'); });
t('hash2 deterministic + in range', () => {
  const a = hash2(3, 7), b = hash2(3, 7), c = hash2(7, 3);
  eq(a, b, 'same inputs');
  ok(a !== c, 'different inputs differ');
  for (let i = 0; i < 200; i++) {
    const v = hash2(i * 137, i * 911);
    ok(v >= 0 && v < 1, 'range [0,1) at i=' + i);
  }
});
t('noise2 deterministic + finite', () => {
  const a = noise2(1.5, 2.5);
  eq(a, noise2(1.5, 2.5), 'same inputs');
  for (let i = 0; i < 200; i++) {
    const v = noise2(i * 0.37, i * 0.71 + 3);
    ok(Number.isFinite(v), 'finite at i=' + i);
  }
});

/* ---- collision primitives ---- */
t('distPointREV degenerate disc', () => {
  eq(distPointREV(3, 0, 0, 0, 0, 0, 2, 0, 0, 0, 2), 1, 'outside by 1');
  eq(distPointREV(1, 0, 0, 0, 0, 0, 2, 0, 0, 0, 2), 0, 'inside');
});
t('distPointREV cylinder', () => {
  eq(distPointREV(1, 5, 0, 0, 0, 0, 2, 0, 10, 0, 2), 0, 'inside');
  eq(distPointREV(3, 5, 0, 0, 0, 0, 2, 0, 10, 0, 2), 1, 'radial outside');
  eq(distPointREV(0, 12, 0, 0, 0, 0, 2, 0, 10, 0, 2), 2, 'beyond end (rho=0 → closest (L,0))');
});
t('distPointREV cone', () => {
  eq(distPointREV(0, 5, 0, 0, 0, 0, 2, 0, 10, 0, 0), 0, 'on axis inside');
  ok(distPointREV(0, 5, 3, 0, 0, 0, 2, 0, 10, 0, 0) > 0, 'outside cone face');
});
t('sphObbHit axis-aligned', () => {
  const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  ok(sphObbHit(0.5, 0, 0, 0.1, 0, 0, 0, ...I, 1, 1, 1), 'inside');
  ok(sphObbHit(1.05, 0, 0, 0.1, 0, 0, 0, ...I, 1, 1, 1), 'face proximity');
  ok(!sphObbHit(1.5, 0, 0, 0.1, 0, 0, 0, ...I, 1, 1, 1), 'far');
  ok(!sphObbHit(1.2, 1.2, 0, 0.05, 0, 0, 0, ...I, 1, 1, 1), 'corner gap');
  ok(sphObbHit(1.2, 1.2, 0, 0.3, 0, 0, 0, ...I, 1, 1, 1), 'corner reach');
});
t('sphObbHit rotated box', () => {
  /* 45° about Y: axes (√2/2,0,√2/2),(0,1,0),(-√2/2,0,√2/2) */
  const s = Math.SQRT1_2;
  const R = [s, 0, s, 0, 1, 0, -s, 0, s];
  ok(sphObbHit(s * 1.1, 0, s * 1.1, 0.2, 0, 0, 0, ...R, 1, 1, 1), 'along rotated axis (local 1.1)');
  ok(!sphObbHit(2, 0, 0, 0.2, 0, 0, 0, ...R, 1, 1, 1), 'diagonal miss');
});
t('addRevSpheres chain shape', () => {
  const out = [];
  addRevSpheres(out, 0, 0, 0, 2, 0, 10, 0, 2);
  ok(out.length >= 8 && out.length % 4 === 0, 'quads: len=' + out.length);
  for (let i = 0; i < out.length; i += 4) ok(out[i + 3] >= 0.05 && out[i + 3] <= 2.0001, 'radius sane');
  /* axis is +Y: first sphere sits at t0 along Y */
  near(out[1], 0.12, 1e-6, 'first inset t0=clamp(0.06*2)=0.12 along +Y');
  eq(out[0], 0, 'x stays 0');
  const deg = [];
  addRevSpheres(deg, 1, 2, 3, 1.5, 1, 2, 3, 2.5);
  eq(deg.length, 4, 'degenerate single sphere');
  eq(deg[3], 2.5, 'degenerate max radius');
});
t('computeBound + buildChain', () => {
  eq(computeBound([{ t: 0, x: 0, y: 0, z: 0, r: 2 }]), 2);
  eq(computeBound([{ t: 0, x: 3, y: 4, z: 0, r: 1 }]), 6);
  const ch = buildChain([{ t: 0, x: 0, y: 0, z: 0, r: 1 }]);
  ok(ch instanceof Float32Array && ch.length === 4, 'sphere chain');
  const ch2 = buildChain([{ t: 1, x0: 0, y0: 0, z0: 0, r0: 1, x1: 0, y1: 5, z1: 0, r1: 1, noChain: true }]);
  eq(ch2.length, 0, 'noChain skipped');
});

/* ---- persistent storage (memStore fallback works headless) ---- */
t('store round-trip', () => {
  store.set('sleighRunBest', '4242');
  eq(store.get('sleighRunBest'), '4242');
  eq(loadBest(), 4242);
  store.del('sleighRunBest');
  eq(loadBest(), 0);
});
t('settings save/load round-trip', () => {
  const s = { sound: true, quality: 'auto', weather: 'auto', hints: true, invertY: false };
  saveSettings(s);
  s.invertY = true; s.quality = 'high'; s.weather = 'blizzard';
  loadSettings(s);
  eq(s.invertY, false, 'restored');
  eq(s.quality, 'auto', 'restored');
  eq(s.weather, 'auto', 'restored');
});
t('settings validation rejects junk', () => {
  saveSettings({ sound: true, quality: 'auto', weather: 'auto', hints: true, invertY: false });
  saveSettings({ sound: 'yes', quality: 'ultra', weather: 'fog', hints: 1, invertY: null });
  const s = { sound: false, quality: 'low', weather: 'calm', hints: false, invertY: true };
  loadSettings(s);
  eq(s.sound, false, 'non-boolean ignored');
  eq(s.quality, 'low', 'unknown enum ignored');
  eq(s.weather, 'calm', 'unknown enum ignored');
});
/* ---- 2026-12-23 polish pass: audio mixing, sensitivity, accessibility ---- */
t('settings: mixing + sensitivity + accessibility round-trip', () => {
  const s = { sound: true, quality: 'auto', weather: 'auto', hints: true, invertY: false,
    master: 70, music: 70, sfx: 80, sensitivity: 1,
    reduceShake: false, reduceParticles: false, reduceFlashing: false, largeUI: false, highContrast: false };
  saveSettings(s);
  s.master = 30; s.music = 0; s.sfx = 100; s.sensitivity = 2;
  s.reduceShake = true; s.reduceParticles = true; s.reduceFlashing = true; s.largeUI = true; s.highContrast = true;
  loadSettings(s);
  eq(s.master, 70, 'master restored');
  eq(s.music, 70, 'music restored');
  eq(s.sfx, 80, 'sfx restored');
  eq(s.sensitivity, 1, 'sensitivity restored');
  eq(s.reduceShake, false, 'reduceShake restored');
  eq(s.reduceParticles, false, 'reduceParticles restored');
  eq(s.reduceFlashing, false, 'reduceFlashing restored');
  eq(s.largeUI, false, 'largeUI restored');
  eq(s.highContrast, false, 'highContrast restored');
});
t('settings: legacy payload keeps new-field defaults', () => {
  saveSettings({ sound: true, quality: 'auto', weather: 'auto', hints: true, invertY: false });
  const s = { sound: false, quality: 'low', weather: 'calm', hints: false, invertY: true,
    master: 70, music: 70, sfx: 80, sensitivity: 1,
    reduceShake: false, reduceParticles: false, reduceFlashing: false, largeUI: false, highContrast: false };
  loadSettings(s);
  eq(s.master, 70, 'master default kept');
  eq(s.sensitivity, 1, 'sensitivity default kept');
  eq(s.largeUI, false, 'largeUI default kept');
});
t('settings: mixing clamps + junk rejection', () => {
  saveSettings({ master: 500, music: -20, sfx: 'loud', sensitivity: 99, reduceShake: 'yes', largeUI: true });
  const s = { master: 50, music: 50, sfx: 50, sensitivity: 1, reduceShake: false, largeUI: false };
  loadSettings(s);
  eq(s.master, 100, 'over-range clamped to 100');
  eq(s.music, 0, 'negative clamped to 0');
  eq(s.sfx, 50, 'non-number ignored');
  eq(s.sensitivity, 2, 'over-range sensitivity clamped to 2');
  eq(s.reduceShake, false, 'non-boolean flag ignored');
  eq(s.largeUI, true, 'boolean flag applied');
});
t('lifetime round-trip', () => {
  saveLifetime({ runs: 7, gifts: 33, dist: 12345 });
  const l = loadLifetime();
  eq(l.runs, 7); eq(l.gifts, 33); eq(l.dist, 12345);
});

/* ---- gameplay-pass: spawner mix + balance tables (pure logic) ---- */
t('FLIGHT + POWER_BALANCE tables are sane', () => {
  ok(FLIGHT.accelX > 0 && FLIGHT.decelX > 0 && FLIGHT.decelX < FLIGHT.accelX, 'pull-in faster than coast decay (momentum)');
  ok(FLIGHT.accelY > 0 && FLIGHT.decelY > 0 && FLIGHT.decelY < FLIGHT.accelY, 'vertical pull-in faster than decay');
  ok(FLIGHT.maxVX > 0 && FLIGHT.maxVY > 0, 'target speeds positive');
  /* 2026-12-19 user request: maneuverability trimmed on every axis */
  ok(FLIGHT.maxVX <= 36 && FLIGHT.maxVY <= 30, 'lateral/vertical targets trimmed');
  ok(FLIGHT.accelX <= 120 && FLIGHT.accelY <= 100, 'pull-in rates trimmed');
  ok(FLIGHT.boostDrain > 0 && FLIGHT.boostRecharge > 0, 'boost drain/recharge positive');
  ok(100 / FLIGHT.boostDrain > 3.2, 'boost lasts longer than the original 3.1 s');
  ok(100 / FLIGHT.boostRecharge < 100 / 11, 'recharge faster than the original');
  ok(FLIGHT.boostSpeedMult > 1, 'boost still outruns cruise');
  ok(FLIGHT.boostSurge > 0 && FLIGHT.surgeDecay > 0, 'surge kick decays');
  ok(FLIGHT.trailFollow > 3.2, 'ship trail tighter than the original lag');
  for (const k of ['magnet', 'shield', 'slow', 'ghost', 'x2']) {
    ok(POWER_BALANCE[k] > 0, k + ' duration positive');
    ok(POWER_BALANCE[k] <= POWER_BALANCE.stackCap, k + ' within stack cap');
  }
  ok(POWER_BALANCE.stackCap >= POWER_BALANCE.shield, 'stack cap above the longest power');
  ok(POWER_BALANCE.lifeMax >= 3 && POWER_BALANCE.lifeMax <= 5, 'heart cap bounded');
  ok(POWER_BALANCE.blastCD > 0 && POWER_BALANCE.novaR > POWER_BALANCE.blastR, 'nova bigger than blast');
});
/* ---- avalanche-defining-feature pass: variety tables (pure logic) ----
 * The size/flow profiles are the single source of truth for avalanche
 * variety; the invariants below are what the pooled cloud engine relies on
 * (PUFF_CAP coverage, bounded effect pools, escalating warning levels). */
t('AVA_SIZES + AVA_FLOWS variety tables are sane', () => {
  ok(AVA_SIZES.length === 3 && AVA_FLOWS.length === 3, 'three sizes and three flows');
  const s = AVA_SIZES, f = AVA_FLOWS;
  /* sizes strictly scale every knob that defines a bigger flow */
  ok(s[0].width < s[1].width && s[1].width < s[2].width, 'fan width scales small<medium<large');
  ok(s[0].n < s[1].n && s[1].n < s[2].n, 'puff count scales with size');
  /* the largest single flow (with its +25% jitter) must fit inside PUFF_CAP so
     one avalanche is never truncated; multi-cloud overflow truncates as before */
  ok(s[2].n * 1.25 <= PUFF_CAP, 'largest single flow fits the puff pool');
  ok(s[0].dangerR < s[1].dangerR && s[1].dangerR < s[2].dangerR, 'danger envelope scales');
  ok(s[0].life < s[1].life && s[1].life < s[2].life, 'run duration scales');
  ok(s[0].bMin < s[1].bMin && s[1].bMin < s[2].bMin, 'boulder load scales');
  ok(s[0].bR0 < s[1].bR0 && s[1].bR0 < s[2].bR0, 'boulder size scales');
  ok(s[0].gifts <= s[1].gifts && s[1].gifts <= s[2].gifts, 'storm-charged payout scales');
  ok(s[0].fog < s[1].fog && s[1].fog < s[2].fog, 'fog pull scales');
  /* flows: fast = harder release + shorter run; longrun = sustained + gentle decay */
  ok(f[0].accM === 1 && f[0].maxVM === 1 && f[0].lifeM === 1, 'steady is the reference curve');
  ok(f[1].accM > f[0].accM && f[1].maxVM > f[0].maxVM, 'fast flow accelerates harder and tops out higher');
  ok(f[1].lifeM < f[0].lifeM && f[1].decelM > f[0].decelM, 'fast flow runs shorter and stops harder');
  ok(f[2].lifeM > f[0].lifeM && f[2].decelM < f[0].decelM, 'longrun flow lasts longer and decelerates gently');
  ok(f[2].accM < f[0].accM && f[2].maxVM < f[0].maxVM, 'longrun push is gentler');
  /* weights are proper distributions */
  near(s.reduce((a, x) => a + x.w, 0), 1, 1e-9, 'size weights sum to 1');
  near(f.reduce((a, x) => a + x.w, 0), 1, 1e-9, 'flow weights sum to 1');
  /* warning escalation thresholds strictly rise and stay inside (0,1] */
  ok(AVA_WARN.lvl1 > 0 && AVA_WARN.lvl1 < AVA_WARN.lvl2 && AVA_WARN.lvl2 < AVA_WARN.lvl3 && AVA_WARN.lvl3 <= 1,
    'warning levels escalate within (0,1]');
  /* effect pools are bounded — no unbounded growth from runout deposits or warning snow */
  ok(DEPOSIT_CAP > 0 && DEPOSIT_CAP <= 64, 'deposit pool bounded');
  ok(WARNSNOW_N > 0 && WARNSNOW_N <= 200, 'warning-snow pool bounded');
});
t('spawner slice mix ramps with difficulty, every branch reachable', () => {
  const n = 30000;
  function sampleMix(elapsed) {
    const c = {};
    const bump = k => { c[k] = (c[k] || 0) + 1; };
    const game = {
      state: { elapsed },
      /* AUDIT FIX (2026-12-20, N34): the old `difficulty` mock was dead code — the
         spawner computes its own S-curve d() from state.elapsed and never calls it. */
      obstacles: {
        spawnMountain: () => bump('mountain'),
        spawnGate: () => bump('gate'),
        spawnRidge: () => bump('ridge'),
        spawn: (z, nn) => { bump('cluster'); if (nn < 2 || nn > 8) throw new Error('cluster count out of range: ' + nn); },
        spawnSwarm: () => bump('swarm'),
        spawnPassage: () => bump('passage'),
        spawnSweepBall: () => bump('sweep'),
        spawnFallIcicle: () => bump('icicle'),
        spawnFallTree: () => bump('tree'),
        spawnDrift: () => bump('drift'),
      },
      collectibles: {
        lastPowerZ: -500,   // so `z < lastPowerZ - 550` fires for slices ahead of -1050
        spawnGiftLine: () => bump('gift'),
        spawnPower: () => bump('power'),
      },
    };
    const spawner = createSpawner(game);
    for (let i = 0; i < n; i++) spawner.slice(-1000 - i);
    return c;
  }
  /* The "mixed" slice spawns a cluster AND a gift line, so its two spawns land
     in the obstacle and gift buckets. Expected bucket shares therefore run
     slightly above the pure slice shares:
       d=0: obstacles 0.55 + mixed 0.08 = 0.63 · gifts 0.30 + 0.08 = 0.38 · power 0.07
       d=1: obstacles 0.70 + mixed 0.05 = 0.75 · gifts 0.18 + 0.05 = 0.23 · power 0.07 */
  const obstacleKeys = ['mountain', 'gate', 'ridge', 'cluster', 'swarm', 'passage', 'sweep', 'icicle', 'tree', 'drift'];
  const early = sampleMix(0), late = sampleMix(240);
  for (const k of obstacleKeys.concat(['gift', 'power'])) {
    ok((early[k] || 0) > 0, 'branch reachable at d=0: ' + k);
    ok((late[k] || 0) > 0, 'branch reachable at d=1: ' + k);
  }
  const obEarly = obstacleKeys.reduce((s, k) => s + (early[k] || 0), 0) / n;
  const obLate = obstacleKeys.reduce((s, k) => s + (late[k] || 0), 0) / n;
  ok(obEarly > 0.58 && obEarly < 0.68, 'early obstacle bucket ~63%, got ' + obEarly.toFixed(3));
  ok(obLate > 0.70 && obLate < 0.80, 'late obstacle bucket ~75%, got ' + obLate.toFixed(3));
  ok(obLate > obEarly, 'density ramps with difficulty');
  const giftEarly = (early.gift || 0) / n, giftLate = (late.gift || 0) / n;
  ok(giftEarly > 0.33 && giftEarly < 0.43, 'early gift bucket ~38%, got ' + giftEarly.toFixed(3));
  ok(giftLate < giftEarly, 'gift lines thin out as difficulty ramps');
  ok((early.power / n) > 0.05 && (early.power / n) < 0.09, 'power share ~7%');
});

/* ---- environment pass (2026-12-21): terrain contract + weather/event tables ----
 * The terrain height field is the single source every system seats on, so its
 * invariants are asserted here in pure Node: valley floor stays low, the flank
 * mass keeps the mountain-crash rule alive, lakes are shallow pans, peaks stay
 * bounded and heightAt is deterministic (chunk recycling depends on it). */
t('terrain valley-floor + crash contract', () => {
  const game = { scene: new THREE.Scene(), materials: createMaterials() };
  const terrain = createTerrain(game);
  const h = terrain.heightAt;
  ok(h(72, -15) > 16, 'flank mass above the crash threshold at the CTEST point, got ' + h(72, -15).toFixed(1));
  for (let z = -3000; z <= 300; z += 37) ok(h(0, z) < 12, 'valley floor stays low at z=' + z + ': ' + h(0, z).toFixed(1));
  for (let z = -3000; z <= 300; z += 53) ok(Math.max(h(44, z), h(-44, z)) < 20, 'village rim stays low at z=' + z);
  ok(h(12.3, -45.6) === h(12.3, -45.6), 'heightAt deterministic (recycling-safe)');
  let mx = 0;
  for (let x = -160; x <= 160; x += 8) for (let z = -2400; z <= 300; z += 12) mx = Math.max(mx, h(x, z));
  ok(mx < 170, 'peak heights bounded, got ' + mx.toFixed(1));
  let lakeN = 0;
  for (let x = -30; x <= 30; x += 3) for (let z = -2400; z <= 300; z += 6) {
    if (terrain.lakeAt(x, z) > 0.5) { lakeN++; ok(h(x, z) < 6, 'lake pan stays shallow at ' + x + ',' + z); }
  }
  ok(lakeN > 50, 'frozen lakes exist on the valley floor, got ' + lakeN);
});
t('WEATHER + EVENTS tables carry the environment tuning', () => {
  for (const w of WEATHER) {
    ok(typeof w.fog === 'number', 'fog colour on every regime');
    ok(w.hemi > 0 && w.moon > 0, 'light tuning on every regime');
  }
  ok(WEATHER[2].hemi > WEATHER[0].hemi, 'blizzard lifts the fill so snow never goes black');
  ok(EVENTS.length === 9, 'nine event types');
  const ids = new Set(EVENTS.map(e => e.id));
  ok(ids.size === EVENTS.length, 'event ids unique');
  near(EVENTS.reduce((a, e) => a + e.w, 0), 1, 1e-9, 'event weights sum to 1');
  for (const e of EVENTS) {
    ok(e.dur[0] > 0 && e.dur[1] >= e.dur[0], 'duration range sane: ' + e.id);
    ok(e.warn >= 0 && e.warn <= 5, 'warn window sane: ' + e.id);
    ok(e.minD >= 0 && e.minD <= 1, 'minD sane: ' + e.id);
    ok(!!e.label, 'label present: ' + e.id);
  }
  ok(GROUND_SNOW_N > 0 && GROUND_SNOW_N <= 1000, 'ground-snow pool bounded');
});

console.log('TESTS pass=' + pass + ' fail=' + fail);
process.exit(fail > 0 ? 1 : 0);
