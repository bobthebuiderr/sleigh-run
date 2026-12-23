# Avalanche System — Defining-Feature Pass (2026-12-20)

The avalanche system was rebuilt into one of Sleigh Run's defining features
while **preserving every original mechanic** (mountain + side-terrain triggers,
speed-dependent exposure, rumbling warning, moving powder clouds, instanced
low-poly puffs, boulder generation/movement, collision + damage, lost presents,
storm-charged presents) and the pooled / `InstancedMesh` performance design.
No fluid simulation, no replacement particle gimmick — the existing engine was
deepened.

All changes live in the avalanche subsystem and its feedback surfaces. Terrain
recycling, villages, the spawner, power-ups, collectible grab logic, physics
primitives, input, screens and settings are untouched.

---

## 1. Avalanche movement — a four-phase lifecycle

Every flow now runs an explicit phase machine inside the existing pooled cloud
engine (`CLOUD_N` flow heads, one `InstancedMesh`, `PUFF_CAP`):

| Phase | What it communicates |
|-------|----------------------|
| **0 RELEASE** | The slab cracks off near the ridge and begins to accelerate. Tail puffs are **ROOTED** at the release point and creep only slightly down the fall line, so the snow reads as still **connected to the mountain slope**. |
| **1 FLOW** | Initial acceleration pays off: the head outruns its tail, a dense **leading edge** group (`hf < 0.08`, oversized puffs at `sk ≈ 1.1–1.2`) forms, the body is wide and thick, a powder **crown** lifts above it, and a **trailing plume** (crown puffs at `lag 0.55–0.85`) hangs behind the head. |
| **2 RUNOUT** | The head hits the valley floor, **fans out wide**, **decelerates gradually** (`speed *= exp(-2·decelM·dt)`), and starts **dropping snow deposits** where the flow slows. |
| **3 SETTLE** | The mass stalls (`speed *= exp(-3·dt)`), puffs **flatten** into the snow (`scaleY → 0.3`), the whole cloud **fades**, and the final toe deposit is laid down. |

The lateral fan now scales with the rolled size (`fanW` gains a width term plus
a run-out and settle widening), and cone flows still ride the fall line while
terrain flows snap to the snow surface — so the snow stays joined to the slope
from ridge to run-out.

## 2. Avalanche variety — controlled profiles

Two weighted tables in `config.js` are rolled per trigger (difficulty-biased:
late runs lean larger/faster). Both are stored on the cloud; the engine is unchanged.

**`AVA_SIZES`** (small / medium / large) scale: release area, fan `width`, powder
`plume` volume, boulder count (`bMin–bMax`) and radius (`bR0–bR1`), runout reach
(`depositR`), danger envelope (`dangerR`), life, fog pull, bed level and the
storm-charged gift payout (`gifts`). Largest single flow (220 puffs +25% jitter)
still fits inside `PUFF_CAP=1800`.

**`AVA_FLOWS`** (steady / fast / longrun) scale: acceleration (`accM`), top speed
(`maxVM`), run time (`lifeM`) and decay rate (`decelM`).
- *fast* — harder release, higher top speed, shorter run (immediate danger).
- *longrun* — gentler push, sustained movement, wider coverage, much slower decay.

`medium`/`steady` reproduce the original tuning, so the reference flow is unchanged.

## 3. Warning improvements — a fair, escalating tell

The exposure build now escalates through three levels (`AVA_WARN` thresholds),
each with its own tell, giving the player a clear chance to react:

- **lvl 1** — rumble SFX + toast "the mountainside rumbles…" + HUD chip.
- **lvl 2** — **snow shakes loose** off the flank (pooled `WARNSNOW_N` Points
  system), a **harmless preliminary slide** races down the same fall line the real
  slab will take, a **directional** toast ("to your left/right/ahead"), a world
  popup at the source, and the rumble bed swells.
- **lvl 3** — hard rumble + "THE MOUNTAIN IS BREAKING APART — MOVE!" + chip.

`audio.sfx.rumble(lvl)` escalates (louder/longer/deeper; lvl 3 adds a second
cracking wave). A new looping **avalanche rumble bed** (`audio.setAvaBed`) swells
with warning level and flow proximity and fades when the event ends. Preliminary
slides are flagged `harmless` — they never damage, never count toward the escape
episode, and contribute only a light fog pull.

## 4. Environmental interaction

- **Runout snow accumulation**: temporary **snowdrift deposits** (fixed `DEPOSIT_CAP=48`
  `InstancedMesh`) pile up at the run-out and the final toe, grow, hold, then melt
  away. They never touch `terrain.heightAt`, so chunk recycling, tree seating,
  village flattening and every collider are unaffected; the pool bounds memory.
- **Boulder–terrain interaction**: a fast boulder now **bounces once** (kicking up
  powder) before spending its energy and **resting as lingering debris** that sits
  in its own drift, then sinks/fades. Big boulders linger longer.
- **Trees/hazards knocked down**: a flowing mass releases hanging icicles, peak
  debris and ledge pines within reach (reusing the existing faller mechanics —
  recycled obstacles simply fall and shatter as before).
- **Lingering debris** is bounded by the boulder pool and its fade timer.

## 5. Gameplay interaction

- **Damage feedback**: `ava.hit(source)` distinguishes *flow* ("CAUGHT IN THE
  FLOW!") from *boulder* ("STRUCK BY AVALANCHE DEBRIS!"), with distinct shake,
  a world "−1 ♥" popup, the heart pop, and shield messages per source.
- **Lost-present feedback**: `scoring.loseRecentGifts` now returns `{ types,
  points }`; the toast reports exactly how many presents and how many points the
  flow took, with a "−N ❄" popup, alongside the tumbling lost-gift cascade.
- **Visibility reduction**: an active flow / hard warning pulls the fog in
  (`lerp(far, 150, pull)`) and thickens the falling snow (bounded dust opacity);
  it recovers fully the moment the event ends — no permanent state change.
- **Proximity warnings**: HUD chips for the warning level and "IN THE FLOW".
- **Escape rewards**: the escape bonus now scales with time in the zone (+20/s,
  capped) and the size of the flow survived (+25 medium / +50 large), with a
  world popup. Harmless warning slides never count.
- **Storm-charged placement**: storm gifts now scatter **along the flow path**
  (down-slope, within the fan width, above the terrain) instead of at random —
  the payout sits where the debris field will be. Count scales with size.

## 6. Performance

- The pooled `InstancedMesh` cloud engine, `PUFF_CAP=1800`, `CLOUD_N=10`,
  `BOULDER_POOL=24`, `LOSTGIFT_POOL=15` are preserved; puff counts stay in the
  original 96–275 band and multi-cloud overflow truncates exactly as before.
- Every new effect is a **fixed-size pool** (deposits 48, warn-snow 110) with
  round-robin allocation — **no per-frame allocations** (module-level scratch
  matrices reused), and nothing grows unbounded.
- **Collision accuracy is unchanged**: the boulder sweep and the hazard-envelope
  sweep keep their 3-sample prev→cur sub-stepping against the exact ship hulls.
- Measured: the CTEST avalanche cases (incl. 900-frame runout/settle) run in
  milliseconds, confirming `update()` cost stays trivial during heavy activity.

## 7. Files changed

| File | Change |
|------|--------|
| `src/hazards/avalanche.js` | Core rewrite: phase machine, rooted/leading-edge/crown puffs, size/flow profiles, deposits, warn-snow, boulder bounce/rest, knockdown, escalating warnings, source-aware damage, flow-path storm gifts. |
| `src/core/config.js` | `AVA_SIZES`, `AVA_FLOWS`, `AVA_WARN`, `DEPOSIT_CAP`, `WARNSNOW_N`. |
| `src/core/state.js` | `avWarnLvl`, `avaLastSize`, `avaLastFlow`, `avaInZone`. |
| `src/core/game.js` | Escape-reward scaling + popup, fog pull, reset/gameOver/destroy wiring for the new pools and bed. |
| `src/gameplay/scoring.js` | `loseRecentGifts` returns `{ types, points }`. |
| `src/audio/audio.js` | `rumble(lvl)`, `ava(vol)`, looping `setAvaBed`/`stopAvaBed`. |
| `src/world/weather.js` | Snow-opacity dust boost (single source in `updateSnow`). |
| `src/ui/hud.js` | Warning-level + in-flow chips. |
| `src/tests/ctest.js` | 10 new avalanche cases (now 62 total). |
| `tests/run.mjs` | Variety-table invariants (now 22 assertions). |

## 8. Testing

- `npm test`: **22/22** (adds `AVA_SIZES + AVA_FLOWS` table invariants).
- CTEST (headless Chrome): **62/62** — the original 52 untouched + 10 new cases:
  warning escalation, size variety, flow variety, runout→settle→cleanup, boulder
  bounce/rest on terrain, runout deposits, storm-gift placement, side-terrain
  release, multiple simultaneous flows, escape reward.
- Stability probe: **25/25** (avalanche envelope + all high-speed sweeps intact).
- Frequency preserved: 90 s cruise → `spawned=0`; 90 s boost → `spawned≈5–7`
  (unseeded RNG varies; the "cruise never triggers, boost triggers often"
  invariant holds).
- Visual checks (headless Chrome + SwiftShader): release column joined to the
  slope, dense mass cascading down the cone with storm gifts in the debris, and
  side-avalanche runout deposits + resting boulders all render correctly.