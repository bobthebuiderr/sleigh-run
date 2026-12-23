/* ================= core: game lifecycle & loop =================
 * The central game instance. Owns the renderer/scene/camera, the run state,
 * every system (created once, wired with explicit dependency injection through
 * the `game` object — no cross-module globals, no circular imports), the game
 * lifecycle (reset / startRun / gameOver / backToMenu / pause), damage, and
 * the single requestAnimationFrame loop.
 *
 * The per-frame `update()` and `loop()` are direct ports of the original
 * single-file implementation, with every former closure variable reached
 * through its owning system. */
import * as THREE from 'three';
import { clamp, lerp, rand, approach } from './utils.js';
import { createState } from './state.js';
import { store, BEST_KEY, loadBest, loadSettings, saveSettings, loadLifetime, saveLifetime } from './storage.js';
import { WEATHER, FW_COLORS, FLIGHT } from './config.js';
import { createMaterials } from '../world/materials.js';
import { createSky } from '../world/sky.js';
import { createTerrain } from '../world/terrain.js';
import { createWeather } from '../world/weather.js';
import { createSleigh } from '../player/sleigh.js';
import { updateCamera } from '../player/camera.js';
import { createShipColliders, SH_SPH_N, DE_OBB_N } from '../physics/shipColliders.js';
import { createParticles } from '../effects/particles.js';
import { createShockwave } from '../effects/shockwave.js';
import { createAudio } from '../audio/audio.js';
import { createObstacles } from '../gameplay/obstacles.js';
import { createCollectibles } from '../gameplay/collectibles.js';
import { createSpawner } from '../gameplay/spawner.js';
import { createScoring } from '../gameplay/scoring.js';
import { createPowerups } from '../gameplay/powerups.js';
import { createAvalanche } from '../hazards/avalanche.js';
import { createEvents } from '../world/events.js';
import { grabDom, createListenerBag } from '../ui/dom.js';
import { createHud } from '../ui/hud.js';
import { createFeedback } from '../ui/feedback.js';
import { createSettingsUI } from '../ui/settings.js';
import { createScreens } from '../ui/screens.js';
import { createInput, TOUCH_DEVICE } from '../input/input.js';

export class Game {
  constructor() {
    this.dom = grabDom();
    this.lis = createListenerBag();
    this.state = createState();
    /* 2026-12-23 polish pass: audio mixing sliders, control sensitivity and the
       accessibility flags join the persisted settings (storage.js validates all). */
    this.settings = {
      sound: true, quality: 'auto', weather: 'auto', hints: true, invertY: false,
      master: 70, music: 70, sfx: 80, sensitivity: 1,
      reduceShake: false, reduceParticles: false, reduceFlashing: false,
      largeUI: false, highContrast: false,
    };
    this.gameT = 0;
    this.godMode = false;
    this.camFree = false;
    this.prevBoosting = false;
    this.shipPX = 0; this.shipPY = 0; this.shipPZ = 0;  // ship position at frame start (hazard sweeps use prev->cur)
    this.fwTimer = 3;
    this.lastTotal = 0;
    this.hintTimer = null;
    /* loop state */
    this.last = performance.now();
    this.fpsEma = 0.016;
    this.qualTimer = 0;
    this.frameN = 0;
    this.destroyed = false;
    this.running = false;   // one rAF chain only: start() is idempotent
    this.rafId = null;      // pending frame handle, cancelled by destroy()
  }

  /* Build every system exactly once, in dependency order. Returns false when
     WebGL is unavailable (error banner shown, mirroring the original boot). */
  init() {
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch (e) { this.dom.showErr('WebGL failed to start: ' + e.message); return false; }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    document.body.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x1a2b52, 90, 650);
    this.renderer.setClearColor(0x1a2b52);
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 2200);

    this.materials = createMaterials();
    this.sky = createSky(this);
    this.terrain = createTerrain(this);
    this.weather = createWeather(this);
    this.sleigh = createSleigh(this);
    this.colliders = createShipColliders(this);
    this.fx = createParticles(this);
    this.shockwave = createShockwave(this);
    this.audio = createAudio(this);
    this.obstacles = createObstacles(this);
    this.collectibles = createCollectibles(this);
    this.scoring = createScoring(this);
    this.powerups = createPowerups(this);
    this.avalanche = createAvalanche(this);
    this.spawner = createSpawner(this);
    this.events = createEvents(this);
    this.hud = createHud(this);
    this.feedback = createFeedback(this);
    this.settingsUI = createSettingsUI(this);
    this.screens = createScreens(this);
    this.input = createInput(this);

    this.difficulty = () => clamp(this.state.elapsed / 180, 0, 1);

    /* listeners registered exactly once, cleaned up by destroy() */
    this.settingsUI.wire(this.lis);
    this.screens.wire(this.lis);
    this.input.wire(this.lis);
    this.lis.on(window, 'resize', () => this.onResize());
    return true;
  }

  destroy() {
    this.destroyed = true;
    if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null; }
    this.running = false;
    clearTimeout(this.hintTimer); this.hintTimer = null;
    this.dom.hintEl.classList.add('hidden');
    this.lis.destroy();
    this.audio.stopBgm();
    this.audio.stopWind();
    this.audio.stopAvaBed();
    this.feedback.clearPopups();
    this.feedback.cleanup();          // AUDIT FIX (2026-12-20, N6): toast/flash timers + popup layer
    /* AUDIT FIX (2026-12-20, N6): dispose scene geometries/materials/textures so a
       re-instantiated Game doesn't leak GPU buffers (threeUtils.disposeGroup only
       handled village groups; the whole scene needs it at teardown) */
    if (this.scene) {
      this.scene.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        const m = o.material;
        if (m) {
          const list = Array.isArray(m) ? m : [m];
          for (const mm of list) {
            if (mm.map) mm.map.dispose();
            mm.dispose();
          }
        }
      });
    }
    if (this.renderer) {
      this.renderer.dispose();
      const cv = this.renderer.domElement;
      if (cv && cv.parentNode) cv.parentNode.removeChild(cv);
    }
  }

  onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  applyQuality() {
    if (this.settings.quality === 'high') { this.state.quality = 2; this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); }
    else if (this.settings.quality === 'low') { this.state.quality = 1; this.renderer.setPixelRatio(1); }
    else { this.state.quality = 2; this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75)); }
  }

  toggleMute() {
    this.settingsUI.toggleSound();
    this.feedback.toast(this.audio.muted ? '🔇 sound off' : '🔊 sound on');
  }

  saveSettings() { saveSettings(this.settings); }
  loadSettings() {
    loadSettings(this.settings);
    this.settingsUI.setSound(this.settings.sound);
    this.settingsUI.refreshLabels();
    this.applyQuality();
    this.applySettings();
  }

  /* 2026-12-23 polish pass: one place applies every setting's side effects —
     audio bus levels and the accessibility body classes (large UI /
     high-contrast HUD / reduced flashing). Called on boot and after every
     settings change, so persistence and live behaviour never diverge. */
  applySettings() {
    const s = this.settings;
    this.audio.setVolumes(s.master, s.music, s.sfx);
    const b = document.body.classList;
    b.toggle('large-ui', !!s.largeUI);
    b.toggle('high-contrast', !!s.highContrast);
    b.toggle('reduce-flash', !!s.reduceFlashing);
    this.hud.markDirty();
  }

  /* the takeoff hint is a temporary run effect: it must never linger over the
     game-over screen or the menu (and its timer must not fire into a later run) */
  hideHint() {
    clearTimeout(this.hintTimer); this.hintTimer = null;
    this.dom.hintEl.classList.add('hidden');
  }

  /* ---------------- damage ---------------- */
  damage() {
    const state = this.state;
    if (this.godMode) return;
    if (state.mode !== 'playing') return;   // pre-sim/debug frames must not damage a finished run
    if (state.ghostT > 0) return;           // ghost flight flies through everything, terrain included
    if (state.invulnT > 0) return;
    if (state.shieldT > 0) {
      state.shieldT = 0; state.invulnT = 1.0;
      this.audio.sfx.shield(); this.fx.burstAt(this.sleigh.shipGroup.position, 0xffd75e, 30, 12);
      state.shake = Math.max(state.shake, 0.5);
      this.feedback.toast('🛡️ shield absorbed the hit!');
      return;
    }
    state.lives--; state.invulnT = 2.5; state.shake = 1.2;
    this.feedback.flash(); this.audio.sfx.crash();
    this.fx.burstAt(this.sleigh.shipGroup.position, 0xff6a5e, 34, 13);
    if (state.lives <= 0) this.gameOver();
  }

  /* Mountain-wall crash: knock the team back into the flyable corridor with a
     visible bump (snow spray + camera shake) and take a heart via damage().
     Called from update() when the lead crosses into the flank mass. */
  mountainCrash() {
    const state = this.state;
    if (state.ghostT > 0) return;
    const sgn = this.sleigh.lead.x >= 0 ? 1 : -1;
    /* the bump: reposition into the corridor, rebound the velocity inward */
    this.sleigh.lead.x = sgn * 50;
    this.sleigh.lead.y = Math.max(this.sleigh.lead.y, this.terrain.heightAt(sgn * 50, this.sleigh.lead.z) + 6);
    state.vx = -sgn * 16 - state.vx * 0.4;
    state.vy = Math.max(state.vy, 2);
    const sg = this.sleigh.shipGroup;
    sg.position.x = sgn * 49;
    state.shake = Math.max(state.shake, 1.4);
    /* unmissable crash read: impact ring + big snow burst + red vignette +
       world popup + −1♥ pinned to the hearts HUD */
    this.shockwave.trigger(sg.position, 14);
    this.fx.burstAt(sg.position, 0xf5f8ff, 46, 16);
    this.feedback.flash(600);
    this.feedback.popup(sg.position, '−1 ♥', '#ff6a5e');
    this.feedback.heartPop();
    const hadInvuln = state.invulnT > 0;
    if (!hadInvuln) {
      const lb = state.lives, sb = state.shieldT;
      this.damage();   // flash + crash sfx + burst + heart (or shield absorb)
      if (state.lives < lb) this.feedback.toast('🏔️ CRASHED INTO THE MOUNTAIN! −1❤');
      else if (sb > 0 && state.shieldT <= 0) this.feedback.toast('🛡️ shield bounced you off the mountainside!');
    } else {
      this.audio.sfx.scrape();
    }
  }

  /* ---------------- lifecycle ---------------- */
  reset() {
    const state = this.state;
    state.elapsed = 0; state.lives = 3; state.giftScore = 0; state.giftCount = 0;
    state.vx = 0; state.vy = 0; state.worldSpeed = 0; state.boost = 100; state.invulnT = 0;
    this.keys.left = this.keys.right = this.keys.up = this.keys.down = this.keys.boost = false;
    this.boostHeld.clear(); state.boosting = false;
    state.magnetT = 0; state.shieldT = 0; state.slowT = 0; state.ghostT = 0; state.x2T = 0; state.blastCD = 0;
    state.boostCut = false; state.boostGlide = false; state.boostSurge = 0;
    state.obHits = 0; state.obAvoided = 0;
    state.avNearT = 0; state.avNeed = rand(2.2, 3.8); state.avCooldown = 0; state.avWarned = false; state.avForce = false;
    state.avWarnLvl = 0; state.avaLastSize = ''; state.avaLastFlow = ''; state.avaInZone = false;
    state.avaHits = 0; state.avaSpawned = 0; state.avaRolled = 0; state.townHits = 0;
    state.avaEscaped = 0; state.avaWatch = 0; state.avaEpHit = false; state.avaEscT = 0;
    state.speedT = 0; state.nearCool = 0; state.powerSeq = 0; state.inX = 0; state.inY = 0;
    /* environment pass: event + village-bell run state */
    state.eventLabel = ''; state.bellT = 0;
    this.scoring.giftScoreLog.length = 0;
    this.avalanche.reset();
    this.events.reset();
    this.sleigh.sleighMesh.material = this.materials.sleighMat;
    this.sleigh.sackMesh.material = this.materials.sleighMat;
    this.sleigh.santaMesh.material = this.materials.sleighMat;
    for (const d of this.sleigh.deer) {
      for (const m of d.obj.userData.meshes) m.material = this.materials.deerMat;
    }
    this.shockwave.reset();
    state.comboN = 0; state.comboT = 0; state.shake = 0;
    /* run stats for the feature packs */
    state.distance = 0; state.bonusScore = 0; state.nextDist = 1000; state.nextGift = 25;
    state.bestCombo = 0; state.nearMisses = 0; state.skimT = 0; state.townSpan = -1; state.windForce = 0; state.ccCool = 0;
    this.prevBoosting = false; this.obstacles.gates.length = 0; this.feedback.clearPopups();
    this.touch.boost = false; this.touch.active = false;
    /* audit 2026-12-20 (N11): the sack spring must not carry the previous run's
       velocities/sway into the next one — a stale-velocity spike wobbles the sack
       on the first frames after restart */
    const SK = this.sleigh.sk;
    SK.th = 0; SK.w = 0; SK.ph = 0; SK.wp = 0; SK.y = 0; SK.wy = 0;
    SK.pvx = 0; SK.pvy = 0; SK.pws = 0; SK.ax = 0; SK.ay = 0; SK.az = 0; SK.init = false;
    this.sleigh.lead.set(0, 46, -15);
    this.sleigh.shipGroup.position.set(0, 44.8, 1);
    this.sleigh.shipGroup.rotation.set(0, 0, 0);
    this.camera.position.set(0, 52, 22);
    /* audit 2026-12-20 (N13): a run ending mid-boost/slow-time freezes the kicked
       FOV on the over screen; restore the resting FOV so restarts start clean */
    this.camera.fov = 62; this.camera.updateProjectionMatrix();
    this.obstacles.clearAll();
    this.collectibles.clearAll();
    this.fx.clearAll(); this.fx.clearAurora();
    this.terrain.resetWorld();
    for (const d of this.sleigh.deer) d.obj.position.set(this.sleigh.lead.x + d.side * 3, this.sleigh.lead.y + 1.5, this.sleigh.lead.z);
    this.colliders.refresh();
    this.colliders.shSphPrev.set(this.colliders.shSphCur);
    this.colliders.shObbPrev.set(this.colliders.shObbCur);
    this.colliders.deObbPrev.set(this.colliders.deObbCur);
    this.spawner.reset();
    this.fwTimer = 3;
    this.spawner.runFrontier(this.sleigh.shipGroup.position.z);
    this.weather.recenterSnow();
    this.weather.reset();
    this.sleigh.shieldMesh.visible = false;
    this.sleigh.magnetRing.visible = false;
    this.hud.markDirty();
  }

  startRun() {
    this.audio.ensureAudio();
    this.audio.resume();
    this.audio.duckMaster(false);
    this.audio.startBgm();
    this.reset();
    if (this.settings.weather !== 'auto') {
      const wi = this.settings.weather === 'calm' ? 0 : (this.settings.weather === 'snowfall' ? 1 : 2);
      this.weather.weatherTarget = WEATHER[wi];
    }
    this.state.mode = 'playing';
    this.dom.startScreen.classList.add('hidden');
    this.dom.overScreen.classList.add('hidden');
    this.dom.pauseScreen.classList.add('hidden');
    this.screens.closeSettings();   // never carry an open panel/scrim into the run
    this.dom.hud.classList.remove('hidden');
    if (this.settings.hints) {
      this.dom.hintEl.textContent = TOUCH_DEVICE
        ? 'drag to steer · hold BOOST or the BOOST button · tap ❄ for frost blast · ⏸ pause'
        : '← → steer · ↑ ↓ climb / dive · SHIFT boost · F frost blast · P pause · M sound';
      this.dom.hintEl.classList.remove('hidden');
      clearTimeout(this.hintTimer);
      this.hintTimer = setTimeout(() => this.dom.hintEl.classList.add('hidden'), 6000);
    } else this.hideHint();
  }

  gameOver() {
    const state = this.state;
    if (state.mode !== 'playing') return;   // never re-fire on an already-finished run
    state.mode = 'over';
    const total = state.giftScore + state.bonusScore + Math.floor(state.elapsed * 8);
    this.lastTotal = total;
    const best = loadBest();
    const isBest = total > best;
    if (isBest) store.set(BEST_KEY, String(total));
    /* F9: lifetime totals accumulate across sessions */
    const lt = loadLifetime();
    lt.runs++; lt.gifts += state.giftCount; lt.dist += Math.floor(state.distance);
    saveLifetime(lt);
    this.screens.renderOverStats(state, { isBest: isBest, best: Math.max(best, total), total: total });
    /* the hero badge already announces a record — don't say it twice */
    this.dom.bestLine2.textContent = isBest ? '' : 'Best: ' + Math.max(best, total);
    this.dom.bestLine2.style.display = isBest ? 'none' : '';
    this.dom.lifetimeLine.textContent = 'Lifetime: ' + lt.runs + (lt.runs === 1 ? ' run' : ' runs') + ' · ' + lt.gifts + ' gifts · ' + (lt.dist >= 1000 ? (lt.dist / 1000).toFixed(1) + ' km' : lt.dist + ' m');
    this.dom.overScreen.classList.remove('hidden');
    this.dom.hud.classList.add('hidden');
    this.hideHint();
    this.screens.focusOver();
    this.audio.stopBgm();
    /* the run is over: silence the avalanche rumble bed and release any
       fog pull / dust thickening the moment the flight ends */
    this.audio.setAvaBed(0);
    this.avalanche.visibility.fogPull = 0;
    this.avalanche.visibility.dust = 0;
    this.avalanche.visibility.warnBed = 0;
    this.scene.fog.far = this.weather.weatherCur.fogFar;
    this.audio.sfx.over();
  }

  /* F6: return to the menu with a fresh attract world */
  backToMenu() {
    this.state.mode = 'menu';
    this.reset();
    this.audio.duckMaster(false);
    this.audio.stopBgm();
    this.dom.hud.classList.add('hidden');
    this.dom.startScreen.classList.remove('hidden');
    this.dom.overScreen.classList.add('hidden');
    this.dom.pauseScreen.classList.add('hidden');
    this.screens.closeSettings();
    this.hideHint();
    this.screens.focusStart();
    this.hud.markDirty();
  }

  togglePause() {
    if (this.state.mode === 'playing') {
      this.state.mode = 'paused';
      this.dom.pauseScreen.classList.remove('hidden');
      this.hideHint();
      this.screens.focusPause();
      this.audio.stopBgm();
      this.audio.duckMaster(true);
    } else if (this.state.mode === 'paused') {
      this.state.mode = 'playing';
      this.dom.pauseScreen.classList.add('hidden');
      this.last = performance.now();
      /* AUDIT FIX (2026-12-20, N9): the browser may have suspended the AudioContext
         while paused/hidden — resume it before scheduling the fresh BGM phrase, or
         the notes land mis-timed against a frozen currentTime */
      this.audio.resume();
      this.audio.startBgm();
      this.audio.duckMaster(false);
    }
  }

  /* ---------------- per-frame simulation ---------------- */
  update(dt, attract) {
    const state = this.state;
    this.shipPX = this.sleigh.shipGroup.position.x;
    this.shipPY = this.sleigh.shipGroup.position.y;
    this.shipPZ = this.sleigh.shipGroup.position.z;
    const ts = (state.slowT > 0) ? 0.45 : 1;
    if (!attract) state.elapsed += dt;   // menu idle must not age difficulty/attract speed
    /* F12: press-and-hold without dragging = boost; the dedicated touch BOOST
       button (2026-12-23) holds boost alongside a steering drag */
    if (this.touch.active && this.touch.mode === '' && !this.touch.boost && state.mode === 'playing' && performance.now() - this.touch.downT > 250) this.touch.boost = true;
    const boostIn = this.keys.boost || this.touch.boost || this.touch.boostBtn;

    let ix = 0, iy = 0;
    if (!attract) {
      /* control sensitivity (accessibility, 2026-12-23): keyboard and touch
         steering scale together from one setting (0.5–2.0) */
      const sens = this.settings.sensitivity || 1;
      ix = ((this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0)) * sens;
      iy = ((this.keys.up ? 1 : 0) - (this.keys.down ? 1 : 0)) * sens;
      if (this.settings.invertY) iy = -iy;
      if (this.touch.active && this.touch.mode === 'drag') { ix = this.touch.steerX * sens; iy = this.touch.steerY * sens; }   // F12 drag steer
    } else {
      ix = Math.sin(state.elapsed * 0.5) * 0.4;
      iy = Math.sin(state.elapsed * 0.8) * 0.3;
    }
    state.inX = ix; state.inY = iy;   // read by the team animation (lean / glance)
    /* Boost: hold to drain. When the meter is empty and SHIFT is still held, the
       sprint keeps going on a straight heading — the boost remains until the pilot
       steers in another direction, which cuts it. Once cut, the meter only refills
       after the key is released, so holding never strobes the boost on and off.
       Gameplay pass: the rising edge adds a decaying speed surge (a punchy kick),
       drain/recharge come from the FLIGHT table (longer bursts, faster recovery),
       and world speed eases toward its target so cuts read as deceleration. */
    const straight = (ix === 0 && iy === 0);
    if (!attract && state.boost <= 0 && boostIn) {
      if (straight && !state.boostCut) state.boosting = true;   // glide: the boost remains
      else { state.boostCut = true; state.boosting = false; }     // steering in another direction ends it
    } else {
      state.boosting = boostIn && state.boost > 0;
    }
    state.boostGlide = state.boosting && state.boost <= 0;
    if (state.boosting && !this.prevBoosting) {
      this.audio.sfx.boostWhoosh();                            // F11 whoosh on the rising edge
      if (!attract) state.boostSurge = FLIGHT.boostSurge;      // the team strains: speed kick
    }
    this.prevBoosting = state.boosting;
    if (state.boosting) state.boost = Math.max(0, state.boost - FLIGHT.boostDrain * dt);
    else if (!boostIn) state.boost = Math.min(100, state.boost + FLIGHT.boostRecharge * dt);
    state.boostSurge *= Math.exp(-dt * FLIGHT.surgeDecay);
    if (state.boostSurge < 0.4) state.boostSurge = 0;
    const base = 58 + Math.min(state.elapsed, 240) * 0.35;
    const wsTarget = (base + state.boostSurge) * (state.boosting ? FLIGHT.boostSpeedMult : 1) * ts * (attract ? 0.55 : 1);
    state.worldSpeed += (wsTarget - state.worldSpeed) * Math.min(1, dt * 10);
    /* F5: flown distance drives the 1000 m milestones */
    if (!attract) {
      state.distance += state.worldSpeed * dt;
      if (state.distance >= state.nextDist) {
        const md = state.nextDist;
        state.nextDist += 1000; state.bonusScore += 250;
        this.scoring.milestoneVolley(md + ' m · +250');
      }
      /* Risk & reward: sustained high-speed flight pays a speed bonus */
      if (state.worldSpeed >= 110) {
        state.speedT += dt;
        if (state.speedT >= 2) {
          state.speedT = 0; state.bonusScore += 20;
          this.feedback.toast('💨 SPEED DEMON +20');
          this.audio.sfx.skim();
        }
      } else state.speedT = Math.max(0, state.speedT - dt * 2);
    }
    this.sleigh.lead.z -= state.worldSpeed * dt * (window.__holdShip ? 0 : 1);
    /* Steering: acceleration-limited approach to the input target. Holding a key
       pulls velocity in fast (responsive, no input lag); releasing lets it coast
       down at a slower rate (momentum) instead of snapping to zero. Boosting
       sharpens the agility slightly — the team runs faster AND turns truer. */
    const maxVX = FLIGHT.maxVX * (state.boosting ? FLIGHT.boostMaxVX : 1);
    const maxVY = FLIGHT.maxVY * (state.boosting ? FLIGHT.boostMaxVY : 1);
    state.vx = approach(state.vx, ix * maxVX, (ix !== 0 ? FLIGHT.accelX : FLIGHT.decelX) * dt);
    state.vy = approach(state.vy, iy * maxVY, (iy !== 0 ? FLIGHT.accelY : FLIGHT.decelY) * dt);
    /* Hover sink in open air gives the flight weight; the team levels out near
       the valley floor so low skimming never sinks into the snow.
       REGRESSION FIX (2026-12-19): the sink cap must never RAISE vy. The old
       `Math.max(vy - sink*dt, -9)` snapped a fast dive (vy < -9) up to the cap
       in one frame, so releasing the dive key killed the descent momentum while
       the other axes coasted cleanly. Sink now only acts when the ship is not
       already descending faster than the cap — a released dive keeps gliding and
       decays at decelY like every other axis. */
    const hL = this.terrain.heightAt(this.sleigh.lead.x, this.sleigh.lead.z);
    if (iy === 0 && this.sleigh.lead.y - hL > FLIGHT.hoverBand && state.vy >= -FLIGHT.sinkCap) {
      state.vy = Math.max(state.vy - FLIGHT.sink * dt, -FLIGHT.sinkCap);
    }
    // the reindeer team leads: input moves them first, the sleigh trails behind
    this.sleigh.lead.x += state.vx * dt;
    this.sleigh.lead.y += state.vy * dt;
    /* F8: blizzard gusts push the team sideways; calm nights stay steady.
       Gusts strengthen gently with difficulty (environmental hazard ramp). */
    state.windForce = 0;
    const wStr = clamp((this.weather.weatherCur.wind - 4) / 4, 0, 1);
    if (wStr > 0 && !attract) {
      const gust = (Math.sin(this.gameT * 0.35) + 0.6 * Math.sin(this.gameT * 0.9 + 2.1)) * wStr * 7 * (1 + 0.5 * this.difficulty());
      this.sleigh.lead.x += gust * dt;
      state.windForce = gust;
    }
    /* environmental crosswind event (2026-12-21): a directional push on the
     * team, signposted by its own warn toast/chip/audio tell before it lands */
    if (this.events.pushX !== 0 && !attract) {
      this.sleigh.lead.x += this.events.pushX * dt;
      state.windForce += this.events.pushX;
    }
    /* Mountain walls (2026-12-19, user): the side flanks ramp past the cruise
       band by |x|=60 — steer too far sideways and the team is INSIDE the rock.
       Crash: a small bump back into the flyable corridor + one heart. Ghost
       flight phases through; while invulnerable the bump still happens but no
       second heart is drained and no toast spams. */
    const alx = Math.abs(this.sleigh.lead.x);
    if (alx > 58 && !attract && this.sleigh.lead.y < this.terrain.heightAt(this.sleigh.lead.x, this.sleigh.lead.z) + 4) {
      this.mountainCrash();
    }
    /* hard backstop far outside the walls so nothing can ever leave the map */
    if (Math.abs(this.sleigh.lead.x) > 64) { this.sleigh.lead.x = clamp(this.sleigh.lead.x, -64, 64); state.vx *= -0.2; }
    this.sleigh.lead.y = clamp(this.sleigh.lead.y, 6, 72);
    const hL2 = this.terrain.heightAt(this.sleigh.lead.x, this.sleigh.lead.z);
    if (this.sleigh.lead.y < hL2 + 2.8) { this.sleigh.lead.y = hL2 + 2.8; state.vy = Math.max(state.vy, 0); }
    /* The ship trails the team on a tighter spring (was 3.2): the sleigh feels
       towed by the harness instead of drifting behind a camera target. */
    const kf = 1 - Math.exp(-dt * FLIGHT.trailFollow);
    const sg = this.sleigh.shipGroup;
    sg.position.x = lerp(sg.position.x, this.sleigh.lead.x, kf);
    sg.position.y = lerp(sg.position.y, this.sleigh.lead.y - 1.2, kf);
    sg.position.z = lerp(sg.position.z, this.sleigh.lead.z + 16, kf);
    /* Banking & pitch: driven by velocity AND steering input (the team leans into
       the turn the moment the keys move, before velocity peaks), plus a little
       yaw into the turn and wind-driven roll. Smoothed, never snappy. */
    const bankT = clamp(-state.vx * FLIGHT.bankVX - ix * FLIGHT.bankInput + state.windForce * 0.008, -0.6, 0.6);
    const pitchT = clamp(state.vy * 0.012 + iy * FLIGHT.pitchInput, -0.42, 0.42);
    const yawT = clamp(-state.vx * 0.006, -0.3, 0.3);
    sg.rotation.z = lerp(sg.rotation.z, bankT, 1 - Math.exp(-dt * FLIGHT.bankRate));
    sg.rotation.x = lerp(sg.rotation.x, pitchT, 1 - Math.exp(-dt * FLIGHT.pitchRate));
    sg.rotation.y = lerp(sg.rotation.y, yawT, 1 - Math.exp(-dt * FLIGHT.bankRate));

    const h = this.terrain.heightAt(sg.position.x, sg.position.z);
    if (sg.position.y < h + 1.5) {
      sg.position.y = h + 1.6;
      state.vy = Math.max(state.vy, 0);
      /* ghost flies free; a real scrape gets its own toast + snow spray */
      if (!attract && state.ghostT <= 0) {
        const lb = state.lives, sb = state.shieldT;
        this.damage();
        if (state.lives < lb) {
          this.feedback.toast('⛰️ scraped the mountainside!');
          this.audio.sfx.scrape();
          this.fx.burstAt(sg.position, 0xf5f8ff, 26, 11);
        } else if (sb > 0 && state.shieldT <= 0) {
          this.feedback.toast('🛡️ shield bounced you off the slope!');
        }
      }
    }

    this.powerups.tickTimers(dt);   // power-up countdowns + expiry feedback (single source)
    if (state.invulnT > 0) state.invulnT -= dt;
    if (state.comboT > 0) state.comboT -= dt; else state.comboN = 0;
    this.sleigh.updateVisuals(dt, this.gameT);

    this.terrain.updateChunks(sg.position.z);
    this.terrain.updateVillageFx(dt, sg.position.z, this.weather.weatherCur.wind, this.gameT);
    this.events.update(dt);
    /* village church bells: a distant chime when flying past a settlement,
     * cooldown-limited so lanes never ring non-stop */
    if (!attract) {
      state.bellT -= dt;
      if (state.bellT <= 0) {
        state.bellT = 1.5;
        for (const t of this.terrain.towns) {
          if (t.bellPos && Math.abs(t.z - sg.position.z) < 150 && Math.abs(t.x - sg.position.x) < 90) {
            /* village ambience (2026-12-23): the church bell attenuates with
               distance from the steeple, plus a faint sleigh-bell sparkle */
            const dBell = Math.max(Math.abs(t.z - sg.position.z), Math.abs(t.x - sg.position.x));
            this.audio.sfx.bell(clamp(1 - dBell / 170, 0.25, 1));
            this.audio.sfx.villageSparkle();
            state.bellT = rand(10, 18);
            break;
          }
        }
      }
    }
    if (!attract && !window.__noSpawn) {
      this.spawner.runFrontier(sg.position.z);
    }
    this.obstacles.recycleBehind(sg.position.z);
    this.collectibles.recycleBehind(sg.position.z);

    const px = sg.position.x, py = sg.position.y, pz = sg.position.z;

    /* --- collisions: exact hulls vs exact primitives, sub-stepped sweep --- */
    this.sleigh.updateDeer(dt, this.gameT);
    this.colliders.refresh();
    const col = this.colliders;
    let maxD = 0;
    for (let i = 0; i < SH_SPH_N; i++) {
      const dx = col.shSphCur[i * 4] - col.shSphPrev[i * 4], dy = col.shSphCur[i * 4 + 1] - col.shSphPrev[i * 4 + 1], dz = col.shSphCur[i * 4 + 2] - col.shSphPrev[i * 4 + 2];
      const d = dx * dx + dy * dy + dz * dz; if (d > maxD) maxD = d;
    }
    for (let i = 0; i < 2 * DE_OBB_N; i++) {
      const dx = col.deObbCur[i * 3] - col.deObbPrev[i * 3], dy = col.deObbCur[i * 3 + 1] - col.deObbPrev[i * 3 + 1], dz = col.deObbCur[i * 3 + 2] - col.deObbPrev[i * 3 + 2];
      const d = dx * dx + dy * dy + dz * dz; if (d > maxD) maxD = d;
    }
    const subN = clamp(Math.ceil(Math.sqrt(maxD) / 1.7), 1, 6);

    if (state.ccCool > 0) state.ccCool -= dt;   // F3: close-call celebration cooldown
    for (const o of this.obstacles.list) {
      if (!o.active) continue;
      o.mesh.rotation.x += o.spin.x * dt * ts;
      o.mesh.rotation.y += o.spin.y * dt * ts;
      o.mesh.rotation.z += o.spin.z * dt * ts;
      if (o.swayAmp > 0) {
        o.mesh.position.x = o.baseX + Math.sin(this.gameT * o.swaySpd + o.swayPh) * o.swayAmp;
        o.mesh.position.y = o.baseY + Math.sin(this.gameT * o.swaySpd * 0.63 + o.swayPh * 1.7) * o.swayAmp * 0.22;
      }
      /* Faller behaviour (gameplay pass): hanging icicles/debris and ledge trees
         release when the sleigh closes in horizontally, then fall — trees topple
         toward the lane. The wobble/creak-lean before release is the tell.
         Landing shatters them; a landed hazard is inert. */
      if (o.fall) {
        const f = o.fall;
        if (f.st === 0) {
          const fdx = px - o.mesh.position.x, fdz = pz - o.mesh.position.z;
          if (fdx * fdx + fdz * fdz < f.triggerDist * f.triggerDist) {
            f.st = 1; f.vy = -5;
          } else if (f.topple) {
            o.mesh.rotation.z = f.lean0 + Math.sin(this.gameT * 3 + o.swayPh) * 0.06;   // creak-lean tell
          } else {
            o.mesh.position.y = o.baseY + Math.sin(this.gameT * 7 + o.swayPh) * 0.25;   // hang-wobble tell
          }
        } else if (f.st === 1) {
          if (f.topple) {
            /* GROUNDING FIX (2026-12-22): a rooted tree topples AROUND its base
             * (no sink — it stands in the snow), and shatters when the crown has
             * swung past ~72° or after 2.2s. The old height check would have
             * voided a seated tree on its first falling frame. */
            o.mesh.rotation.z += f.topple * dt * ts;
            f.t2 = (f.t2 || 0) + dt;
            if (Math.abs(o.mesh.rotation.z) > 1.25 || f.t2 > 2.2) {
              o.active = false; o.mesh.visible = false;
              this.audio.sfx.treeSnap();          // the pine snaps as it breaks up
              this.fx.burstAt(o.mesh.position, 0xeef5ff, 20, 11);
              continue;
            }
          } else {
            f.vy -= 26 * dt * ts;
            o.mesh.position.y += f.vy * dt * ts;
            const h = this.terrain.heightAt(o.mesh.position.x, o.mesh.position.z);
            if (o.mesh.position.y < h + 0.8) {
              o.active = false; o.mesh.visible = false;
              this.audio.sfx.crack();             // icicle shatters on the snow
              this.fx.burstAt(o.mesh.position, 0xeef5ff, 20, 11);
              continue;
            }
          }
        }
      }
      if (attract || state.ghostT > 0) continue;
      /* broad phase: bound sphere vs sleigh bound + each reindeer bound.
         AUDIT FIX (2026-12-20, M5): the deer tests run INDEPENDENTLY of the ship
         test — the team leads the ship by ~16 u, so gating deer behind the ship
         bound (which reaches past the deer for large obstacles: peak/tree/ridge/
         mountain) silently dropped deer-only hits. */
      let mask = 0, closeBand = false;
      /* NEAR-MISS band — SHIP ONLY, and deliberately tight. The reindeer team
         roams the lane centre where obstacles spawn, so it must NEVER contribute
         to CLOSE CALLs: closeBand is set below from the ship test alone, and the
         reindeer broadphase below is collision-only (it sets mask bits for
         collideObstacle, never closeBand). The band is the ship bound + a small
         hull-gap slack (0.8 u), so a near miss means the sleigh genuinely threaded
         the gap — not merely flew nearby. */
      const CC_BAND = 0.8;
      const bx = o.mesh.position.x - px, by = o.mesh.position.y - (py + 2.7), bz = o.mesh.position.z - (pz + 0.2);
      const R = 6.3 + o.boundR;
      const d2s = bx * bx + by * by + bz * bz;
      if (d2s < R * R) mask |= 1;
      else if (d2s < (R + CC_BAND) * (R + CC_BAND)) closeBand = true;   // ship-only near-miss band
      for (let di = 0; di < 2; di++) {
        const dp = this.sleigh.deer[di].obj.position;
        const ex = o.mesh.position.x - dp.x, ey = o.mesh.position.y - (dp.y + 1.8), ez = o.mesh.position.z - (dp.z - 0.7);
        const RR = 3.6 + o.boundR;
        const d2r = ex * ex + ey * ey + ez * ez;
        if (d2r < RR * RR) mask |= 2 << di;   // collision-only: BOTH reindeer, never closeBand
      }
      if (mask && col.collideObstacle(o, mask, subN)) {
        o.active = false; o.mesh.visible = false;
        if (o.gate != null) o.gate.hit = true;               // F7: this gate was not passed cleanly
        this.fx.burstAt(o.mesh.position, 0xcfe8ff, 26, 10);
        state.obHits = (state.obHits || 0) + 1;
        this.damage();
      } else if (closeBand && !o.ccDone) {
        /* F3: CLOSE CALL — the SLEIGH threaded a gap without touching it; once per
           obstacle. Ship-only + tight band + cooldown so close calls feel earned,
           not spammy. Gameplay pass: the bonus scales with airspeed (10 base, up
           to 25 at top speed) — threading a gap at 250 u/s is worth more than at 60. */
        o.ccDone = true;
        if (state.ccCool <= 0) {
          state.ccCool = 1.2;
          state.nearMisses = (state.nearMisses || 0) + 1;
          const gain = Math.min(25, 10 + Math.round(state.worldSpeed / 10));
          state.bonusScore += gain;
          this.fx.burstAt(o.mesh.position, 0x8fd7ff, 10, 7);
          state.shake = Math.max(state.shake, 0.12);
          this.feedback.popup(o.mesh.position, 'CLOSE CALL +' + gain, '#8fd7ff');
          this.audio.sfx.closecall();
        }
      }
    }

    /* village houses & church are solid: fly through a settlement and you pay */
    if (!attract && state.ghostT <= 0) {
      for (const t of this.terrain.towns) {
        if (!t.colliders || !t.colliders.length) continue;
        if (Math.abs(t.z - pz) > t.rz + 140) continue;
        if (col.townCollideCheck(t.colliders, Math.min(subN, 3))) {
          const livesBefore = state.lives, shieldBefore = state.shieldT;
          this.damage();
          state.townHits = (state.townHits || 0) + 1;
          this.fx.burstAt(sg.position, 0xdfe9f5, 22, 10);
          state.shake = Math.max(state.shake, 0.8);
          if (state.lives < livesBefore) this.feedback.toast('💥 crashed into the village!');
          else if (shieldBefore > 0 && state.shieldT <= 0) this.feedback.toast('🛡️ shield bounced you off a rooftop!');
          break;
        }
      }
    }

    /* F4: low-skim bonus — hugging the valley floor is risky and rewarded.
       Gameplay pass: the lower you fly inside the 8-unit band, the more it pays
       (30 at the edge, up to 62 right on the deck). */
    if (!attract) {
      const alt = py - this.terrain.heightAt(px, pz);
      if (alt < 8) {
        state.skimT += dt;
        if (state.skimT >= 2.5) {
          state.skimT = 0;
          const gain = Math.min(62, 30 + Math.round(Math.max(0, 8 - alt) * 4));
          state.bonusScore += gain;
          this.feedback.toast('🌄 LOW SKIM +' + gain);
          this.audio.sfx.skim();
        }
      } else state.skimT = 0;
      /* contextual audio (2026-12-23): ice cracks under the runners when the
         skimmer crosses a frozen lake low — throttled inside the audio module */
      if (alt < 9 && this.terrain.lakeAt(px, pz) > 0.5) this.audio.sfx.iceCrack();
      /* F4: village fly-through — enter and exit a settlement intact */
      let inT = null;
      for (const t of this.terrain.towns) { if (this.terrain.inTownEllipse(px, pz, t, 0)) { inT = t; break; } }
      if (inT && state.townSpan < 0) state.townSpan = state.townHits;
      else if (!inT && state.townSpan >= 0) {
        if (state.townHits === state.townSpan) {
          state.bonusScore += 150;
          this.feedback.toast('🏘️ VILLAGE FLY-THROUGH +150');
          const fc = FW_COLORS[(Math.random() * FW_COLORS.length) | 0];
          this.fx.fireworksBurst(px, py + 22, pz - 14, fc);
          this.audio.sfx.milestone();
        }
        state.townSpan = -1;
      }
    }
    /* F7: gate planes — crossing one cleanly while gliding refills boost */
    if (!attract) {
      for (let gi = this.obstacles.gates.length - 1; gi >= 0; gi--) {
        const g = this.obstacles.gates[gi];
        if (g.done || g.z > pz + 70) { this.obstacles.gates.splice(gi, 1); continue; }
        if (this.shipPZ >= g.z && pz < g.z) {
          g.done = true;
          if (!g.hit && Math.abs(px - g.gapX) < 9 && state.boostGlide) {
            state.boost = Math.min(100, state.boost + 35);
            this.feedback.toast('💨 GATE GLIDE! +35 boost');
            this.fx.burstAt(sg.position, 0x4dd0ff, 24, 10);
            this.audio.sfx.gate();
          }
        }
      }
    }

    this.avalanche.updateBoulders(dt, ts, attract);   // sweeps ship hitboxes: run before Prev is copied
    col.shSphPrev.set(col.shSphCur); col.shObbPrev.set(col.shObbCur); col.deObbPrev.set(col.deObbCur);

    /* avalanche: exposure near a mountain flank — or hugging a steep side-mountain
       face — while flying fast */
    if (!attract) this.avalanche.updateExposure(dt, px, py, pz);
    this.avalanche.updateClouds(dt, ts);
    this.avalanche.updateLostGifts(dt);
    this.avalanche.updateDeposits(dt);          // runout snowdrifts (visual, pooled)
    this.avalanche.updateWarnSnow(dt, this.gameT);   // warning-phase snowfall

    /* Risk & reward: AVALANCHE ESCAPE — fly through an active flow's danger zone
       for at least a second and come out untouched. The meter builds while inside
       the zone; when the last flow fades, a clean episode pays a bonus that scales
       with time in the zone and the size of the flow survived. Any contact during
       the episode voids it. Harmless preliminary warning slides never count. */
    if (!attract) {
      let live = false, danger = false, biggest = 0;
      for (const c of this.avalanche.clouds) {
        if (!c.active || c.harmless) continue;
        live = true;
        const ax = px - c.hx, ay = py - c.hy, az = pz - c.hz;
        const dr = c.dangerR + 18;               // generous escape zone around the flow
        if (ax * ax + ay * ay + az * az < dr * dr) { danger = true; if (c.dangerR > biggest) biggest = c.dangerR; }
      }
      state.avaInZone = danger;
      if (live) {
        if (!state.avaWatch) { state.avaWatch = 1; state.avaEpHit = false; state.avaEscT = 0; }
        if (danger) state.avaEscT += dt;
      } else if (state.avaWatch) {
        state.avaWatch = 0;
        if (!state.avaEpHit && state.avaEscT >= 1.0) {
          state.avaEscaped++;
          const bonus = 100 + Math.min(100, Math.round(state.avaEscT * 20)) + (biggest >= 12 ? 50 : (biggest >= 10 ? 25 : 0));
          state.bonusScore += bonus;
          this.feedback.toast('🌨️ AVALANCHE ESCAPE +' + bonus);
          this.feedback.popup(this.sleigh.shipGroup.position, '+' + bonus + ' ESCAPE', '#9fd8ff');
          this.audio.sfx.milestone();
          state.shake = Math.max(state.shake, 0.2);
        }
      }
    }

    this.collectibles.updatePresents(dt, ts, this.gameT, attract, px, py, pz);
    this.collectibles.updatePowers(dt, this.gameT, attract, px, py, pz);

    const tn = state.boosting ? 4 : 2;
    for (let i = 0; i < tn; i++) {
      const c = state.boosting ? [1, 0.62, 0.25] : [1, 0.85, .55];
      this.fx.trailSys.emit(px + rand(-1.5, 1.5), py - 0.6 + rand(-0.5, 0.5), pz + 2.5 + rand(0, 1),
        rand(-2, 2), rand(0, 2) + 0.5, rand(10, 20), c[0], c[1], c[2], 0.55);
    }
    /* Snow trails: low flight kicks snow off the runners (more when boosting and
       the lower you fly); the spray drifts back with the airflow. */
    const alt0 = py - this.terrain.heightAt(px, pz);
    if (alt0 < 14 && !attract) {
      const sn = (state.boosting ? 3 : 1) + Math.round(clamp((14 - alt0) / 4, 0, 2));
      for (let i = 0; i < sn; i++) {
        this.fx.trailSys.emit(px + rand(-2.2, 2.2), py - 0.4 + rand(-0.3, 0.3), pz + rand(1, 3),
          rand(-3, 3) - state.vx * 0.3, rand(-1, 1.5), rand(6, 14), 0.92, 0.95, 1.0, rand(0.4, 0.8));
      }
      /* powder wake on low passes: soft puffs kicked off the runners that hang
       * in the air behind the team (convincing visuals, cheap simulation) */
      if (alt0 < 8) {
        const pn = (state.boosting ? 4 : 2) + Math.round(clamp((8 - alt0) / 2, 0, 3));
        for (let i = 0; i < pn; i++) {
          this.fx.powderSys.emit(px + rand(-2.6, 2.6), py - 1.0 + rand(-0.4, 0.4), pz + rand(2, 6),
            rand(-2, 2) - state.vx * 0.25, rand(0.4, 2.2), rand(3, 8), 0.93, 0.96, 1.0, rand(0.7, 1.2));
        }
      }
    }
    /* Boost: the team itself glows — teal sparks stream off each reindeer */
    if (state.boosting && !attract) {
      for (const d of this.sleigh.deer) {
        const dp = d.obj.position;
        this.fx.trailSys.emit(dp.x + rand(-0.5, 0.5), dp.y + rand(0, 1.5), dp.z + rand(0, 1),
          rand(-1, 1), rand(0.5, 2), rand(8, 16), 0.3, 0.95, 0.6, 0.7);
      }
    }
    /* green aurora shimmer rising off the boost trail */
    if (state.boosting) {
      for (let i = 0; i < 2; i++) {
        this.fx.trailSys.emit(px + rand(-3, 3), py + rand(-0.5, 2.5), pz + rand(2, 7),
          rand(-1, 1), rand(2, 5), rand(2, 6), 0.25, 1.0, 0.55, 1.1);
      }
    }
    this.fx.updateAurora(dt, this.gameT, px, py, pz);

    this.fwTimer -= dt;
    if (this.fwTimer <= 0) {
      this.fwTimer = rand(2.2, 4.5);
      for (const t of this.terrain.towns) {
        if (t.z1 > pz - 250 && t.z0 < pz + 150) {
          const c = FW_COLORS[(Math.random() * FW_COLORS.length) | 0];
          this.fx.fireworksBurst(t.x + rand(-40, 40), rand(60, 95), t.z + rand(-50, 50), c);
          this.audio.sfx.pop();
          break;
        }
      }
    }

    this.weather.update(dt);
    /* avalanche visibility: an active flow or a hard rumbling warning pulls the
       fog in (and thickens the snow via weather's dust boost); it recovers
       fully the moment the event ends — no permanent state change */
    const vis = this.avalanche.visibility;
    if (vis.fogPull > 0) {
      this.scene.fog.far = Math.min(this.scene.fog.far, lerp(this.scene.fog.far, 150, vis.fogPull));
    }
    this.weather.updateSnow(dt, ts, this.gameT, sg.position);
    this.weather.updateGroundSnow(dt, ts, this.gameT, sg.position);
    this.sky.follow(sg.position);
    /* F8: calm nights pulse the aurora brighter */
    this.sky.update(dt, this.gameT, this.weather.weatherCur, this.weather.curWeatherIdx() === 0);
    this.fx.updateAll(dt);
    this.shockwave.update(dt);

    /* camera */
    /* reduced screen shake (accessibility): the impact shake AND the FOV kicks
       are scaled down together so motion-sensitive players get a calmer ride */
    updateCamera(this.camera, dt, state, px, py, pz, this.camFree, this.settings.reduceShake ? 0.25 : 1);

    this.hud.update(dt);
    if (window.__diagLog && this.gameT > 0.05 && !window.__diagLogged) {
      window.__diagLogged = true;
      console.log('DIAG2 mode=' + state.mode + ' x2T=' + state.x2T + ' ghostT=' + state.ghostT + ' chips="' + this.dom.chipsEl.innerHTML + '" hudHidden=' + this.dom.hud.className);
    }
  }

  /* ---------------- the single game loop ---------------- */
  loop(now) {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(t => this.loop(t));
    this.frameN++;
    if (window.__diagLog && this.frameN <= 3) console.log('DIAG3 frame=' + this.frameN + ' gameT=' + this.gameT.toFixed(2) + ' x2T=' + this.state.x2T.toFixed(1) + ' chips="' + this.dom.chipsEl.innerHTML + '"');
    let dt = (performance.now() - this.last) / 1000; this.last = performance.now();
    this.__wallMs = dt * 1000;                 // unclamped frame cost for ?perf
    dt = Math.min(dt, 0.05);
    /* The animation clock only advances while the world is alive. Advancing it
       during pause would teleport every gameT-driven position (obstacle sway,
       aurora shimmer, team bob) the instant the run resumes. */
    if (this.state.mode !== 'paused') this.gameT += dt;
    /* ?freeze test hook: render without simulating (frozen model-inspection shots) */
    if (this.state.mode === 'playing' || this.state.mode === 'menu') {
      if (!window.__freezeSim) this.update(dt, this.state.mode === 'menu');
    } else if (this.state.mode === 'over') {
      this.weather.updateSnow(dt, 1, this.gameT, this.sleigh.shipGroup.position);
      this.weather.updateGroundSnow(dt, 1, this.gameT, this.sleigh.shipGroup.position);
      this.fx.updateAll(dt);
      this.sky.follow(this.sleigh.shipGroup.position);
    }
    this.feedback.updatePopups(dt);      // F2 popups animate in every mode
    this.audio.updateWind();             // F11 wind loop scales with speed + weather
    this.audio.updateHoofbeats();        // reindeer stride thuds (throttled)
    this.renderer.render(this.scene, this.camera);
    /* ?perf: real-time frame stats (draw calls / triangles / fps EMA) every 5 s
     * of rendered frames — used by the headless performance check */
    if (window.__perf && this.frameN % 150 === 0) {
      const r = this.renderer.info.render;
      console.log('PERF frame=' + this.frameN + ' wallMs=' + (this.__wallMs || 0).toFixed(1) + ' fpsEma=' + (1 / Math.max(this.fpsEma, 1e-4)).toFixed(1) +
        ' calls=' + r.calls + ' tris=' + r.triangles + ' children=' + this.scene.children.length +
        ' towns=' + this.terrain.towns.length + ' quality=' + this.state.quality);
    }
    this.fpsEma = lerp(this.fpsEma, dt, 0.05);
    if (this.fpsEma > 0.03 && this.settings.quality === 'auto') {
      this.qualTimer += dt;
      if (this.qualTimer > 2.5 && this.state.quality > 0) {
        this.state.quality--; this.qualTimer = 0;
        if (this.state.quality === 1) this.renderer.setPixelRatio(1);
        else this.renderer.setPixelRatio(0.75);
      }
    } else this.qualTimer = 0;
  }

  start() {
    /* Idempotent: a second call must never spawn a second animation loop. */
    if (this.running || this.destroyed) return;
    this.running = true;
    this.rafId = requestAnimationFrame(t => this.loop(t));
  }
}
