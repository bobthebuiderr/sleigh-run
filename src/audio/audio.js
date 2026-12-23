/* ================= audio =================
 * WebAudio manager: procedural SFX, the jingle-bells BGM phrase scheduler,
 * the speed-scaled wind bed (F11) and pause ducking. Created lazily on the
 * first user gesture (ensureAudio), exactly as in the original.
 * Moved verbatim from the original single-file implementation. */
import { clamp } from '../core/utils.js';
import { BELLS } from '../core/config.js';

export function createAudio(game) {
  const audio = {
    actx: null, master: null, noiseBuf: null, muted: false,
    bgmTimer: null, bgmNodes: [], windSrc: null, windGain: null, windFilter: null,
    avaSrc: null, avaGain: null, avaFilter: null,
  };

  function ensureAudio() {
    if (audio.actx) return;
    try {
      audio.actx = new (window.AudioContext || window.webkitAudioContext)();
      audio.master = audio.actx.createGain();
      audio.master.gain.value = audio.muted ? 0 : 0.5;
      audio.master.connect(audio.actx.destination);
      audio.noiseBuf = (function () {
        const b = audio.actx.createBuffer(1, Math.floor(audio.actx.sampleRate * 0.5), audio.actx.sampleRate);
        const d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        return b;
      })();
      /* F11: looping wind bed — gain/brightness scale with airspeed */
      audio.windSrc = audio.actx.createBufferSource(); audio.windSrc.buffer = audio.noiseBuf; audio.windSrc.loop = true;
      audio.windFilter = audio.actx.createBiquadFilter(); audio.windFilter.type = 'lowpass'; audio.windFilter.frequency.value = 300;
      audio.windGain = audio.actx.createGain(); audio.windGain.gain.value = 0;
      audio.windSrc.connect(audio.windFilter); audio.windFilter.connect(audio.windGain); audio.windGain.connect(audio.master);
      audio.windSrc.start();
      /* avalanche bed: a deep looping rumble whose gain/brightness swell with
         the warning level and the proximity of an active flow (setAvaBed) */
      audio.avaSrc = audio.actx.createBufferSource(); audio.avaSrc.buffer = audio.noiseBuf; audio.avaSrc.loop = true;
      audio.avaFilter = audio.actx.createBiquadFilter(); audio.avaFilter.type = 'lowpass'; audio.avaFilter.frequency.value = 100;
      audio.avaGain = audio.actx.createGain(); audio.avaGain.gain.value = 0;
      audio.avaSrc.connect(audio.avaFilter); audio.avaFilter.connect(audio.avaGain); audio.avaGain.connect(audio.master);
      audio.avaSrc.start();
    } catch (e) { audio.actx = null; }
  }

  function tone(f, dur, type, vol, when, slideTo, track) {
    if (!audio.actx) return;
    const t0 = audio.actx.currentTime + (when || 0);
    const o = audio.actx.createOscillator(), g = audio.actx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(audio.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
    if (track) track.push(o);   // BGM notes are tracked so stopBgm can cancel them
  }

  function noiseSfx(dur, vol, when, filterFreq) {
    if (!audio.actx) return;
    const t0 = audio.actx.currentTime + (when || 0);
    const s = audio.actx.createBufferSource(); s.buffer = audio.noiseBuf; s.loop = true;
    const f = audio.actx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filterFreq || 800;
    const g = audio.actx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(audio.master);
    s.start(t0); s.stop(t0 + dur + 0.05);
  }

  audio.sfx = {
    collect(n) { tone(620 * Math.pow(1.055, Math.min(n, 12)), 0.16, 'triangle', 0.16); },
    power() { tone(523, 0.3, 'sine', 0.14); tone(659, 0.3, 'sine', 0.12, 0.07); tone(784, 0.35, 'sine', 0.12, 0.14); },
    crash() { noiseSfx(0.35, 0.3, 0, 500); tone(120, 0.4, 'sine', 0.25, 0, 55); },
    shield() { tone(880, 0.25, 'square', 0.08); noiseSfx(0.2, 0.12, 0, 2000); },
    nova() { noiseSfx(0.45, 0.22, 0, 1400); tone(340, 0.5, 'sine', 0.2, 0, 90); tone(1200, 0.25, 'triangle', 0.08, 0.02, 300); },
    ava(vol) { const v = vol || 1; noiseSfx(0.9, 0.24 * v, 0, 300); tone(92, 0.8, 'sine', 0.22 * v, 0, 44); },
    pop() { noiseSfx(0.18, 0.07, 0, 900); },
    over() { tone(392, 0.3, 'sine', 0.2); tone(330, 0.3, 'sine', 0.2, 0.28); tone(262, 0.5, 'sine', 0.2, 0.56); },
    /* F5/F3/F4/D6/F11 feedback sounds */
    milestone() { tone(523, 0.12, 'triangle', 0.12); tone(659, 0.12, 'triangle', 0.12, 0.09); tone(784, 0.2, 'triangle', 0.14, 0.18); tone(1046, 0.3, 'triangle', 0.12, 0.27); },
    skim() { tone(392, 0.1, 'sine', 0.08); tone(494, 0.12, 'sine', 0.08, 0.08); },
    scrape() { noiseSfx(0.28, 0.2, 0, 900); tone(150, 0.22, 'sine', 0.1, 0, 70); },
    boostWhoosh() { noiseSfx(0.45, 0.14, 0, 1600); tone(160, 0.4, 'sawtooth', 0.05, 0, 480); },
    /* avalanche warning rumble — escalates with the warning level (1-3):
       louder, longer, deeper, and level 3 adds a second cracking wave */
    rumble(lvl) {
      const l = lvl || 1;
      const v = l >= 3 ? 1.6 : (l === 2 ? 1.25 : 1);
      noiseSfx(1.3 + 0.25 * l, 0.13 * v, 0, 150 + 45 * l);
      tone(60 - 5 * l, 1.1 + 0.2 * l, 'sine', 0.13 * v, 0, 36);
      if (l >= 3) { noiseSfx(0.6, 0.11, 0.22, 95); tone(70, 0.5, 'sine', 0.1, 0.22, 40); }
    },
    closecall() { noiseSfx(0.1, 0.05, 0, 3000); tone(1500, 0.07, 'triangle', 0.04, 0, 2200); },
    gate() { tone(700, 0.15, 'triangle', 0.1); tone(1050, 0.2, 'triangle', 0.1, 0.1); },
    /* ---- 2026-12-21 environment pass: event tells + village church bell ---- */
    bell() { tone(523, 1.1, 'sine', 0.045, 0, 519); tone(1046, 0.8, 'sine', 0.018, 0.02, 1040); tone(262, 1.3, 'sine', 0.03, 0, 260); },
    gust() { noiseSfx(1.6, 0.14, 0, 700); tone(170, 1.2, 'sine', 0.04, 0, 90); },
    crack() { noiseSfx(0.12, 0.1, 0, 2600); tone(950, 0.1, 'square', 0.025, 0, 520); tone(1500, 0.08, 'square', 0.016, 0.06, 850); },
    creak() { tone(230, 0.55, 'sawtooth', 0.02, 0, 140); tone(180, 0.4, 'sawtooth', 0.014, 0.3, 120); },
    chime() { tone(784, 0.5, 'sine', 0.035); tone(1046, 0.6, 'sine', 0.025, 0.12); },
  };

  function schedulePhrase() {
    if (!audio.actx) return;
    audio.bgmNodes.length = 0;                 // track one phrase of notes at a time
    let t = audio.actx.currentTime + 0.1;
    const beat = 0.42;
    for (const nt of BELLS) {
      tone(nt[0], nt[1] * beat * 0.95, 'sine', 0.045, t - audio.actx.currentTime, null, audio.bgmNodes);
      tone(nt[0] * 2, nt[1] * beat * 0.5, 'sine', 0.012, t - audio.actx.currentTime, null, audio.bgmNodes);
      t += nt[1] * beat;
    }
    const dur = t - audio.actx.currentTime;
    audio.bgmTimer = setTimeout(schedulePhrase, dur * 1000 + 1800);
  }
  audio.startBgm = function () { if (audio.bgmTimer === null) schedulePhrase(); };
  /* Stop the jingle COMPLETELY: clear the scheduler AND cancel every note of the
     current phrase that is still scheduled. Each phrase schedules ~12 s of notes
     up front, so clearing only the timer would let the tail ring at full volume
     after game-over — and overlap the fresh phrase after pause→resume. */
  audio.stopBgm = function () {
    if (audio.bgmTimer !== null) { clearTimeout(audio.bgmTimer); audio.bgmTimer = null; }
    if (audio.actx) {
      const now = audio.actx.currentTime;
      for (const o of audio.bgmNodes) {
        try { o.stop(now); } catch (e) { }     // cancels now; mutes notes that never started
        try { o.disconnect(); } catch (e) { }
      }
      audio.bgmNodes.length = 0;
    }
  };

  /* teardown: the looping wind bed must not outlive the game */
  audio.stopWind = function () {
    if (audio.windSrc) { try { audio.windSrc.stop(); } catch (e) { } try { audio.windSrc.disconnect(); } catch (e) { } audio.windSrc = null; }
    if (audio.windGain) { try { audio.windGain.disconnect(); } catch (e) { } audio.windGain = null; }
    if (audio.windFilter) { try { audio.windFilter.disconnect(); } catch (e) { } audio.windFilter = null; }
  };

  /* avalanche rumble bed: intensity 0-1 swells the deep loop while the
     mountain rumbles / a flow is near; 0 fades it out. Called every frame
     from the avalanche system. */
  audio.setAvaBed = function (intensity) {
    if (!audio.actx || !audio.avaGain) return;
    const v = clamp(intensity || 0, 0, 1);
    audio.avaGain.gain.setTargetAtTime(v * 0.16, audio.actx.currentTime, 0.25);
    audio.avaFilter.frequency.setTargetAtTime(85 + v * 70, audio.actx.currentTime, 0.25);
  };
  audio.stopAvaBed = function () {
    if (audio.avaSrc) { try { audio.avaSrc.stop(); } catch (e) { } try { audio.avaSrc.disconnect(); } catch (e) { } audio.avaSrc = null; }
    if (audio.avaGain) { try { audio.avaGain.disconnect(); } catch (e) { } audio.avaGain = null; }
    if (audio.avaFilter) { try { audio.avaFilter.disconnect(); } catch (e) { } audio.avaFilter = null; }
  };

  /* F11: wind loop follows the airspeed; fades out when the run ends */
  audio.updateWind = function () {
    if (!audio.actx || !audio.windGain) return;
    const state = game.state;
    const on = (state.mode === 'playing' || state.mode === 'menu');
    const tgt = on ? clamp(state.worldSpeed / 240, 0, 1) * 0.14 : 0;
    audio.windGain.gain.setTargetAtTime(tgt, audio.actx.currentTime, 0.2);
    audio.windFilter.frequency.setTargetAtTime(220 + state.worldSpeed * 3, audio.actx.currentTime, 0.2);
  };

  /* F11: duck the mix while paused. stopBgm cancels the jingle outright, so only
     in-flight SFX tails are ducked here. */
  audio.duckMaster = function (on) {
    if (!audio.actx || !audio.master) return;
    audio.master.gain.setTargetAtTime(on ? (audio.muted ? 0 : 0.08) : (audio.muted ? 0 : 0.5), audio.actx.currentTime, 0.06);
  };

  audio.setMuted = function (m) {
    audio.muted = m;
    if (!audio.master) return;
    /* AUDIT FIX (2026-12-20, N10): respect the pause-duck level and ramp smoothly —
       a direct .value = 0.5 write un-dudded the mix when sound was toggled while
       paused and jumped any in-progress duckMaster ramp. */
    const tgt = m ? 0 : (game.state.mode === 'paused' ? 0.08 : 0.5);
    audio.master.gain.setTargetAtTime(tgt, audio.actx.currentTime, 0.03);
  };

  audio.resume = function () { if (audio.actx && audio.actx.state === 'suspended') audio.actx.resume(); };

  audio.ensureAudio = ensureAudio;
  audio.tone = tone;
  audio.noiseSfx = noiseSfx;

  return audio;
}
