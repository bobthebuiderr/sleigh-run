/* ================= configuration =================
 * All tuning constants and data tables, moved verbatim from the original
 * single-file implementation (sleigh_game.html). Single source of truth for
 * pool sizes, chunk geometry, weather regimes and the gift/power tables. */

/* terrain chunking */
export const CHUNK_W = 340, CHUNK_L = 380, SEG_X = 42, SEG_Z = 46, CHUNK_N = 8;

/* entity pool sizes */
export const OBSTACLE_POOL = 64;
export const PRESENT_POOL = 48;
export const POWER_POOL = 6;
export const BOULDER_POOL = 24;   // 24: boulders despawn in ~2-3 s (terrain hit / t>9 / passed), well inside the 8-15 s avalanche cooldown, so back-to-back flows never starve the pool (max 14 per trigger; 2×14=28>24 if none despawned)
export const LOSTGIFT_POOL = 15;

/* snow & avalanche powder cloud */
export const SNOW_CAP = 2400;
export const PUFF_CAP = 1800, CLOUD_N = 10;
/* wind-driven ground snow (2026-12-21 environment pass): a capped drifting
 * layer that hugs the terrain and blows with the wind */
export const GROUND_SNOW_N = 700;

/* weather regimes (D5: HUD shows the regime actually being flown).
 * 2026-12-21 environment pass: each regime also carries its atmosphere tuning —
 * fog colour, hemisphere fill and moon strength — so lighting stays coherent
 * across weather (blizzards diffuse the moon but lift the fill so snow never
 * goes black) and the sky horizon always matches the fog. */
export const WEATHER = [
  { name: '🌙 calm night', count: 400, fall: 6, wind: 1.2, fogFar: 760, aurora: 0.8, snowOp: 0.75,
    fog: 0x1a2b52, hemi: 1.15, moon: 2.2 },
  { name: '❄️ snowfall', count: 1100, fall: 10, wind: 3, fogFar: 600, aurora: 0.5, snowOp: 0.9,
    fog: 0x223458, hemi: 1.3, moon: 1.95 },
  { name: '🌨️ blizzard', count: 2200, fall: 17, wind: 8, fogFar: 400, aurora: 0.15, snowOp: 0.95,
    fog: 0x33445f, hemi: 1.55, moon: 1.6 },
];

/* ---- environmental events (2026-12-21 environment pass) ----
 * Occasional run breakers. Every event has a fair warning phase (toast + HUD
 * chip + audio tell) BEFORE its effect lands, a minimum elapsed gate so early
 * runs stay calm, and a duration. `w` weights are a proper distribution
 * (sum = 1). Events never spawn inside villages and always leave an escape
 * route, exactly like the obstacle slices. */
export const EVENTS = [
  { id: 'blizzard',    w: 0.16, minD: 0.00, dur: [26, 40], warn: 4.0, label: '🌨️ BLIZZARD SURGE' },
  { id: 'crosswind',   w: 0.16, minD: 0.05, dur: [14, 24], warn: 3.5, label: '💨 CROSSWIND' },
  { id: 'icicles',     w: 0.14, minD: 0.10, dur: [8, 14],  warn: 3.0, label: '🧊 ICICLE FALL' },
  { id: 'trees',       w: 0.12, minD: 0.12, dur: [8, 14],  warn: 3.0, label: '🌲 TREE CASCADE' },
  { id: 'avalanche',   w: 0.12, minD: 0.15, dur: [10, 16], warn: 0.0, label: '🌨️ AVALANCHE' },
  { id: 'frozenlake',  w: 0.10, minD: 0.00, dur: [12, 18], warn: 2.5, label: '❄️ FROZEN LAKE' },
  { id: 'icebridge',   w: 0.08, minD: 0.15, dur: [8, 12],  warn: 3.0, label: '🧊 BREAKING ICE BRIDGE' },
  { id: 'denseforest', w: 0.07, minD: 0.05, dur: [14, 22], warn: 3.0, label: '🌲 DENSE FOREST' },
  { id: 'pass',        w: 0.05, minD: 0.10, dur: [12, 18], warn: 3.0, label: '⛰️ MOUNTAIN PASS' },
];

/* ---- avalanche variety (2026-12-20 avalanche-defining-feature pass) ----
 * SIZE profiles decide WHAT lets go: release area, flow width, powder volume,
 * boulder load, runout reach, danger envelope, fog pull and the storm-gift
 * payout. FLOW profiles decide HOW it moves: acceleration, top speed, how
 * long it runs and how hard it decelerates. Every trigger rolls one of each
 * (weighted, difficulty-biased), so small/fast slab slides, wide/long runout
 * flows and everything between coexist inside the same pooled cloud engine.
 * n stays within the old 160-220 band so PUFF_CAP=1800 still covers the
 * worst case (10 clouds x 220 puffs truncate exactly as before). */
export const AVA_SIZES = [
  /* small: narrow release, tight flow, modest cloud, few light boulders,
     short runout, light fog pull, small payout */
  { id: 'small', w: 0.45, n: 96, v0: 34, acc: 46, maxV: 86, width: 0.62, plume: 0.6,
    bMin: 6, bMax: 9, bR0: 1.0, bR1: 1.9, runout: 0.7, life: 5.2, dangerR: 8.5,
    fog: 0.32, bed: 0.55, gifts: 2, depositR: 4.5 },
  /* medium: the classic flow — the old tuning, kept as the reference profile */
  { id: 'medium', w: 0.40, n: 168, v0: 40, acc: 55, maxV: 110, width: 1.0, plume: 1.0,
    bMin: 10, bMax: 14, bR0: 1.2, bR1: 2.5, runout: 1.0, life: 6.2, dangerR: 10.5,
    fog: 0.5, bed: 0.75, gifts: 3, depositR: 6.5 },
  /* large: wide release, broad fan, heavy powder crown, big boulders,
     the longest runout and the deepest fog pull */
  { id: 'large', w: 0.15, n: 220, v0: 46, acc: 62, maxV: 126, width: 1.5, plume: 1.5,
    bMin: 13, bMax: 18, bR0: 1.7, bR1: 3.3, runout: 1.4, life: 7.6, dangerR: 13,
    fog: 0.75, bed: 1.0, gifts: 4, depositR: 9 },
];
export const AVA_FLOWS = [
  /* steady: the original acceleration curve */
  { id: 'steady', w: 0.55, accM: 1.0, maxVM: 1.0, lifeM: 1.0, decelM: 1.0 },
  /* fast: harder release, higher top speed, shorter run — immediate danger */
  { id: 'fast', w: 0.25, accM: 1.5, maxVM: 1.3, lifeM: 0.82, decelM: 1.3 },
  /* longrun: gentler push but sustained movement, wider coverage and a
     much slower decay — the flow keeps threatening long after release */
  { id: 'longrun', w: 0.20, accM: 0.78, maxVM: 0.9, lifeM: 1.5, decelM: 0.5 },
];
/* warning escalation thresholds as a fraction of the exposure need:
 * lvl1 rumble tell -> lvl2 snowfall + preliminary slides + directional toast
 * -> lvl3 hard rumble + audio bed swell, right before release */
export const AVA_WARN = { lvl1: 0.5, lvl2: 0.72, lvl3: 0.9 };
/* deposit (runout snowdrift) pool + warning-snowfall particle cap */
export const DEPOSIT_CAP = 48;
export const WARNSNOW_N = 110;

/* collectible tables */
export const GIFT_TYPES = [
  { score: 10, w: 0.42, box: 0xe23b3b, rib: 0xf5d34e, size: 1.5 },
  { score: 25, w: 0.24, box: 0xf0b429, rib: 0xc0392b, size: 1.6 },
  { score: 40, w: 0.16, box: 0x3b82e2, rib: 0xf5d34e, size: 1.75 },
  { score: 60, w: 0.12, ornament: true, color: 0xf06292, cap: 0xffd75e, size: 1.25 },
  { score: 100, w: 0.06, star: true, size: 1.15 },
];
export function giftHex(t) { return t.star ? 0xffd75e : (t.ornament ? t.color : t.box); }

export const POWER_TYPES = [
  { id: 'magnet', w: 0.26, color: 0x59d7ff, icon: '🧲', label: 'GIFT MAGNET' },
  { id: 'shield', w: 0.22, color: 0xffd75e, icon: '🛡️', label: 'SHIELD' },
  { id: 'slow', w: 0.18, color: 0xb76ef0, icon: '⏳', label: 'SLOW TIME' },
  { id: 'life', w: 0.08, color: 0xff7eb3, icon: '❤️', label: 'EXTRA LIFE' },
  { id: 'nova', w: 0.10, color: 0x9fd8ff, icon: '❄️', label: 'FROST NOVA' },
  { id: 'ghost', w: 0.08, color: 0xdfe9ff, icon: '👻', label: 'GHOST FLIGHT' },
  { id: 'x2', w: 0.08, color: 0x7cfc9a, icon: '✨', label: 'DOUBLE GIFTS' },
];

/* fireworks palette (F5 milestone volleys, village fireworks) */
export const FW_COLORS = [[1, 0.85, 0.4], [1, 0.4, 0.35], [0.45, 1, 0.6], [0.5, 0.8, 1], [1, 0.5, 0.8]];

/* jingle-bells BGM phrase: [frequency, beats] */
export const BELLS = [[329.63, 1], [329.63, 1], [329.63, 2], [329.63, 1], [329.63, 1], [329.63, 2], [329.63, 1], [392, 1], [261.63, 1.5], [293.66, 0.5], [329.63, 2], [349.23, 1], [349.23, 1], [349.23, 1.5], [349.23, 0.5], [329.63, 1], [329.63, 1], [329.63, 1], [329.63, 0.5], [329.63, 0.5], [392, 1], [392, 1], [349.23, 1], [293.66, 1], [261.63, 2]];

/* village house palette */
export const HOUSE_COLORS = [0xb5432f, 0x7a4a2b, 0x3f6f8f, 0x8a5a3b, 0x5d7a5a, 0x94553d];

/* ---- flight feel tuning (gameplay improvement pass) ----
 * Acceleration-limited steering with momentum retention: velocity approaches the
 * input target at a finite rate while a key is held, and decays at a slower rate
 * when released, so the sleigh carries speed through turns instead of snapping
 * to a stop (weight + momentum) while stays responsive (no input lag). */
export const FLIGHT = {
  /* 2026-12-19 feel pass (user): the sleigh was "slightly too maneuverable" —
   * target speeds and pull-in rates trimmed ~25% on every axis. Momentum
   * coasting (decel < accel) and the boost agility multipliers are unchanged,
   * so the sleigh still carries speed through turns, just over a smaller range. */
  maxVX: 34, maxVY: 28,        // target lateral / vertical speed at full input (u/s)
  accelX: 105, decelX: 50,     // u/s² while steering / coasting (horizontal)
  accelY: 90, decelY: 46,      // u/s² while climbing-diving / coasting (vertical)
  sink: 2.2,                   // gentle hover sink in open air — the team "holds" it near the floor
  sinkCap: 9,                  // max descent speed the sink may push toward; it must NEVER
                               // cancel a faster existing descent (dive momentum stays symmetric)
  hoverBand: 12,               // no sink within this many units of the valley floor
  boostMaxVX: 1.22, boostMaxVY: 1.18,  // steering agility multiplier while boosting
  boostDrain: 26,              // boost units drained per second (was 32 — longer, punchier bursts)
  boostRecharge: 14,           // boost units recharged per second while released (was 11)
  boostSpeedMult: 1.75,        // world-speed multiplier while boosting
  boostSurge: 30,              // extra world speed added on the boost rising edge (a kick)
  surgeDecay: 2.4,             // 1/s exponential decay of the surge
  trailFollow: 5.0,            // ship-trail exponential rate toward the reindeer lead (was 3.2)
  bankRate: 8, pitchRate: 8,   // visual banking / pitch smoothing rates
  bankVX: 0.016, bankVY: 0.014, bankInput: 0.10,  // bank from velocity + steering input
  pitchInput: 0.08,            // extra nose-down pitch per unit of climb input
  gallopBase: 4.2,             // reindeer stride frequency (Hz-ish) at rest
  gallopSpeedK: 0.055,         // stride frequency added per unit of world speed
};

/* ---- power-up balance table (gameplay improvement pass) ----
 * Single source of truth for durations and strengths; powerups.js applies them.
 * Stacking rule: timed powers EXTEND (capped), instant powers re-fire. */
export const POWER_BALANCE = {
  magnet: 9,        // seconds (was 8)
  shield: 10,       // seconds (was 8) — one guaranteed hit, clearly signposted
  slow: 6,          // seconds (unchanged — 0.45× time is already strong)
  ghost: 7,         // seconds (was 6)
  x2: 12,           // seconds (was 10)
  lifeMax: 5,       // heart cap (unchanged)
  stackCap: 18,     // max extension for any timed power (prevents infinite stacking)
  novaR: 130,       // frost nova radius (unchanged)
  blastR: 48,       // frost blast radius (unchanged)
  blastCD: 12,      // frost blast cooldown (unchanged)
};

/* localStorage keys (F6/F9) */
export const BEST_KEY = 'sleighRunBest';
export const SETTINGS_KEY = 'sleighRunSettings';
export const LIFETIME_KEY = 'sleighRunLifetime';
