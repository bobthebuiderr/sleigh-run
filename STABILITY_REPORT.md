# Sleigh Run — Stability & Reliability Audit Report

> **2026-12-20 audit addendum:** this report is a point-in-time record (37 CTEST
> cases at the time; CTEST has since grown to 52). The probe procedure documented
> here was broken by a stale `probe.html` DOM mirror (missing heartPop /
> settingsScrim / setClose → boot crash); fixed 2026-12-20 — see `AUDIT_REPORT.md`
> (finding M1) for the full audit and fix log.

**Date:** 2026-12-19 · **Stage:** stability/reliability audit (no new gameplay features)
**Project:** `sleigh-run/` (modularised ES-module port of the original single-file game)

---

## 1. Scope & method

Every system listed in the task brief was inspected line-by-line, then verified
empirically with three harnesses:

| Harness | What it covers | Result |
|---|---|---|
| `npm test` (`tests/run.mjs`) | pure-logic modules: utils, collision primitives, storage | **18/18 pass** (before & after) |
| CTEST (`?auto&god&ctest`, headless Chrome, production build) | 32 original in-browser regression cases + 5 new stability regressions | **37/37 pass** |
| Stability probe (`tests/probe.js` via `probe.html`, headless Chrome, source-served) | 25 scripted lifecycle/collision scenarios, deterministic manual stepping incl. worst-case `dt=0.05` | **25/25 pass** |

Baseline (pre-fix): Node 18/18, CTEST 32/32, probe **14/25** (11 failures — 6
confirmed defects plus 5 probe-harness artifacts that were traced and corrected;
see §4). Post-fix: all three suites green.

Visual verification: menu, gameplay, pause, game-over and settings screens
re-captured headlessly (1280×720, SwiftShader) — `.shots/*.png`, all render
correctly; no uncaught errors in any run.

---

## 2. Confirmed defects & fixes

### D1 — Duplicate animation loop on double `start()`  · `src/core/game.js`
**Evidence (probe `loop-single`):** wrapping `requestAnimationFrame` to count
pending callbacks showed `boot=1 → afterDoubleStart=2` — a second `start()` call
spawned a second rAF chain, each driving `update()`/`render()` per frame.
**Fix:** `start()` is now idempotent via a `running` flag; the pending frame
handle is tracked in `rafId` and cancelled by `destroy()`. Probe now shows
`boot=1 → afterDoubleStart=1`.

### D2 — Pause advanced the animation clock; resume teleported objects · `src/core/game.js`
**Evidence (probe `pause-clock-frozen`, `resume-no-teleport`):** `loop()` ran
`this.gameT += dt` unconditionally, so `gameT` advanced 0.30 s across 6 paused
frames; on resume every gameT-driven position recomputed from the new clock —
a swaying obstacle (amp 10) jumped **2.96 units** instantly.
**Fix:** the clock only advances when `mode !== 'paused'`. Probe now shows
`gameT advanced 0.00s`, `jump 0.00 units`. `state.elapsed` was already frozen
during pause (it only advances inside `update()`); verified unchanged.

### D3 — BGM tail never cancelled (audio continues after game-over / pause overlap) · `src/audio/audio.js`
**Evidence (probe `bgm-stops-on-gameover`, instrumented `AudioContext`):** each
jingle phrase pre-schedules **50 oscillators spanning 11.76 s** at absolute
times; `stopBgm()` only cleared the reschedule timer. Measured **309 oscillators
still scheduled to sound after game-over** — the jingle kept ringing at full
volume for up to ~12 s over the game-over screen, and after pause→resume the old
tail overlapped the freshly scheduled phrase.
**Fix:** BGM oscillators are tracked per phrase (`audio.bgmNodes`, bounded to one
phrase); `stopBgm()` stops + disconnects every tracked note (notes that never
started are muted by the spec's stop-before-start rule) and clears the list.
Probe now shows `pending=0, bgmNodesAfter=0, bgmTimer=null`; restart schedules a
fresh 50-note phrase. The intentional game-over sting (`sfx.over()`) is unaffected.
Side effect (intended): pause now silences the jingle completely instead of
ducking its tail; resume restarts the phrase from the top — consistent with
"pausing freezes gameplay".

### D4 — Sound setting not persisted · `src/ui/settings.js`
**Evidence (probe `sound-persist`, CTEST `sound-persist`):** the sound button and
the M key route through `ui.toggleSound()` → `ui.setSound()`, which never called
`saveSettings()`. Measured: after muting, stored settings still read
`{"sound":true,…}` — the preference was lost on reload while the other four rows
persisted.
**Fix:** `ui.toggleSound()` now saves (the save sits on the user-action path, so
`loadSettings()`'s internal `setSound()` call doesn't rewrite storage). Probe/CTEST
now read `sound:false` after the toggle.

### D5 — Hint strip lingered over game-over / menu screens · `src/core/game.js`
**Evidence (probe `hint-cleanup-over`, `hint-cleanup-menu`):** `startRun()` shows
the takeoff hint with a 6 s hide timer, but `gameOver()`/`backToMenu()` never hid
it — a run ending (or quitting) within 6 s left the hint floating over the next
screen. Measured: `hiddenAfterGameOver=false`, `hiddenAfterBackToMenu=false`.
**Fix:** new `hideHint()` (clears the timer + hides) called from `gameOver()`,
`backToMenu()`, the pause branch of `togglePause()`, and `destroy()`. Both probe
cases now pass; the re-captured game-over/pause screenshots confirm no hint strip.

### D6 — Incomplete `destroy()` teardown · `src/core/game.js`, `src/audio/audio.js`
**Evidence (code inspection):** `destroy()` removed listeners and stopped the BGM
scheduler only — the pending rAF frame still fired, the looping wind bed ran
forever (gain 0 but never stopped), the renderer/canvas stayed attached, and
score popups stayed in the DOM. `destroy()` is the documented teardown API.
**Fix:** `destroy()` now cancels the pending frame, clears the hint timer, stops
BGM **and** the wind bed (new `audio.stopWind()`), clears popups, removes the
renderer canvas and disposes the renderer. The loop's `destroyed` guard already
prevented further frames; cancellation makes teardown exact.

---

## 3. Systems audited and found sound (no change made)

- **Collision reliability (task §3).** The exact-primitive system (spheres +
  solids of revolution + ship OBBs/spheres, sub-stepped sweep
  `subN = clamp(ceil(√maxD/1.7), 1, 6)`) was stress-tested with the probe:
  - all **9 obstacle variants** (ice cluster, snow rock, icicles, crystals, peak,
    shard spinner, snowball, pine ridge, avalanche mountain) hit at **60 fps**
    and at the **worst-case dt=0.05 clamp with boost** (~248 u/s, ~12.4 u/frame)
    — **no tunnelling**;
  - **village** house colliders hit at both frame rates;
  - **avalanche hazard envelope** (3-sample prev→cur sweep) hits at both rates;
  - **present & power-up pickups** collect at both rates (the grab sweep samples
    t=1 and t=0.5; worst-case sample spacing 6.2 u < hull capture window 8.85 u);
  - **slow motion** (ts=0.45) collides consistently; **boosting** covered above;
  - **boulder** sweep (3 samples, both bodies) and **terrain scrape** unchanged.
  Two apparent "misses" during baseline probing were traced to probe artifacts
  (see §4), not engine defects — the collision system was **not simplified**.
- **Game lifecycle (task §2), beyond D1–D6:** `gameOver()` is idempotent
  (mode guard; lifetime stats not double-banked — probe `gameover-idempotent`);
  post-over `damage()`/`ava.hit()` are no-ops (probe `gameover-terminates`);
  restart resets state cleanly (probe `restart-clean`, CTEST `restart-resets-state`);
  back-to-menu rebuilds a fresh attract world (CTEST `back-to-menu`); blur/
  visibility auto-pause guards behave; Enter/click flows start runs from menu
  and over screens.
- **Event listeners:** every gameplay listener goes through the listener bag
  (`ui/dom.js`) registered once in `init()` and removed together; the two boot
  error-banner listeners are registered once at boot. No duplication path found.
- **Memory & resources (task §4):** all entity systems are fixed-capacity pools
  (obstacles 64, presents 48, powers 6, boulders 24, lost gifts 15, clouds 10,
  puffs 1800 instanced, snow 2400, particles ring-buffered); terrain chunks are
  recycled (8-chunk ring) and village groups are disposed on rebuild
  (`disposeGroup`); geometries/materials/textures are module or game singletons
  shared by pools; the aurora ribbon history is capped (64); score popups are
  capped (12) and expire/clear; `giftScoreLog` is capped (16). The only
  unbounded accumulation found was the BGM oscillator scheduling (D3) — now
  bounded to one tracked phrase. No Three.js geometry/material/texture leak found.
- **Settings persistence (task §1):** storage wrapper validates every field
  against allow-lists with memory fallback; best score / lifetime stats round-trip
  (Node tests). Sound was the only unpersisted row — fixed (D4).
- **Obstacle/collectible spawning:** frontier walk, pool exhaustion guards,
  village rejection, gate bookkeeping and storm-gift scattering all behave;
  pools reset correctly on restart.

---

## 4. Probe-harness artifacts (traced, not engine defects)

1. **Virtual-time rAF starvation:** headless Chrome's `--virtual-time-budget`
   fast-forwards timers but produces very few real animation frames, so
   frame-rate measurements and sleep-based pause tests were meaningless. The
   probe was reworked to drive `update()`/`loop()` manually at controlled dt.
2. **`resetShip()` cleared `keys.boost`:** the first "boosted" sweeps silently
   ran at base speed, and the frame budget (sized for boosted speed) expired
   before the lagging ship reached the target — producing false "mountain miss"
   and "grab miss" results. With boost set after reset and a corrected budget,
   all cases pass; the ship legitimately needs ~31 frames (0.5 s) to close a
   70-unit gap at 60 fps because the reindeer team leads with exponential lag.
3. **SFX polluting the BGM metric:** in a suspended AudioContext the intentional
   game-over sting counts as "pending"; the probe now resets the oscillator log
   per scenario and snapshots before `gameOver()`.

---

## 5. Regression tests added

Five CTEST cases (appended after the untouched original 32; `src/tests/ctest.js`):

| Case | Defect | Assertion |
|---|---|---|
| `pause-clock-frozen` | D2 | gameT and elapsed frozen across 6 driven paused frames; sway position continuous across resume |
| `bgm-cancel-on-stop` | D3 | phrase tracked (>0 notes) during run; after game-over `bgmNodes=0`, `bgmTimer=null` |
| `hint-cleanup-over` | D5 | hint shown at takeoff, hidden after game-over |
| `sound-persist` | D4 | stored settings read `sound:false` after the mute toggle |
| `restart-resets-state` | §2 | restart from game-over yields elapsed≈0, lives=3, score=0, screens swapped |

The 25-scenario probe (`tests/probe.js`) additionally guards D1, D5-menu,
game-over idempotence, termination guards, restart cleanliness, and the
high-speed collision sweeps (9 variants × 2 frame rates, village, envelope,
pickups, slow-motion) as ongoing regression coverage.

---

## 6. Test results (final)

```
npm test                     → TESTS pass=18 fail=0
CTEST  (?auto&god&ctest)     → CTEST SUMMARY pass=37 fail=0   (32 original + 5 new)
Stability probe              → PROBE SUMMARY pass=25 fail=0
Screens (menu/gameplay/pause/gameover/settings) → all render, no uncaught errors
```

Baseline for comparison: Node 18/18 · CTEST 32/32 · probe 14/25 (11 failures,
6 real defects + 5 harness artifacts).

---

## 7. Notes / known limitations

- **Same-frame continuation after death:** if `gameOver()` fires mid-`update()`
  (e.g. the killing obstacle is processed first), the remainder of that one
  frame still runs (village/gate/avalanche checks). Damage and avalanche hits
  are mode-guarded, so no extra lives are lost; at most a cosmetic toast or a
  gate-glide bonus can land in the death frame. The loop stops simulating on the
  next frame. Left as-is to preserve original behaviour; documented here.
- **`?pause` URL hook** only opens the pause overlay when a run is active
  (`?auto&pause`); from the menu there is nothing to pause. Unchanged.
- **Production bundle** remains ~591 KB (three.js) — the 500 kB chunk warning
  is expected and deliberate (no code-splitting; behaviour preservation first).
- **Frozen avalanche clouds on the game-over screen:** `updateClouds()` only runs
  in playing/menu modes, so a cloud mid-flow freezes visually behind the over
  screen until restart clears it. Cosmetic, original behaviour, unchanged.
- The original single-file game (`../sleigh_game.backup.html`) was never touched.