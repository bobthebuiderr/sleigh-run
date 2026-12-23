/* ================= DOM references =================
 * Every element id the game touches, grabbed once, plus the error banner.
 * 2026-12-23 polish pass: the HUD gained meter value readouts, a lives count
 * and touch boost/blast buttons; the menu gained a device-aware controls card,
 * goal text and press prompt; the settings panel gained audio sliders and the
 * accessibility toggles. Mirrors index.html / tests/ctest-page.html. */

export function grabDom() {
  const $ = id => document.getElementById(id);
  const dom = {
    hud: $('hud'), scoreEl: $('score'), giftsEl: $('gifts'), timeEl: $('time'), comboEl: $('combo'),
    comboLine: $('comboLine'),
    livesEl: $('lives'), livesCountEl: $('livesCount'), speedEl: $('speed'), weatherEl: $('weather'),
    boostFill: $('boostFill'), boostWrap: $('boostWrap'), boostVal: $('boostVal'),
    chipsEl: $('chips'), msgEl: $('msg'), hintEl: $('hint'), blastFill: $('blastFill'), blastVal: $('blastVal'),
    startScreen: $('startScreen'), overScreen: $('overScreen'), overStats: $('overStats'),
    bestLine2: $('bestLine2'), bestVal: $('bestVal'), pauseScreen: $('pauseScreen'),
    flashEl: $('flash'), slowTintEl: $('slowTint'), errEl: $('err'),
    comboBarWrap: $('comboBarWrap'), comboBar: $('comboBar'), distEl: $('dist'),
    lifetimeLine: $('lifetimeLine'), touchPauseBtn: $('touchPause'),
    touchBoostBtn: $('touchBoost'), touchBlastBtn: $('touchBlast'),
    controlsCard: $('controlsCard'), goalText: $('goalText'), pressLine: $('pressLine'),
    startBtn: $('startBtn'), settingsBtn: $('settingsBtn'),
    resetBestBtn: $('resetBestBtn'), settingsPanel: $('settingsPanel'),
    settingsScrim: $('settingsScrim'), setCloseB: $('setClose'), heartPopEl: $('heartPop'),
    setSoundB: $('setSound'), setQualB: $('setQual'),
    setWeatherB: $('setWeather'), setHintsB: $('setHints'),
    setInvB: $('setInv'),
    setMasterR: $('setMaster'), setMusicR: $('setMusic'), setSfxR: $('setSfx'),
    setSensR: $('setSens'), setSensV: $('setSensV'),
    setShakeB: $('setShake'), setParticlesB: $('setParticles'), setFlashB: $('setFlash'),
    setLargeUIB: $('setLargeUI'), setContrastB: $('setContrast'),
    retryBtn: $('retryBtn'), menuBtn: $('menuBtn'),
    resumeBtn: $('resumeBtn'), pauseSettingsBtn: $('pauseSettingsBtn'), quitBtn: $('quitBtn'),
  };
  dom.showErr = function (m) { dom.errEl.style.display = 'block'; dom.errEl.textContent = '⚠ ' + m; };
  return dom;
}

/* Listener bag: every listener the game registers goes through it, so the
   whole game can be torn down cleanly (Game.destroy) — listeners are added
   exactly once per boot and removed together. */
export function createListenerBag() {
  const bag = [];
  return {
    on(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      bag.push([target, type, fn, opts]);
    },
    destroy() {
      for (const [target, type, fn, opts] of bag) target.removeEventListener(type, fn, opts);
      bag.length = 0;
    },
  };
}