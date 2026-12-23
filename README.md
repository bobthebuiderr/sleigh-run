# Sleigh Run — multi-file Vite project

An infinite festive night flight over moonlit mountains: dodge ice shards, rocks,
icicles, spinning mines and avalanche clusters; grab presents and power-ups;
trigger (or survive) avalanches. This directory is the restructured ES-module
project of the original single-file game `sleigh_game.html` (kept untouched as
`legacy/sleigh_game.html`).

**Gameplay improvement pass (2026-12-19):** flight physics now use an
acceleration-limited momentum model, the reindeer team animates a speed-scaled
gallop with reactive harness/sack, six new hazards (falling icicles, toppling
pines, sweeping snowballs, ice-wall passages, snowdrifts, peak debris) join the
rotation on an S-curved difficulty ramp, scoring rewards speed/skim depth/
avalanche escapes, and power-ups gained stacking caps + activation/expiry
feedback. See **`GAMEPLAY_CHANGES.md`** for the full change log, balancing
rationale and test results. The original arcade identity is preserved: the
avalanche system keeps its pooled-cloud + `InstancedMesh` design, the collision
engine's primitive set is unchanged, and terrain/village/audio/UI/settings are
untouched.

**Avalanche defining-feature pass (2026-12-20):** the avalanche system became
one of the game's defining features — a four-phase lifecycle (release → flow →
runout → settle) with a rooted slab joined to the slope, a dense leading edge,
a powder crown and trailing plume; small/medium/large × steady/fast/longrun
variety profiles; a three-level escalating warning (snowfall, harmless
preliminary slides, directional toasts, rumble SFX + looping bed); runout snow
deposits, boulder bounce-and-rest debris and knocked-down hazards; source-aware
damage and lost-present feedback, scaled escape rewards, fog/snow visibility
reduction and flow-path storm-charged gifts. All original mechanics and the
pooled/`InstancedMesh` performance design are preserved. See
**`AVALANCHE_CHANGES.md`** for the full change log.

**Environment pass (2026-12-21):** procedural world generation and visual
presentation overhaul — region-varied mountain shapes (height bands, spire-vs-
dome spikiness, rotated ridgelines, valley notches), frozen-lake basins,
snowdrift mounds and slope-driven exposed-rock colouring; four instanced pine
variants plus snow-covered rocks, ice formations, fallen trees, snowbanks,
mountain caves and snow-covered bridges; wind-driven ground snow and a low-
flight powder wake; shader-driven aurora curtains, a horizon haze band and
weather-coherent fog/light; lived-in villages (varied roofs, fences, street
lamps, chimney smoke, flickering windows, pathways, church bells, decorations);
and nine occasional environmental events (blizzard surge, crosswind, icicle
fall, tree cascade, small avalanche, frozen lake, breaking ice bridge, dense
forest, mountain pass) on a fair warn→active→end lifecycle with toast + HUD
chip + audio tells. The low-poly identity, the chunk-recycling system, the
collision contract and the arcade feel are all preserved. See
**`ENVIRONMENT_CHANGES.md`** for the full change log, fairness rationale and
test results.

**Audio / UI / accessibility polish pass (2026-12-23):** the WebAudio system was
rebuilt around a master/music/sfx bus mixer with contextual layers — speed- and
weather-scaled wind, a blizzard howl, a low-flight runner hiss, gallop-scaled
reindeer hoofbeats, distance-attenuated church bells, ice cracks over frozen
lakes, tree snaps, boulder impact thuds and per-power activation motifs — with
per-key throttles so rapid events never stack, and Master/Music/SFX volume
sliders that persist. The menu became a centered card with a gold-gradient
wordmark and device-aware onboarding (the old "keyboard required" claim is
gone; touch players get gestures + dedicated BOOST/❄ buttons), the HUD gained
text readouts (boost %, blast READY/countdown, hearts count) so nothing critical
is colour-only, the game-over screen groups the run summary with a NEW RECORD
badge and an obstacles-avoided stat, and settings gained an accessibility
section: reduced screen shake / particles / flashing, larger UI, high-contrast
HUD and control sensitivity. See **`POLISH_CHANGES.md`** for the full change
log, test evidence and the three stale-fixture repairs.

## Commands

```bash
npm install        # install three@0.152.2 + vite (local dependency, no CDN)
npm run dev        # dev server at http://localhost:5173
npm run build      # production build into dist/
npm run preview    # serve the production build (http://localhost:4173)
npm test           # Node unit tests for the pure-logic modules (27 assertions)
```

The in-browser regression suite (CTEST, 74 cases) runs headlessly:

```
npm run preview
# then open  http://localhost:4173/?auto&god&ctest
# console prints one line per case plus "CTEST SUMMARY pass=74 fail=0"
```

It can also run against the ES-module sources without a bundler, using the
source-served CTEST page (same pattern as the probe):

```
node tests/serve.mjs 8123          # serves the project root at :8123
# then:  pwsh -File tests/run-ctest.ps1 -Url http://localhost:8123/tests/ctest-page.html?auto&god&ctest -Tag run -Out <path>\ctest.txt
# console prints one line per case plus "CTEST SUMMARY pass=74 fail=0"
```

The stability probe (25 scenarios: lifecycle, pause/resume, audio tail,
high-speed collision sweeps) runs against the ES-module sources without a
bundler — a zero-dependency static server plus a probe page with an import map:

```
node tests/serve.mjs 8123          # serves the project root at :8123
# then:  pwsh -File tests/run-probe.ps1 -Url http://localhost:8123/probe.html
#        -Tag run -Out <path>\probe.txt -BudgetMs 30000
# console prints one line per scenario plus "PROBE SUMMARY pass=25 fail=0"
```

The probe page (`probe.html`) mirrors the game DOM, maps `three` to the local
npm build, and instruments `AudioContext.createOscillator` so BGM tails can be
measured. It changes no gameplay and is not linked from the game shell.

## Directory layout

```
sleigh-run/
├── index.html               minimal shell: verbatim DOM ids + module entry
├── package.json             three@0.152.2, vite ^5.4.11, type: module
├── vite.config.js           base './', es2020 target, port 5173
├── styles/
│   ├── base.css             reset, HUD, meters, chips, toast, hint, combo bar
│   ├── screens.css          start / over / pause / settings overlays + menu snow
│   └── effects.css          damage flash, slow-time tint, error banner
├── src/
│   ├── main.js              boot: error banner, URL debug hooks, single Game
│   ├── core/
│   │   ├── config.js        constants: chunk/pool caps, weather regimes, gift &
│   │   │                    power tables, colours, BGM phrase, storage keys
│   │   ├── utils.js         clamp/lerp/rand/smoothstep/fmtTime/hash2/noise2/cssHex
│   │   ├── threeUtils.js    matrix + vertex-coloured geometry merge helpers
│   │   ├── state.js         createState() — the exact original run-state object
│   │   ├── storage.js       localStorage wrapper w/ memory fallback, best/settings/lifetime
│   │   └── game.js          Game class: lifecycle, damage, update(), the single loop
│   ├── world/
│   │   ├── materials.js     shared materials (terrain/town/player/obstacle/gift)
│   │   ├── pines.js         5-part pine geometry singleton
│   │   ├── sky.js           sky shader, stars, moon, aurora planes, lights
│   │   ├── terrain.js       chunk recycling, heightAt, side mountains, villages
│   │   ├── village.js       house/church layouts, lanterns, snowmen, colliders
│   │   └── weather.js       regime lerp, snow particles, wind, fog
│   ├── player/
│   │   ├── models.js        sleigh + reindeer geometry (Rudolph nose glow)
│   │   ├── sleigh.js        ship group, shield/magnet rings, deer motion, ghosts
│   │   └── camera.js        follow camera, shake, boost/slow FOV
│   ├── gameplay/
│   │   ├── geometries.js    obstacle variants, ridge, mountain, gifts, power-ups
│   │   ├── obstacles.js     64-mesh pool, spawn shapes, gates, swarms, ridges
│   │   ├── collectibles.js  present/power pools, magnet pull, grab sweeps
│   │   ├── scoring.js       combo scoring, storm ×3, gift log, milestones
│   │   ├── powerups.js      power application, shatter rings, frost nova/blast
│   │   └── spawner.js       frontier walk, difficulty ramp, slice dispatcher
│   ├── hazards/
│   │   └── avalanche.js     boulder pool, lost-gift cascade, pooled powder
│   │                        clouds (PUFF_CAP=1800, CLOUD_N=10, InstancedMesh),
│   │                        four-phase lifecycle (release/flow/runout/settle),
│   │                        size+flow variety profiles, escalating warnings,
│   │                        runout deposits, boulder bounce/rest, exposure
│   │                        triggers, hazard envelopes
│   ├── physics/
│   │   ├── primitives.js    exact spheres / solids of revolution / OBB tests
│   │   └── shipColliders.js 5 ship OBBs + 6 spheres, 2 deer OBBs each, masks
│   ├── effects/
│   │   ├── textures.js      soft-disc + glow sprite textures, aurora texture
│   │   ├── particles.js     trail/spark/firework systems + aurora ribbon
│   │   └── shockwave.js     expanding ring for nova/blast
│   ├── audio/audio.js       master/music/sfx buses, contextual beds + SFX,
│   │                        jingle BGM scheduler, throttles, ducking/mixing
│   ├── ui/
│   │   ├── dom.js           element refs + listener bag (clean teardown)
│   │   ├── hud.js           throttled HUD update
│   │   ├── feedback.js      toast, damage flash, floating score popups
│   │   ├── screens.js       start/over/pause overlays + end-screen stats
│   │   └── settings.js      settings rows (audio sliders, accessibility
│   │                        toggles) + persistence
│   ├── input/input.js       keyboard, blur/visibility guards, touch controls
│   └── tests/ctest.js       the 74-case in-browser regression suite
├── tests/run.mjs            Node unit tests (utils, primitives, storage, spawner mix)
├── tests/serve.mjs          zero-dependency static server for headless probes
├── tests/probe.js           25-scenario stability probe (lifecycle + collisions)
├── tests/run-probe.ps1      headless Chrome runner for the probe page
├── tests/ctest-page.html    source-served CTEST page (game DOM + three import map)
├── tests/run-ctest.ps1      headless Chrome runner for the CTEST page
└── probe.html               probe page: game DOM + three import map + osc meter
```

## Architecture notes

- **One central instance.** `src/core/game.js` owns the renderer/scene/camera,
  run state, every system and the single `requestAnimationFrame` loop. Systems
  are factory functions `createX(game)` created once in dependency order;
  cross-system access goes through the `game` object (e.g. `game.terrain.heightAt`),
  so there are **no circular imports and no uncontrolled globals**.
- **Dependency injection where it matters.** `village` receives `heightAt`;
  `weather.updateSnow(dt, ts, gameT, shipPos)` receives the ship position;
  `sky.update(dt, gameT, weatherCur, isCalm)` receives the weather state.
- **Module singletons** for geometry/texture resources (tree geo, star geo,
  heart geo, obstacle variants, gift/power geos & mats, soft/glow textures)
  so pools share them exactly once.
- **Listeners registered once** through a listener bag (`ui/dom.js`), removed
  together by `Game.destroy()`.
- **Collision system unchanged:** exact convex primitives (spheres + solids of
  revolution), ship = 5 OBBs + 6 spheres, deer = 2 OBBs each, mask bits
  0/1/2 for sleigh/left/right reindeer, sub-stepped sweep
  `subN = clamp(ceil(sqrt(maxD)/1.7), 1, 6)`.
- **Avalanche (defining-feature pass):** pooled flow heads (`CLOUD_N=10`)
  streaming puffs into one `InstancedMesh` (`PUFF_CAP=1800`), boulder pool 24,
  lost-gift pool 15, forward exposure windows (mountains 25–200 units ahead,
  lateral < 60) — all preserved. Each flow runs a four-phase lifecycle
  (release → flow → runout → settle) with a rooted slab joined to the slope, a
  dense leading edge, a powder crown and trailing plume; `AVA_SIZES` ×
  `AVA_FLOWS` profiles add small/medium/large and steady/fast/longrun variety;
  runout deposits (pool 48), warning snowfall (pool 110) and boulder
  bounce-and-rest debris are fixed pools with no per-frame allocation.

## Debug / test URL hooks (all preserved from the original)

`?auto` auto-start · `?god` invulnerable · `?town` force villages · `?calm`
calm weather · `?t=SEC` pre-simulate seconds · `?stats` log run stats ·
`?ridge` / `?mtn` (+`?rx=X`) spawn ridge/mountain · `?fx=<power>` apply a
power-up · `?blast` frost blast · `?ctest` run the regression suite ·
`?mdbg=basic|terrain` mountain material debug · `?mview` freeze camera on a
mountain · `?showobs` showcase all obstacle variants (framing widened to fit the
13-variant roster) · `?ava` forced
avalanche · `?sideava` forced side avalanche · `?glide` empty-boost glide ·
`?avashot` / `?sideavashot` frozen-ship avalanche photos · `?giftfall` lost
present cascade photo · `?avastat=N` pre-sim N frames + log spawn counts ·
`?storm` storm-charged gifts · `?novastat` nova shatter counts · `?diag`
geometry diagnostics · `?pre=N` pre-sim frames · `?tview=idx` aerial town view ·
`?over` force game-over screen.

Two additional **test-only** screen hooks were added for headless verification
of screens that previously required a click: `?pause` (open the pause overlay)
and `?settings` (open the settings panel). They do nothing without the query
string and change no gameplay.

Two more **test-only** hooks came with the polish pass: `?touchui` (force the
touch-control layout for visual checks) and `?a11y` (force larger UI +
high-contrast HUD + reduced flashing). Both are inert without the query string.

## Verification performed

- `npm test`: **27/27** Node assertions pass (utils incl. `approach`, collision
  primitives, storage incl. the polish-pass settings validation, FLIGHT/
  POWER_BALANCE sanity, the `AVA_SIZES`/`AVA_FLOWS` variety-table invariants,
  spawner slice-mix distribution over 30 k slices at both difficulty extremes).
- CTEST in headless Chrome: **74/74 PASS** — the original cases plus the
  avalanche defining-feature pack and the 8 polish-pass cases (settings
  persistence, obstacles-avoided, HUD readouts, over-summary records,
  device-aware onboarding, touch boost button, audio mixing buses, keyboard
  events), no uncaught errors. Three stale lake-era fixtures were repaired
  (see `POLISH_CHANGES.md` §9).
- Stability probe (headless Chrome, source-served): **25/25 PASS** — loop guard,
  pause clock freeze, resume continuity, game-over idempotence, sound persistence,
  hint cleanup, BGM cancellation, restart cleanliness, and high-speed collision
  sweeps (all 13 obstacle variants + ridge + mountain + village + avalanche
  envelope + pickups at both 60 fps and the worst-case dt=0.05 clamp, boosted).
- Production build: `vite build` ok (605 KB bundle; the 500 kB chunk warning is
  the known harmless three.js size).
- Visual checks (headless Chrome + SwiftShader): `.shots/showobs2.png` (all 13
  obstacle variants), `.shots/flight.png` (team/reins/sack/snow trail),
  `.shots/boost.png` (aurora ribbon, deer sparks, GLIDE chip). Avalanche pass:
  `.shots/ava-release.png` / `ava-cone2.png` (powder column joined to the slope,
  dense mass cascading down the cone with storm gifts in the debris) and
  `ava-side.png` (side-avalanche runout deposits + resting boulders).
- Gameplay-pass details, balancing rationale and the two test-found defects:
  see `GAMEPLAY_CHANGES.md`. Avalanche defining-feature details: see
  `AVALANCHE_CHANGES.md`.
- Avalanche pacing probes (90 s pre-sim): cruise `?auto&god&avastat=5400` →
  `spawned=0`; boost `?auto&god&glide&avastat=5400` → `spawned=5–7, rolled≈52–90`
  (unseeded RNG varies run to run — the invariant "cruise never triggers, boost
  triggers often" holds).
- Screenshots (1280×720, headless Chrome + SwiftShader): menu, gameplay HUD +
  sleigh + valley + presents, avalanche powder cloud mid-flow, pause overlay,
  settings panel, game-over screen — all render correctly (`.shots/`).
  Polish pass (1600×900, `tests/shots/polish-2026-12-23/`): menu, settings,
  in-game HUD, game over, pause, touch HUD (desktop + 500 px mobile) and the
  larger-UI/high-contrast HUD.
- `sleigh_game.html` verified byte-identical to `sleigh_game.backup.html`
  (SHA-256 `670CB469…34FC`); the original was never modified.

## Stability audit (2026-12-19)

A full stability/reliability audit was run over the modularised project — see
`STABILITY_REPORT.md` for the complete defect list, fixes, and test evidence.
Summary of the six confirmed defects fixed:

1. **Duplicate animation loop** — `Game.start()` was unguarded; a second call
   spawned a second rAF chain. Now idempotent (`running`/`rafId` guard).
2. **Pause advanced the animation clock** — `gameT` kept ticking while paused,
   teleporting every gameT-driven position (obstacle sway jumped ~3 units) on
   resume. The clock now freezes in `paused` mode.
3. **BGM tail never cancelled** — each jingle phrase pre-schedules ~12 s of
   oscillators; `stopBgm()` only cleared the reschedule timer, so the jingle
   kept ringing after game-over (309 pending oscillators measured) and overlapped
   the fresh phrase after pause→resume. BGM notes are now tracked and cancelled.
4. **Sound setting not persisted** — the sound button / M key toggled audio
   without `saveSettings()`. Now persists like every other row.
5. **Hint strip lingered** — the takeoff hint stayed visible over the game-over
   and menu screens when a run ended within its 6 s window. Now cleared on
   game-over, pause, and back-to-menu.
6. **Incomplete `destroy()` teardown** — no rAF cancel, no renderer/canvas
   disposal, wind loop ran forever. Teardown now cancels the loop, stops BGM +
   wind, clears popups/hint, removes listeners, and disposes the renderer.

No gameplay was redesigned; collision behaviour, pool sizes, and all original
features are unchanged (the 32 original CTEST cases pass untouched).

## Code audit (2026-12-20)

A full code audit was run over the modularised project — see `AUDIT_REPORT.md`
for the complete defect list (7 MAJOR / 16 MINOR / ~15 NIT), the verified test
baseline, and the fix log. All findings were fixed except three deliberate
decisions (documented in the report): the village collider corner forgiveness
(comment aligned to behaviour), pause-time popup/wind animation (intentional),
and the low-speed redundant sweep sample (kept for obstacle-motion coverage).

## Known problems / notes

- The production JS bundle is ~624 KB (three.js) — Vite warns about the 500 kB
  chunk limit; harmless for a local game, code-splitting was deliberately not
  added (behaviour preservation first).
- On some Windows setups `npm run build` can fail with
  `remove …\Temp\esbuild-…: Access is denied` (esbuild temp-dir cleanup).
  Workaround used here: point `TMP`/`TEMP` at a writable directory before
  building. Not a project defect.
- `npm.ps1` may fail under confined shells with a named-pipe denial; invoke
  npm via `node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js"` instead.
- The original's CDN fallback for three.js was replaced by the local npm
  dependency (required for Vite); offline play works because three is bundled.
