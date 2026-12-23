/* ================= screen feedback =================
 * Toast messages, the damage flash, and the F2 floating score popups (DOM
 * labels projected from world position, rising and fading over ~0.9 s, capped
 * at 12 concurrent).
 * Moved verbatim from the original single-file implementation. */
import * as THREE from 'three';

export function createFeedback(game) {
  const fb = {};
  const dom = game.dom;
  let msgTimer = null;

  fb.toast = function (s) {
    dom.msgEl.textContent = s; dom.msgEl.style.opacity = 1;
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => { dom.msgEl.style.opacity = 0; }, 1800);
  };

  /* −1♥ pinned beside the hearts HUD, scale-pop on every life loss */
  fb.heartPop = function () {
    const el = dom.heartPopEl;
    el.classList.remove('show');
    void el.offsetWidth;              // reflow so repeated hits restart the pop
    el.classList.add('show');
  };

  /* red screen-edge vignette; crashes hold it longer so the hit reads.
     Reduced flashing (accessibility, 2026-12-23) keeps the vignette as a gentle
     wash — the hit still reads, the full-screen flash does not. */
  fb.flash = function (ms) {
    dom.flashEl.style.opacity = game.settings.reduceFlashing ? 0.22 : 0.6;
    clearTimeout(fb.flashT);
    fb.flashT = setTimeout(() => { dom.flashEl.style.opacity = 0; }, ms || 100);
  };

  /* F2: floating score popups */
  const popLayer = document.createElement('div');
  popLayer.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:12';
  document.body.appendChild(popLayer);
  const pops = [];
  const _popV = new THREE.Vector3();
  fb.pops = pops;

  fb.popup = function (pos, text, color) {
    if (pops.length >= 12) { const old = pops.shift(); old.el.remove(); }
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = 'position:absolute;left:0;top:0;transform:translate(-50%,-50%);font-weight:700;font-size:19px;white-space:nowrap;color:' + color + ';text-shadow:0 1px 6px rgba(0,0,0,.75)';
    popLayer.appendChild(el);
    pops.push({ el, x: pos.x, y: pos.y, z: pos.z, t: 0 });
  };

  fb.updatePopups = function (dt) {
    const camera = game.camera;
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    for (let i = pops.length - 1; i >= 0; i--) {
      const p = pops[i];
      p.t += dt;
      if (p.t > 0.9) { p.el.remove(); pops.splice(i, 1); continue; }
      _popV.set(p.x, p.y, p.z).project(camera);
      if (_popV.z > 1) { p.el.style.opacity = '0'; continue; }
      const sx = (_popV.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-_popV.y * 0.5 + 0.5) * window.innerHeight;
      p.el.style.left = sx + 'px';
      p.el.style.top = (sy - (p.t / 0.9) * 46) + 'px';
      p.el.style.opacity = String(Math.max(0, 1 - Math.pow(p.t / 0.9, 1.4)));
    }
  };

  fb.clearPopups = function () { for (const p of pops) p.el.remove(); pops.length = 0; };

  /* AUDIT FIX (2026-12-20, N6): teardown hygiene — clear the toast/flash timers and
     remove the popup layer so nothing fires into (or lingers over) a destroyed game */
  fb.cleanup = function () {
    clearTimeout(msgTimer); msgTimer = null;
    clearTimeout(fb.flashT); fb.flashT = null;
    if (popLayer.parentNode) popLayer.parentNode.removeChild(popLayer);
  };

  return fb;
}
