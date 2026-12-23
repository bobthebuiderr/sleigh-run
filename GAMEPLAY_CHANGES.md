# Sleigh Run — Gameplay Improvement Pass (2026-12-19)

> **2026-12-20 audit addendum:** CTEST has since grown to **52 cases** (the 5
> stability regressions and 2 user-request cases — settings-dismiss,
> mountain-crash — were added after this document was written; §8's "50/50" and
> "original 37" are stale — the original block is 32 cases). §9's "12 new cases"
> should read **13** (the list in §8 names 13). See `AUDIT_REPORT.md` for the
> full audit and its fix log.

This pass makes flying the sleigh feel more responsive, convincing and enjoyable
while preserving the original arcade identity. No unrelated system was
redesigned: terrain, villages, avalanches (pooled design), audio, UI flow,
settings and the collision engine's primitive set are all unchanged. Every new
hazard reuses the existing exact-convex-primitive collision system, so no
physics code paths were added — only spawn logic and per-obstacle behaviour.

Everything below is covered by the test suites (see §8).

---

## 1. Flight physics

The core change replaces the old exponential-lerp velocity model
(`vx = lerp(vx, ix*42, 1-exp(-6dt))`, which snapped velocity to zero the moment
a key was released) with an **acceleration-limited approach** model: velocity
moves toward the input target at a finite rate while a key is held, and decays
at a *slower* rate when released. The sleigh now carries speed through turns
(weight + momentum) while staying responsive (no input lag).

All tuning lives in one table — `FLIGHT` in `src/core/config.js` — and the
movement primitive `approach(v, target, step)` lives in `src/core/utils.js`
(pure, unit-tested).

| Parameter | Before | After | Why |
|---|---|---|---|
| Lateral target speed | 42 u/s | 46 u/s | slightly crisper top steer speed |
| Vertical target speed | 34 u/s | 38 u/s | climbs/dives read more decisively |
| Steering pull-in | lerp k=6 (~0.17 s) | 150 u/s² (0→46 in 0.31 s) | deterministic, frame-rate-independent acceleration |
| Release behaviour | **snap to 0** | coast down at 62 u/s² (46→0 in 0.74 s) | momentum: the team keeps pulling through the turn |
| Hover sink | none | 2.2 u/s² in open air (>12 u above the floor), capped at −9 u/s, **never raises vy** | weight in cruise; never sinks a low skim into the snow; a released dive keeps its momentum (§7.3) |
| Boost drain | 32/s (3.1 s full) | 26/s (3.85 s full) | longer, punchier bursts |
| Boost recharge | 11/s (9.1 s full) | 14/s (7.1 s full) | faster recovery → more boost usage per run |
| Boost speed multiplier | ×1.75 | ×1.75 | unchanged identity |
| Boost rising edge | whoosh only | whoosh **+ speed surge** (+30 u/s, decays 2.4/s) | the kick you feel when the team strains |
| World speed | instant recompute | eased toward target (10/s) | boost cuts read as deceleration, not a jump-cut |
| Ship-trail follow | lerp k=3.2 (0.31 s lag) | k=5.0 (0.2 s lag) | the sleigh feels *towed* by the harness, not drifting behind a camera target |
| Banking | `-vx*0.014` (±0.55) | `-vx*0.016 − ix*0.10 + wind*0.008` (±0.6) | leans into the turn the moment the keys move; gusts roll it |
| Pitch | `vy*0.012` (±0.4) | `vy*0.012 + iy*0.08` (±0.42) | noses up/down with input, not just velocity |
| Yaw | none | `-vx*0.006` (±0.3) | subtle turn-in |
| Boost agility | none | maxVX×1.22, maxVY×1.18 while boosting | the team runs faster *and* turns truer |

**Momentum in practice:** release the steer key mid-turn and the sleigh keeps
sliding along its arc for ~0.7 s while decaying — you lead your corrections
instead of fighting the stick. Verified by the `momentum-coast` CTEST case
(v0=46 → v1=35.7 after 1/6 s of coast → +9.8 u of slide).

**Stability:** banking/pitch/yaw are all exponentially smoothed (rate 8) — no
snapping; the hover sink is bounded (−9 u/s, `FLIGHT.sinkCap`) and only ever
*adds* downward acceleration — it never raises vy, so a released dive glides and
decays at `decelY` exactly like the other axes (§7.3) — and is disabled within
12 u of the floor so low flight is never destabilised; wall bounces
(`vx *= -0.2`) and the floor clamps are unchanged.

---

## 2. Sleigh & reindeer animation

The reindeer were a single merged mesh; they are now **body / head / four legs**
as separate parts (`buildReindeerParts` in `src/player/models.js`). Silhouettes,
proportions and hitbox anchors are unchanged, so `shipColliders.js` still hugs
the real parts exactly.

- **Leg movement** — a gallop cycle: stride frequency = `4.2 + worldSpeed*0.055
  (+1.5 while boosting)`, amplitude scales with effort (0.55–1.35). Diagonal
  pairs swing in counter-phase (trot-gallop read). The team visibly works harder
  at speed — legs blur faster when boosting.
- **Body movement** — gallop bob (±0.14 × effort) on the whole team, plus body
  pitch from climb/dive velocity.
- **Head movement** — nods with the stride, lifts when climbing, and *glances
  into the turn* (yaw from steering input, ±0.35 rad). Rudolph's nose + glow now
  ride the head group, so the light moves with the head.
- **Sleigh banking/pitch** — as per §1 (velocity + input + wind, smoothed).
- **Harness movement** — the two straight rein lines became 6-point quadratic
  curves whose **sag reacts to tension**: they tighten when the team pulls away
  (long reach) and droop when it eases, and sway with lateral velocity.
- **Gift sack movement** — the sack (+ its two peeking presents) is now its own
  mesh (`buildSackGeo`) anchored at the existing sack hitbox point; it sways
  with acceleration (lag ±0.5 rad) and idles with a soft bob.
- **Snow trails** — new: low flight (<14 u above the floor) kicks snow off the
  runners; the spray scales with altitude and boost and drifts back with the
  airflow (white particles, separate from the warm engine trail).
- **Boost effects** — teal sparks now stream off *each reindeer* while boosting
  (the team itself glows), on top of the existing aurora ribbon and engine
  trail; the rising-edge surge (§1) plus the camera FOV kick complete the feel.

Verified visually: `.shots/flight.png` (team, reins, sack, snow trail) and
`.shots/boost.png` (aurora ribbon, deer sparks, GLIDE chip).

---

## 3. Difficulty progression

`game.difficulty()` (linear, elapsed/180) still drives speed, avalanches and
gusts. The spawner now uses a **smoothed S-curve** (`spawner.d()` =
smoothstep(elapsed/240)) for composition so the ramp eases in instead of
starting at full bite:

| Aspect | Before | After |
|---|---|---|
| World speed | 58 + min(elapsed,240)·0.35 | unchanged (identity) |
| Obstacle slice share | 65% flat | 55% → 70% (S-curve) |
| Gift-line slice share | 30% flat | 30% → 18% |
| Frontier spacing | 74–98 u | 74–98 → 50–72 u |
| Cluster size | 2–5 | 2–8 |
| Blizzard gusts | ×1 | ×(1 + 0.5·difficulty) |
| Weather mix | calm 18% / snow 44% / blizzard 38% | calm 18%→9%, blizzard 38%→58% (calm never vanishes) |
| Peak debris | — | seeded on mountains when d>0.25 (p = 0.3+0.4d) |

**Fairness guarantees:** every obstacle slice keeps its own escape route —
falling hazards release only when the sleigh is ≥40 u away with a visible tell;
passages always leave a ≥16 u gap centred on the cruise band with low/high
escape routes; snowdrifts are climbable; sweep balls randomise phase so two
sweeps never sync into an unbroken wall. Density rises gradually (spacing and
composition both S-curved) — no cliffs.

---

## 4. Obstacle variety

Six new variants (indices 7–12 in `obVariants`), each with exact convex
colliders built from the existing primitive helpers, visual feedback, and
difficulty scaling. All are reachable from the spawner (§3).

| # | Hazard | Behaviour | Collision | Tell | Scaling |
|---|---|---|---|---|---|
| 7 | **Falling icicle** | hangs above the lane (y 34–66), releases within 44 u horizontally, falls at g=26, shatters on the ground (inert after) | one tapered REV column + cap sphere | hang-wobble while waiting | spawn height + d·6 |
| 8 | **Falling tree** | giant pine perched near the flank (|x| 20–42), topples *toward the lane* at 2.2 rad/s within 48 u, falls, shatters | the pine's exact solids (tilt with the mesh) | pre-lean + creak-wobble | share rises with d |
| 9 | **Roaming snowball** | big ball (r 2.1) sweeping wide across the lane | 4 spheres | wide lateral sweep is visible | amp 12.6→21 (d=0) → 21.6→36 (d=1); share rises |
| 10 | **Ice wall** | tall slab used in passages | REV column slightly narrower than the visual (forgiving) | — | via passages |
| 11 | **Passage** | two ice walls, guaranteed 16–20 u gap, centred on the cruise band (span ~22–52 u) | wall columns | the gap is always visible | share rises with d |
| 12 | **Snowdrift** | grounded mound on the valley floor — climb over it | REV mound + 2 side spheres | seated on the terrain | share rises with d |
| 13 | **Peak debris** | rock chunk perched on a mountain's upper flank, breaks loose within 40 u, falls, shatters | 3 spheres | perch-wobble | seeded by mountain spawn (d>0.25) |

The faller state machine lives in the game's obstacle loop (`o.fall`):
`st 0` = hanging/perched (tell), `st 1` = falling (gravity + optional topple),
landing shatters it into a powder burst and deactivates it. Recycled fallers
clear their state. CTEST verifies release → fall → shatter (`falling-icicle`),
topple (`falling-tree-topple`), sweep (`sweep-ball-oscillates`), passage
passability (`passage-passable`) and drift solidity/climbability
(`snowdrift-solid`, `snowdrift-climbable`).

---

## 5. Risk & reward

| Reward | Before | After | Design note |
|---|---|---|---|
| **Close call** | +15 flat, 1.6 s cooldown | **+10…+25 by airspeed** (10 + ws/10, cap 25), 1.2 s cooldown | threading a gap at 250 u/s is worth more than at 60 u/s |
| **Low skim** | +30 flat | **+30…+62 by altitude** (30 + (8−alt)·4, cap 62) | the lower you fly inside the 8 u band, the more it pays |
| **Speed demon** | — | **+20 per 2 s sustained at ws ≥ 110** | rewards committed high-speed flight; decays if you slow down |
| Village fly-through | +150 | unchanged | already well-tuned |
| Gift combo | +5/gift (cap +50), storm ×3 | unchanged | already well-tuned |
| **Avalanche escape** | — | **+100** for surviving a cloud episode after lingering ≥1 s in the 30 u danger zone; any contact voids it; counted on the end screen | rewards brave flying *through* the flow instead of away from it |
| Milestones | 1000 m +250, 25 gifts +200 | unchanged | — |

Scoring stays non-trivial: the new bonuses are skill-gated (speed, altitude,
lingering in a hazard) and the avalanche escape requires *staying* in the
danger zone — the opposite of turtling.

---

## 6. Power-up balancing

Durations/strengths now live in one table — `POWER_BALANCE` in
`src/core/config.js` — applied by `src/gameplay/powerups.js`.

| Power | Before | After | Rationale |
|---|---|---|---|
| 🧲 Gift magnet | 8 s | **9 s** | slightly stronger pull window; radius/strength unchanged |
| 🛡️ Shield | 8 s | **10 s** | one guaranteed hit, clearly signposted; the shield's *absorb* behaviour (not a timer) is unchanged |
| ⏳ Slow time | 6 s | 6 s | 0.45× time is already strong — left alone |
| 👻 Ghost flight | 6 s | **7 s** | marginally longer escape window |
| ✨ Double gifts | 10 s | **12 s** | matches the longer magnet/shield windows |
| ❤ Extra life | cap 5 | cap 5 | unchanged |
| ❄️ Frost nova / blast | r 130 / 48, CD 12 | unchanged | instant powers, already balanced |

- **Stacking:** timed powers now **extend** their timer (capped at 18 s) instead
  of resetting to full — re-picking a power you already have adds time but can
  never be stacked indefinitely. Instant powers re-fire; the heart cap is kept.
- **Activation feedback:** toast + chime + a **colour burst at the sleigh** per
  power type (new) — you always see *what* you picked up.
- **Expiration:** a toast ("🛡️ SHIELD faded", …) fires exactly once per power —
  the player always knows when a power ends. Timers are ticked in one place
  (`powerups.tickTimers`) so expiry can't double-fire or be missed.

CTEST verifies stacking (`power-stacking`: 9 → 18 → 18) and expiry
(`power-expiry`: timer hits 0 once with the fade toast).

---

## 7. Known-problem fixes

Three real defects were found and fixed — two by the test pass, one reported
after delivery:

1. **`approach()` ternary inversion** — the first implementation returned the
   *target* when the step hadn't reached it (and overshot otherwise), so velocity
   snapped every frame and the momentum model was dead. Caught by the
   `momentum-coast` case plus per-frame diagnostics (v0=46 → v1=0 instantly).
   Fixed; the Node suite now unit-tests the exact build-up/coast arithmetic.
2. **`settings-persist` CTEST case leaked `invertY=true`** — the case saves
   `invertY=true`, then `loadSettings()` restores it from storage and never
   restores the default, flipping every subsequent case's vertical input. Caught
   by `snowdrift-climbable` (keys.up held but `inY=-1`). The case now restores
   `invertY=false` afterwards.
3. **Dive momentum killed by the hover-sink cap** (user-reported: "descending and
   letting go, the sleigh stabilized too quickly compared to the other sides").
   The sink line `vy = Math.max(vy − sink·dt, −9)` was meant to cap how far the
   sink could *push down*, but when the ship was already descending faster than
   the cap (vy < −9, e.g. a −38 u/s dive) the `Math.max` **raised** vy to −9 in a
   single frame — cancelling the dive instantly. Left/right and up released
   cleanly (their decay never touches the cap), so only the down axis felt
   inconsistent. **Fix:** the sink is now gated to act only when `vy ≥ −sinkCap`
   (`FLIGHT.sinkCap = 9`), so it can never raise vy — a released dive keeps
   gliding and decays at `decelY` like every other axis (−38 → ≈−32 over 0.1 s),
   then eases into the gentle sink glide above the hover band. Locked by the
   `dive-momentum` CTEST regression case, verified to FAIL on the old code and
   PASS on the fix.

---

## 8. Test results

All suites run headlessly against the ES-module sources (static server +
Chrome/SwiftShader) and against the production bundle.

| Suite | Before | After | Notes |
|---|---|---|---|
| Node unit tests (`npm test`) | 18/18 | **21/21** | + `approach` arithmetic, + FLIGHT/POWER_BALANCE sanity, + spawner slice-mix distribution (30 k slices at d=0 and d=1: every branch reachable, obstacle share 63%→75%, gift share thins, cluster counts in range) |
| CTEST (in-browser) | 37/37 | **50/50** | + 13 cases: falling-icicle, falling-tree-topple, sweep-ball-oscillates, passage-passable, snowdrift-solid, snowdrift-climbable, momentum-coast, dive-momentum, boost-surge, speed-bonus, avalanche-escape, power-stacking, power-expiry |
| Stability probe | 25/25 | **25/25** | high-speed sweeps now cover all **13** variants + ridge + mountain at 60 fps and the worst-case dt=0.05, boosted |
| Production build | ok | **ok** | 605 KB bundle (three.js); the 500 kB chunk warning is the known harmless one |

**Interaction coverage** (the pass's focus areas):
- boost × collision — probe sweeps every variant boosted at both frame rates;
- boost depletion × glide × gate refill — CTEST `gate-glide` (glide sprint through a gate refills +35);
- slow time × collision — probe S12 (ts=0.45 sweep);
- momentum × steering — CTEST `momentum-coast`;
- dive momentum × hover sink — CTEST `dive-momentum` (released dive keeps gliding; regression-verified);
- boost surge × world speed — CTEST `boost-surge` (kick > 1.3× cruise, then decays);
- power-up stacking × expiry — CTEST `power-stacking` / `power-expiry`;
- avalanche escape × hazard envelope — CTEST `avalanche-escape` (held in the zone, clean episode pays +100);
- ghost × damage, shield × damage, scrape feedback — original cases, untouched.

**Visual verification** (headless Chrome + SwiftShader, 1600×900):
- `.shots/showobs2.png` — all 13 obstacle variants in a row (the `?showobs`
  hook framing was widened from 7 to 13 so it keeps its documented purpose);
- `.shots/flight.png` — mid-flight: team, reins, sack, snow trail, HUD;
- `.shots/boost.png` — boost glide: aurora ribbon, deer sparks, GLIDE chip,
  empty boost meter at 330 km/h.

---

## 9. Files changed

```
src/core/config.js      FLIGHT + POWER_BALANCE tables
src/core/utils.js       approach()
src/core/state.js       boostSurge, speedT, avalanche-escape fields, inX/inY
src/core/game.js        steering/boost/world-speed model, faller loop, snow trails,
                        deer sparks, scoring hooks, escape tracking, power tick delegation
src/player/models.js    reindeer split into parts; sack extracted
src/player/sleigh.js    gallop/head/rein/sack animation; ghost material for new parts
src/gameplay/geometries.js  6 new obstacle variants (exact colliders)
src/gameplay/obstacles.js   6 new spawn shapes + faller state + mountain debris seeding
src/gameplay/spawner.js     S-curve difficulty, new slice mix, tighter frontier
src/gameplay/scoring.js     (unchanged — combo/storm/milestones preserved)
src/gameplay/powerups.js    balance table, stacking, activation + expiry feedback
src/hazards/avalanche.js    episode-contact flag for escapes
src/world/weather.js        difficulty-weighted regime mix
src/ui/screens.js           avalanche-escape stat row
index.html                    start-screen text for the new hazards/scoring
src/main.js                   ?showobs framing widened to 13 variants
src/tests/ctest.js            12 new cases + resetShip hygiene + invertY restore
tests/run.mjs                 3 new Node suites
tests/probe.js                resetShip hygiene for new fields
tests/ctest-page.html, tests/run-ctest.ps1   new headless CTEST runner (source-served)
```

Unchanged by design: terrain/village generation, avalanche pooled-cloud design,
audio, UI flow, settings, localStorage, collision primitives, and all original
debug hooks (only `?showobs` framing adapted to the variant count).