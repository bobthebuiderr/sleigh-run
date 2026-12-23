# Sleigh Run — Full Code Audit

**Date:** 2026-12-20 · **Auditor:** DeepSeek Harness (lead + 7 parallel subsystem audits)
**Scope:** complete static audit of all ~6,500 lines of source, plus runtime verification of every documented test/build claim on this machine (Node v24.22.3, Chrome 159.0.8154.58, headless + SwiftShader).
**Method:** seven line-by-line subsystem audits — core/lifecycle, world, gameplay/hazards, UI/audio/input/effects, test harnesses, ship colliders/primitives, ship models/animation/camera — each cross-checking contracts against files outside its set. Every MAJOR finding was independently re-verified against the code (or empirically) by the lead. All documented test procedures were executed for real.

**Result: 7 MAJOR, 16 MINOR, ~15 NIT.** No CRITICAL crash/corruption paths found. The game is playable and all 52 CTEST cases pass; the defects below are correctness, fairness, and test-infrastructure issues, not stability failures.

---

## 1. Verified baseline (executed, not assumed)

| Claim (README / reports) | Actual result on this machine | Verdict |
|---|---|---|
| `npm test` → 21/21 | `node tests/run.mjs` → **21/21 pass** | HELD |
| CTEST → 50/50 | headless `?auto&god&ctest` → **52/52 pass**, 0 uncaught errors | Count stale — see M1/N1 |
| Stability probe → 25/25 | `probe.html` → **boot FAIL** (uncaught TypeError); with probe.html DOM repaired → **25/25 pass** | Procedure broken — see M1 |
| `vite build` ok (~605 KB) | build ok, **624.39 KB** (gzip 169.69), exit 0 | HELD (size stale) |

The probe repair was applied temporarily and the file restored byte-identical (SHA-256 verified). No other file was modified by this audit.

---

## 2. Findings

### MAJOR

**M1 — `probe.html` is stale: 3 missing DOM elements kill the entire stability-probe suite.**
`probe.html` mirrors the game DOM but predates three additions to `index.html`: `heartPop` (:82), `settingsScrim` (:83), `setClose` (:85). `dom.js:19` grabs all three (null on the probe page); `screens.js:53` does `lis.on(dom.setCloseB, 'click', …)` → `dom.js:37` calls `addEventListener` on null → uncaught TypeError inside `game.init()` **before** `main.js:31` sets `window.sleighGame` → probe boot times out. `tests/ctest-page.html` has all three — which is exactly why CTEST boots and the probe does not.
- **Empirically confirmed:** adding the three elements → `PROBE SUMMARY pass=25 fail=0`, 0 errors; original restored byte-identical.
- Impact: the README's documented probe verification cannot run at all; the probe's unique coverage (loop guard, pause freeze, game-over idempotence, BGM cancel, all high-speed dt=0.05 sweeps, slow-time) is dead until fixed. The probe *logic* itself is sound (25/25 once booted).
- Fix: copy the three elements from `tests/ctest-page.html:73-76` into `probe.html`.

**M2 — Falling-tree hazard topples in a ~random direction, not "toward the lane"; the CTEST cannot detect it.**
`obstacles.js:220-222`: tree at `x = side·rand(20,42)`; `lean = -side`; `rotation.set(0, rand(0,6), lean·0.14)`; `fall.topple = lean·2.2`. `game.js:549` keeps rotating `rotation.z += f.topple·dt`.
For three.js XYZ Euler with rx=0, the crown's world-X displacement is `-cos(ry)·sin(rz)·h = side·0.1395·cos(ry)·h`. With `ry` uniform on [0,6], `cos(ry)>0` for ~47.6% → the tree falls **away** from the lane ~48% of the time; at `ry=0` the `lean=-side` sign is outright backwards. The code comment and GAMEPLAY_CHANGES.md §4 ("topples *toward the lane*") are both wrong.
- CTEST `falling-tree-topple` (ctest.js:250-260) forces `rotation.y=0` and asserts only `Math.abs(rotation.z) > 0.7` — magnitude, never direction. Even its own setup (tree at x=+24, rz=-0.14, ry=0) topples the crown toward +x, *away* from the lane.
- Fix: `lean = side`, drop/derive the y-yaw; make the CTEST assert crown direction (x-sign).

**M3 — Tab-hidden auto-pause does not reset held keys (asymmetric with the blur guard) → stuck steering/boost.**
`input.js:59-65` (blur) resets all keys, `boostHeld`, `boostCut`, and touch state. `input.js:66-68` (visibilitychange) only stops BGM and pauses. Switching browser tabs fires `visibilitychange` but **not** window `blur` (the window keeps OS focus), so key events stop reaching the page: hold `ArrowRight`/`Shift` → switch tab → release the key while hidden (keyup never delivered) → return → resume → `update()` reads the still-true key and the sleigh steers/boosts on its own.
- Verified by direct read of `input.js`. Fix: mirror the blur handler's reset (extract a shared `resetInput()` and call from both), including `touchReset()`.

**M4 — Ship-OBB swept collision is fake: `shObbPrev` is never written, so every OBB sweep interpolates from the world origin.**
Grep across the whole project: `shObbPrev` appears once as a declaration (`shipColliders.js:39`) and 12 times as reads (`shipColliders.js:155-157, 212-214, 251-253`; `avalanche.js:366-368`) — **zero writes**. `reset()` (game.js:250-251) and the frame tail (game.js:669) copy only `shSphPrev`/`deObbPrev`.
Consequences: (a) the 5 ship OBBs get no real mid-path sweep coverage — at worst-case dt=0.05 + boost (~12-14 u/frame vs hull z-extent 5.2 u) an OBB-only region can be tunnelled through; only the t=1 endpoint and the correctly-swept 6 spheres compensate; (b) intermediate samples sit on the origin→ship segment, a physically wrong path (false-positive risk low — obstacles behind the ship are recycled at shipZ+70); (c) the avalanche boulder sweep (avalanche.js:366) inherits the same corruption. The file header and primitives.js:9-10 both claim sub-stepped sweeps prevent tunneling — violated for OBBs.
- Fix: `col.shObbPrev.set(col.shObbCur)` at game.js:251 and :669 (or set prev inside `refresh()`); mirror in ctest.js hygiene.

**M5 — Deer broad-phase is skipped whenever the ship bound test passes → deer-only hits silently dropped.**
`game.js:560-577`: `if (d2s < R*R) mask |= 1; … if (!mask) { for deer… mask |= 2<<di }`. When the ship's bound sphere (R = 6.3 + boundR, centred on the ship) passes, the two reindeer are never tested, and `collideObstacle(o, mask=1, …)` tests only ship colliders. The deer fly ~16 u **ahead** of the ship (game.js:463), so for large-bound obstacles the ship's bound sphere reaches past the deer: peak (boundR≈14), falling tree (≈14.6), ridge (≈32), mountain (≈108). Reachable miss: a falling tree sweeping a reindeer in the lane centre before the ship arrives — tree within 20.9 u of ship centre → mask=1, deer untested, reindeer clips the trunk with no damage. This defeats the mask-bit contract (bits 2/4 exist precisely for deer).
- Fix: compute ship and deer broad-phase tests independently (OR both into mask) instead of gating deer on `!mask`.

**M6 — Deer OBBs do not hug the animated reindeer parts (doc claim violated; auditor-measured).**
GAMEPLAY_CHANGES.md:61-64 claims "hitbox anchors are unchanged, so shipColliders.js still hugs the real parts exactly". Measured in the colliders auditor (deer-local units ×0.9 world scale): body OBB z-extent ±1.25 vs leg hooves reaching z≈±1.93 at full gallop (legs swing ±0.675 rad on 1.65-u legs) → up to ~0.61 u beyond the box; body pitch (±0.3) lifts the barrel end ~0.33 u above the OBB top; head nod swings the snout/antlers ~0.5 u through space the head OBB doesn't cover; static overhangs (tail +0.41 z, chest −0.20 z, top +0.26 y). A reindeer can visually clip obstacles by up to ~0.6 u without a hit. Sleigh/santa/sack OBBs were checked and hold (within ~0.1).
- Fix: enlarge `deerObbDefs` (body z ±1.7, y top ~2.6; head z/hy covering the nod) or attach per-part colliders. *Measurement-based finding — recommend a visual confirm before resizing.*

**M7 — Reindeer head "glance into the turn" is sign-inverted, and the documented ±0.35 range is unreachable.**
`sleigh.js:171`: `head.rotation.y → clamp(inX·0.28, ±0.35)`. The deer face −z; positive rotation.y swings a −z nose toward −x. Steering right (`inX=+1`, team moves +x) yields +0.28 → noses point **left**, away from the turn — contradicting GAMEPLAY_CHANGES.md:72-73 and inconsistent with the ship's own (correct) yaw (game.js:469). Since `inX ∈ [−1,1]`, max glance is 0.28 rad — the ±0.35 ceiling is never reached. Cosmetic-only impact, but systematic: both heads (plus Rudolph's nose/glow) face the wrong way on every steer.
- Fix: negate the gain (`-(inX)·0.35`) and use 0.35 if the documented range is intended.

### MINOR

**N1 — Documentation staleness (counts and sizes).** CTEST is **52** cases everywhere docs say 50 (README, GAMEPLAY_CHANGES §8, STABILITY_REPORT §1); breakdown: 32 original + 13 gameplay + 5 stability + 2 user-request (`settings-dismiss`, `mountain-crash`). The "original 37" claim is wrong (32), and in-code comments contradict each other (`ctest.js:233` "37" vs `ctest.js:423` "32"). Bundle is 624 KB vs "~588-605 KB" in README. GAMEPLAY_CHANGES §8 says "+13 cases" while §9 says "12 new cases".

**N2 — `reset()` does not zero `state.worldSpeed`; post-menu runs start at ~31.9 u/s.** Attract mode eases `worldSpeed` toward `58·0.55 ≈ 31.9` (game.js:390-391); `reset()` (game.js:212-260) never zeroes it. After any menu idle, a fresh run shows ~115 km/h at t=0 and eases to 58 over ~0.3 s. Fresh-boot runs are clean. Fix: `state.worldSpeed = 0;` in `reset()`.

**N3 — Avalanche-escape +100 is not voided by contact during ghost/invulnerability.** `avalanche.js:404-407` early-returns on god/non-playing/`invulnT>0 || ghostT>0` **before** `avaEpHit = true` (:407); `game.js:694` pays when `!avaEpHit && avaEscT ≥ 1.0`. Ghost flight through the flow still collects the "untouched" bonus — contradicts GAMEPLAY_CHANGES.md:156 ("any contact voids it"). The CTEST runs with `godMode`, so contact-voiding is never exercised. Fix: set `avaEpHit` on any envelope overlap before the immunity returns.

**N4 — Frost nova/blast can clear a gate's walls without marking the gate hit → +35 glide exploit.** `powerups.js:74-77` (`shatterAround`) deactivates obstacles but never touches `o.gate`; `game.js:658` pays +35 when `!g.hit` while gliding through the gap. `o.gate.hit = true` is only set on a real collision (game.js:580). Rare exploit (nova/blast + gate + glide). Fix: mark `o.gate.hit = true` when shattering gate walls.

**N5 — Faller/drift/passage spawns leave stale `swayPh`/`swaySpd`.** `obstacles.js:200, 219, 295` set `swayAmp = 0` only; `game.js:542/544` read `o.swayPh` for the pre-release tell. Recycled pool slots keep the previous occupant's phase (cosmetic wobble-phase drift; "recycled fallers clear their state" is only partly true — `o.fall` is cleared). Fix: reset `swaySpd`/`swayPh` in those spawns.

**N6 — `destroy()` teardown still incomplete: no scene geometry/material disposal.** game.js:109-124 handles rAF/hint/listeners/BGM/wind/popups/renderer-canvas but never disposes scene geometries/materials (`threeUtils.disposeGroup` exists, unused). Harmless for page-teardown; leaks GPU buffers if `Game` is re-instantiated. Also: feedback toast/flash timers (`feedback.js:11,16,30,31`) and the empty `popLayer` div (feedback.js:35-37) survive teardown. Fix: dispose per top-level child; add a `feedback.cleanup()` called from `destroy()`.

**N7 — `?pre` pre-sim lacks the mode guard its siblings have (debug-only).** `main.js:211` runs `game.update(1/60,false)` unguarded while `?t` (:44) and `?avastat` (:173) break when `mode !== 'playing'`. Both are inside the `if (qs.has('auto'))` block, so `?pre` alone never reaches it — but `?auto&t=<long>&pre=<N>` without `?god` can end the run during `?t`, after which `?pre` simulates a dead run. Fix: add the guard.

**N8 — `KeyP` bypasses the settings-open guard → modal stranded over live gameplay.** `input.js:39` intercepts only Enter/Escape while settings are open; `input.js:45` lets `KeyP` reach `togglePause()`, which resumes the run without closing the panel. Fix: include KeyP in the guard, or close settings in `togglePause()`'s resume branch.

**N9 — `audio.resume()` is only wired into `startRun`, not pause-resume or tab-show.** If the browser auto-suspends the AudioContext while the tab is hidden, unpausing schedules BGM against a frozen `currentTime`; notes can fire mis-timed/bunched on resume. Fix: call `audio.resume()` in `togglePause()`'s resume branch and on visibility-change-show.

**N10 — `setMuted()` discards the pause-duck level.** `audio.js:137-140` snaps `master.gain.value` to 0.5 even while paused (duck target 0.08), un-dudding the mix and jumping an in-progress ramp. Mostly inaudible (BGM stopped during pause) but a real state inconsistency. Fix: respect the current duck state.

**N11 — Sack spring state (`sleigh.sk`) is never reset between runs.** `reset()` restores materials/positions/rings but not `sleigh.sk` (`K.pvx/pvy/pws` keep the previous run's velocities, `K.init` stays true) → a stale-velocity spike (clamped ±90) injects a brief one-shot sack wobble after every restart. Fix: zero `sk` or set `init=false` in `reset()`.

**N12 — Sack acceleration mixes time bases.** `sleigh.js:188-194`: acceleration uses `h = min(dt, 1/30)` as denominator while smoothing `f` uses full `dt`; on frames slower than 30 fps the reaction is overestimated up to 1.5× (clamped), making the sack frame-rate-dependent on slow frames. Exact at 60 fps. Fix: divide by `dt` (or use `h` in `f`).

**N13 — Camera FOV is not restored on restart and freezes mid-kick on game-over.** `reset()` (game.js:243) restores `camera.position` but not `camera.fov`; `update()` stops in `over` mode, so a run ending while boosting (FOV≈71) or in slow-time (FOV≈57) freezes the kicked FOV on the over screen until ~0.5 s after the next `startRun()`. Fix: `camera.fov = 62; camera.updateProjectionMatrix()` in `reset()`.

**N14 — `addBipy` under-covers the octahedron equator.** `geometries.js:48,53,85` + `primitives.js:103-110`: equator radius `eq = 0.82·ex` vs actual vertices at `ex` → equatorial band gap ≈0.10-0.27 local (up to ~0.4 world on the scaled central shard), exceeding the documented "<0.15" deviation (primitives.js:8-9). Equator-band clips pass through. Fix: `eq = ex` (or 0.95·ex) or add equator spheres.

**N15 — `wsChain` capped at 320 silently truncates the mountain's collider chain.** `shipColliders.js:101,126`: the mountain variant's chain needs ~408 spheres (main cone ≈7 + peaks ≈16 + 35 flank pines × ~11) → last ~8 pines dropped. Those pines are exact-tested against ship spheres but never against ship/deer OBBs, so an OBB-only clip of a truncated flank pine misses. (Only the mountain reaches the cap; ridge ≈44.) Fix: raise the cap to ~448 or skip pine-trunk spheres in the chain.

**N16 — Pickup grabs sample only t=1 and t=0.5, not the full sub-stepped sweep.** `collectibles.js:139-140, 166-167` + `shipGrabHit` (shipColliders.js:201-231): at worst-case dt=0.05 + boost the two samples are ~7 u apart while grab radii sum to ≤~3.1 u → a present/power-up can be skipped between samples at 20 fps. Fine at 60 fps (spacing ≈2.3 u). Fix: reuse the obstacle sweep's subN sampling or sample t=1/0.75/0.5/0.25.

**N17 — Village house/church spheres under-cover the visuals.** `village.js:44-46, 63-65`: house sphere stack (r = 0.5w/0.42w/0.3w) leaves corner gaps up to 0.207w ≈ 0.8-1.7 u; church roof cone (circumradius 5) vs top collider r=2.5 leaves ~2.5 u uncovered. Corner/roof clips read as "flew through a house" — forgiveness, but inconsistent with the "honest" claim (village.js:8-9).

**N18 — Test-harness hygiene (four items).**
- `probe.js:237-238`: `names[]` has 9 entries but the sweep runs 15 variants — failure diagnostics mislabel vi≥7 (pass/fail logic still correct). Moot until M1 is fixed.
- `tests/serve.mjs:24`: traversal guard is a prefix check (`file.startsWith(root)` — a sibling dir named `sleigh-run-secret` would pass) and `.listen(port)` binds 0.0.0.0 (LAN-reachable). Low real-world risk for a local test server. Fix: `file === root || file.startsWith(root + path.sep)`; bind 127.0.0.1.
- `run-ctest.ps1` / `run-probe.ps1`: exit 0 regardless of whether a SUMMARY line appeared or any FAIL occurred — a crashed page yields an empty output file and silent "success" (this is how a broken harness can mask itself). Fix: require the SUMMARY line and zero FAIL; exit non-zero otherwise.
- CTEST state leaks between cases: `avalanche-exposure-trigger` (ctest.js:90-94) leaves `state.avNeed = 1.0` unrestored; `blizzard-wind` (:218-222) leaves blizzard weather running into later cases. Both benign today (same class as the documented invertY leak, whose fix **is** present and correct at ctest.js:200-206). Fix: reset both in `resetShip`.

### NIT

- **N19** — `toppleAmp` dead code (obstacles.js:19, 28, 308 — never read; the faller machine uses `o.fall.topple`).
- **N20** — Boulder-pool comment arithmetic wrong (config.js:13): "≤15 boulders each, 2×never starve" — actual max per trigger is 14 (avalanche.js:258), 2×14=28>24; the pool survives only because boulders despawn in ~2-3 s (avalanche.js:395) within the 8-15 s cooldown.
- **N21** — Spawner header comment says slices grow "~60% to ~75%" (spawner.js:7-8); actual 55%→70% (matches slice comment and GAMEPLAY_CHANGES §3).
- **N22** — Terrain comments overstate guarantees (terrain.js:24-26, 113-114): flatten ellipse can reach |x|≈48 vs ramp start 38 (cosmetic rim notch possible); `?town` comment (:19) says "every chunk" but the frontier gate still applies (~1500-2640 u actual spacing).
- **N23** — "D2" comment labels collide with the stability audit's D1-D6 (game.js:163, 478 use "D2" for ghost immunity).
- **N24** — Empty `if` branch (main.js:25-27) — all logic in the `else`.
- **N25** — Aurora texture `offset.x` grows unbounded (sky.js:79); harmless with RepeatWrapping; `% 1` would be tidier.
- **N26** — Snow Y-wrap one-sided (weather.js:91) — harmless while `fall > 0` always.
- **N27** — Score popups and wind audio animate during pause (game.js:790-791) — arguably intentional.
- **N28** — Rudolph nose mesh + glow sprite and rein lines are not ghosted during ghost flight (sleigh.js:93-98, 124, 213-219) — doc says "ghost material for new parts"; possibly intentional (nose stays lit) but undocumented.
- **N29** — Santa doesn't follow the sleigh's idle bob (sleigh.js:45-49, 183) — floats ±0.15 u relative to the seat; arguably intentional.
- **N30** — Rein tow-point anchor ignores shipGroup rotation (sleigh.js:138) — sub-unit cosmetic mismatch during hard bank/pitch.
- **N31** — primitives.js:77-79: 0.26 step floor leaves ~0.17 u lateral gaps at min-radius cone tips vs the documented "<0.15" deviation; sphere hits exact.
- **N32** — shipColliders.js:136: sweep samples both endpoints (t=1 first, then descending) — redundant t=0 sample when prev≈cur wastes a hull pass at low speed.
- **N33** — Weak CTEST case: `ghost-no-damage` (ctest.js:160-163) checks `lives === 9`, which `resetShip` guarantees — it passes even if `damage()` were entirely broken (other cases cover the damage-works side, so the suite isn't blind, but this case alone is weak).
- **N34** — run.mjs:164 "slice mix sums to 1" is not actually asserted (mixed slices bump 2 per slice); the per-bucket range checks are meaningful, just misnamed. Also run.mjs:171's mock `difficulty` is dead code — note the two divergent difficulty formulas (`game.js:99` /180 linear vs spawner /240 smoothstep) are **documented intentional design** (GAMEPLAY_CHANGES §3), not a defect.
- **N35** — `snowdrift-solid` (ctest.js:298-300) passes via hover-sink dynamics rather than a deliberate dive — tuning-sensitive criterion.

---

## 3. Corrections & withdrawn claims

- **Withdrawn — "`?pre` alone corrupts menu state"** (core audit): `?pre` lives inside the `if (qs.has('auto'))` block (main.js:37-222); unreachable without `?auto`. Residual issue is N7.
- **Withdrawn — "array-form Chrome arguments fail"**: the audit session's interactive `Start-Process -ArgumentList @(...)` calls failed with "Multiple targets" on Chrome 159, but the project's own `run-ctest.ps1`/`run-probe.ps1` work when invoked as documented (`pwsh -File …`) — verified twice (CTEST 52/52 both ways). Environment artifact of the audit harness, not a project defect.
- **Self-withrawn — `reset()` input-ordering fragility** (core audit): the contract holds on every current call path.
- **Corrected mid-audit — gameplay Finding 1** (falling tree): direction is randomized ~50/50 by the y-yaw rather than deterministically reversed (M2 uses the corrected version).
- **Design note, not a defect:** the dual difficulty formulas (game.js:99 linear /180 for speed/avalanches/gusts vs spawner /240 smoothstep for composition) are documented in GAMEPLAY_CHANGES §3.

---

## 4. Test-coverage assessment

**Covered well:** lifecycle guards, pause/resume, BGM cancellation, hint cleanup, sound persistence, restart resets, all 13 obstacle variants at 60 fps and worst-case dt=0.05 (boosted), village/avalanche-envelope/pickup collisions, slow-time collisions, power stacking/expiry, momentum/dive physics, spawner slice-mix distribution (30k slices at both extremes), settings validation, storage round-trips. The invertY state-leak fix is present and correct.

**Gaps (mapped to findings):**
1. No direction assertion for falling trees (M2 passes on magnitude alone).
2. Avalanche-escape contact-voiding never tested — CTEST runs with `godMode` (N3 invisible).
3. No test compares `probe.html`/`ctest-page.html` DOM against `index.html` — the drift that kills the probe (M1) is invisible to every suite; a "probe page has every dom.js id" check would catch it.
4. Post-menu `worldSpeed` cleanliness untested (N2) — `restart-resets-state` covers restart-from-over, not menu→run.
5. Gate × nova/blast interaction untested (N4).
6. Deer-only collision paths untested (M5) — all collision CTESTs place obstacles at ship-centre positions.
7. **All probe-only coverage is currently unreachable** (M1): loop guard, game-over idempotence, pause-elapsed-frozen, resume-no-teleport, hint-cleanup-menu, BGM restart-on-new-run, and every high-speed dt=0.05 sweep.
8. Untested behaviors: frost blast firing (F key), nova/life/x2 effects (only magnet+shield exercised), slow-time's 0.45× timescale itself, quality auto-detection, touch/mobile input, settings-button side effects (mute/quality/invertY effects, not just persistence), pause-screen buttons (resume/quit), reset-best button handler, key bindings beyond boost/right/down (left/up/P/M/F handlers), gift-type score variety beyond star/storm, combo timer decay + bestCombo tracking.

---

## 5. Documentation-claim verification (key claims)

| Claim | Verdict |
|---|---|
| D1 start() idempotent | HELD (game.js:804-809) |
| D2 pause freezes gameT | HELD (game.js:781) |
| D3 BGM tails cancelled | HELD (audio.js:49, 101-111; caveat: per-note gain nodes untracked, functionally benign) |
| D4 sound persisted | HELD (settings.js:18; CTEST passes) |
| D5 hint cleanup | HELD (gameOver/backToMenu/pause/destroy) |
| D6 destroy() complete | **PARTIAL** — rAF/timers/listeners/audio/renderer done; scene + feedback timers/popLayer missing (N6) |
| approach() frame-independent | HELD (utils.js:14-18) |
| sinkCap gate never raises vy | HELD (game.js:428-429) |
| Boost surge +30 decay 2.4/s | HELD (config.js:77-78) |
| subN = clamp(ceil(√maxD/1.7),1,6) | HELD as written — **VIOLATED in effect** for ship OBBs (M4: prev never populated) |
| Faller st 0/1 machine, release ≥40 u | HELD (triggerDist 44/48/40) |
| "Recycled fallers clear their state" | **PARTIAL** — `o.fall` cleared, `swayPh` not (N5) |
| Trees "topple toward the lane" | **VIOLATED** (M2) |
| "Head glances into the turn (±0.35 rad)" | **VIOLATED** (M7: inverted sign, max 0.28) |
| "Hitbox anchors unchanged, colliders hug the real parts exactly" | **VIOLATED for reindeer** (M6); HELD for sleigh/santa/sack |
| "Ghost material for new parts" | **PARTIAL** — all 6 deer parts + sack swapped; Rudolph nose/glow sprite + rein lines excluded (N28) |
| Passages ≥16 u gap | HELD (clear gap ≈16.9-20.9 u) |
| Sweep-ball phase randomised | HELD (obstacles.js:240) |
| Power stacking cap 18 s / expiry once | HELD (powerups.js; CTEST passes) |
| Scoring bonuses (close-call/skim/speed/escape mechanics) | HELD; escape voiding **PARTIAL** (N3) |
| "Bipy deviation <0.15" | **PARTIAL** — equator gap up to ~0.4 world on scaled variants (N14) |
| Weather mix calm 18→9% / blizzard 38→58% | HELD (weather.js:52-54) |
| Terrain chunk recycling / village disposal sound | HELD (terrain.js:108-111, 139-148, 151-160) |
| CTEST 50 / probe 25 / Node 21 | Node 21 HELD; CTEST **52** (N1); probe 25 scenarios exist but **procedure broken** (M1) |
| Sack sway "±0.5 rad" | **PARTIAL** — actual clamps ±0.42 roll / ±0.3 pitch |

---

## 6. Systems audited and found sound (summary)

- **Lifecycle:** idempotent start, paused-clock freeze, game-over idempotence, post-over damage guards, restart cleanliness (re-verified in code + CTEST/probe).
- **Physics primitives:** sphObbHit correct (local-space transform, clamping); distPointREV degenerate cases guarded; computeBound provably conservative (no broad-phase under-report); addRevSpheres/buildChain indexing sound; subN is a valid displacement lower bound.
- **Collider refresh ordering:** animation → `colliders.refresh()` → sweep → prev-copy — correct; no stale matrices; reset hygiene for sphere/deer buffers present (the OBB buffer is the exception, M4).
- **Pools & resources:** fixed-capacity pools everywhere; exhaustion guards graceful; terrain chunk ring recycles contiguously; village groups disposed on rebuild; InstancedMesh puff cap holds globally; no unbounded growth (beyond N25's texture offset).
- **State:** every `state.*` read exists in `createState()`; settings validation rejects junk; storage round-trips.
- **Weather/terrain:** regime weights sum to 1 at both extremes; heightAt finite and seam-continuous; snow particles bounded.
- **Ship animation:** gallop frequency/amplitude/bob/head-nod/rein-sag/sack-spring all match the documented tuning; diagonal gait correct; dt-independent smoothing throughout; no NaN paths; ghost/reset material contract holds for every mesh in `userData.meshes`.
- **Camera:** follow/shake/FOV exponential smoothing sound; shake doesn't accumulate; camFree only set by debug hooks.
- **UI:** all 45 dom.js ids exist in index.html; every JS-toggled class exists in CSS; listener bag complete; popup cap evicts oldest (newest safe); HUD throttle correct; settings persistence complete for all five rows.
- **Three.js r152 API usage:** no deprecated/misused calls found in any audited module.

---

## 7. Recommended fixes (prioritised)

**Collision correctness (affects gameplay fairness):**
1. **game.js:251/669** — add `col.shObbPrev.set(col.shObbCur)` (M4).
2. **game.js:566** — test deer broad-phase independently of the ship bound (M5).
3. **obstacles.js:220-222** — `lean = side`, drop/derive y-yaw; add direction-aware CTEST (M2).
4. **shipColliders.js deerObbDefs** — enlarge to cover animated excursions, after a visual confirm (M6).

**Test infrastructure:**
5. **probe.html** — add `heartPop`, `settingsScrim`, `setClose` (M1); then fix `run-*.ps1` to fail loudly on missing SUMMARY (N18).

**Input & state hygiene:**
6. **input.js:66-68** — reset keys/boost/touch on tab-hide (M3); include KeyP in the settings guard (N8).
7. **game.js reset()** — zero `worldSpeed` (N2), reset `sleigh.sk` (N11), restore `camera.fov` (N13).
8. **avalanche.js hit()** — set `avaEpHit` before immunity returns (N3).
9. **powerups.js shatterAround** — mark `o.gate.hit` (N4); reset `swayPh/swaySpd` in faller spawns (N5).

**Docs & polish:**
10. Update counts (52), bundle size (~624 KB), and the stale comments (N1, N19-N22); reconcile GAMEPLAY_CHANGES §8 vs §9.
11. Optional: feedback timer cleanup in destroy (N6), audio.resume wiring (N9), setMuted duck-awareness (N10), sack time-base (N12), pickup sweep sampling (N16), bipy equator (N14), wsChain cap (N15), serve.mjs binding (N18).

## 9. Fix log (2026-12-20 — applied after the audit)

Every finding was fixed except the four deliberate decisions listed at the end.
Files touched: `src/core/{game,config}.js`, `src/main.js`, `src/input/input.js`,
`src/player/{sleigh}.js`, `src/physics/{shipColliders,primitives}.js`,
`src/gameplay/{obstacles,collectibles,powerups,spawner}.js`,
`src/hazards/avalanche.js`, `src/audio/audio.js`, `src/ui/feedback.js`,
`src/world/{sky,weather,terrain,village}.js`, `src/tests/ctest.js`,
`tests/{probe.js,run.mjs,serve.mjs,run-ctest.ps1,run-probe.ps1}`, `probe.html`,
`README.md`, `GAMEPLAY_CHANGES.md`, `STABILITY_REPORT.md`.

**MAJOR — all fixed:**
- **M1** `probe.html`: added `heartPop`, `settingsScrim`, `setClose` (mirroring `ctest-page.html`). Probe boots; 25/25 verified after the fix.
- **M2** `obstacles.js spawnFallTree`: `lean = side`, random y-yaw dropped (the pine is rotationally symmetric). The CTEST `falling-tree-topple` case now uses the real spawn and asserts **direction** (signed `rotation.z > 0.7` for a +x-flank tree), not magnitude.
- **M3** `input.js`: shared `resetInput()` called from both the blur and visibilitychange guards; audio context resumed when the tab becomes visible.
- **M4** `shObbPrev` now seeded in `reset()`, copied at the frame tail (`game.js`), and mirrored in the CTEST/probe `resetShip` hygiene. Ship-OBB sweeps interpolate from the true previous transform.
- **M5** `game.js`: deer broad-phase runs independently of the ship bound test — deer-only hits on large obstacles are no longer dropped.
- **M6** `shipColliders.js deerObbDefs`: enlarged to the measured animated excursions (body hx 0.75 / hy 1.45 / hz 1.7; head y 3.2 / z −2.0 / hy 1.7 / hz 1.3). *Visual confirmation of the new hulls is still recommended.*
- **M7** `sleigh.js`: head glance negated (heads now point into the turn) at the documented 0.35 gain.

**MINOR — all fixed:** N1 docs updated (README counts/size, dated addenda on GAMEPLAY_CHANGES/STABILITY_REPORT, `ctest.js` "37"→"32" comment); N2 `worldSpeed = 0` in `reset()`; N3 `avaEpHit` set on any contact before the immunity returns (god mode exempt, so debug/CTEST runs are unaffected); N4 `o.gate.hit = true` when `shatterAround` destroys gate walls; N5 `swaySpd`/`swayPh` reset in every `swayAmp = 0` spawn; N6 `destroy()` disposes scene geometries/materials/maps + new `feedback.cleanup()` (toast/flash timers + popup layer); N7 `?pre` mode guard; N8 `KeyP` inside the settings-open guard; N9 `audio.resume()` on unpause and tab-show; N10 `setMuted` duck-aware smooth ramp; N11 `sleigh.sk` zeroed in `reset()`; N12 sack acceleration divided by true `dt`; N13 `camera.fov` restored in `reset()`; N14 `addBipy` equator = full half-extent; N15 `wsChain` cap 320→448; N16 pickup grabs sampled at 0.25 steps; N17 village collider comment aligned to actual behaviour (see decisions below); N18 probe `names[]` covers all 15 variants, `serve.mjs` exact-prefix guard + 127.0.0.1 bind, ps1 runners throw when the SUMMARY line is missing or any case FAILs, CTEST `resetShip` resets `avNeed` + weather.

**NIT — all fixed:** N19 `toppleAmp` dead code removed; N20 boulder-pool comment arithmetic corrected; N21 spawner header 55%→70%; N22 terrain flatten/`?town` comments corrected; N23 "D2" comment labels de-collided; N24 empty `if` inverted; N25 aurora offset wrapped `% 1`; N26 snow Y-wrap made symmetric; N28 Rudolph nose + glow join the ghost material swap; N29 Santa rides the sleigh idle bob; N30 rein tow point rotated by the ship quaternion; N33 `ghost-no-damage` gained a positive control (a non-ghost `damage()` must subtract a life); N34 dead `difficulty` mock removed, test renamed to what it asserts.

**Deliberately unchanged (documented decisions):**
- **N27** popups/wind animating during pause — the original design comment says "popups animate in every mode"; left as intentional.
- **N31** primitives 0.26 step floor — sphere hits are exact; reducing the floor costs per-frame sphere count for a marginal tip-coverage gain.
- **N32** redundant t=0 sweep sample — it covers obstacle motion between frames (obstacles move independently of the ship), so it is not strictly redundant.
- **N35** `snowdrift-solid` sink-based hit — passes empirically; a forced dive overshoots the mound (the ship descends past it during the 70-unit approach), so the delicate sink mechanism is the reliable one and was kept.
- **N17 radius choice** — village collider radii unchanged: corner-honest spheres (0.707w) would shrink settlement lanes to ~0.5 u at minimum placement spacing, effectively walling villages off. The comment now documents the corner forgiveness instead.

*The temporary probe.html repair used to confirm M1 during the audit was restored byte-identical; the M1 fix above is the permanent version of it.*

---

## 10. Post-fix verification (2026-12-20)

Everything was re-run after the fixes were applied:

- `node tests/run.mjs` → **21/21 pass** (the spawner test now carries the name of what it asserts).
- CTEST via `tests/run-ctest.ps1` (headless Chrome 159) → **52/52 pass**, runner exit 0 — including the two strengthened cases: `ghost-no-damage` (now with a positive control: a non-ghost `damage()` must subtract a life) and `falling-tree-topple` (now via the real spawn, asserting the topple **direction**, not magnitude).
- Stability probe via `tests/run-probe.ps1` → **25/25 pass**, runner exit 0 — the probe boots again with the repaired `probe.html` (M1).
- `vite build` → OK, **625.76 KB** bundle (gzip 170.15 KB); the known harmless 500 kB chunk warning.
- The fail-loud runner logic was itself debugged during verification: `-match '\bFAIL\b'` was case-insensitive and tripped on the summary's own `fail=0`; switched to case-sensitive `-cmatch` in both runners, then re-verified (exit 0, clean summaries).