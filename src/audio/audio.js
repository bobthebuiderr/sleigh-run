/* ================= audio =================
 * WebAudio manager rebuilt for the 2026-12-23 polish pass:
 *
 *  MIXING — three buses under one master gain:
 *      master ──► destination
 *      musicBus ──► master   (jingle-bells BGM only)
 *      sfxBus   ──► master   (every one-shot + every ambient bed)
 *  so the settings panel can drive Master / Music / Sound-effect sliders
 *  independently. Every level change ramps with setTargetAtTime (no clicks),
 *  pause ducks the master to 15%, mute zeroes it, and game-over stops the
 *  BGM and fades every bed through the normal per-frame updates.
 *
 *  CONTEXTUAL AUDIO — the beds follow the flight:
 *      wind bed        gain/brightness scale with airspeed AND the weather
 *                      regime (blizzards add a howling band on top)
 *      runner bed      a soft snow hiss while the sleigh flies low (sleigh
 *                      movement over the valley floor)
 *      avalanche bed   deep rumble swelling with the warning level and flow
 *                      proximity (unchanged contract, smoother ramps)
 *      hoofbeats       soft gallop thuds at the team's real stride rate
 *      village tells   distance-attenuated church bells, sparkles and
 *                      fireworks pops near settlements
 *      event tells     gust / creak / ice crack / tree snap / rumble
 *
 *  ANTI-SPAM — frequent layers (hoofbeats, boulder thuds, ice cracks, tree
 *  snaps, gift chimes) go through a per-key throttle so rapid events never
 *  stack into a wall of sound; one-shots stay sparse by design.
 *
 *  UNLOCK — the context is created lazily on the first user gesture
 *  (ensureAudio from startRun), exactly as before: no audio ever plays
 *  before the player interacts.
 *
 * Moved from the original single-file implementation; the public surface
 * (sfx.*, setAvaBed, updateWind, duckMaster, setMuted, startBgm, stopBgm,
 * stopWind, stopAvaBed, resume, ensureAudio) is preserved for every caller.
 */
import { clamp } from '../core/utils.js';
import { BELLS, FLIGHT } from '../core/config.js';

export function createAudio(game) {
  const audio = {
    actx: null, master: null, musicBus: null, sfxBus: null, noiseBuf: null, muted: false,
    /* mixing levels in percent — defaults match the old single 0.5 master feel */
    volMaster: 70, volMusic: 70, volSfx: 80,
    bgmTimer: null, bgmNodes: [],
    windSrc: null, windGain: null, windFilter: null,
    howlSrc: null, howlGain: null, howlFilter: null,
    runnerSrc: null, runnerGain: null, runnerFilter: null,
    avaSrc: null, avaGain: null, avaFilter: null,
    lastSfx: Object.create(null),   // per-key throttle stamps (ctx seconds)
    hoofPhase: 0,
  };

  /* ---------- mixing helpers ---------- */

  function masterTarget() {
    const base = audio.muted ? 0 : audio.volMaster / 100;
    return game.state.mode === 'paused' ? base * 0.15 : base;
  }

  function ramp(param, value, tau) {
    if (!audio.actx || !param) return;
    param.setTargetAtTime(value, audio.actx.currentTime, tau || 0.05);
  }

  /* Apply all three sliders (+ mute + pause duck) with smooth ramps.
     Called on load, on every settings change, on mute and on pause. */
  audio.setVolumes = function (m, mu, s) {
    if (typeof m === 'number') audio.volMaster = clamp(m, 0, 100);
    if (typeof mu === 'number') audio.volMusic = clamp(mu, 0, 100);
    if (typeof s === 'number') audio.volSfx = clamp(s, 0, 100);
    if (!audio.actx) return;
    ramp(audio.master.gain, masterTarget(), 0.06);
    ramp(audio.musicBus.gain, audio.volMusic / 100, 0.08);
    ramp(audio.sfxBus.gain, audio.volSfx / 100, 0.08);
  };

  /* ---------- context creation (first user gesture only) ---------- */

  function ensureAudio() {
    if (audio.actx) return;
    try {
      audio.actx = new (window.AudioContext || window.webkitAudioContext)();
      audio.master = audio.actx.createGain();
      audio.master.gain.value = masterTarget();
      audio.master.connect(audio.actx.destination);
      audio.musicBus = audio.actx.createGain();
      audio.musicBus.gain.value = audio.volMusic / 100;
      audio.musicBus.connect(audio.master);
      audio.sfxBus = audio.actx.createGain();
      audio.sfxBus.gain.value = audio.volSfx / 100;
      audio.sfxBus.connect(audio.master);
      audio.noiseBuf = (function () {
        const b = audio.actx.createBuffer(1, audio.actx.sampleRate, audio.actx.sampleRate);
        const d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        return b;
      })();
      /* wind bed: looping noise, gain/brightness scale with airspeed + weather */
      audio.windSrc = audio.actx.createBufferSource(); audio.windSrc.buffer = audio.noiseBuf; audio.windSrc.loop = true;
      audio.windFilter = audio.actx.createBiquadFilter(); audio.windFilter.type = 'lowpass'; audio.windFilter.frequency.value = 300;
      audio.windGain = audio.actx.createGain(); audio.windGain.gain.value = 0;
      audio.windSrc.connect(audio.windFilter); audio.windFilter.connect(audio.windGain); audio.windGain.connect(audio.sfxBus);
      audio.windSrc.start();
      /* blizzard howl: a resonant mid band that only opens up in heavy weather */
      audio.howlSrc = audio.actx.createBufferSource(); audio.howlSrc.buffer = audio.noiseBuf; audio.howlSrc.loop = true;
      audio.howlFilter = audio.actx.createBiquadFilter(); audio.howlFilter.type = 'bandpass'; audio.howlFilter.frequency.value = 480; audio.howlFilter.Q.value = 1.6;
      audio.howlGain = audio.actx.createGain(); audio.howlGain.gain.value = 0;
      audio.howlSrc.connect(audio.howlFilter); audio.howlFilter.connect(audio.howlGain); audio.howlGain.connect(audio.sfxBus);
      audio.howlSrc.start();
      /* runner bed: the sleigh's own movement — a soft snow hiss while flying low */
      audio.runnerSrc = audio.actx.createBufferSource(); audio.runnerSrc.buffer = audio.noiseBuf; audio.runnerSrc.loop = true;
      audio.runnerFilter = audio.actx.createBiquadFilter(); audio.runnerFilter.type = 'lowpass'; audio.runnerFilter.frequency.value = 900;
      audio.runnerGain = audio.actx.createGain(); audio.runnerGain.gain.value = 0;
      audio.runnerSrc.connect(audio.runnerFilter); audio.runnerFilter.connect(audio.runnerGain); audio.runnerGain.connect(audio.sfxBus);
      audio.runnerSrc.start();
      /* avalanche bed: deep looping rumble swelling with warning + flow proximity */
      audio.avaSrc = audio.actx.createBufferSource(); audio.avaSrc.buffer = audio.noiseBuf; audio.avaSrc.loop = true;
      audio.avaFilter = audio.actx.createBiquadFilter(); audio.avaFilter.type = 'lowpass'; audio.avaFilter.frequency.value = 100;
      audio.avaGain = audio.actx.createGain(); audio.avaGain.gain.value = 0;
      audio.avaSrc.connect(audio.avaFilter); audio.avaFilter.connect(audio.avaGain); audio.avaGain.connect(audio.sfxBus);
      audio.avaSrc.start();
    } catch (e) { audio.actx = null; }
  }

  /* ---------- one-shot primitives ---------- */

  function tone(f, dur, type, vol, when, slideTo, track, bus) {
    if (!audio.actx) return;
    const t0 = audio.actx.currentTime + (when || 0);
    const o = audio.actx.createOscillator(), g = audio.actx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(bus || audio.sfxBus);
    o.start(t0); o.stop(t0 + dur + 0.05);
    if (track) track.push(o);   // BGM notes are tracked so stopBgm can cancel them
  }

  function noiseSfx(dur, vol, when, filterFreq, filterType, bus) {
    if (!audio.actx) return;
    const t0 = audio.actx.currentTime + (when || 0);
    const s = audio.actx.createBufferSource(); s.buffer = audio.noiseBuf; s.loop = true;
    const f = audio.actx.createBiquadFilter(); f.type = filterType || 'lowpass'; f.frequency.value = filterFreq || 800;
    const g = audio.actx.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, vol), t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(bus || audio.sfxBus);
    s.start(t0); s.stop(t0 + dur + 0.05);
  }

  /* per-key throttle: returns true when the key fired too recently (skip it) */
  function throttled(key, ms) {
    if (!audio.actx) return true;
    const t = audio.actx.currentTime;
    const last = audio.lastSfx[key];
    if (last !== undefined && t - last < ms / 1000) return true;
    audio.lastSfx[key] = t;
    return false;
  }
  audio.throttled = throttled;

  /* ---------- sound effects ---------- */

  audio.sfx = {
    /* gift pickup: combo-pitched chime + a soft sparkle overtone */
    collect(n) {
      if (throttled('collect', 55)) return;
      const f = 620 * Math.pow(1.055, Math.min(n, 12));
      tone(f, 0.16, 'triangle', 0.16);
      tone(f * 2, 0.1, 'sine', 0.045, 0.01);
    },
    /* power-up activation: each power gets its own short motif */
    power(id) {
      switch (id) {
        case 'magnet': tone(392, 0.22, 'triangle', 0.12, 0, 784); tone(784, 0.18, 'sine', 0.07, 0.12); break;
        case 'shield': tone(523, 0.34, 'sine', 0.12); tone(659, 0.34, 'sine', 0.10, 0.02); tone(784, 0.4, 'sine', 0.09, 0.04); break;
        case 'slow':   tone(660, 0.3, 'sine', 0.12, 0, 330); tone(494, 0.35, 'sine', 0.08, 0.1, 247); break;
        case 'ghost':  tone(880, 0.25, 'sine', 0.08, 0, 1175); tone(1175, 0.3, 'sine', 0.06, 0.12); break;
        case 'x2':     tone(523, 0.12, 'triangle', 0.11); tone(659, 0.12, 'triangle', 0.11, 0.09); tone(784, 0.12, 'triangle', 0.11, 0.18); tone(1046, 0.2, 'triangle', 0.12, 0.27); break;
        case 'life':   tone(440, 0.16, 'sine', 0.12); tone(554, 0.16, 'sine', 0.12, 0.12); tone(659, 0.3, 'sine', 0.13, 0.24); break;
        case 'nova':   tone(523, 0.3, 'sine', 0.14); tone(659, 0.3, 'sine', 0.12, 0.07); tone(784, 0.35, 'sine', 0.12, 0.14); break;
        default:       tone(523, 0.3, 'sine', 0.14); tone(659, 0.3, 'sine', 0.12, 0.07); tone(784, 0.35, 'sine', 0.12, 0.14);
      }
    },
    /* collision: impact noise + falling thud + a debris rattle tail */
    crash() {
      noiseSfx(0.35, 0.3, 0, 500);
      tone(120, 0.4, 'sine', 0.25, 0, 55);
      noiseSfx(0.22, 0.08, 0.06, 2400, 'highpass');
    },
    shield() { tone(880, 0.25, 'square', 0.08); noiseSfx(0.2, 0.12, 0, 2000); },
    /* frost nova: deep boom + ice sparkle (the pickup/ring version) */
    nova() {
      noiseSfx(0.5, 0.2, 0, 1200);
      tone(300, 0.55, 'sine', 0.22, 0, 80);
      tone(1200, 0.25, 'triangle', 0.07, 0.02, 300);
      tone(1568, 0.2, 'sine', 0.04, 0.1);
    },
    /* frost blast: sharper, punchier — a crack + shockwave thud + rising sweep */
    blast() {
      noiseSfx(0.16, 0.24, 0, 2600, 'highpass');
      tone(200, 0.35, 'sine', 0.24, 0, 60);
      noiseSfx(0.4, 0.16, 0.02, 1400);
      tone(440, 0.3, 'triangle', 0.09, 0.02, 880);
    },
    /* avalanche release roar (vol scales with flow size) */
    ava(vol) { const v = vol || 1; noiseSfx(0.9, 0.24 * v, 0, 300); tone(92, 0.8, 'sine', 0.22 * v, 0, 44); },
    pop() { noiseSfx(0.18, 0.07, 0, 900); },
    over() { tone(392, 0.3, 'sine', 0.2); tone(330, 0.3, 'sine', 0.2, 0.28); tone(262, 0.5, 'sine', 0.2, 0.56); },
    milestone() { tone(523, 0.12, 'triangle', 0.12); tone(659, 0.12, 'triangle', 0.12, 0.09); tone(784, 0.2, 'triangle', 0.14, 0.18); tone(1046, 0.3, 'triangle', 0.12, 0.27); },
    skim() { tone(392, 0.1, 'sine', 0.08); tone(494, 0.12, 'sine', 0.08, 0.08); },
    scrape() { noiseSfx(0.28, 0.2, 0, 900); tone(150, 0.22, 'sine', 0.1, 0, 70); },
    boostWhoosh() { noiseSfx(0.45, 0.14, 0, 1600); tone(160, 0.4, 'sawtooth', 0.05, 0, 480); },
    /* avalanche warning rumble — escalates with the warning level (1-3) */
    rumble(lvl) {
      const l = lvl || 1;
      const v = l >= 3 ? 1.6 : (l === 2 ? 1.25 : 1);
      noiseSfx(1.3 + 0.25 * l, 0.13 * v, 0, 150 + 45 * l);
      tone(60 - 5 * l, 1.1 + 0.2 * l, 'sine', 0.13 * v, 0, 36);
      if (l >= 3) { noiseSfx(0.6, 0.11, 0.22, 95); tone(70, 0.5, 'sine', 0.1, 0.22, 40); }
    },
    closecall() { noiseSfx(0.1, 0.05, 0, 3000); tone(1500, 0.07, 'triangle', 0.04, 0, 2200); },
    gate() { tone(700, 0.15, 'triangle', 0.1); tone(1050, 0.2, 'triangle', 0.1, 0.1); },
    /* village church bell — vol attenuates with distance from the steeple */
    bell(vol) {
      const v = vol === undefined ? 1 : clamp(vol, 0.15, 1);
      tone(523, 1.1, 'sine', 0.045 * v, 0, 519);
      tone(1046, 0.8, 'sine', 0.018 * v, 0.02, 1040);
      tone(262, 1.3, 'sine', 0.03 * v, 0, 260);
      tone(523, 0.9, 'sine', 0.03 * v, 0.55, 519);   // second strike
    },
    /* village sparkle: a tiny distant sleigh-bell shimmer near settlements */
    villageSparkle() {
      if (throttled('vsparkle', 2600)) return;
      const f = 1800 + Math.random() * 800;
      tone(f, 0.12, 'sine', 0.02);
      tone(f * 1.5, 0.1, 'sine', 0.012, 0.05);
    },
    gust() { noiseSfx(1.6, 0.14, 0, 700); tone(170, 1.2, 'sine', 0.04, 0, 90); },
    crack() { noiseSfx(0.12, 0.1, 0, 2600); tone(950, 0.1, 'square', 0.025, 0, 520); tone(1500, 0.08, 'square', 0.016, 0.06, 850); },
    /* ice cracking under low flight over a frozen lake — throttled */
    iceCrack() {
      if (throttled('ice', 900)) return;
      audio.sfx.crack();
      noiseSfx(0.3, 0.05, 0.05, 400);
    },
    creak() { tone(230, 0.55, 'sawtooth', 0.02, 0, 140); tone(180, 0.4, 'sawtooth', 0.014, 0.3, 120); },
    chime() { tone(784, 0.5, 'sine', 0.035); tone(1046, 0.6, 'sine', 0.025, 0.12); },
    /* tree snap: a falling pine breaking — low thud + splintering crack */
    treeSnap() {
      if (throttled('tree', 160)) return;
      tone(110, 0.25, 'sine', 0.14, 0, 55);
      noiseSfx(0.18, 0.12, 0, 1000);
      noiseSfx(0.12, 0.07, 0.05, 3000, 'highpass');
    },
    /* boulder impact: deep thud + snow burst, volume by impact energy */
    boulderThud(vol) {
      if (throttled('boulder', 110)) return;
      const v = clamp(vol || 0.5, 0.15, 1);
      tone(75, 0.3, 'sine', 0.16 * v, 0, 42);
      noiseSfx(0.25, 0.12 * v, 0, 300);
    },
    /* reindeer hoofbeat: one soft stride thud (throttled, speed-scaled) */
    hoofbeat(vol) {
      if (throttled('hoof', 85)) return;
      const v = clamp(vol || 0.3, 0.05, 1);
      tone(88, 0.07, 'sine', 0.05 * v, 0, 62);
      noiseSfx(0.05, 0.02 * v, 0, 500);
    },
  };

  /* ---------- background music ---------- */

  function schedulePhrase() {
    if (!audio.actx) return;
    audio.bgmNodes.length = 0;                 // track one phrase of notes at a time
    let t = audio.actx.currentTime + 0.1;
    const beat = 0.42;
    let bassAlt = 0;
    for (const nt of BELLS) {
      const when = t - audio.actx.currentTime;
      tone(nt[0], nt[1] * beat * 0.95, 'sine', 0.045, when, null, audio.bgmNodes, audio.musicBus);
      tone(nt[0] * 2, nt[1] * beat * 0.5, 'sine', 0.012, when, null, audio.bgmNodes, audio.musicBus);
      /* soft accompaniment: a gentle bass note every two beats (C/G alternate)
         + a barely-there bell tick on the beat so the phrase has a pulse */
      if (bassAlt % 2 === 0) {
        const bassF = (bassAlt % 4 === 0) ? 130.81 : 98.0;
        tone(bassF, beat * 1.8, 'triangle', 0.022, when, null, audio.bgmNodes, audio.musicBus);
      }
      noiseSfx(0.03, 0.006, when, 6000, 'highpass', audio.musicBus);
      t += nt[1] * beat;
      bassAlt++;
    }
    const dur = t - audio.actx.currentTime;
    audio.bgmTimer = setTimeout(schedulePhrase, dur * 1000 + 1800);
  }
  audio.startBgm = function () { if (audio.bgmTimer === null) schedulePhrase(); };
  /* Stop the jingle COMPLETELY: clear the scheduler AND cancel every note of the
     current phrase that is still scheduled — the tail must never ring after
     game-over or overlap the fresh phrase after pause→resume. */
  audio.stopBgm = function () {
    if (audio.bgmTimer !== null) { clearTimeout(audio.bgmTimer); audio.bgmTimer = null; }
    if (audio.actx) {
      const now = audio.actx.currentTime;
      for (const o of audio.bgmNodes) {
        try { o.stop(now); } catch (e) { }
        try { o.disconnect(); } catch (e) { }
      }
      audio.bgmNodes.length = 0;
    }
  };

  /* ---------- ambient beds (called every frame from the game loop) ---------- */

  function stopBed(src, gain, filter) {
    if (src) { try { src.stop(); } catch (e) { } try { src.disconnect(); } catch (e) { } }
    if (gain) { try { gain.disconnect(); } catch (e) { } }
    if (filter) { try { filter.disconnect(); } catch (e) { } }
  }

  audio.stopWind = function () {
    stopBed(audio.windSrc, audio.windGain, audio.windFilter);
    stopBed(audio.howlSrc, audio.howlGain, audio.howlFilter);
    stopBed(audio.runnerSrc, audio.runnerGain, audio.runnerFilter);
    audio.windSrc = null; audio.windGain = null; audio.windFilter = null;
    audio.howlSrc = null; audio.howlGain = null; audio.howlFilter = null;
    audio.runnerSrc = null; audio.runnerGain = null; audio.runnerFilter = null;
  };

  audio.stopAvaBed = function () {
    stopBed(audio.avaSrc, audio.avaGain, audio.avaFilter);
    audio.avaSrc = null; audio.avaGain = null; audio.avaFilter = null;
  };

  /* avalanche rumble bed: intensity 0-1 swells the deep loop while the mountain
     rumbles / a flow is near; 0 fades it out. Called every frame. */
  audio.setAvaBed = function (intensity) {
    if (!audio.actx || !audio.avaGain) return;
    const v = clamp(intensity || 0, 0, 1);
    audio.avaGain.gain.setTargetAtTime(v * 0.17, audio.actx.currentTime, 0.3);
    audio.avaFilter.frequency.setTargetAtTime(80 + v * 80, audio.actx.currentTime, 0.3);
  };

  /* wind / howl / runner beds follow the flight every frame:
     - wind: airspeed + weather regime (blizzards are louder and brighter)
     - howl: a resonant band that only opens in heavy weather
     - runner: sleigh movement — snow hiss while flying low and fast */
  audio.updateWind = function () {
    if (!audio.actx || !audio.windGain) return;
    const state = game.state;
    const on = (state.mode === 'playing' || state.mode === 'menu');
    const speedK = clamp(state.worldSpeed / 240, 0, 1);
    const windU = (game.weather && game.weather.weatherCur) ? game.weather.weatherCur.wind : 1.2;
    const wk = clamp((windU - 1.2) / 6.8, 0, 1);           // calm 0 → blizzard 1
    const t = audio.actx.currentTime;
    /* wind bed */
    audio.windGain.gain.setTargetAtTime(on ? 0.045 + 0.095 * speedK + 0.05 * wk : 0, t, 0.25);
    audio.windFilter.frequency.setTargetAtTime(220 + state.worldSpeed * 3 + wk * 320, t, 0.25);
    /* blizzard howl */
    if (audio.howlGain) {
      audio.howlGain.gain.setTargetAtTime(on ? wk * 0.05 * (0.4 + 0.6 * speedK) : 0, t, 0.35);
      audio.howlFilter.frequency.setTargetAtTime(420 + state.worldSpeed * 1.5 + Math.sin(game.gameT * 0.7) * 60, t, 0.35);
    }
    /* runner bed: sleigh movement over the snow */
    if (audio.runnerGain) {
      let runner = 0;
      if (on && state.mode === 'playing' && game.terrain && game.sleigh) {
        const sp = game.sleigh.shipGroup.position;
        const alt = sp.y - game.terrain.heightAt(sp.x, sp.z);
        if (alt < 12) runner = clamp((12 - alt) / 12, 0, 1) * clamp(state.worldSpeed / 150, 0, 1) * 0.055;
      }
      audio.runnerGain.gain.setTargetAtTime(runner, t, 0.2);
      audio.runnerFilter.frequency.setTargetAtTime(700 + state.worldSpeed * 2.5, t, 0.2);
    }
  };

  /* reindeer hoofbeats: soft thuds at the team's real gallop rate while flying.
     Reads the gallop phase the team animation already advances; each half-stride
     crossing fires one throttled thud scaled with effort. */
  audio.updateHoofbeats = function () {
    if (!audio.actx || !game.sleigh) return;
    const state = game.state;
    if (state.mode !== 'playing' || state.worldSpeed < 18) { audio.hoofPhase = game.sleigh.gallopPhase; return; }
    const phase = game.sleigh.gallopPhase;
    const prev = audio.hoofPhase;
    audio.hoofPhase = phase;
    /* count half-stride crossings since the last frame */
    const k0 = Math.floor(prev / Math.PI), k1 = Math.floor(phase / Math.PI);
    if (k1 > k0) {
      const effort = clamp(0.3 + state.worldSpeed / 180 + (state.boosting ? 0.25 : 0), 0.3, 1);
      audio.sfx.hoofbeat(effort);
    }
  };

  /* ---------- pause / mute ---------- */

  /* Duck the mix while paused: the master ramps to 15% of its current level
     (stopBgm cancels the jingle outright, so only in-flight SFX tails duck).
     No-op before the first user gesture created the context. */
  audio.duckMaster = function (on) {
    if (!audio.actx || !audio.master) return;
    ramp(audio.master.gain, masterTarget(), 0.06);
  };

  audio.setMuted = function (m) {
    audio.muted = m;
    /* AUDIT FIX carried over (2026-12-20, N10): respect the pause-duck level and
       ramp smoothly — and never touch the gain before the context exists. */
    if (!audio.actx || !audio.master) return;
    ramp(audio.master.gain, masterTarget(), 0.04);
  };

  audio.resume = function () { if (audio.actx && audio.actx.state === 'suspended') audio.actx.resume(); };

  /* test hook: the level the master gain is ramping toward right now (mute +
     pause-duck aware) — CTEST asserts the duck math without waiting on ramps */
  audio.masterTarget = masterTarget;

  audio.ensureAudio = ensureAudio;
  audio.tone = tone;
  audio.noiseSfx = noiseSfx;

  return audio;
}