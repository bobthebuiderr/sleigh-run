/* ================= HUD =================
 * Score / gifts / time / distance / lives / speed / weather label / combo bar /
 * boost & blast meters / power-up chips / slow-time tint. Throttled to 10 Hz
 * with a dirty flag. D5: the weather label shows the regime actually being
 * flown, marking the target while transitioning.
 * 2026-12-23 polish pass: meters carry text readouts (boost %, blast READY /
 * countdown) and the hearts carry a numeric count, so no critical state is
 * communicated by colour or icon alone. Reduced flashing softens the slow-time
 * tint instead of switching it off (the power still reads).
 * Moved verbatim from the original single-file implementation. */
import { clamp, fmtTime } from '../core/utils.js';
import { WEATHER } from '../core/config.js';

export function createHud(game) {
  const hud = { hudTimer: 0, hudDirty: true };

  hud.markDirty = function () { hud.hudDirty = true; };

  hud.update = function (dt) {
    const dom = game.dom, state = game.state;
    hud.hudTimer += dt;
    if (hud.hudTimer < 0.1 && !hud.hudDirty) return;
    hud.hudTimer = 0; hud.hudDirty = false;
    const total = state.giftScore + state.bonusScore + Math.floor(state.elapsed * 8);
    dom.scoreEl.textContent = total.toLocaleString();
    dom.giftsEl.textContent = '🎁 ' + state.giftCount;
    dom.timeEl.textContent = fmtTime(state.elapsed);
    dom.distEl.textContent = Math.floor(state.distance).toLocaleString() + ' m';
    dom.livesEl.textContent = '❤️'.repeat(state.lives) + '🤍'.repeat(Math.max(0, 5 - state.lives));
    dom.livesCountEl.textContent = state.lives + ' / 5 hearts';
    dom.speedEl.textContent = Math.round(state.worldSpeed * 3.2);
    /* D5: show the weather actually being flown; mark the target while transitioning */
    const ci = game.weather.curWeatherIdx(), ti = WEATHER.indexOf(game.weather.weatherTarget);
    dom.weatherEl.textContent = (ci === ti) ? game.weather.weatherTarget.name : (WEATHER[ci].name + ' ▸ ' + game.weather.weatherTarget.name);
    dom.comboEl.textContent = (state.comboN >= 2) ? ('COMBO ×' + state.comboN) : '';
    if (state.comboN >= 1) {   // F1: combo timer bar
      dom.comboLine.classList.remove('hidden');
      dom.comboBarWrap.classList.remove('hidden');
      dom.comboBar.style.width = Math.round(clamp(state.comboT / 2.5, 0, 1) * 100) + '%';
    } else {
      dom.comboLine.classList.add('hidden');
      dom.comboBarWrap.classList.add('hidden');
    }
    dom.boostFill.style.width = state.boost + '%';
    dom.boostVal.textContent = Math.round(state.boost) + '%';
    dom.blastFill.style.width = (100 - state.blastCD / 12 * 100) + '%';
    /* frost blast cooldown as text — ready vs counting down, never colour-only */
    dom.blastVal.textContent = state.blastCD > 0 ? Math.ceil(state.blastCD) + 's' : 'Ready';
    let chips = '';
    /* environmental event indicator (2026-12-21 environment pass): the active
     * event stays pinned on the HUD through warn + active so it is never missed */
    if (state.eventLabel) chips += '<span>⚠ ' + state.eventLabel + '</span>';
    /* avalanche warning escalation + in-flow proximity: the player always
        knows whether the mountain is loading up or the flow is on top of them */
    if (state.avaInZone) chips += '<span>🌨️ IN THE FLOW</span>';
    else if (state.avWarnLvl >= 3) chips += '<span>⚠️ AVALANCHE! MOVE!</span>';
    else if (state.avWarnLvl === 2) chips += '<span>⚠️ RUMBLING…</span>';
    else if (state.avWarnLvl === 1) chips += '<span>❄️ rumble ahead</span>';
    if (state.magnetT > 0) chips += '<span>🧲 magnet ' + state.magnetT.toFixed(1) + 's</span>';
    if (state.shieldT > 0) chips += '<span>🛡️ shield ' + state.shieldT.toFixed(1) + 's</span>';
    if (state.slowT > 0) chips += '<span>⏳ slow ' + state.slowT.toFixed(1) + 's</span>';
    if (state.ghostT > 0) chips += '<span>👻 ghost ' + state.ghostT.toFixed(1) + 's</span>';
    if (state.x2T > 0) chips += '<span>✨ ×2 ' + state.x2T.toFixed(1) + 's</span>';
    if (state.boostGlide) chips += '<span>💨 glide</span>';
    dom.chipsEl.innerHTML = chips;
    dom.boostWrap.style.boxShadow = state.boostGlide ? '0 0 12px rgba(120,220,255,.65)' : 'none';
    /* slow-time tint: reduced flashing keeps a gentle tint so the power still
       reads without a strong full-screen wash */
    dom.slowTintEl.style.opacity = (state.slowT > 0) ? (game.settings.reduceFlashing ? '0.45' : '1') : '0';
  };

  return hud;
}