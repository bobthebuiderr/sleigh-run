/* ================= input =================
 * Keyboard (steer / climb-dive / boost / frost blast / pause / mute), the
 * window-blur and tab-hidden auto-pause guards, and the F12 touch controls
 * (drag to steer · hold to boost · quick tap = frost blast).
 * 2026-12-23 polish pass: dedicated on-screen BOOST (hold) and ❄ (tap)
 * buttons for touch devices — multi-touch friendly (a steering finger and a
 * boost finger coexist), with pointer capture so a drag that slides off the
 * button still releases cleanly. Only 'touch' pointers engage the gesture
 * layer, so desktop mice keep the click flows.
 * Moved verbatim from the original single-file implementation. */
import { clamp } from '../core/utils.js';

export const TOUCH_DEVICE = (function () { try { return matchMedia('(pointer:coarse)').matches; } catch (e) { return false; } })();

export function createInput(game) {
  const input = {
    keys: { left: false, right: false, up: false, down: false, boost: false },
    boostHeld: new Set(),   // held boost source codes (Shift/Space) so one release can't drop the other
    touch: { active: false, mode: '', x0: 0, y0: 0, steerX: 0, steerY: 0, boost: false, boostBtn: false, downT: 0, ptr: -1 },
  };
  game.keys = input.keys;
  game.boostHeld = input.boostHeld;
  game.touch = input.touch;

  function touchReset() {
    const t = input.touch;
    t.active = false; t.mode = ''; t.steerX = 0; t.steerY = 0; t.boost = false; t.boostBtn = false; t.ptr = -1;
  }
  input.touchReset = touchReset;

  /* AUDIT FIX (2026-12-20, M3): shared held-input reset. The blur guard always
     cleared keys, but switching browser tabs fires visibilitychange WITHOUT a
     window blur (the window keeps OS focus), so keyups never reach the page —
     a key released while the tab was hidden stayed held forever and the sleigh
     steered/boosted on its own after resume. Both guards now reset identically. */
  function resetInput() {
    input.keys.left = input.keys.right = input.keys.up = input.keys.down = input.keys.boost = false;
    input.boostHeld.clear();
    game.state.boostCut = false;
    touchReset();
  }

  input.wire = function (lis) {
    lis.on(window, 'keydown', e => {
      const c = e.code;
      if (c === 'ArrowLeft' || c === 'ArrowRight' || c === 'ArrowUp' || c === 'ArrowDown' || c === 'Space') e.preventDefault();
      if (c === 'ArrowLeft' || c === 'KeyA') input.keys.left = true;
      if (c === 'ArrowRight' || c === 'KeyD') input.keys.right = true;
      if (c === 'ArrowUp' || c === 'KeyW') input.keys.up = true;
      if (c === 'ArrowDown' || c === 'KeyS') input.keys.down = true;
      if (c === 'ShiftLeft' || c === 'ShiftRight' || c === 'Space') { input.boostHeld.add(c); input.keys.boost = true; }
      if (e.repeat) return;
      /* the open settings panel eats Enter/Escape/KeyP first: it closes instead of
         starting the run or toggling pause underneath it. AUDIT FIX (2026-12-20,
         N8): KeyP used to reach togglePause, resuming the run with the modal
         settings panel still stranded over the live game. */
      if (game.screens.settingsOpen() && (c === 'Enter' || c === 'Escape' || c === 'KeyP')) { game.screens.closeSettings(); return; }
      if (c === 'KeyF') game.powerups.frostBlast();
      if (c === 'Enter') {
        if (game.state.mode === 'menu' || game.state.mode === 'over') game.startRun();
        else if (game.state.mode === 'paused') game.togglePause();
      }
      if (c === 'KeyP' || c === 'Escape') game.togglePause();
      if (c === 'KeyM') game.toggleMute();
    });
    lis.on(window, 'keyup', e => {
      const c = e.code;
      if (c === 'ArrowLeft' || c === 'KeyA') input.keys.left = false;
      if (c === 'ArrowRight' || c === 'KeyD') input.keys.right = false;
      if (c === 'ArrowUp' || c === 'KeyW') input.keys.up = false;
      if (c === 'ArrowDown' || c === 'KeyS') input.keys.down = false;
      if (c === 'ShiftLeft' || c === 'ShiftRight' || c === 'Space') {
        input.boostHeld.delete(c);
        if (input.boostHeld.size === 0) { input.keys.boost = false; game.state.boostCut = false; }
      }
    });
    lis.on(window, 'blur', () => {
      resetInput();
      if (game.state.mode === 'playing') game.togglePause();
    });
    lis.on(document, 'visibilitychange', () => {
      if (document.hidden) {
        resetInput();                    // M3: no keyups arrive while hidden
        game.audio.stopBgm();
        if (game.state.mode === 'playing') game.togglePause();
      } else {
        game.audio.resume();             // N9: unfreeze a context the browser suspended
      }
    });

    lis.on(window, 'pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      if (e.target.closest('button') || e.target.closest('#settingsPanel')) return;
      if (input.touch.ptr >= 0) return;
      input.touch.ptr = e.pointerId; input.touch.active = true; input.touch.mode = '';
      input.touch.x0 = e.clientX; input.touch.y0 = e.clientY; input.touch.downT = performance.now();
      input.touch.steerX = 0; input.touch.steerY = 0; input.touch.boost = false;
    });
    lis.on(window, 'pointermove', e => {
      if (!input.touch.active || e.pointerId !== input.touch.ptr) return;
      const dx = e.clientX - input.touch.x0, dy = e.clientY - input.touch.y0;
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) input.touch.mode = 'drag';
      if (input.touch.mode === 'drag') {
        input.touch.steerX = clamp(dx / 70, -1, 1);
        input.touch.steerY = clamp(-dy / 70, -1, 1);
      }
    });
    lis.on(window, 'pointerup', e => {
      if (!input.touch.active || e.pointerId !== input.touch.ptr) return;
      if (input.touch.mode === '' && performance.now() - input.touch.downT < 200 && game.state.mode === 'playing') game.powerups.frostBlast();
      touchReset();
    });
    lis.on(window, 'pointercancel', e => { if (e.pointerId === input.touch.ptr) touchReset(); });

    /* ---- dedicated touch buttons (2026-12-23 polish pass) ----
       BOOST is a hold button; ❄ fires a frost blast on press. They are real
       <button>s, so the window pointerdown gesture layer already ignores them
       (closest('button')) — and they work with a second finger while the first
       drags to steer. pointerleave/cancel release the hold if the finger slides
       off or the gesture is stolen. */
    const tb = game.dom.touchBoostBtn, tf = game.dom.touchBlastBtn;
    if (tb) {
      lis.on(tb, 'pointerdown', e => { e.preventDefault(); game.touch.boostBtn = true; });
      lis.on(tb, 'pointerup', e => { e.preventDefault(); game.touch.boostBtn = false; });
      lis.on(tb, 'pointercancel', () => { game.touch.boostBtn = false; });
      lis.on(tb, 'pointerleave', () => { game.touch.boostBtn = false; });
      lis.on(tb, 'contextmenu', e => e.preventDefault());
    }
    if (tf) {
      lis.on(tf, 'pointerdown', e => { e.preventDefault(); if (game.state.mode === 'playing') game.powerups.frostBlast(); });
      lis.on(tf, 'contextmenu', e => e.preventDefault());
    }
  };

  return input;
}
