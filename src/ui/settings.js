/* ================= settings panel =================
 * The five settings rows (sound / quality / weather / hints / invert Y), their
 * labels, persistence (F6) and the sound toggle used by the M key.
 * Moved verbatim from the original single-file implementation. */
import { saveSettings } from '../core/storage.js';

export function createSettingsUI(game) {
  const ui = {};
  const dom = game.dom;

  ui.setSound = function (on) {
    game.settings.sound = on;
    game.audio.setMuted(!on);
    dom.setSoundB.textContent = on ? 'ON' : 'OFF';
  };
  /* User-facing toggle (sound button + M key): persist like every other row —
     setSound itself is also called during loadSettings, where no save is needed. */
  ui.toggleSound = function () { ui.setSound(!game.settings.sound); saveSettings(game.settings); };

  ui.refreshLabels = function () {
    dom.setSoundB.textContent = game.settings.sound ? 'ON' : 'OFF';
    dom.setQualB.textContent = game.settings.quality.toUpperCase();
    dom.setWeatherB.textContent = game.settings.weather.toUpperCase();
    dom.setHintsB.textContent = game.settings.hints ? 'ON' : 'OFF';
    dom.setInvB.textContent = game.settings.invertY ? 'ON' : 'OFF';
  };

  ui.wire = function (lis) {
    lis.on(dom.setSoundB, 'click', e => { e.stopPropagation(); ui.toggleSound(); });
    lis.on(dom.setQualB, 'click', e => {
      e.stopPropagation();
      game.settings.quality = game.settings.quality === 'auto' ? 'high' : (game.settings.quality === 'high' ? 'low' : 'auto');
      dom.setQualB.textContent = game.settings.quality.toUpperCase();
      game.applyQuality();
      saveSettings(game.settings);
    });
    lis.on(dom.setWeatherB, 'click', e => {
      e.stopPropagation();
      const order = ['auto', 'calm', 'snowfall', 'blizzard'];
      game.settings.weather = order[(order.indexOf(game.settings.weather) + 1) % order.length];
      dom.setWeatherB.textContent = game.settings.weather.toUpperCase();
      saveSettings(game.settings);
    });
    lis.on(dom.setHintsB, 'click', e => {
      e.stopPropagation();
      game.settings.hints = !game.settings.hints;
      dom.setHintsB.textContent = game.settings.hints ? 'ON' : 'OFF';
      saveSettings(game.settings);
    });
    lis.on(dom.setInvB, 'click', e => {
      e.stopPropagation();
      game.settings.invertY = !game.settings.invertY;
      dom.setInvB.textContent = game.settings.invertY ? 'ON' : 'OFF';
      saveSettings(game.settings);
    });
  };

  return ui;
}
