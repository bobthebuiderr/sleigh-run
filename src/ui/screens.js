/* ================= screens & menu buttons =================
 * Start / game-over / pause overlays, their buttons and click-to-start flows,
 * the settings-panel toggles, the touch pause button, and the game-over stats
 * rendering (F9).
 * Moved verbatim from the original single-file implementation. */
import { store, BEST_KEY } from '../core/storage.js';
import { fmtTime } from '../core/utils.js';
import { TOUCH_DEVICE } from '../input/input.js';

export function createScreens(game) {
  const screens = {};
  const dom = game.dom;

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
    lis.on(dom.startBtn, 'click', e => { e.stopPropagation(); game.startRun(); });
    lis.on(dom.settingsBtn, 'click', e => { e.stopPropagation(); screens.toggleSettings(); });
    lis.on(dom.resetBestBtn, 'click', e => { e.stopPropagation(); store.del(BEST_KEY); dom.bestVal.textContent = '0'; game.feedback.toast('best score reset'); });
    lis.on(dom.retryBtn, 'click', e => { e.stopPropagation(); game.startRun(); });
    lis.on(dom.menuBtn, 'click', e => { e.stopPropagation(); game.backToMenu(); });
    lis.on(dom.touchPauseBtn, 'click', e => { e.stopPropagation(); game.togglePause(); });
    lis.on(dom.resumeBtn, 'click', e => { e.stopPropagation(); game.togglePause(); });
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
    if (TOUCH_DEVICE) dom.touchPauseBtn.classList.remove('hidden');
  };

  /* F9: the end screen reports the run (10 stat rows) */
  screens.renderOverStats = function (state) {
    dom.overStats.innerHTML =
      '<div class="row"><span>Time alive</span><b>' + fmtTime(state.elapsed) + '</b></div>' +
      '<div class="row"><span>Distance flown</span><b>' + Math.floor(state.distance) + ' m</b></div>' +
      '<div class="row"><span>Presents collected</span><b>🎁 ' + state.giftCount + '</b></div>' +
      '<div class="row"><span>Present points</span><b>' + state.giftScore + '</b></div>' +
      '<div class="row"><span>Bonuses (milestones · skims · close calls)</span><b>' + state.bonusScore + '</b></div>' +
      '<div class="row"><span>Time bonus (8 pts/s)</span><b>' + Math.floor(state.elapsed * 8) + '</b></div>' +
      '<div class="row"><span>Near misses</span><b>' + state.nearMisses + '</b></div>' +
      '<div class="row"><span>Best combo</span><b>×' + state.bestCombo + '</b></div>' +
      '<div class="row"><span>Avalanches faced</span><b>' + state.avaSpawned + '</b></div>' +
      '<div class="row"><span>Avalanche escapes</span><b>' + (state.avaEscaped || 0) + '</b></div>' +
      '<div class="row total"><span>SCORE</span><b>' + game.lastTotal + '</b></div>';
  };

  return screens;
}
