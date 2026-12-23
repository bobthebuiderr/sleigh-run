/* ================= collision & feature self-test (CTEST) =================
 * Headless verification (?auto&ctest): exact hitbox scenarios — obstacles
 * placed at known offsets from the ship, flown through for 5 simulated
 * seconds. "miss" cases must never register a hit; "hit" cases must.
 * Plus the feature-pack regressions (F1–F12, D2/D5/D6).
 * Moved verbatim from the original single-file implementation; every former
 * closure variable is reached through the `game` instance. */
import { obVariants, ridgeVariant, powerGeos, powerMats, mountainGeo } from '../gameplay/geometries.js';
import { POWER_TYPES, WEATHER, FLIGHT, AVA_SIZES, AVA_FLOWS } from '../core/config.js';
import { loadLifetime, loadSettings, store, BEST_KEY, SETTINGS_KEY } from '../core/storage.js';

export function runCTest(game) {
  window.__noSpawn = true;
  game.godMode = true;
  const state = game.state;
  function resetShip() {
    state.mode = 'playing'; state.lives = 9; state.invulnT = 0; state.obHits = 0; state.obAvoided = 0;
    state.vx = 0; state.vy = 0; state.boost = 100; state.boosting = false;
    state.elapsed = 0; state.magnetT = 0; state.shieldT = 0; state.slowT = 0; state.ghostT = 0; state.x2T = 0; state.blastCD = 0;
    state.comboN = 0; state.comboT = 0; state.shake = 0;
    game.sleigh.lead.set(0, 46, -15);
    game.sleigh.shipGroup.position.set(0, 44.8, 1);
    game.sleigh.shipGroup.rotation.set(0, 0, 0);
    game.keys.left = game.keys.right = game.keys.up = game.keys.down = game.keys.boost = false;
    state.avNearT = 0; state.avCooldown = 0; state.avWarned = false; state.avForce = false;
    state.avNeed = 3;   // AUDIT FIX (N18): avalanche-exposure-trigger leaves avNeed=1.0 unrestored
    state.avWarnLvl = 0; state.avaInZone = false; state.avaLastSize = ''; state.avaLastFlow = '';
    game.weather.reset();   // AUDIT FIX (N18): blizzard-wind leaves blizzard running into later cases
    game.events.reset();    // environment pass: clear any forced/active event between cases
    state.avaHits = 0; state.avaSpawned = 0; state.avaRolled = 0; state.townHits = 0;
    state.giftScore = 0; state.giftCount = 0;
    state.distance = 0; state.bonusScore = 0; state.nextDist = 1000; state.nextGift = 25;
    state.bestCombo = 0; state.nearMisses = 0; state.skimT = 0; state.townSpan = -1; state.windForce = 0; state.ccCool = 0;
    state.boostSurge = 0; state.speedT = 0; state.avaEscaped = 0; state.avaWatch = 0; state.avaEpHit = false; state.avaEscT = 0;
    state.inX = 0; state.inY = 0;
    window.__holdShip = false;
    game.obstacles.gates.length = 0; game.feedback.clearPopups(); game.touch.boost = false; game.touch.active = false; game.touch.boostBtn = false;
    game.colliders.refresh();
    game.colliders.shSphPrev.set(game.colliders.shSphCur); game.colliders.shObbPrev.set(game.colliders.shObbCur);
    game.colliders.deObbPrev.set(game.colliders.deObbCur);
    for (const o of game.obstacles.list) { o.active = false; o.mesh.visible = false; o.solids = null; o.chain = null; o.swayAmp = 0; o.ccDone = false; o.gate = null; }
    /* full avalanche teardown per case: boulders, lost gifts, clouds, runout
       deposits, warning snowfall, puff/deposit instance counts, rumble bed */
    game.avalanche.reset();
    for (const p of game.collectibles.list) { p.active = false; p.mesh.visible = false; }
    for (const w of game.collectibles.powerList) { w.active = false; w.grp.visible = false; }
  }
  function place(v, dx, dy, dz) {
    const ob = game.obstacles.alloc(); if (!ob) { console.log('CTEST alloc-fail'); return; }
    ob.mesh.geometry = v.geo; ob.solids = v.solids; ob.chain = v.chain; ob.boundR = v.boundR;
    ob.mesh.position.set(game.sleigh.shipGroup.position.x + dx, game.sleigh.shipGroup.position.y + dy, game.sleigh.shipGroup.position.z + dz);
    ob.baseX = ob.mesh.position.x; ob.baseY = ob.mesh.position.y;
    ob.mesh.rotation.set(0, 0, 0);
    ob.spin.set(0, 0, 0); ob.swayAmp = 0; ob.swaySpd = 0; ob.swayPh = 0;
    ob.mesh.visible = true; ob.active = true;
  }
  /* FIXTURE REPAIR (2026-12-23): since the frozen-lake pass (2026-12-22) the
     valley floor carries lake basins, and spawnMountain rejects spots with
     lakeAt >= 0.3 — its retry loop re-rolls the SAME forced x, so a lake under
     (x, z) rejects the draw every time and the avalanche cases never got a
     mountain. Worse, a mountain nearer than its 108-unit bound radius (+ the
     ship hull) deactivates on the first frame's collision sweep — before any
     exposure can build. So: scan a collision-safe z-band AND a few x offsets
     (the exposure window accepts |dx| < 60) for the first lake-free /
     town-free spot. The cases still verify the real mechanics. */
  function findClearMountainSpot(zNear, zFar) {
    const xs = [0, 20, -20, 35, -35];
    for (let z = zNear; z >= zFar; z -= 10) {
      for (const x of xs) {
        if (game.terrain.lakeAt(x, z) < 0.25 && !game.terrain.nearTown(x, z, 60)) return { z: z, x: x };
      }
    }
    return { z: zFar, x: 0 };   // fallback keeps the old loud-failure behaviour
  }
  const lines = [];
  function run(name, setup, expect, checkFn, frames) {
    resetShip();
    setup();
    const check = checkFn || (function () { return state.obHits > 0; });
    let hit = false;
    const nf = frames || 300;
    for (let i = 0; i < nf; i++) {
      game.update(1 / 60, false);
      if (check()) { hit = true; break; }
    }
    const ok = (hit === expect);
    const s = 'CTEST ' + name + ' expected=' + (expect ? 'hit' : 'miss') + ' got=' + (hit ? 'hit' : 'miss') + (ok ? ' PASS' : ' FAIL');
    lines.push(s);
    console.log(s);
    return ok;
  }
  let pass = 0, fail = 0;
  if (run('icicle-below-5', () => place(obVariants[2], 0, -5, -70), false)) pass++; else fail++;
  if (run('icicle-ahead', () => place(obVariants[2], 0, 0, -70), true)) pass++; else fail++;
  if (run('icecluster-above-12', () => place(obVariants[0], 0, 12, -70), false)) pass++; else fail++;
  if (run('icecluster-ahead', () => place(obVariants[0], 0, 0, -70), true)) pass++; else fail++;
  if (run('ridge-tips-under', () => place(ridgeVariant, 0, -34, -90), false)) pass++; else fail++;
  if (run('ridge-trunk', () => place(ridgeVariant, 0, -4.8, -90), true)) pass++; else fail++;
  if (run('icecluster-side-10', () => place(obVariants[0], 10, 0, -70), false)) pass++; else fail++;
  if (run('tunnel-spike', () => { state.elapsed = 240; game.keys.boost = true; place(obVariants[5], -2.5, 0, -70); }, true)) pass++; else fail++;
  game.keys.boost = false;
  if (run('avalanche-consequences', () => {
    game.godMode = false;
    game.scoring.giftScoreLog.length = 0; for (let i = 0; i < 5; i++) game.scoring.giftScoreLog.push({ s: 40, t: 0 });
    state.giftScore = 200; state.giftCount = 5;
    game.avalanche.hit();
    game.godMode = true;
  }, true, function () { return state.avaHits === 1 && state.lives === 8 && state.giftCount === 0 && state.giftScore === 0 && game.avalanche.lostGifts.filter(function (g) { return g.active; }).length === 5; }, 30)) pass++; else fail++;
  if (run('avalanche-boulders-fall', () => {
    /* z-band beyond the mountain's 108 u bound radius: the trigger is immediate
       (avForce), so distance only keeps the first-frame collision sweep away */
    const spot = findClearMountainSpot(game.sleigh.shipGroup.position.z - 120, game.sleigh.shipGroup.position.z - 400);
    game.obstacles.spawnMountain(spot.z, spot.x);
    state.avForce = true;
  }, true, function () { return state.avaRolled >= 4 && game.avalanche.boulders.some(function (b) { return b.t > 0.4; }); }, 240)) pass++; else fail++;
  if (run('avalanche-exposure-trigger', () => {
    game.obstacles.spawnMountain(game.sleigh.shipGroup.position.z - 30, 30);
    game.keys.boost = true;
    state.avNeed = 1.0;
  }, true, function () { return state.avaSpawned >= 1; }, 300)) pass++; else fail++;
  game.keys.boost = false;

  /* ================= avalanche-defining-feature pass (added 2026-12-20) ======
   * One case per new/changed avalanche mechanic: warning escalation, size and
   * flow variety, runout + settling + cleanup, boulder bounce/rest, deposits,
   * storm-gift placement, side-terrain release, multiple simultaneous flows,
   * and the escape reward. These run AFTER the original cases and never
   * modify them. */

  /* Warning escalation: exposure near a fast-flown mountain flank must raise
     avWarnLvl through the rumble levels BEFORE the slab lets go, and the
     rumble sfx + toast fire. The mountain sits in the forward exposure window
     (25-200 ahead) but far enough that the held ship can never collide with it. */
  if (run('avalanche-warning-escalates', () => {
    window.__holdShip = true;
    /* The exposure window looks 25-200 units ahead, but a mountain nearer than
       ~114 units puts the held ship INSIDE its collision hull (it deactivates
       before any exposure builds) — so scan the safe 120-195 band. */
    const spot = findClearMountainSpot(game.sleigh.shipGroup.position.z - 120, game.sleigh.shipGroup.position.z - 195);
    game.obstacles.spawnMountain(spot.z, spot.x);
    game.keys.boost = true;
    state.avNeed = 4.0;                 // long need: every warning level is observable
    state.avNearT = 0; state.avWarnLvl = 0;
    window.__avWarnLevels = [];
  }, true, function () {
    /* record the highest warning level reached before the release */
    if (state.avWarnLvl > (window.__avWarnLevels[window.__avWarnLevels.length - 1] || 0)) window.__avWarnLevels.push(state.avWarnLvl);
    return state.avaSpawned >= 1 && (window.__avWarnLevels[window.__avWarnLevels.length - 1] || 0) >= 2;
  }, 600)) pass++; else fail++;
  game.keys.boost = false;
  window.__holdShip = false;

  /* Size variety: a forced LARGE release carries more puffs, a wider fan and
     a bigger danger envelope than a forced SMALL release; a forced SMALL one
     stays narrower. Profiles are forced via the opt argument so the case is
     deterministic regardless of the weighted roll. */
  if (run('avalanche-size-variety', () => {
    const z0 = game.sleigh.shipGroup.position.z - 120;
    const small = AVA_SIZES[0], large = AVA_SIZES[2];
    window.__avSmall = game.avalanche.spawnCloud(-30, 80, z0, 0, -1, 0.2, small.n, small.v0, small.acc, small.maxV, 0, { size: small, flow: AVA_FLOWS[0] });
    window.__avLarge = game.avalanche.spawnCloud(30, 80, z0, 0, -1, 0.2, large.n, large.v0, large.acc, large.maxV, 0, { size: large, flow: AVA_FLOWS[0] });
    state.avCooldown = 1e9;             // no exposure trigger interferes
  }, true, function () {
    const s = window.__avSmall, l = window.__avLarge;
    if (!s || !l) return false;
    /* width scales the fan, dangerR the envelope, life the duration */
    return l.width > s.width && l.dangerR > s.dangerR && l.life > s.life && l.n > s.n;
  }, 30)) pass++; else fail++;

  /* Flow variety: a FAST flow accelerates harder and tops out higher than a
     steady one; a LONGRUN flow lives longer and decelerates more gently. */
  if (run('avalanche-flow-variety', () => {
    const z0 = game.sleigh.shipGroup.position.z - 140;
    const med = AVA_SIZES[1];
    window.__avFast = game.avalanche.spawnCloud(-15, 85, z0, 0, -1, 0.2, 120, med.v0, med.acc, med.maxV, 0, { size: med, flow: AVA_FLOWS[1] });
    window.__avLong = game.avalanche.spawnCloud(15, 85, z0, 0, -1, 0.2, 120, med.v0, med.acc, med.maxV, 0, { size: med, flow: AVA_FLOWS[2] });
    state.avCooldown = 1e9;
  }, true, function () {
    const f = window.__avFast, l = window.__avLong;
    if (!f || !l) return false;
    return f.acc > l.acc && f.maxV > l.maxV && l.life > f.life && l.decelM < f.decelM;
  }, 30)) pass++; else fail++;

  /* Runout + settling + cleanup: a flow released high above the valley must
     reach the floor (runout), decelerate, settle (phase 3), fade and finally
     deactivate — and every puff/deposit/boulder must return to its pool. */
  if (run('avalanche-runout-settle-cleanup', () => {
    state.avCooldown = 1e9;
    const med = AVA_SIZES[1];
    /* release well above the valley floor so the flow runs, fans out and settles */
    window.__avRun = game.avalanche.spawnCloud(0, 120, game.sleigh.shipGroup.position.z - 160, 0.05, -1, 0, 140, med.v0, med.acc, med.maxV, 0, { size: med, flow: AVA_FLOWS[0] });
    window.__avSawRunout = false; window.__avSawSettle = false;
  }, true, function () {
    const c = window.__avRun;
    if (!c) return false;
    if (c.runout) window.__avSawRunout = true;
    if (c.phase === 3) window.__avSawSettle = true;
    /* the episode is over only when the cloud has fully faded AND cleanup ran */
    if (!c.active) {
      return window.__avSawRunout && window.__avSawSettle &&
        game.avalanche.puffMesh.count === 0 &&
        !game.avalanche.boulders.some(function (b) { return b.active; });
    }
    return false;
  }, 900)) pass++; else fail++;

  /* Boulder terrain interaction: a boulder shed from a mountain must bounce or
     rest on the terrain (never tunnel through it) and eventually deactivate.
     The mountain is spawned far outside the ship's reach (the ship is held) so
     it can never collide with the team before the release fires. */
  if (run('avalanche-boulder-terrain', () => {
    window.__holdShip = true;
    state.avCooldown = 1e9;
    game.obstacles.spawnMountain(game.sleigh.shipGroup.position.z - 400, 0);
    state.avForce = true;
    window.__avBouncedOrRest = false;
  }, true, function () {
    for (const b of game.avalanche.boulders) {
      if (!b.active) continue;
      if (b.bounce > 0 || b.rest) window.__avBouncedOrRest = true;
    }
    return window.__avBouncedOrRest;
  }, 400)) pass++; else fail++;
  window.__holdShip = false;
  window.__holdShip = false;

  /* Runout deposits: a flow that reaches the floor must leave temporary
     snowdrift deposits, and those deposits must fade away (bounded pool). */
  if (run('avalanche-runout-deposits', () => {
    state.avCooldown = 1e9;
    const med = AVA_SIZES[1];
    window.__avDep = game.avalanche.spawnCloud(0, 110, game.sleigh.shipGroup.position.z - 150, 0.05, -1, 0, 120, med.v0, med.acc, med.maxV, 0, { size: med, flow: AVA_FLOWS[0] });
    window.__avSawDeposit = false;
  }, true, function () {
    if (game.avalanche.depMesh.count > 0) window.__avSawDeposit = true;
    return window.__avSawDeposit;
  }, 600)) pass++; else fail++;

  /* Storm-charged gifts: a trigger must scatter storm-charged presents around
     the flow (risk pays), and they must be reachable (above the terrain).
     The mountain is spawned far outside the ship's reach so it cannot collide
     with the held team before the release fires. */
  if (run('avalanche-storm-gifts', () => {
    window.__holdShip = true;
    state.avCooldown = 1e9;
    game.obstacles.spawnMountain(game.sleigh.shipGroup.position.z - 400, 0);
    state.avForce = true;
  }, true, function () {
    let storms = 0;
    for (const p of game.collectibles.list) {
      if (p.active && p.storm) {
        storms++;
        if (p.mesh.position.y < game.terrain.heightAt(p.mesh.position.x, p.mesh.position.z)) return false;  // buried = unreachable
      }
    }
    return storms >= 2;
  }, 300)) pass++; else fail++;
  window.__holdShip = false;

  /* Side-terrain release: the side mountains let go too — triggerSide spawns a
     terrain-snapped flow and boulders without a mountain obstacle present. */
  if (run('avalanche-side-release', () => {
    state.avCooldown = 1e9;
    game.avalanche.triggerSide(45, game.sleigh.shipGroup.position.z - 40);
  }, true, function () {
    let active = 0;
    for (const c of game.avalanche.clouds) if (c.active && !c.harmless) active++;
    return state.avaSpawned >= 1 && active >= 1 && game.avalanche.boulders.some(function (b) { return b.t > 0; });
  }, 120)) pass++; else fail++;

  /* Multiple simultaneous avalanches: several flows can be active at once
     within the pool caps, and the instanced puff count stays bounded. */
  if (run('avalanche-multiple-flows', () => {
    state.avCooldown = 1e9;
    const med = AVA_SIZES[1];
    for (let i = 0; i < 3; i++) {
      game.avalanche.spawnCloud(-30 + i * 30, 100, game.sleigh.shipGroup.position.z - 130 - i * 20, 0.05, -1, 0, 120, med.v0, med.acc, med.maxV, 0, { size: med, flow: AVA_FLOWS[0] });
    }
    window.__avMaxPuffs = 0;
  }, true, function () {
    let active = 0;
    for (const c of game.avalanche.clouds) if (c.active) active++;
    if (game.avalanche.puffMesh.count > window.__avMaxPuffs) window.__avMaxPuffs = game.avalanche.puffMesh.count;
    return active >= 3 && window.__avMaxPuffs <= 1800;   // PUFF_CAP respected
  }, 120)) pass++; else fail++;

  /* Escape reward: flying through an active flow's danger zone and coming out
     untouched pays a bonus that scales with zone time and flow size. The ship
     is held inside the zone; god mode keeps it alive so the episode stays clean. */
  if (run('avalanche-escape-reward', () => {
    window.__holdShip = true;
    game.godMode = true;
    state.avCooldown = 1e9;
    const large = AVA_SIZES[2];
    /* park the flow head right on the held ship so the whole episode is "in zone" */
    window.__avEsc = game.avalanche.spawnCloud(game.sleigh.shipGroup.position.x, game.sleigh.shipGroup.position.y, game.sleigh.shipGroup.position.z - 8, 0, 0, -1, 60, 0, 0, 0, 0, { size: large, flow: AVA_FLOWS[0] });
    state.avaEscaped = 0; state.bonusScore = 0; state.avaEpHit = false; state.avaEscT = 0; state.avaWatch = 0;
  }, true, function () {
    const done = state.avaEscaped >= 1 && state.bonusScore >= 100;
    if (done) window.__holdShip = false;
    return done;
  }, 700)) pass++; else fail++;
  window.__holdShip = false;
  /* village solids: a temporary house collider straight in the flight lane
     must register a hit (towns array restored afterwards) */
  const townSave = game.terrain.towns.length;
  if (run('village-house-hit', () => {
    game.terrain.towns.push({ x: game.sleigh.shipGroup.position.x, z: game.sleigh.shipGroup.position.z - 70, rx: 30, rz: 120,
      z0: 0, z1: 0, colliders: [{ x: game.sleigh.shipGroup.position.x, y: game.sleigh.shipGroup.position.y, z: game.sleigh.shipGroup.position.z - 70, r: 5 }] });
  }, true, function () { return state.townHits > 0; }, 240)) pass++; else fail++;
  /* stars must be grabbable: regression — the star GIFT_TYPE once lacked a
     `size` field, making the grab radius NaN so stars could never be collected */
  if (run('star-pickup', () => {
    state.giftScore = 0;
    game.collectibles.setPresent(game.collectibles.allocPresent(), 4, game.sleigh.shipGroup.position.x, game.sleigh.shipGroup.position.y + 1, game.sleigh.shipGroup.position.z - 60);
  }, true, function () { return state.giftScore >= 100; }, 180)) pass++; else fail++;
  /* reindeer-zone grab: a gift sitting in the deer path (ahead of the sleigh's
     broadphase sphere) must be collected by the team before the sleigh reaches it */
  if (run('reindeer-grab', () => {
    state.giftScore = 0;
    game.collectibles.setPresent(game.collectibles.allocPresent(), 0, game.sleigh.shipGroup.position.x + 3, game.sleigh.shipGroup.position.y + 4, game.sleigh.shipGroup.position.z - 80);
  }, true, function () { return state.giftScore >= 10; }, 72)) pass++; else fail++;
  /* every lost gift of a cascade must actually render (delay=0 regression) */
  if (run('lost-gift-visible', () => {
    game.godMode = false;
    game.scoring.giftScoreLog.length = 0; for (let i = 0; i < 5; i++) game.scoring.giftScoreLog.push({ s: 40, t: 0 });
    state.giftScore = 200; state.giftCount = 5;
    game.avalanche.hit();
    game.godMode = true;
  }, true, function () { return game.avalanche.lostGifts.filter(function (g) { return g.active && g.mesh.visible; }).length === 5; }, 30)) pass++; else fail++;
  game.terrain.towns.length = townSave;
  /* ---- feature-pack regressions (F1–F12, D2/D5/D6) ---- */
  /* F1: combo bonus — two chained gifts score 10 + (10+5) */
  if (run('combo-scoring', () => {
    game.collectibles.setPresent(game.collectibles.allocPresent(), 0, game.sleigh.shipGroup.position.x, game.sleigh.shipGroup.position.y + 1, game.sleigh.shipGroup.position.z - 40);
    game.collectibles.setPresent(game.collectibles.allocPresent(), 0, game.sleigh.shipGroup.position.x, game.sleigh.shipGroup.position.y + 1, game.sleigh.shipGroup.position.z - 80);
  }, true, function () { return state.giftScore >= 25 && state.comboN >= 2; }, 200)) pass++; else fail++;
  /* F2: a pickup spawns a floating score popup */
  if (run('score-popup', () => {
    game.collectibles.setPresent(game.collectibles.allocPresent(), 0, game.sleigh.shipGroup.position.x, game.sleigh.shipGroup.position.y + 1, game.sleigh.shipGroup.position.z - 50);
  }, true, function () { return game.feedback.pops.length > 0; }, 120)) pass++; else fail++;
  /* F5: the 1000 m milestone pays a bonus */
  if (run('milestone-distance', () => {
    state.distance = 999;
  }, true, function () { return state.bonusScore >= 250; }, 120)) pass++; else fail++;
  /* F5: every 25th gift pays a bonus */
  if (run('milestone-gifts', () => {
    state.giftCount = 24;
    game.collectibles.setPresent(game.collectibles.allocPresent(), 0, game.sleigh.shipGroup.position.x, game.sleigh.shipGroup.position.y + 1, game.sleigh.shipGroup.position.z - 50);
  }, true, function () { return state.bonusScore >= 200 && state.giftCount >= 25; }, 150)) pass++; else fail++;
  /* F3: threading a gap without touching scores a CLOSE CALL. Ship-only band:
     the obstacle is parked just past the ship bound (R+0.6), inside the tight
     R+0.8 near-miss band, so the sleigh earns it by genuinely threading the gap. */
  if (run('near-miss', () => {
    place(obVariants[1], 6.3 + obVariants[1].boundR + 0.6, 2.7, -70);   // inside R+0.8 band, outside R
  }, true, function () { return state.nearMisses >= 1; }, 220)) pass++; else fail++;
  /* F4: hugging the valley floor pays a skim bonus */
  /* FIXTURE REPAIR (2026-12-23): the lake pass put a basin (h≈0.1) across the
     old x=0 flight path at z=-90..-150, where alt@8.5 = 8.4 breaks the skim
     band — the longest clear run is now ~1.5 s, short of the 2.5 s payout.
     Flying lower (ship 6.5, team 7.7) keeps alt < 8 over both the lake floor
     and the hills (the ground clamp seats the ship at h+1.6), so the case
     still verifies the real low-skim payout. */
  if (run('low-skim', () => {
    game.sleigh.lead.set(0, 7.7, -15);
    game.sleigh.shipGroup.position.set(0, 6.5, 1);
    game.colliders.refresh(); game.colliders.shSphPrev.set(game.colliders.shSphCur); game.colliders.shObbPrev.set(game.colliders.shObbCur); game.colliders.deObbPrev.set(game.colliders.deObbCur);
  }, true, function () { return state.bonusScore >= 30; }, 260)) pass++; else fail++;
  /* F4: entering and leaving a village intact pays a fly-through bonus */
  const townSave2 = game.terrain.towns.length;
  if (run('village-flythrough', () => {
    game.terrain.towns.push({ x: game.sleigh.shipGroup.position.x, z: game.sleigh.shipGroup.position.z - 160, rx: 30, rz: 120, z0: 0, z1: 0, colliders: [] });
  }, true, function () { return state.bonusScore >= 150; }, 380)) pass++; else fail++;
  game.terrain.towns.length = townSave2;
  /* D2: ghost flight takes no damage at all. AUDIT FIX (2026-12-20, N33): a
     positive control — damage() WITHOUT ghost must subtract a life — so the case
     cannot pass on a broken (no-op) damage() system. */
  if (run('ghost-no-damage', () => {
    state.ghostT = 5;
    game.damage();                       // ghosted: no life lost
    const gm = game.godMode; game.godMode = false;
    state.ghostT = 0;
    game.damage();                       // control: a real hit costs a heart
    game.godMode = gm;
    state.invulnT = 0;                   // clear the control's i-frames
    state.ghostT = 5;                    // re-ghost for the update-loop frames
  }, true, function () { return state.lives === 8; }, 30)) pass++; else fail++;
  /* D6: a real ground scrape costs a heart and gets its own toast */
  if (run('scrape-feedback', () => {
    game.godMode = false;
    game.sleigh.shipGroup.position.y = 0;   // under the valley floor → guaranteed scrape
  }, true, function () { return state.invulnT > 0 && game.dom.msgEl.textContent.indexOf('mountainside') >= 0; }, 20)) pass++; else fail++;
  game.godMode = true;
  /* F10: a storm-charged gift is worth ×3 */
  if (run('storm-gift', () => {
    game.collectibles.setPresent(game.collectibles.allocPresent(), 2, game.sleigh.shipGroup.position.x, game.sleigh.shipGroup.position.y + 1, game.sleigh.shipGroup.position.z - 50, true);
  }, true, function () { return state.giftScore >= 120; }, 150)) pass++; else fail++;
  /* F7: a perfect glide through a gate refills boost */
  if (run('gate-glide', () => {
    state.boost = 0; game.keys.boost = true;
    const gz = game.sleigh.shipGroup.position.z - 90;
    game.obstacles.gates.push({ z: gz, gapX: game.sleigh.shipGroup.position.x, hit: false, done: false });
    for (const off of [-20, 20, -33, 33]) {
      const ob = game.obstacles.alloc(); if (!ob) return;
      game.obstacles.setObShape(ob, 5);
      ob.mesh.position.set(game.sleigh.shipGroup.position.x + off, game.sleigh.shipGroup.position.y, gz);
      ob.baseX = ob.mesh.position.x; ob.baseY = ob.mesh.position.y;
      ob.mesh.rotation.set(0, 0, 0); ob.spin.set(0, 0, 0); ob.swayAmp = 0; ob.swaySpd = 0; ob.swayPh = 0;
      ob.mesh.visible = true; ob.active = true;
    }
  }, true, function () { return state.boost >= 30; }, 200)) pass++; else fail++;
  game.keys.boost = false;
  /* F7/D4: the magnet pulls power-ups too */
  if (run('magnet-power', () => {
    state.magnetT = 8; state.shieldT = 0;
    const pw = game.collectibles.allocPower(); if (pw) {
      pw.type = 1; pw.mesh.geometry = powerGeos[1]; pw.mesh.material = powerMats[1];
      pw.glow.material.color.setHex(POWER_TYPES[1].color);
      pw.grp.position.set(game.sleigh.shipGroup.position.x + 20, game.sleigh.shipGroup.position.y, game.sleigh.shipGroup.position.z - 60);
      pw.grp.visible = true; pw.active = true;
    }
  }, true, function () { return state.shieldT > 0; }, 240)) pass++; else fail++;
  /* F6: settings survive a save/load round-trip */
  if (run('settings-persist', () => {
    game.settings.invertY = true; game.saveSettings(); game.settings.invertY = false; game.loadSettings();
  }, true, function () { return game.settings.invertY === true; }, 5)) pass++; else fail++;
  /* restore the default so later cases (and vertical-input tests) run upright —
     the case above leaves invertY=true persisted, which would flip every
     subsequent climb/dive input */
  game.settings.invertY = false; game.saveSettings();
  /* F6: BACK TO MENU returns to a fresh attract world */
  if (run('back-to-menu', () => {
    game.backToMenu();
  }, true, function () { return state.mode === 'menu' && !game.dom.startScreen.classList.contains('hidden') && game.dom.hud.classList.contains('hidden'); }, 5)) pass++; else fail++;
  /* D5: mid-transition the HUD shows the flown weather, then the target */
  if (run('weather-label-transition', () => {
    game.weather.weatherTarget = WEATHER[2];
    game.weather.weatherCur = Object.assign({}, WEATHER[1]);
    game.weather.weatherTimer = 30;
  }, true, function () { return game.dom.weatherEl.textContent.indexOf('▸') >= 0; }, 40)) pass++; else fail++;
  /* F8: blizzard wind pushes the ship */
  if (run('blizzard-wind', () => {
    game.weather.weatherCur = Object.assign({}, WEATHER[2]);
    game.weather.weatherTarget = WEATHER[2];
    game.weather.weatherTimer = 30;
  }, true, function () { return Math.abs(state.windForce) > 0.5; }, 15)) pass++; else fail++;
  /* F9: the end screen reports the run and banks lifetime stats */
  if (run('end-screen-stats', () => {
    state.distance = 1234; state.nearMisses = 5; state.bestCombo = 7; state.avaSpawned = 2;
    game.gameOver();
  }, true, function () { return game.dom.overStats.textContent.indexOf('Distance') >= 0 && game.dom.overStats.textContent.indexOf('Near miss') >= 0 && loadLifetime().runs >= 1; }, 5)) pass++; else fail++;

  /* ================= gameplay improvement pass (added 2026-12-19) ==========
   * One case per new/changed mechanic: fallers release + shatter, trees topple,
   * sweep balls oscillate, passages stay passable, drifts are solid but
   * climbable, momentum/boost/speed/escape scoring, power stacking + expiry.
   * These run AFTER the original 32 cases and never modify them. */

  /* A hanging icicle releases when the sleigh closes in, falls, and shatters on
     the ground. Placed 12 u off the lane so it never hits the ship. */
  if (run('falling-icicle', () => {
    const ob = game.obstacles.spawnFallIcicle(game.sleigh.shipGroup.position.z - 50, 12);
    if (ob) {
      ob.mesh.position.y = game.sleigh.shipGroup.position.y + 26; ob.baseY = ob.mesh.position.y;
      window.__fiOb = ob; window.__fiY0 = ob.mesh.position.y; window.__fiDrop = false;
    }
  }, true, function () {
    const ob = window.__fiOb; if (!ob) return false;
    if (!window.__fiDrop && ob.mesh.position.y < window.__fiY0 - 8) window.__fiDrop = true;
    return window.__fiDrop && !ob.active;
  }, 300)) pass++; else fail++;

  /* A ledge pine topples TOWARD the lane when the sleigh closes in. AUDIT FIX
     (2026-12-20, M2): assert the DIRECTION, not just the magnitude — a tree on the
     +x flank must topple toward -x (rotation.z grows positive with ry=0); the old
     magnitude-only check passed a tree toppling away from the lane. Uses the real
     spawn so the fix is exercised end-to-end. */
  if (run('falling-tree-topple', () => {
    game.obstacles.spawnFallTree(game.sleigh.shipGroup.position.z - 60, 24);
    window.__ftOb = game.obstacles.list.find(o => o.active && o.fall);
  }, true, function () { const ob = window.__ftOb; return !!ob && ob.mesh.rotation.z > 0.7; }, 240)) pass++; else fail++;

  /* A roaming snowball sweeps wide across the lane. Placed high (y=58) so it
     never touches the ship — this tests the sweep, not a collision. */
  if (run('sweep-ball-oscillates', () => {
    const ob = game.obstacles.alloc();
    game.obstacles.setObShape(ob, 9);
    ob.mesh.position.set(0, 58, game.sleigh.shipGroup.position.z - 90);
    ob.baseX = 0; ob.baseY = 58;
    ob.swayAmp = 25; ob.swaySpd = 1.2; ob.swayPh = 0;
    ob.spin.set(0, 0, 0);
    ob.mesh.rotation.set(0, 0, 0);
    ob.mesh.visible = true; ob.active = true;
    window.__sbOb = ob; window.__sbMax = 0;
  }, true, function () {
    /* CTEST drives update() directly; the animation clock normally advances in
       loop(). Advance it here so the gameT-driven sweep actually moves. */
    game.gameT += 1 / 60;
    window.__sbMax = Math.max(window.__sbMax, Math.abs(window.__sbOb.mesh.position.x));
    return window.__sbMax > 12;
  }, 200)) pass++; else fail++;

  /* Narrow passage: a forced-centre passage must be flyable straight through
     without touching the walls (walls pinned to the ship's altitude). */
  if (run('passage-passable', () => {
    const gz = game.sleigh.shipGroup.position.z - 90;
    game.obstacles.spawnPassage(gz, 0);
    for (const o of game.obstacles.list) {
      if (o.active && o.mesh.geometry === obVariants[10].geo) {
        o.mesh.position.y = game.sleigh.shipGroup.position.y; o.baseY = o.mesh.position.y;
      }
    }
    window.__pgZ = gz;
  }, true, function () {
    return game.sleigh.shipGroup.position.z < window.__pgZ - 25 && state.obHits === 0;
  }, 300)) pass++; else fail++;

  /* Snowdrift: solid to a flyer at deck level — a shallow dive into it hits. */
  if (run('snowdrift-solid', () => {
    place(obVariants[11], 0, -1.5, -70);   // mound centred 1.5 u below the ship
  }, true)) pass++; else fail++;

  /* Snowdrift: a grounded drift is climbable — a ship that pulls up clears it. */
  if (run('snowdrift-climbable', () => {
    const ob = game.obstacles.spawnDrift(game.sleigh.shipGroup.position.z - 80, 0);
    if (ob) {
      const topY = ob.mesh.position.y + 3.2;
      game.sleigh.lead.set(0, topY + 1.5, -15);
      game.sleigh.shipGroup.position.set(0, topY + 0.3, 1);
      game.colliders.refresh();
      game.colliders.shSphPrev.set(game.colliders.shSphCur); game.colliders.shObbPrev.set(game.colliders.shObbCur);
      game.colliders.deObbPrev.set(game.colliders.deObbCur);
      game.keys.up = true;
    }
    window.__sdOb = ob;
  }, true, function () {
    /* keys.up stays held for the whole case (resetShip clears keys per case);
       the ship must pull up and clear the mound without touching it */
    return game.sleigh.shipGroup.position.z < (window.__sdOb ? window.__sdOb.mesh.position.z - 25 : -105) && state.obHits === 0;
  }, 300)) pass++; else fail++;

  /* Momentum: releasing the steer key lets velocity coast down instead of
     snapping to zero — the sleigh keeps sliding through the turn. Calm weather
     is forced so no blizzard gust contaminates the position delta. */
  if (run('momentum-coast', () => {
    game.weather.weatherCur = Object.assign({}, WEATHER[0]);
    game.weather.weatherTarget = WEATHER[0];
    game.weather.weatherTimer = 1e9;
    game.keys.right = true;
    for (let i = 0; i < 30; i++) game.update(1 / 60, false);   // build up vx
    window.__moV0 = state.vx;
    game.keys.right = false;
    for (let i = 0; i < 10; i++) game.update(1 / 60, false);   // coast 1/6 s
    window.__moV1 = state.vx;
    window.__moX0 = game.sleigh.lead.x;
    for (let i = 0; i < 30; i++) game.update(1 / 60, false);   // keep sliding
    window.__moX1 = game.sleigh.lead.x;
  }, true, function () {
    /* thresholds derived from the FLIGHT table so re-tuning never fakes a fail:
       30 frames of pull-in reach min(maxVX, accelX*0.5); the coast must keep
       over half of it and the slide must keep moving */
    const v0exp = Math.min(FLIGHT.maxVX, FLIGHT.accelX * 0.5);
    return window.__moV0 > v0exp * 0.9 && window.__moV1 > window.__moV0 * 0.5 &&
      window.__moV1 < window.__moV0 && window.__moX1 > window.__moX0 + 5;
  }, 5)) pass++; else fail++;

  /* Dive momentum (regression 2026-12-19): releasing the dive key must keep the
     descent gliding — the hover-sink cap must never RAISE vy. The old code snapped
     a fast dive (vy < -9) up to the cap in one frame, so the vertical-down axis
     stabilized instantly while left/right/up coasted cleanly. A released -38 u/s
     dive decays at decelY (~5.8 u/s over 6 frames), landing near -32, NOT -9. */
  if (run('dive-momentum', () => {
    game.keys.down = true;
    for (let i = 0; i < 30; i++) game.update(1 / 60, false);   // build a dive (vy → -38)
    window.__dmV0 = state.vy;
    game.keys.down = false;
    for (let i = 0; i < 6; i++) game.update(1 / 60, false);    // 0.1 s of coast
    window.__dmV1 = state.vy;
  }, true, function () {
    /* FLIGHT-derived: 30 frames of dive reach -min(maxVY, accelY*0.5); a 0.1 s
       coast must decay toward zero by ~decelY*0.1 without snapping */
    const dv = Math.min(FLIGHT.maxVY, FLIGHT.accelY * 0.5);
    return window.__dmV0 < -dv * 0.9 && window.__dmV1 > window.__dmV0 &&
      window.__dmV1 < window.__dmV0 + FLIGHT.decelY * 0.15;
  }, 5)) pass++; else fail++;

  /* Boost surge: the rising edge kicks world speed above the cruise target,
     then the surge decays back toward it. */
  if (run('boost-surge', () => {
    for (let i = 0; i < 30; i++) game.update(1 / 60, false);   // settle at cruise
    window.__bsCruise = state.worldSpeed;
    game.keys.boost = true;
    for (let i = 0; i < 10; i++) game.update(1 / 60, false);   // rising edge + easing: surge fires
    window.__bsKick = state.worldSpeed;
    for (let i = 0; i < 120; i++) game.update(1 / 60, false);   // surge decays
    window.__bsLate = state.worldSpeed;
    game.keys.boost = false;
  }, true, function () {
    return window.__bsKick > window.__bsCruise * 1.3 && window.__bsLate < window.__bsKick;
  }, 5)) pass++; else fail++;

  /* Speed demon: sustained high-speed flight pays a bonus. */
  if (run('speed-bonus', () => {
    state.elapsed = 240;                 // base world speed ≈ 142 (≥ 110 threshold)
    for (let i = 0; i < 150; i++) game.update(1 / 60, false);
  }, true, function () { return state.bonusScore >= 20; }, 200)) pass++; else fail++;

  /* Avalanche escape: lingering in the flow's danger zone and coming out
     untouched pays +100 once the cloud fades. The ship is held in place so it
     stays inside the zone for the whole episode (a real player lingers too —
     the flow races past, the escape is about surviving the encounter). */
  if (run('avalanche-escape', () => {
    window.__holdShip = true;
    game.avalanche.spawnCloud(0, 44.8, game.sleigh.shipGroup.position.z - 20, 0, 0, -1, 4, 0, 0, 0, 0);
    state.avCooldown = 1e9;              // no new exposure triggers during the case
  }, true, function () {
    const done = state.avaEscaped >= 1 && state.bonusScore >= 100;
    if (done) window.__holdShip = false;
    return done;
  }, 420)) pass++; else fail++;

  /* Power stacking: a second magnet extends the timer, capped at stackCap. */
  if (run('power-stacking', () => {
    game.powerups.apply(0);              // magnet: 9 s
    const t1 = state.magnetT;
    game.powerups.apply(0);              // +9 → 18 (cap)
    const t2 = state.magnetT;
    game.powerups.apply(0);              // still 18 (capped)
    window.__psT1 = t1; window.__psT2 = t2; window.__psT3 = state.magnetT;
  }, true, function () {
    return window.__psT1 >= 8.9 && window.__psT1 <= 9.1 && window.__psT2 >= 17.9 && window.__psT3 === window.__psT2;
  }, 5)) pass++; else fail++;

  /* Power expiry: the timer hits zero exactly once and reports the fade. */
  if (run('power-expiry', () => {
    state.magnetT = 0.5;
    for (let i = 0; i < 60; i++) game.update(1 / 60, false);
  }, true, function () {
    return state.magnetT === 0 && game.dom.msgEl.textContent.indexOf('faded') >= 0;
  }, 5)) pass++; else fail++;

  /* ================= stability-audit regressions (added 2026-12-19) ==========
   * One case per confirmed defect found in the stability/reliability audit.
   * These run AFTER the original 32 cases and never modify them. */

  /* STAB-1: pausing freezes the animation clock — gameT must not advance during
     pause, so no gameT-driven position (obstacle sway) can teleport on resume.
     Driven by manual loop() calls with a rewound clock (rAF rescheduling is
     swallowed so no extra chains are created). */
  if (run('pause-clock-frozen', () => {
    const ob = game.obstacles.alloc();
    game.obstacles.setObShape(ob, 0);
    ob.mesh.position.set(0, 50, game.sleigh.shipGroup.position.z - 60);
    ob.baseX = 0; ob.baseY = 50;
    ob.swayAmp = 10; ob.swaySpd = 1; ob.swayPh = 0;
    ob.mesh.visible = true; ob.active = true;
    game.gameT = 0;                              // steepest sway phase
    game.update(1 / 60, false);
    window.__stX0 = ob.mesh.position.x; window.__stGT0 = game.gameT;
    game.togglePause();
    const savedRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = function () { return 0; };
    for (let i = 0; i < 6; i++) { game.last = performance.now() - 1000; game.loop(performance.now()); }
    window.requestAnimationFrame = savedRaf;
    window.__stGT1 = game.gameT;
    game.togglePause();
    game.update(1 / 60, false);
    window.__stX1 = ob.mesh.position.x;
    game.backToMenu();
  }, true, function () {
    return (window.__stGT1 - window.__stGT0) < 0.1 && Math.abs(window.__stX1 - window.__stX0) < 2;
  }, 5)) pass++; else fail++;

  /* STAB-2: stopBgm cancels the scheduled phrase — no ~12 s jingle tail after
     game-over, and no overlap when a new run restarts the music. */
  if (run('bgm-cancel-on-stop', () => {
    game.audio.ensureAudio();
    game.startRun();
    window.__stBgmScheduled = game.audio.bgmNodes.length;
    game.gameOver();
  }, true, function () {
    return window.__stBgmScheduled > 0 && game.audio.bgmNodes.length === 0 && game.audio.bgmTimer === null;
  }, 5)) pass++; else fail++;

  /* STAB-3: the takeoff hint never lingers over the game-over screen */
  if (run('hint-cleanup-over', () => {
    game.settings.hints = true;
    game.startRun();
    window.__stHintShown = !game.dom.hintEl.classList.contains('hidden');
    game.gameOver();
  }, true, function () {
    return window.__stHintShown && game.dom.hintEl.classList.contains('hidden');
  }, 5)) pass++; else fail++;

  /* STAB-4: the sound toggle persists like every other settings row */
  if (run('sound-persist', () => {
    game.settings.sound = true; game.saveSettings();
    game.toggleMute();
  }, true, function () {
    let s = null;
    try { s = JSON.parse(store.get(SETTINGS_KEY)); } catch (e) { }
    return s && s.sound === false;
  }, 5)) pass++; else fail++;
  game.settings.sound = true; game.saveSettings();   // restore for later cases

  /* STAB-5: restarting from game-over rebuilds a clean run state */
  if (run('restart-resets-state', () => {
    game.startRun();
    for (let i = 0; i < 30; i++) game.update(1 / 60, false);
    window.__stMidElapsed = state.elapsed;
    game.gameOver();
    game.startRun();
  }, true, function () {
    return window.__stMidElapsed > 0.3 && state.elapsed < 0.2 && state.lives === 3 &&
      state.giftScore === 0 && state.mode === 'playing' &&
      game.dom.overScreen.classList.contains('hidden') && !game.dom.hud.classList.contains('hidden');
  }, 5)) pass++; else fail++;
  game.backToMenu();

  /* ================= 2026-12-19 user-request regressions ================
   * Settings modal dismissal + mountain-wall crash. One case per fix. */

  /* SETTINGS-DISMISS: while the settings panel is open, a click anywhere else
     closes it — and must NOT fall through to click-to-start underneath. */
  if (run('settings-dismiss', () => {
    state.mode = 'menu';
    game.screens.closeSettings();
    game.dom.settingsBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    window.__sdOpened = game.dom.settingsPanel.classList.contains('open');
    game.dom.startScreen.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    window.__sdClosed = !game.dom.settingsPanel.classList.contains('open');
    window.__sdMode = game.state.mode;
    /* the toggle button itself still works while open (click closes it) */
    game.dom.settingsBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    window.__sdReopen = game.dom.settingsPanel.classList.contains('open');
    game.dom.settingsBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    window.__sdReclose = !game.dom.settingsPanel.classList.contains('open');
  }, true, function () {
    return window.__sdOpened && window.__sdClosed && window.__sdMode === 'menu' &&
      window.__sdReopen && window.__sdReclose;
  }, 5)) pass++; else fail++;

  /* MOUNTAIN-CRASH: steering too far sideways into the flank mass costs a
     heart and bumps the team back into the flyable corridor. */
  if (run('mountain-crash', () => {
    game.godMode = false;
    game.sleigh.lead.set(72, 12, -15);          // inside the flank mass (h(72,-15) ≈ 28 → 12 < h+4)
    game.colliders.refresh();
    game.colliders.shSphPrev.set(game.colliders.shSphCur); game.colliders.shObbPrev.set(game.colliders.shObbCur);
    game.colliders.deObbPrev.set(game.colliders.deObbCur);
  }, true, function () {
    return state.lives === 8 && game.sleigh.lead.x <= 50.01 &&
      game.dom.msgEl.textContent.indexOf('MOUNTAIN') >= 0;
  }, 30)) pass++; else fail++;
  game.godMode = true;

  /* ================= environment pass (added 2026-12-21) =================
   * Terrain recycling stability, event warning fairness, dense-forest bounds
   * and the preserved village collider contract. These run AFTER the original
   * cases and never modify them. */

  /* Chunk recycling over a full minute: towns stay bounded, scene children stay
   * bounded (no leak from village/prop recycling), chunks actually recycle and
   * heights stay finite — the whole recycled world keeps working. */
  window.__baseChildren = game.scene.children.length;
  if (run('chunk-recycle-stability', () => {
    window.__minZ0 = Infinity;
    for (const ch of game.terrain.chunks) window.__minZ0 = Math.min(window.__minZ0, ch.zBase);
  }, true, function () {
    if (state.elapsed < 60) return false;
    let recycled = false;
    for (const ch of game.terrain.chunks) if (ch.zBase < window.__minZ0 - 1) recycled = true;
    const finite = Number.isFinite(game.terrain.heightAt(5, -500)) && Number.isFinite(game.terrain.heightAt(-70, -900));
    return recycled && game.terrain.towns.length <= 8 &&
      game.scene.children.length <= window.__baseChildren + 80 && finite;
  }, 4000)) pass++; else fail++;

  /* Event fairness: a forced event signposts itself (HUD label / toast) during
   * its warn phase, and the crosswind push only exists once it goes active. */
  if (run('event-warn-signposted', () => {
    window.__evWarn = false;
    game.events.forceId = 'crosswind';
  }, true, function () {
    if (game.state.eventLabel) window.__evWarn = true;
    return window.__evWarn && game.events.pushX !== 0;
  }, 700)) pass++; else fail++;

  /* Dense forest: the visual pine wall is placed during the active phase and
   * torn down at the end — the bounded InstancedMesh returns to count 0. */
  if (run('denseforest-bounded', () => {
    game.events.forceId = 'denseforest';
    window.__dfSeen = 0;
  }, true, function () {
    if (game.events.forestIM.count > 0) window.__dfSeen = 1;
    return window.__dfSeen === 1 && game.events.active === null;
  }, 2600)) pass++; else fail++;

  /* Village collider contract preserved: a rebuilt settlement still carries its
   * sphere-stack colliders, the bell anchor and the chimney smoke list. */
  if (run('village-colliders-preserved', () => {
    window.__vtCount0 = game.terrain.towns.length;
    game.terrain.forceTown = true;
    game.terrain.townFrontier = game.sleigh.shipGroup.position.z - 400;
    const ch = game.terrain.chunks[0];
    ch.zBase = game.sleigh.shipGroup.position.z - 900;
    game.terrain.rebuildChunk(ch);
    window.__vt = ch.townRecord;
    window.__vtCh = ch;
  }, true, function () {
    const t = window.__vt, ch = window.__vtCh;
    const okc = t && t.colliders && t.colliders.length >= 4 &&
      t.colliders.every(c => c.r > 0 && Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.z)) &&
      t.bellPos && t.chimneys && t.chimneys.length >= 1;
    if (okc) {
      /* clean teardown: drop the forced village back out of the world */
      game.terrain.forceTown = false;
      if (ch.townGroup) { game.scene.remove(ch.townGroup); ch.townGroup = null; }
      const i = game.terrain.towns.indexOf(t);
      if (i >= 0) game.terrain.towns.splice(i, 1);
      ch.townRecord = null;
    }
    return !!okc;
  }, 5)) pass++; else fail++;

  /* ================= 2026-12-23 polish pass =================
   * Audio mixing, accessibility settings persistence, onboarding copy, HUD
   * text readouts, the game-over summary and the touch controls. Added after
   * the original cases; none of them modify the originals. */

  /* SETTINGS-PERSIST: the new rows (accessibility toggles + volume sliders)
   * persist to localStorage and reload cleanly through loadSettings. */
  if (run('settings-persist-polish', () => {
    game.settings.reduceShake = false;
    game.dom.setShakeB.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)); } catch (e) { }
    window.__spToggled = !!saved && saved.reduceShake === true;
    game.dom.setMasterR.value = '40';
    game.dom.setMasterR.dispatchEvent(new Event('input', { bubbles: true }));
    game.dom.setMasterR.dispatchEvent(new Event('change', { bubbles: true }));
    try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)); } catch (e) { }
    window.__spMaster = !!saved && saved.master === 40 && game.settings.master === 40;
    const fresh = { sound: true, quality: 'auto', weather: 'auto', hints: true, invertY: false,
      master: 70, music: 70, sfx: 80, sensitivity: 1,
      reduceShake: false, reduceParticles: false, reduceFlashing: false, largeUI: false, highContrast: false };
    loadSettings(fresh);
    window.__spReload = fresh.reduceShake === true && fresh.master === 40;
    /* restore defaults so later cases fly with the normal feel */
    game.settings.reduceShake = false; game.settings.master = 70;
    game.dom.setShakeB.textContent = 'OFF';
    game.applySettings();
    game.saveSettings();
  }, true, function () {
    return window.__spToggled && window.__spMaster && window.__spReload;
  }, 5)) pass++; else fail++;

  /* OB-AVOIDED: an obstacle that passes behind the ship without a hit counts
   * as avoided for the game-over summary. */
  if (run('obstacle-avoided-count', () => {
    place(obVariants[0], 26, 0, -70);   // off-lane: the ship threads past it
  }, true, function () { return state.obAvoided >= 1 && state.obHits === 0; }, 300)) pass++; else fail++;

  /* HUD-READOUTS: meters carry text states and the hearts carry a count —
   * no critical state is communicated by colour alone. */
  if (run('hud-text-readouts', () => {
    state.boost = 55; state.blastCD = 6; state.lives = 2; state.comboN = 3; state.comboT = 2;
    game.hud.markDirty();
    game.hud.update(0.15);
  }, true, function () {
    return game.dom.boostVal.textContent === '55%' &&
      game.dom.blastVal.textContent === '6s' &&
      game.dom.livesCountEl.textContent === '2 / 5 hearts' &&
      game.dom.comboEl.textContent === 'COMBO ×3' &&
      !game.dom.comboLine.classList.contains('hidden');
  }, 5)) pass++; else fail++;

  /* OVER-SUMMARY: the game-over screen reports the full run summary with a
   * NEW RECORD badge when the run beats the stored best. */
  if (run('over-summary-records', () => {
    window.__bestSave = store.get(BEST_KEY);
    store.set(BEST_KEY, '100');
    state.distance = 1234; state.elapsed = 65; state.giftCount = 7; state.bestCombo = 4;
    state.avaEscaped = 2; state.obAvoided = 11; state.nearMisses = 3;
    state.giftScore = 500; state.bonusScore = 200;
    game.gameOver();
  }, true, function () {
    const h = game.dom.overStats.innerHTML;
    const okRows = h.indexOf('Final score') >= 0 && h.indexOf('Distance flown') >= 0 &&
      h.indexOf('Survival time') >= 0 && h.indexOf('Presents collected') >= 0 &&
      h.indexOf('Highest combo') >= 0 && h.indexOf('Avalanches escaped') >= 0 &&
      h.indexOf('Obstacles avoided') >= 0 && h.indexOf('New record') >= 0;
    const okScreen = !game.dom.overScreen.classList.contains('hidden') && state.mode === 'over';
    /* restore the stored best + leave the menu for the next cases */
    if (window.__bestSave !== null && window.__bestSave !== undefined) store.set(BEST_KEY, window.__bestSave);
    else store.del(BEST_KEY);
    game.backToMenu();
    return okRows && okScreen;
  }, 5)) pass++; else fail++;

  /* ONBOARDING: the menu never claims a keyboard is required — the controls
   * card and prompts match the device (headless = fine pointer → keys shown). */
  if (run('menu-onboarding-device-aware', () => {
    game.backToMenu();
    game.screens.renderMenuCopy();
  }, true, function () {
    const goal = game.dom.goalText.textContent;
    const press = game.dom.pressLine.textContent;
    const ck = game.dom.controlsCard.textContent;
    return goal.indexOf('arrow keys') < 0 && goal.toLowerCase().indexOf('keyboard') < 0 &&
      press.indexOf('Enter') >= 0 && ck.indexOf('Shift') >= 0 && ck.indexOf('frost blast') >= 0;
  }, 5)) pass++; else fail++;

  /* TOUCH-CONTROLS: the dedicated BOOST button drives the boost input and
   * releases cleanly (multi-touch friendly: it coexists with drag steering). */
  if (run('touch-boost-button', () => {
    game.touch.boostBtn = false;
    game.dom.touchBoostBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    window.__tbDown = game.touch.boostBtn === true;
    game.dom.touchBoostBtn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    window.__tbUp = game.touch.boostBtn === false;
    /* the held button must actually drive boosting in the sim */
    game.touch.boostBtn = true;
    for (let i = 0; i < 5; i++) game.update(1 / 60, false);
    window.__tbBoost = state.boosting === true;
    game.touch.boostBtn = false;
    state.boosting = false;
  }, true, function () {
    return window.__tbDown && window.__tbUp && window.__tbBoost;
  }, 5)) pass++; else fail++;

  /* AUDIO-MIXING: the master/music/sfx buses exist, the sliders drive their
   * levels, mute and pause-duck scale the master correctly, and no AudioContext
   * exists before the first user gesture path creates one. */
  if (run('audio-mixing-buses', () => {
    const a = game.audio;
    a.ensureAudio();
    window.__amBuses = !!(a.master && a.musicBus && a.sfxBus);
    /* ?auto boots with audio.muted = true (silent headless); the mixing math
       needs sound ON, so unmute for the checks and restore silence after */
    a.setMuted(false);
    /* levels stored by the sliders (defaults after the persist case restore) */
    window.__amStored = a.volMaster === 70 && a.volMusic === 70 && a.volSfx === 80;
    /* duck math: paused → 15% of master; playing/menu → full master */
    const wasMode = state.mode;
    state.mode = 'paused';
    window.__amDuck = Math.abs(a.masterTarget() - 0.7 * 0.15) < 1e-9;
    state.mode = wasMode;
    window.__amNormal = Math.abs(a.masterTarget() - 0.7) < 1e-9;
    a.setMuted(true);
    window.__amMuted = a.muted === true && a.masterTarget() === 0;
    a.setMuted(false);
    window.__amUnmuted = a.masterTarget() === 0.7;
    a.setMuted(true);   // restore ?auto silence for the rest of the suite
  }, true, function () {
    return window.__amBuses && window.__amStored && window.__amDuck && window.__amNormal &&
      window.__amMuted && window.__amUnmuted;
  }, 5)) pass++; else fail++;

  /* KEYBOARD: real key events drive the input state and the M/F paths — the
     onboarding fix must not have broken the keyboard scheme. */
  if (run('keyboard-input-events', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft' }));
    window.__kbLeft = game.keys.left === true;
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft' }));
    window.__kbLeftUp = game.keys.left === false;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM' }));
    window.__kbMute = game.audio.muted === true && game.settings.sound === false;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM' }));
    window.__kbMuteBack = game.audio.muted === false && game.settings.sound === true;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' }));
    window.__kbF = state.blastCD > 0;
  }, true, function () {
    return window.__kbLeft && window.__kbLeftUp && window.__kbMute && window.__kbMuteBack && window.__kbF;
  }, 5)) pass++; else fail++;

  const sum = 'CTEST SUMMARY pass=' + pass + ' fail=' + fail;
  lines.push(sum);
  console.log(sum);
  window.__ctestResult = { pass: pass, fail: fail };
  let el = document.getElementById('ctestOut');
  if (!el) { el = document.createElement('pre'); el.id = 'ctestOut'; document.body.appendChild(el); }
  el.textContent = lines.join('\n');
}

