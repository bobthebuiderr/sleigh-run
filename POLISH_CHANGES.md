# Sleigh Run — Audio, UI & Accessibility Polish Pass (2026-12-23)

> Goal: make the game feel complete and polished **without compromising gameplay**.
> Every change below is additive to the simulation: collision, terrain, avalanche
> physics, spawning and scoring are untouched. The three test suites are green
> after the pass: **CTEST 74/74**, **Node tests 27/27**, **stability probe 25/25**.

This pass rebuilt the audio system around a three-bus mixer with contextual
sounds, redesigned the menu / HUD / game-over / settings screens, fixed the
keyboard-only onboarding claim, added dedicated touch controls, and introduced
a full accessibility layer (reduced shake / particles / flashing, larger UI,
high-contrast HUD, control sensitivity, non-colour cues).

---

## 1. Audio system (`src/audio/audio.js`)

The old module was a flat SFX list plus two looping beds. It is now a small
mixer with contextual layers, all procedural (no assets, no network):

| Sound | Before | After |
|---|---|---|
| Background music | mono sine jingle phrase | melody + octave double + soft bass every two beats + faint bell tick on the beat; routed through the **music bus** |
| Wind | bed scaled by airspeed only | bed scales with airspeed **and** the weather regime (blizzards are louder and brighter) |
| Blizzard weather | none | resonant **howl band** that only opens in heavy weather (`bandpass`, speed-modulated) |
| Sleigh movement | none | **runner bed**: soft snow hiss while flying low and fast (altitude sampled per frame) |
| Reindeer | none | **hoofbeats**: throttled stride thuds at the team's real gallop rate (`sleigh.gallopPhase`), volume scaled with effort/boost |
| Gift collection | single pitched chime | chime + sparkle overtone, 55 ms throttle so magnet chains never stack |
| Collision | noise + thud | noise + falling thud + debris rattle tail |
| Power-up activation | one chime for all | **per-power motifs** (magnet sweep, shield chord, slow descent, ghost airy, ×2 arpeggio, life chime, nova chord) |
| Frost blast | shared with nova | distinct: crack + shockwave thud + rising sweep (`sfx.blast`) |
| Frost nova | shared with blast | deeper boom + ice sparkle (`sfx.nova`) |
| Avalanche rumble | level-scaled one-shots + bed | unchanged contract, smoother bed ramps |
| Avalanche movement | bed only | bed + release roar scaled by flow size (unchanged call sites) |
| Boulder impacts | silent | **thud scaled by impact energy**, 110 ms throttle so a volley never walls up |
| Village ambience | church bell | bell **attenuates with distance** + second strike + throttled sleigh-bell sparkle; fireworks pops already fire near towns |
| Ice cracking | event tell only | also when skimming low over a frozen lake (`terrain.lakeAt > 0.5`), throttled |
| Trees breaking | creak tell only | **snap** when a toppled pine breaks up (throttled) |
| Icicle landing | silent | crack on shatter |

**Anti-overlap discipline:** every frequent layer (hoofbeats, boulder thuds, ice
cracks, tree snaps, gift chimes, village sparkle) goes through a per-key
throttle; gameplay one-shots stay sparse by design.

**Unlock discipline:** the `AudioContext` is still created lazily on the first
user gesture (`startRun`), so **no audio ever plays before interaction**; the
menu is silent by design.

## 2. Audio mixing (`src/audio/audio.js`, `src/ui/settings.js`)

Three buses under one master:

```
master ──► destination
musicBus ──► master     (BGM only)
sfxBus   ──► master     (one-shots + every ambient bed)
```

- **Master / Music / Sound-effects sliders** (0–100, step 5) in Settings → Audio.
- Every level change ramps with `setTargetAtTime` — no clicks, no jumps.
- **Pause:** BGM is cancelled outright (as before) and the master ducks to 15%
  of its current level; in-flight SFX tails duck with it.
- **Game over:** BGM stops, the avalanche bed fades to 0, wind/howl/runner beds
  fade through the normal per-frame update (mode `over` ⇒ beds off).
- **Mute (M key / Sound row):** zeroes the master while respecting the duck
  level (the 2026-12-20 N10 fix is preserved and unit-checked by CTEST).
- Levels persist with every other setting (`sleighRunSettings`).

## 3. Main menu (`index.html`, `styles/screens.css`, `src/ui/screens.js`)

- Centered **menu card** over the live attract scene: dark wash + border reads
  as an intentional cockpit panel instead of floating text.
- Title: single-line gold-gradient wordmark with ice snowflake flanks and a
  slow **aurora ribbon** accent (one orchestrated moment; disabled under
  reduced motion).
- Serif-italic tagline for the storybook feel; body copy stays sans.
- Buttons: primary CTA (ember gradient, gold border, uppercase) vs ghost
  secondaries; 44 px minimum touch targets; visible focus rings.
- **Device-aware onboarding** (see §7): the controls card lists only the
  schemes the player can actually use; the goal text and press prompt adapt.
- Best-score pill, menu snow kept (two parallax layers), reset-best kept.

## 4. HUD (`index.html`, `styles/base.css`, `src/ui/hud.js`)

- Score panel gains a small **SCORE** label and tabular numerals; gifts · time
  stay as one quiet sub-line; combo line + timer bar only while a combo lives.
- Hearts keep their emoji row **plus a numeric count** ("3 / 5 hearts") —
  lives are never colour/emoji-only.
- Meters gain text readouts: **Boost 100 %** and **Frost blast Ready / 7s** —
  cooldown state is readable without watching a bar.
- Weather regime line (flown vs target during transitions) unchanged.
- Chips (events, avalanche warnings, power timers) keep icon **and** word.
- Small-screen layout: panels capped at 46 vw with wrapping sub-lines, compact
  meters/hearts; touch layout moves chips under the top-right panel so the
  bottom-right corner belongs to the BOOST / ❄ buttons.
- High-contrast mode: near-opaque panels, brighter borders/text, no blur.
- Larger-UI mode scales every HUD element via one `--ui` factor.

## 5. Game-over screen (`src/ui/screens.js`, `src/core/game.js`)

- Hero block: **FINAL SCORE** + value + **★ NEW RECORD** badge when beaten
  (the old duplicate "🌟 NEW RECORD! 🌟" line is hidden on records — said once).
- Three labelled groups instead of one flat list:
  - *Flight*: distance flown, survival time, best score
  - *Gifts*: presents collected, highest combo, near misses
  - *Hazards*: avalanches escaped, **obstacles avoided** (new stat), avalanches faced
- Lifetime line fixes "1 runs" → "1 run".
- Focus lands on **Fly Again** when the screen appears (keyboard/AT users).

## 6. Settings (`index.html`, `src/ui/settings.js`, `src/core/storage.js`, `src/core/game.js`)

Sectioned, scrollable modal (Audio / Display / Accessibility / Controls /
General) with:

| Row | Control | Persists |
|---|---|---|
| Sound | ON/OFF | ✓ |
| Master volume / Music / Sound effects | sliders 0–100 | ✓ |
| Graphics quality | AUTO/HIGH/LOW cycle | ✓ |
| Weather | AUTO/CALM/SNOWFALL/BLIZZARD cycle | ✓ |
| Reduced screen shake / particles / flashing | ON/OFF | ✓ |
| Larger UI / High-contrast HUD | ON/OFF | ✓ |
| Sensitivity | slider 50–200 % | ✓ |
| Invert Y / Hints | ON/OFF | ✓ |

- Sliders apply **live while dragging** (`input`) and persist on release
  (`change`); toggles save immediately.
- `storage.js` validates every new field (numbers clamped 0–100 / 0.5–2,
  booleans type-checked) so legacy or junk payloads load safely — covered by
  three new Node tests (round-trip, legacy defaults, clamp/junk rejection).
- All side effects run through one `Game.applySettings()` (audio buses + body
  classes), so persistence and live behaviour can never diverge.

## 7. Controls (`src/ui/screens.js`, `src/input/input.js`, `src/core/game.js`)

- **Onboarding fix:** the menu previously told every player to "steer with the
  arrow keys" although touch is fully supported (the legacy original even said
  "Keyboard required"). The controls card, goal text and press prompt are now
  rendered per device: keyboard players see keys, touch players see gestures +
  buttons. The takeoff hint bar adapts the same way. The legacy file is kept
  untouched as reference; the fix lives in the delivered project.
- **Touch buttons:** dedicated **BOOST** (hold, 78 px) and **❄** (tap, 62 px)
  round buttons on touch devices, multi-touch friendly — a steering finger and
  a boost finger coexist; `pointerleave`/`pointercancel` release the hold
  cleanly. The old gestures (drag steer, hold = boost, tap = blast) all remain.
- **Touch responsiveness:** buttons are real `<button>`s (the gesture layer
  already ignores them), `touch-action: none` throughout, 44 px+ targets.
- **Sensitivity:** one setting (50–200 %) scales keyboard **and** touch
  steering together in `Game.update`.
- Screen buttons carry mode guards so a focused button + Enter can never
  double-start or double-toggle a run.

## 8. Accessibility (`src/player/camera.js`, `src/effects/particles.js`,
`src/world/weather.js`, `src/ui/feedback.js`, `src/ui/hud.js`, styles)

| Setting | Effect |
|---|---|
| Reduced screen shake | impact shake **and** boost/slow FOV kicks scale to 25 % |
| Reduced particles | every emitter thins uniformly (~45 %), falling + ground snow ×0.6 |
| Reduced flashing | damage vignette 0.6 → 0.22, slow-time tint 1 → 0.45, heart pop becomes a plain fade, menu pulses/snow/ribbon animations off (also honoured via `prefers-reduced-motion`) |
| Larger UI | one `--ui` factor scales HUD, screens, settings and controls |
| High-contrast HUD | near-opaque panels, brighter borders/text, stronger heart pop |
| Sensitivity | see §7 |
| Clearer warnings | toasts are `role="status" aria-live="polite"`; chips always carry icon **and** word; meters carry %/READY text; hearts carry a count — nothing critical is colour-only |
| Focus | boot → Start Flight; game over → Fly Again; pause → Resume; visible `:focus-visible` rings everywhere |

## 9. Testing

- **CTEST (headless Chrome, source-served): 74/74 PASS** — 66 original cases +
  8 new: `settings-persist-polish`, `obstacle-avoided-count`, `hud-text-readouts`,
  `over-summary-records`, `menu-onboarding-device-aware`, `touch-boost-button`,
  `audio-mixing-buses`, `keyboard-input-events`. No uncaught errors.
- **Node tests: 27/27 PASS** — three new settings-validation cases.
- **Stability probe: 25/25 PASS** — including the BGM-tail cancellation check
  against the new mixer (oscillator instrumentation unchanged).
- **Three stale fixtures repaired** (they failed on `HEAD` before this pass —
  verified by stashing the changes and re-running: baseline `pass=63 fail=3`):
  the 2026-12-22 frozen-lake pass put lake basins across the old test spots.
  `avalanche-boulders-fall` / `avalanche-warning-escalates` now scan a
  collision-safe, lake-free, town-free spot (a mountain nearer than its 108 u
  bound radius deactivates on frame 1); `low-skim` flies lower (ship 6.5) so the
  skim band survives the lake floor. Each case still verifies the real mechanic.
- **Visual verification** (`tests/shots/polish-2026-12-23/`): menu, settings,
  in-game HUD, game over, pause, touch HUD (desktop + 500 px mobile), and the
  larger-UI/high-contrast HUD all render correctly. Note: headless Chrome
  clamps very narrow windows, so the 420 px capture showed a cropped viewport —
  the layout was verified at 500 px, where the ≤700 px media query applies in
  full; real narrow phones get the same CSS with more room.
- `npm run build` (vite) succeeds; the 500 kB chunk warning is the known
  harmless three.js size.

## 10. Files changed

```
index.html / tests/ctest-page.html / probe.html   new markup (all ids kept)
styles/base.css      tokens, HUD labels/readouts, touch buttons, a11y modes, small screens
styles/screens.css   menu card, title/ribbon, grouped over-stats, sectioned settings, reduced motion
styles/effects.css   reduced-flashing heart pop, high-contrast heart pop
src/audio/audio.js   buses, contextual beds/sfx, throttles, mixing, duck/mute math
src/core/game.js     settings defaults, applySettings(), sensitivity, boost button,
                     camera shake scale, contextual audio hooks, obAvoided reset,
                     record badge de-duplication, focus hooks, touch hint
src/core/state.js    obAvoided stat
src/core/storage.js  validation for mixing/sensitivity/accessibility fields
src/ui/dom.js        new element refs
src/ui/screens.js    device-aware onboarding, grouped over-stats, focus, mode guards
src/ui/hud.js        readouts, lives count, reduced-flashing tint
src/ui/settings.js   sliders + accessibility toggles, live apply + persist
src/ui/feedback.js   reduced-flashing vignette
src/input/input.js   touch boost/blast buttons, shared touch state
src/player/camera.js shakeScale (shake + FOV kicks)
src/effects/particles.js  uniform emitter thinning
src/world/weather.js      snow thinning under reduced particles
src/hazards/avalanche.js  boulder impact thuds
src/gameplay/obstacles.js obstacles-avoided counting
src/gameplay/powerups.js  per-power motifs, distinct blast sound
src/main.js          boot focus, ?touchui / ?a11y verification hooks
src/tests/ctest.js   8 new cases + 3 repaired fixtures
tests/run.mjs        3 new settings-validation tests
tests/probe.js       boostBtn hygiene in resetShip
```

Debug hooks added for verification (inert without the query string): `?touchui`
(forces the touch-control layout), `?a11y` (forces larger UI + high contrast +
reduced flashing).