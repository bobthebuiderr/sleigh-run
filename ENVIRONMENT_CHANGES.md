# Sleigh Run — Environment Pass (2026-12-21)

Procedural world generation and visual presentation overhaul: varied terrain,
instanced environmental detail, richer snow, coherent night atmosphere, lived-in
villages and occasional environmental events — all inside the existing
low-poly winter identity, all on bounded pools, and all without touching the
collision contract, the chunk-recycling system or the arcade feel.

Design rules followed throughout:

- **Low-poly identity preserved.** Every new asset is a merge of the game's
  existing palette primitives (cones, icosahedra, octahedra, boxes, prisms)
  with the existing snow/rock/ice/wood palette. No realistic assets.
- **Object reuse + instancing.** Shared geometries are module singletons built
  once and reused by every chunk; per-chunk detail lives in bounded
  `InstancedMesh` pools rebuilt with the chunk; particles are capped ring
  buffers; nothing allocates per frame.
- **Contract preservation.** `terrain.heightAt()` remains the single height
  source and a pure function of `(x, z)` (+ the town list); village collider
  sphere stacks, mountain-crash geometry, obstacle seating and avalanche flows
  all keep working unchanged (verified by the existing 62-case CTEST suite,
  extended to 66).

---

## 1. Terrain (`src/world/terrain.js`, `src/core/utils.js`)

The height field was rebuilt around region-varied mountain characters instead
of one repeated noise bump:

- **Region characters** — three slow noises pick each mountain region's height
  band (16–60), spire-vs-dome spikiness (`fbm^sharp`, sharp 1.2→4.0) and the
  ridgeline axis angle. Silhouettes therefore change region to region: rounded
  domes, sharp spires, stepped ridgelines and gentle meadow flanks coexist.
- **Ridgelines** — `ridged2b()` (two ridged octaves, `utils.js`) rotated by the
  region angle builds crest lines with sub-peaks.
- **Valleys & passes** — a wide notch noise subtracts from the ridge field,
  carving gaps and mountain passes through the flank mass.
- **Slopes** — a slope-noise multiplier makes some flanks steep cliffs and
  others gentle benches; finite-difference slope then drives exposed rock in
  the vertex colouring (steep sheds snow, gentle benches stay white).
- **Snow-covered peaks / exposed rock** — a noise-driven snowline (46±24) with
  ragged snow patches above it, plus slope-driven rock bands; the palette
  matches the flying-mountain `rocky()` colouring exactly.
- **Snowdrifts** — wind-built mounds (fbm, strongest along the valley edges)
  added to the height field and highlighted brighter in the colouring.
- **Frozen lakes** — `terrain.lakeAt(x, z)` shallow ice pans on the inner
  valley floor (flat, ~2.4–3.2 high, kept above the scrape contract); ice-blue
  vertex colour, ice formations on the rims, bridges spanning real lakes.
- **Terrain transitions** — the 38→120 ramp is unchanged, so the valley-floor
  contract holds: floor ≈0–12 inside |x|≈38, village rim (<|48|) low, flanks
  rise steeply past |x|≈60 with a guaranteed `+side*14` mass keeping the
  mountain-crash rule alive (asserted in Node tests at the CTEST point).

Chunk recycling is untouched: `rebuildChunk` still recomputes every vertex from
`heightAt`, and because the field is deterministic, recycling is byte-identical
for a given `(x, z)` (asserted: `chunk-recycle-stability`, 60 s of flight,
bounded towns/scene children, finite heights, chunks actually recycle).

New noise helpers in `utils.js`: `fbm2`, `ridged2`, `ridged2b` — pure,
deterministic, cheap enough for per-vertex use.

## 2. Environmental detail (`src/world/props.js`, `src/world/pines.js`)

- **Pine variants** — the single hillside pine became a family of four
  (`treeGeos`): classic, stocky spruce, snow-laden, spire. All carry a snow
  base mound so trees sit *in* the snow. `pineParts()` keeps its original
  signature/palette, so ridges and flying mountains still build on it.
- **Instanced detail per chunk** — snow-covered rocks, ice formations, fallen
  trees and snowbanks in bounded `InstancedMesh` pools (64/48/20/80), seated by
  rejection sampling on `heightAt`/`inTown`/`lakeAt`, frustum-culled with
  instance-aware bounding spheres recomputed on every rebuild.
- **Forest density noise** — tree seating skips a slow density noise's low
  areas, so clearings and dense stands alternate along the lane.
- **Mountain caves** — rare dark tunnel mouths with snow arches and drifted
  shelves, seated on flanks and aimed at the valley.
- **Snow-covered bridges** — wooden decks with snow-topped rails and ice piers,
  placed only across real frozen lakes.
- **Rare props are merged per chunk** into one disposable geometry
  (`mergeGeos` with `c: null` preserves baked per-part colours), so chunk
  recycling disposes safely without touching the shared singletons.
- **None of these carry colliders** — visual detail only, exactly like the
  original hillside trees; collision behaviour is unchanged.

## 3. Snow (`src/world/weather.js`, `src/effects/particles.js`, `src/core/game.js`)

- **Wind-driven ground snow** — a second capped Points layer (700) that hugs the
  terrain: each flake settles toward a ground height re-sampled only when it
  wraps (bounded `heightAt` cost), blows with the wind and fades in with the
  regime's wind strength.
- **Powder wake on low passes** — a new `powderSys` (180 soft, slow-settling
  puffs) emits under the runners when flying below 8 units: a convincing
  powder cloud behind low flight, cheap simulation.
- **Snow trails** — the original runner spray is kept and reinforced by the
  powder layer; boost still streams teal sparks and the aurora ribbon.
- **Snow accumulation around objects** — snow base mounds on every tree
  variant, snow caps on rocks/lamps/fences/chimneys, snow skirts at house
  walls, snow ridges on fallen trunks, snow shelves on gable eaves.
- **Surface variation** — per-vertex sparkle jitter and drift highlights stop
  the snowfield reading flat; lake ice reads distinctly blue.

## 4. Lighting & atmosphere (`src/world/sky.js`, `src/world/weather.js`, `src/core/config.js`)

- **Aurora borealis** — the three offset canvas textures became five
  `ShaderMaterial` curtains: vertex waves sway each ribbon, fragment bands
  shimmer at per-curtain speeds, colours pair green/teal, cyan/blue, violet,
  green and a rare pink. Natural movement and variation; opacity still follows
  the weather regime and the F8 calm-night pulse.
- **Fog & distant haze** — each regime carries a fog colour (calm deep blue →
  blizzard grey-blue); `scene.fog.color` lerps with the regime and a horizon
  haze band (open cylinder, vertical gradient) sits behind the mountains so
  distant flanks melt into the fog. The sky dome horizon lerps toward the fog
  colour, so sky/fog/haze always agree.
- **Coherent lighting across weather** — regimes carry `hemi`/`moon` values:
  blizzards diffuse the moon (2.2→1.6) but lift the hemisphere fill (1.15→1.55)
  so snow never goes black; a faint cool rim light keeps slope form under the
  moon. Asserted in Node tests.
- **Moonlight** — moon + glow kept; glow opacity now scales with moon strength.

## 5. Villages (`src/world/village.js`, `src/world/materials.js`)

Collision contract preserved byte-for-byte: house/church sphere stacks at face
height, 0.75·w placement margin, decorative props without colliders.

- **Varied buildings** — rectangular footprints (w × d), two-storey bodies with
  a storey band, doors, snow skirts.
- **Roof designs** — snow pyramid (aspect-scaled), snow gable (triangular prism
  with ridge along the depth + eave board), shelf-eave (low pyramid + wide
  snow shelf).
- **Snow-covered fences** — posts + snow-topped rails inside the village rim.
- **Street lamps** — posts with candle heads, snow caps and additive halo
  sprites (shared halo material; `disposeGroup` now skips sprites so the
  shared sprite geometry is never disposed).
- **Chimney smoke** — capped pooled Points (96), world-space, wind-drifted,
  emitted while a village is near the lane; dead puffs are parked below the
  world (NormalBlending would otherwise show black dots).
- **Animated windows** — a dedicated `townWindowMat` breathes with a gentle
  candle flicker.
- **Village pathways** — packed-snow lanes (plus a spur on crossroads layouts).
- **Church bells** — belfry with a glowing bell; the game loop chimes a distant
  bell when flying past a settlement, cooldown-limited (10–18 s).
- **Decorations** — ornamental pines with gift-light ornaments, crates and
  barrels, snowmen with scarves and size variation, kept lantern ring.
- **Fourth layout** — crossroads (lane + spur) joins hamlets / street rows /
  church ring.

## 6. Environmental events (`src/world/events.js`, `src/core/config.js`)

Occasional run-breakers, every one on a fair lifecycle: **WARN** (toast +
persistent HUD chip + audio tell) → **ACTIVE** → **END** (full teardown).
Gates: first event no earlier than 20 s + `minD·220` s elapsed; never
back-to-back repeats; never inside villages; every hazard volley keeps a
guaranteed gap column.

| Event | Effect | Fairness |
|---|---|---|
| 🌨️ BLIZZARD SURGE | forces the blizzard regime for its duration | rotation resumes after |
| 💨 CROSSWIND | directional push on the team + wind snow | ramped in, signposted |
| 🧊 ICICLE FALL | staggered falling-icicle volley | clear gap column kept |
| 🌲 TREE CASCADE | toppling pines from one flank | clear on the other flank |
| 🌨️ AVALANCHE | bounded small flow via the avalanche system | its own escalating warning |
| ❄️ FROZEN LAKE | cosmetic shimmer over a lake ahead | no danger |
| 🧊 BREAKING ICE BRIDGE | three ice slabs that break and fall on approach | break gap kept; crack tell |
| 🌲 DENSE FOREST | visual pine wall ahead | flyable corridor; trees never collide |
| ⛰️ MOUNTAIN PASS | frames a terrain notch with two ice markers | the gap *is* the notch |

Audio tells: `gust` (wind events), `creak` (falling hazards), `crack` (ice),
`rumble` (avalanche, via the existing escalation), `chime` (cosmetic events).
HUD: the event label stays pinned on the chip row through warn + active.

## 7. Visual consistency

All additions use the existing palette primitives and flat-shaded Phong/Basic
materials; new debug rigs (`?vview`, `?lowfly`, `?event=`, `?weather=`) reuse
the existing inspection-camera pattern. Screenshots in `.shots/` show the
before (`base-*`) and after (`new-*`, `final-*`) states side by side.

## 8. Testing & performance

- `npm test` — **24/24** (was 22): terrain valley-floor/crash contract,
  lake shallowness, determinism, peak bounds, WEATHER/EVENTS table sanity.
- CTEST (headless, `?auto&god&ctest`) — **66/66** (was 62): new cases
  `chunk-recycle-stability`, `event-warn-signposted`, `denseforest-bounded`,
  `village-colliders-preserved`.
- Stability probe — **25/25** unchanged.
- `npm run build` — succeeds.
- Performance (`?perf`, headless SwiftShader worst case = blizzard, quality 0):
  ~80 ms/frame software-rasterised, 141–165 draw calls, ~275–340 k triangles.
  Instanced frustum culling (instance-aware bounding spheres) cut ~65 k
  triangles; on GPU hardware this budget is comfortably 60 fps, and the
  existing auto-quality downgrade keeps weak devices playable.

## 9. File map

| File | Change |
|---|---|
| `src/core/utils.js` | `fbm2`, `ridged2`, `ridged2b` noise helpers |
| `src/core/config.js` | WEATHER atmosphere tuning; `GROUND_SNOW_N`; `EVENTS` table |
| `src/core/threeUtils.js` | `mergeGeos` `c: null` preserves colours; `disposeGroup` skips sprites |
| `src/core/game.js` | events/village-fx/bell/powder/ground-snow wiring; `?perf` stats |
| `src/world/terrain.js` | region-varied height field; lakes/drifts; new colouring; tree family; props |
| `src/world/pines.js` | four pine variants + snow bases; fallen-tree geometry |
| `src/world/props.js` | new: instanced rocks/ice/fallen/drifts + caves/bridges |
| `src/world/weather.js` | ground-snow layer; fog-colour + light lerp |
| `src/world/sky.js` | shader aurora curtains; haze band; coherent lights |
| `src/world/village.js` | buildings/roofs/fences/lamps/smoke/windows/paths/bells/decor |
| `src/world/events.js` | new: environmental event system |
| `src/world/materials.js` | `townWindowMat` |
| `src/effects/particles.js` | `powderSys` |
| `src/effects/textures.js` | headless guard; aurora texture removed (shader curtains) |
| `src/audio/audio.js` | `bell`, `gust`, `crack`, `creak`, `chime` |
| `src/ui/hud.js` | event chip |
| `src/main.js` | `?event=`, `?weather=`, `?vview=`, `?lowfly=`, `?perf` hooks |
| `tests/run.mjs` | terrain + table tests |
| `src/tests/ctest.js` | four environment regression cases |