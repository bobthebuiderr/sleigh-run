/* ================= settings panel =================
 * The settings rows, their labels, persistence (F6) and the sound toggle used
 * by the M key.
 * 2026-12-23 polish pass: the panel grew audio mixing sliders (master / music /
 * sound effects), a control-sensitivity slider and the five accessibility
 * toggles (reduced shake / particles / flashing, larger UI, high-contrast HUD).
 * Sliders apply live while dragging and persist on release; every toggle saves
 * immediately. Side effects (audio buses, body classes) run through
 * Game.applySettings so persistence and live behaviour never diverge.
 * Moved from the original single-file implementation. */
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
    dom.setShakeB.textContent = game.settings.reduceShake ? 'ON' : 'OFF';
    dom.setParticlesB.textContent = game.settings.reduceParticles ? 'ON' : 'OFF';
    dom.setFlashB.textContent = game.settings.reduceFlashing ? 'ON' : 'OFF';
    dom.setLargeUIB.textContent = game.settings.largeUI ? 'ON' : 'OFF';
    dom.setContrastB.textContent = game.settings.highContrast ? 'ON' : 'OFF';
    dom.setMasterR.value = String(game.settings.master);
    dom.setMusicR.value = String(game.settings.music);
    dom.setSfxR.value = String(game.settings.sfx);
    const sensPct = Math.round((game.settings.sensitivity || 1) * 100);
    dom.setSensR.value = String(sensPct);
    dom.setSensV.textContent = sensPct + '%';
  };

  ui.wire = function (lis) {
    /* boolean toggle row: flip, relabel, optional side effect, persist */
    function toggleRow(btn, key, after) {
      lis.on(btn, 'click', e => {
        e.stopPropagation();
        game.settings[key] = !game.settings[key];
        btn.textContent = game.settings[key] ? 'ON' : 'OFF';
        if (after) after();
        saveSettings(game.settings);
      });
    }
    /* slider row: apply live on input, persist on release */
    function sliderRow(input, apply) {
      lis.on(input, 'input', () => apply());
      lis.on(input, 'change', () => { apply(); saveSettings(game.settings); });
    }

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
    toggleRow(dom.setInvB, 'invertY');
    toggleRow(dom.setShakeB, 'reduceShake');
    toggleRow(dom.setParticlesB, 'reduceParticles');
    toggleRow(dom.setFlashB, 'reduceFlashing', () => game.applySettings());
    toggleRow(dom.setLargeUIB, 'largeUI', () => game.applySettings());
    toggleRow(dom.setContrastB, 'highContrast', () => game.applySettings());

    sliderRow(dom.setMasterR, () => {
      game.settings.master = Number(dom.setMasterR.value) || 0;
      game.audio.setVolumes(game.settings.master, game.settings.music, game.settings.sfx);
    });
    sliderRow(dom.setMusicR, () => {
      game.settings.music = Number(dom.setMusicR.value) || 0;
      game.audio.setVolumes(game.settings.master, game.settings.music, game.settings.sfx);
    });
    sliderRow(dom.setSfxR, () => {
      game.settings.sfx = Number(dom.setSfxR.value) || 0;
      game.audio.setVolumes(game.settings.master, game.settings.music, game.settings.sfx);
    });
    sliderRow(dom.setSensR, () => {
      game.settings.sensitivity = (Number(dom.setSensR.value) || 100) / 100;
      dom.setSensV.textContent = dom.setSensR.value + '%';
    });
  };

  return ui;
}