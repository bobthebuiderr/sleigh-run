/* ================= stability probe scenarios =================
 * Headless verification harness (loaded by probe.html). Runs scripted
 * lifecycle + collision scenarios against the live game and logs
 * "PROBE <name> ... PASS/FAIL" lines plus a final summary.
 *
 * rAF is starved under Chrome's virtual-time budget, so scenarios are driven
 * deterministically: the loop is frozen after the loop-guard scenario and
 * game.update()/game.loop() are called manually at controlled dt — including
 * the worst-case dt=0.05 clamp and boosted max world speed.
 */
import { obVariants, ridgeVariant, mtnVariant } from '../src/gameplay/geometries.js';
import { loadLifetime } from '../src/core/storage.js';
import { WEATHER } from '../src/core/config.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function report(name, ok, detail) {
  const s = 'PROBE ' + name + ' ' + (ok ? 'PASS' : 'FAIL') + (detail ? ' :: ' + detail : '');
  console.log(s);
  if (ok) pass++; else fail++;
}

async function main() {
  /* wait for boot */
  for (let i = 0; i < 600 && !window.sleighGame; i++) await sleep(50);
  const game = window.sleighGame;
  if (!game) { report('boot', false, 'sleighGame never appeared'); return; }
  const state = game.state;

  /* ---------- S1: duplicate game loop guard ----------
   * At any steady state one rAF chain has exactly one pending callback. We wrap
   * requestAnimationFrame to count pending callbacks synchronously (immune to
   * virtual-time frame starvation), then simulate an accidental double start. */
  {
    let pendingRaf = 0;
    const origRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = function (cb) {
      pendingRaf++;
      return origRaf(function (t) { pendingRaf--; cb(t); });
    };
    await sleep(300);                          // let the boot chain settle
    const basePending = pendingRaf;
    game.start();                              // simulate an accidental double start
    const afterPending = pendingRaf;
    window.requestAnimationFrame = origRaf;
    /* The guard invariant: at steady state at most ONE chain is pending, and an
     * accidental double start must not add one. (Asserting basePending===1 would
     * over-assert: under Chrome's virtual-time budget a wrapped frame may or may
     * not have fired inside the sleep window, so the sampled count is 0 or 1 —
     * both are valid steady states, and a duplicate chain would show as 2.) */
    report('loop-single', basePending <= 1 && afterPending === basePending,
      'pending rAF chains: boot=' + basePending + ' afterDoubleStart=' + afterPending);
  }

  /* ---------- S2: pause freezes the animation clock (no resume teleport) ----------
   * The paused interval is driven by manual loop() calls with a rewound clock:
   * each call sees dt=1s (clamped to 0.05s by the loop) — what real frames
   * during a long pause would do. rAF rescheduling is swallowed so no extra
   * chains are created. */
  {
    game.startRun();
    const ob = game.obstacles.alloc();
    if (ob) {
      game.obstacles.setObShape(ob, 0);
      ob.mesh.position.set(0, 50, game.sleigh.shipGroup.position.z - 60);
      ob.baseX = 0; ob.baseY = 50;
      ob.swayAmp = 10; ob.swaySpd = 1.0; ob.swayPh = 0;
      ob.mesh.visible = true; ob.active = true;
    }
    game.gameT = 0;                          // steepest sway phase: max sensitivity
    game.update(1 / 60, false);              // position now derives from gameT=0
    const x0 = ob ? ob.mesh.position.x : 0;
    const gt0 = game.gameT, e0 = state.elapsed;
    game.togglePause();
    const pausedScreen = !game.dom.pauseScreen.classList.contains('hidden');
    const savedRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = function () { return 0; };
    for (let i = 0; i < 6; i++) {              // 6 "paused frames" spanning 6 s
      game.last = performance.now() - 1000;
      game.loop(performance.now());
    }
    window.requestAnimationFrame = savedRaf;
    const gt1 = game.gameT, e1 = state.elapsed;
    game.togglePause();                        // resume
    game.update(1 / 60, false);                // recompute positions after resume
    const x1 = ob ? ob.mesh.position.x : 0;
    const jump = Math.abs(x1 - x0);
    report('pause-screen', pausedScreen, 'pause overlay visible while paused: ' + pausedScreen);
    report('pause-clock-frozen', (gt1 - gt0) < 0.1, 'gameT advanced ' + (gt1 - gt0).toFixed(2) + 's across 6 paused frames');
    report('pause-elapsed-frozen', (e1 - e0) < 0.01, 'elapsed advanced ' + (e1 - e0).toFixed(3) + 's during pause');
    report('resume-no-teleport', jump < 2.0, 'swaying obstacle jumped ' + jump.toFixed(2) + ' units on resume');
    game.backToMenu();                         // clean slate for the next scenarios
  }

  /* ---------- freeze the loop: everything below is deterministic ---------- */
  game.destroyed = true;
  window.__noSpawn = true;

  /* ---------- S3: gameOver is idempotent (lifetime not double-banked) ---------- */
  {
    game.startRun();
    game.gameOver();
    const r1 = loadLifetime().runs;
    game.gameOver();                          // second call must be a no-op
    const r2 = loadLifetime().runs;
    report('gameover-idempotent', r1 === r2 && r1 >= 1, 'lifetime runs ' + r1 + ' -> ' + r2);
  }

  /* ---------- S4: sound toggle persists ---------- */
  {
    game.settings.sound = true;
    game.saveSettings();
    game.toggleMute();                        // sound off via the M-key path
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('sleighRunSettings')); } catch (e) { }
    report('sound-persist', saved && saved.sound === false, 'saved settings after mute: ' + JSON.stringify(saved));
    game.toggleMute();                        // restore
  }

  /* ---------- S5: hint strip cleaned up when the run ends ---------- */
  {
    game.settings.hints = true;
    game.startRun();
    const hintShown = !game.dom.hintEl.classList.contains('hidden');
    game.gameOver();
    const hintHiddenOnOver = game.dom.hintEl.classList.contains('hidden');
    game.startRun();
    game.backToMenu();
    const hintHiddenOnMenu = game.dom.hintEl.classList.contains('hidden');
    report('hint-cleanup-over', hintShown && hintHiddenOnOver, 'hint shown=' + hintShown + ' hiddenAfterGameOver=' + hintHiddenOnOver);
    report('hint-cleanup-menu', hintHiddenOnMenu, 'hint hiddenAfterBackToMenu=' + hintHiddenOnMenu);
  }

  /* ---------- S6: BGM truly stops at game-over (no 12 s tail, no pause overlap) ---------- */
  {
    window.__oscLog.length = 0;             // fresh log: only this scenario's oscillators
    game.audio.ensureAudio();
    game.startRun();                          // schedules phrase A synchronously
    const bgmOn = game.audio.bgmTimer !== null;
    const tracked = game.audio.bgmNodes.length;
    const actx0 = game.audio.actx;
    console.log('PROBE diag-bgm actx=' + (actx0 ? actx0.state + ' t=' + actx0.currentTime.toFixed(2) : 'null') +
      ' oscLog=' + window.__oscLog.length + ' bgmNodesTracked=' + tracked);
    /* snapshot BEFORE gameOver: sfx.over() intentionally schedules its own tones
       during gameOver(), and those must not count as a BGM tail */
    const snap = window.__oscLog.length;
    game.gameOver();
    const actx = game.audio.actx;
    const T = actx ? actx.currentTime : 0;
    /* an oscillator is "pending" if it has a start and its effective end is
     * after T. A normal schedule-time stop(futureT) keeps end=futureT; a
     * cancellation stop(now) with now<=callT ends it at callT. */
    const endOf = r => {
      let end = Infinity;
      for (const c of r.stopCalls) end = Math.min(end, c.arg > c.callT ? c.arg : c.callT);
      return end;
    };
    const pending = window.__oscLog.slice(0, snap).filter(r => r.startT !== null && endOf(r) > T).length;
    console.log('PROBE diag-bgm2 T=' + T.toFixed(2) + ' pending=' + pending +
      ' bgmNodesAfter=' + game.audio.bgmNodes.length + ' bgmTimer=' + game.audio.bgmTimer);
    report('bgm-starts-on-run', bgmOn && tracked > 0, 'bgmTimer active + ' + tracked + ' notes tracked during run');
    report('bgm-stops-on-gameover', pending === 0 && game.audio.bgmNodes.length === 0 && game.audio.bgmTimer === null,
      'pre-gameOver oscillators still scheduled to sound: ' + pending + ', bgmNodes tracked after: ' + game.audio.bgmNodes.length);
    game.startRun();
    report('bgm-restarts-on-new-run', game.audio.bgmTimer !== null && game.audio.bgmNodes.length > 0,
      'bgmTimer active + notes tracked on restart: ' + (game.audio.bgmTimer !== null) + '/' + game.audio.bgmNodes.length);
    game.backToMenu();
  }

  /* ---------- S7: restart resets gameplay state cleanly ---------- */
  {
    game.godMode = true;
    game.startRun();
    for (let i = 0; i < 30; i++) game.update(1 / 60, false);   // fly ~0.5 s
    const midElapsed = state.elapsed;
    game.gameOver();
    game.startRun();
    const fresh = state.elapsed === 0 && state.lives === 3 && state.giftScore === 0 &&
      state.boost === 100 && state.mode === 'playing' &&
      game.dom.overScreen.classList.contains('hidden') && !game.dom.hud.classList.contains('hidden');
    report('restart-clean', fresh && midElapsed > 0.3,
      'midElapsed=' + midElapsed.toFixed(2) + ' freshElapsed=' + state.elapsed.toFixed(2) + ' lives=' + state.lives);
    game.backToMenu();
  }

  function resetShip() {
    state.mode = 'playing'; state.lives = 9; state.invulnT = 0; state.obHits = 0;
    state.vx = 0; state.vy = 0; state.boost = 100; state.boosting = false;
    state.elapsed = 240;                       // max difficulty → max world speed
    state.magnetT = 0; state.shieldT = 0; state.slowT = 0; state.ghostT = 0; state.x2T = 0; state.blastCD = 0;
    state.comboN = 0; state.comboT = 0; state.shake = 0;
    state.avNearT = 0; state.avCooldown = 0; state.avWarned = false; state.avForce = false;
    state.avaHits = 0; state.avaSpawned = 0; state.avaRolled = 0; state.townHits = 0;
    state.giftScore = 0; state.giftCount = 0;
    state.distance = 0; state.bonusScore = 0; state.nextDist = 1e9; state.nextGift = 1e9;
    state.bestCombo = 0; state.nearMisses = 0; state.skimT = 0; state.townSpan = -1; state.windForce = 0; state.ccCool = 0;
    state.boostCut = false; state.boostGlide = false;
    state.boostSurge = 0; state.speedT = 0; state.avaEscaped = 0;
    state.avaWatch = 0; state.avaEpHit = false; state.avaEscT = 0;
    state.inX = 0; state.inY = 0;
    game.sleigh.lead.set(0, 46, -15);
    game.sleigh.shipGroup.position.set(0, 44.8, 1);
    game.sleigh.shipGroup.rotation.set(0, 0, 0);
    game.keys.left = game.keys.right = game.keys.up = game.keys.down = game.keys.boost = false;
    game.touch.boost = false; game.touch.active = false; game.touch.boostBtn = false;
    game.obstacles.gates.length = 0;
    game.colliders.refresh();
    game.colliders.shSphPrev.set(game.colliders.shSphCur);
    game.colliders.shObbPrev.set(game.colliders.shObbCur);   // AUDIT FIX M4: OBB sweep prev must be seeded too
    game.colliders.deObbPrev.set(game.colliders.deObbCur);
    for (const o of game.obstacles.list) { o.active = false; o.mesh.visible = false; o.solids = null; o.chain = null; o.swayAmp = 0; o.ccDone = false; o.gate = null; }
    for (const b of game.avalanche.boulders) { b.active = false; b.mesh.visible = false; }
    for (const g of game.avalanche.lostGifts) { g.active = false; g.mesh.visible = false; }
    for (const c of game.avalanche.clouds) { c.active = false; }
    game.avalanche.puffMesh.count = 0;
    for (const p of game.collectibles.list) { p.active = false; p.mesh.visible = false; }
    for (const w of game.collectibles.powerList) { w.active = false; w.grp.visible = false; }
    game.spawner.spawnFrontier = -1e6;         // frontier far ahead → runFrontier seeds nothing
    /* deterministic calm weather: no wind gusts to drift the lane */
    game.weather.weatherCur = Object.assign({}, WEATHER[0]);
    game.weather.weatherTarget = WEATHER[0];
    game.weather.weatherTimer = 1e9;
  }

  function place(v, dx, dy, dz) {
    const ob = game.obstacles.alloc(); if (!ob) return null;
    ob.mesh.geometry = v.geo; ob.solids = v.solids; ob.chain = v.chain; ob.boundR = v.boundR;
    ob.mesh.position.set(dx, dy, dz);
    ob.baseX = dx; ob.baseY = dy;
    ob.mesh.rotation.set(0, 0, 0);
    ob.spin.set(0, 0, 0); ob.swayAmp = 0; ob.swaySpd = 0; ob.swayPh = 0;
    ob.mesh.visible = true; ob.active = true;
    return ob;
  }

  /* ---------- S8: high-speed obstacle sweep — every variant, dt 1/60 vs 0.05 ---------- */
  {
    /* AUDIT FIX (2026-12-20, N18): names must cover ALL 15 sweep entries in variant
       order (obVariants 0-12 + ridge + mountain) — the old 9-entry list mislabelled
       every failure diagnostic from vi=7 up. */
    const names = ['icecluster', 'snowrock', 'icicles', 'crystals', 'peak', 'shardspinner', 'snowball',
      'fallIcicle', 'fallTree', 'sweepBall', 'iceWall', 'snowdrift', 'debris', 'ridge', 'mountain'];
    const variants = obVariants.concat([ridgeVariant, mtnVariant]);
    for (const dt of [1 / 60, 0.05]) {
      game.godMode = true;
      let bad = [];
      for (let vi = 0; vi < variants.length; vi++) {
        resetShip();
        game.keys.boost = true;                 // resetShip clears keys — set AFTER it
        place(variants[vi], 0, 47.5, 1 - 70);
        let hit = false;
        const maxF = Math.ceil(160 / (dt * 248));      // generous budget (ship lags the lead)
        for (let i = 0; i < maxF && !hit; i++) { game.update(dt, false); if (state.obHits > 0) hit = true; }
        game.keys.boost = false;
        if (!hit) {
          bad.push(names[vi]);
          console.log('PROBE diag-miss ' + names[vi] + ' dt=' + dt.toFixed(3) +
            ' elapsed=' + state.elapsed.toFixed(1) + ' ws=' + state.worldSpeed.toFixed(0) +
            ' shipZ=' + game.sleigh.shipGroup.position.z.toFixed(1) + ' leadZ=' + game.sleigh.lead.z.toFixed(1) +
            ' framesRun=' + maxF);
          /* deterministic per-frame trace */
          resetShip();
          game.keys.boost = true;
          const mob = place(variants[vi], 0, 47.5, 1 - 70);
          for (let i = 0; i < maxF; i++) {
            game.update(dt, false);
            const sp = game.sleigh.shipGroup.position;
            const bx = mob.mesh.position.x - sp.x, by = mob.mesh.position.y - (sp.y + 2.7), bz = mob.mesh.position.z - (sp.z + 0.2);
            const d2 = bx * bx + by * by + bz * bz, R = 6.3 + mob.boundR;
            if (i < 12 || i % 10 === 0) console.log('PROBE trace ' + names[vi] + ' f=' + i + ' shipZ=' + sp.z.toFixed(1) + ' leadZ=' + game.sleigh.lead.z.toFixed(1) + ' active=' + mob.active + ' obHits=' + state.obHits + ' d2=' + d2.toFixed(0) + ' R2=' + (R * R).toFixed(0) + ' broad=' + (d2 < R * R));
            if (state.obHits > 0) break;
          }
          game.keys.boost = false;
        }
      }
      report('sweep-variants-dt' + (dt === 1 / 60 ? '60' : '20'), bad.length === 0,
        (dt === 1 / 60 ? '60fps' : 'worst-case dt=0.05') + '+boost misses: ' + (bad.join(',') || 'none'));
    }
  }

  /* ---------- S9: high-speed present + power-up pickup sweep ---------- */
  {
    game.godMode = true;
    for (const dt of [1 / 60, 0.05]) {
      resetShip();
      game.keys.boost = true;
      const pres = game.collectibles.allocPresent();
      game.collectibles.setPresent(pres, 0, 0, 47.5, 1 - 70);
      let got = false, frames = 0;
      const maxF = Math.ceil(160 / (dt * 248));
      const trace = dt === 1 / 60;   // trace the 60fps case (the failing one)
      for (let i = 0; i < maxF && !got; i++) {
        game.update(dt, false); frames++;
        if (state.giftScore > 0) got = true;
        if (trace && (i < 16 || i % 5 === 0)) {
          const sp = game.sleigh.shipGroup.position;
          const pp = pres.mesh.position;
          const dShip2 = (pp.x - sp.x) ** 2 + (pp.y - sp.y) ** 2 + (pp.z - sp.z) ** 2;
          const grab = game.colliders.shipGrabHit(pp.x, pp.y, pp.z, 1.825, 1);
          console.log('PROBE trace-gr f=' + i + ' shipZ=' + sp.z.toFixed(1) + ' leadZ=' + game.sleigh.lead.z.toFixed(1) +
            ' presZ=' + pp.z.toFixed(1) + ' presY=' + pp.y.toFixed(1) + ' active=' + pres.active +
            ' dShip2=' + dShip2.toFixed(1) + ' grab@t1=' + grab + ' score=' + state.giftScore);
        }
      }
      game.keys.boost = false;
      report('grab-present-dt' + (dt === 1 / 60 ? '60' : '20'), got,
        'present collected at dt=' + dt.toFixed(3) + ' in ' + frames + ' frames (giftScore=' + state.giftScore + ')');

      resetShip();
      game.keys.boost = true;
      const pw = game.collectibles.allocPower();
      if (pw) {
        pw.type = 1;                                   // shield
        pw.grp.position.set(0, 47.5, 1 - 70);
        pw.grp.visible = true; pw.active = true;
      }
      let gotP = false;
      for (let i = 0; i < maxF && !gotP; i++) { game.update(dt, false); if (state.shieldT > 0) gotP = true; }
      game.keys.boost = false;
      report('grab-power-dt' + (dt === 1 / 60 ? '60' : '20'), gotP, 'power-up collected at dt=' + dt.toFixed(3) + ' (shieldT=' + state.shieldT.toFixed(1) + ')');
    }
  }

  /* ---------- S10: high-speed village collision ---------- */
  {
    game.godMode = true;
    const townSave = game.terrain.towns.length;
    for (const dt of [1 / 60, 0.05]) {
      resetShip();
      game.keys.boost = true;
      game.terrain.towns.push({
        x: 0, z: 1 - 70, rx: 30, rz: 120, z0: 0, z1: 0,
        colliders: [{ x: 0, y: 47.5, z: 1 - 70, r: 5 }],
      });
      let hit = false;
      const maxF = Math.ceil(120 / (dt * 248));
      for (let i = 0; i < maxF && !hit; i++) { game.update(dt, false); if (state.townHits > 0) hit = true; }
      game.keys.boost = false;
      game.terrain.towns.length = townSave;
      report('village-dt' + (dt === 1 / 60 ? '60' : '20'), hit, 'village hit at dt=' + dt.toFixed(3));
    }
  }

  /* ---------- S11: avalanche hazard envelope at high speed ---------- */
  {
    game.godMode = false;
    for (const dt of [1 / 60, 0.05]) {
      resetShip();
      game.keys.boost = true;
      /* stationary cloud head directly in the flight lane, 30 units ahead */
      game.avalanche.spawnCloud(0, 50.2, 1 - 30, 0, 0, -1, 12, 0, 0, 0, 0);
      let hit = false;
      for (let i = 0; i < Math.ceil(80 / (dt * 248)) && !hit; i++) { game.update(dt, false); if (state.avaHits > 0) hit = true; }
      game.keys.boost = false;
      report('ava-envelope-dt' + (dt === 1 / 60 ? '60' : '20'), hit, 'avalanche envelope hit at dt=' + dt.toFixed(3));
    }
    game.godMode = true;
  }

  /* ---------- S12: slow-motion collision consistency ---------- */
  {
    resetShip();
    state.slowT = 6;
    place(obVariants[1], 0, 47.5, 1 - 70);
    let hit = false;
    for (let i = 0; i < 400 && !hit; i++) { game.update(1 / 60, false); if (state.obHits > 0) hit = true; }
    report('slowtime-collision', hit, 'obstacle hit during slow time (ts=0.45)');
    state.slowT = 0;
  }

  /* ---------- S13: game-over terminates active gameplay ---------- */
  {
    resetShip();
    game.godMode = false;
    state.lives = 1;
    place(obVariants[1], 0, 47.5, 1 - 40);
    let over = false;
    for (let i = 0; i < 200 && !over; i++) { game.update(1 / 60, false); if (state.mode === 'over') over = true; }
    /* the real loop only calls update() in playing/menu modes; in 'over' it must
       not keep simulating. Post-over damage attempts must be no-ops. */
    const livesAfter = state.lives;
    game.damage();
    game.avalanche.hit();
    const guarded = state.lives === livesAfter && state.mode === 'over';
    report('gameover-terminates', over && state.lives === 0 && guarded,
      'mode=' + state.mode + ' lives=' + state.lives + ' postOverDamageGuarded=' + guarded);
    game.godMode = true;
  }

  const sum = 'PROBE SUMMARY pass=' + pass + ' fail=' + fail;
  console.log(sum);
  window.__probeResult = { pass, fail };
}

main().catch(e => { console.log('PROBE harness error: ' + (e && e.stack || e)); });