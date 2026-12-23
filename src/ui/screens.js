/* ================= screens & menu buttons =================
 * Start / game-over / pause overlays, their buttons and click-to-start flows,
 * the settings-panel toggles, the touch pause button, and the game-over stats
 * rendering (F9).
 * 2026-12-23 polish pass:
 *  - ONBOARDING FIX: the menu previously told every player "steer with the
 *    arrow keys" although the game fully supports touch. The controls card,
 *    goal text and press prompt are now rendered per device (keyboard /
 *    touch / both), so the instructions always match the real controls.
 *  - The game-over screen reports the full run summary (final score, best,
 *    distance, survival time, gifts, highest combo, avalanches escaped,
 *    obstacles avoided) with a NEW RECORD badge.
 *  - Focus moves to the primary button when a screen appears (keyboard /
 *    screen-reader users always land on the actionable control).
 * Moved from the original single-file implementation. */
import { store, BEST_KEY } from '../core/storage.js';
import { fmtTime } from '../core/utils.js';
import { TOUCH_DEVICE } from '../input/input.js';

export function createScreens(game) {
  const screens = {};
  const dom = game.dom;

  /* ---------- onboarding copy (device-aware) ---------- */

  /* The controls card lists ONLY the schemes the player can actually use.
     Keyboard players get keys; touch players get gestures + buttons. The
     game never claims a keyboard is required. */
  screens.renderControls = function () {
    const rows = TOUCH_DEVICE
      ? [
          ['Drag anywhere', 'steer & climb / dive'],
          ['Hold / BOOST button', 'boost'],
          ['Tap or ❄ button', 'frost blast'],
          ['⏸ button', 'pause'],
        ]
      : [
          ['← → or A D', 'steer'],
          ['↑ ↓ or W S', 'climb & dive'],
          ['Shift or Space', 'boost'],
          ['F', 'frost blast'],
          ['P · M', 'pause · sound'],
        ];
    dom.controlsCard.innerHTML = rows.map(r =>
      '<div class="ck"><b>' + r[0] + '</b><span>' + r[1] + '</span></div>'
    ).join('');
  };

  /* Device-neutral goal text (no keyboard claim) + the matching press prompt. */
  screens.renderMenuCopy = function () {
    dom.goalText.textContent = 'Grab gifts, dodge hazards and boost through the night. Every hit costs a heart — lose all three and the flight ends.';
    dom.pressLine.textContent = TOUCH_DEVICE ? 'Tap anywhere to fly' : 'Press Enter — or click — to fly';
    screens.renderControls();
  };

  /* keyboard / screen-reader focus: land on the primary action of each screen */
  function focusEl(el) { if (el && el.focus) { try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); } } }
  screens.focusStart = function () { focusEl(dom.startBtn); };
  screens.focusOver = function () { focusEl(dom.retryBtn); };
  screens.focusPause = function () { focusEl(dom.resumeBtn); };

  /* The settings panel is a modal overlay: while it is open, ANY click or tap
      outside the panel (and outside its two toggle buttons) closes it instead of
      activating whatever is underneath (e.g. click-to-start must not launch the
      run with the panel stuck open over the game). The toggle buttons stop
      propagation in their own handlers, so they never trigger this close. */
  /* single source of truth for the modal: panel + scrim + dimmed background
      move together, so no path can leave a scrim or dim class stranded */
  screens.settingsOpen = function () { return dom.settingsPanel.classList.contains('open'); };
  screens.closeSettings = function () {
    dom.settingsPanel.classList.remove('open');
    dom.settingsScrim.classList.add('hidden');
    document.body.classList.remove('settings-open');
  };
  screens.toggleSettings = function () {
    if (screens.settingsOpen()) { screens.closeSettings(); return; }
    dom.settingsPanel.classList.add('open');
    dom.settingsScrim.classList.remove('hidden');
    document.body.classList.add('settings-open');
  };

  screens.wire = function (lis) {
    /* document-level dismiss: capture phase so it runs before every screen
       handler below; clicks on the panel or on a settings toggle are ignored */
    lis.on(document, 'click', e => {
      if (!screens.settingsOpen()) return;
      if (e.target.closest('#settingsPanel')) return;
      if (e.target.closest('#settingsBtn') || e.target.closest('#pauseSettingsBtn')) return;
      screens.closeSettings();
      e.stopPropagation();
      e.preventDefault();
    }, true);
    /* Mode guards on every screen button: when a button holds focus, Enter
       fires BOTH the window keydown handler and the button click — the guard
       makes the second dispatch a no-op instead of double-starting /
       double-toggling the run. */
    lis.on(dom.startBtn, 'click', e => { e.stopPropagation(); if (game.state.mode === 'menu') game.startRun(); });
    lis.on(dom.settingsBtn, 'click', e => { e.stopPropagation(); screens.toggleSettings(); });
    lis.on(dom.resetBestBtn, 'click', e => { e.stopPropagation(); store.del(BEST_KEY); dom.bestVal.textContent = '0'; game.feedback.toast('best score reset'); });
    lis.on(dom.retryBtn, 'click', e => { e.stopPropagation(); if (game.state.mode === 'over') game.startRun(); });
    lis.on(dom.menuBtn, 'click', e => { e.stopPropagation(); game.backToMenu(); });
    lis.on(dom.touchPauseBtn, 'click', e => { e.stopPropagation(); game.togglePause(); });
    lis.on(dom.resumeBtn, 'click', e => { e.stopPropagation(); if (game.state.mode === 'paused') game.togglePause(); });
    lis.on(dom.pauseSettingsBtn, 'click', e => { e.stopPropagation(); screens.toggleSettings(); });
    lis.on(dom.setCloseB, 'click', e => { e.stopPropagation(); screens.closeSettings(); });
    lis.on(dom.quitBtn, 'click', e => { e.stopPropagation(); game.backToMenu(); });
    lis.on(dom.startScreen, 'click', e => {
      if (screens.settingsOpen()) return;   // first click dismisses the panel (document capture handler)
      if (e.target.closest('button') || e.target.closest('#settingsPanel')) return;
      if (game.state.mode === 'menu') game.startRun();
    });
    lis.on(dom.overScreen, 'click', e => {
      if (e.target.closest('button')) return;
      if (game.state.mode === 'over') game.startRun();
    });
    lis.on(dom.pauseScreen, 'click', e => {
      if (e.target.closest('button')) return;
      if (game.state.mode === 'paused') game.togglePause();
    });
    if (TOUCH_DEVICE) {
      document.body.classList.add('touch-ui');
      dom.touchPauseBtn.classList.remove('hidden');
      dom.touchBoostBtn.classList.remove('hidden');
      dom.touchBlastBtn.classList.remove('hidden');
    }
    screens.renderMenuCopy();
  };

  /* F9 + 2026-12-23 polish: the end screen reports the whole run — a hero
     score with a NEW RECORD badge, then three tidy stat groups. `info`
     carries { isBest, best, total } computed by Game.gameOver. */
  screens.renderOverStats = function (state, info) {
    const row = (label, value) =>
      '<div class="row"><span>' + label + '</span><b>' + value + '</b></div>';
    let html = '<div class="scoreHero">' +
      '<span class="shLabel">Final score</span>' +
      '<span class="shVal">' + (info.total).toLocaleString() + '</span>' +
      (info.isBest ? '<span class="recordBadge">★ New record</span>' : '') +
      '</div>';
    html += '<div class="statGroup"><h3>Flight</h3>' +
      row('Distance flown', Math.floor(state.distance).toLocaleString() + ' m') +
      row('Survival time', fmtTime(state.elapsed)) +
      row('Best score', info.best.toLocaleString()) +
      '</div>';
    html += '<div class="statGroup"><h3>Gifts</h3>' +
      row('Presents collected', '🎁 ' + state.giftCount) +
      row('Highest combo', '×' + state.bestCombo) +
      row('Near misses', String(state.nearMisses || 0)) +
      '</div>';
    html += '<div class="statGroup"><h3>Hazards</h3>' +
      row('Avalanches escaped', String(state.avaEscaped || 0)) +
      row('Obstacles avoided', String(state.obAvoided || 0)) +
      row('Avalanches faced', String(state.avaSpawned || 0)) +
      '</div>';
    dom.overStats.innerHTML = html;
  };

  return screens;
}