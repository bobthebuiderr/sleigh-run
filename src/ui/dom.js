/* ================= DOM references =================
 * Every element id the game touches, grabbed once, plus the error banner.
 * Mirrors the original `dom.js` block of the single-file game. */

export function grabDom() {
  const $ = id => document.getElementById(id);
  const dom = {
    hud: $('hud'), scoreEl: $('score'), giftsEl: $('gifts'), timeEl: $('time'), comboEl: $('combo'),
    livesEl: $('lives'), speedEl: $('speed'), weatherEl: $('weather'), boostFill: $('boostFill'),
    boostWrap: $('boostWrap'),
    chipsEl: $('chips'), msgEl: $('msg'), hintEl: $('hint'), blastFill: $('blastFill'),
    startScreen: $('startScreen'), overScreen: $('overScreen'), overStats: $('overStats'),
    bestLine2: $('bestLine2'), bestVal: $('bestVal'), pauseScreen: $('pauseScreen'),
    flashEl: $('flash'), slowTintEl: $('slowTint'), errEl: $('err'),
    comboBarWrap: $('comboBarWrap'), comboBar: $('comboBar'), distEl: $('dist'),
    lifetimeLine: $('lifetimeLine'), touchPauseBtn: $('touchPause'),
    startBtn: $('startBtn'), settingsBtn: $('settingsBtn'),
    resetBestBtn: $('resetBestBtn'), settingsPanel: $('settingsPanel'),
    settingsScrim: $('settingsScrim'), setCloseB: $('setClose'), heartPopEl: $('heartPop'),
    setSoundB: $('setSound'), setQualB: $('setQual'),
    setWeatherB: $('setWeather'), setHintsB: $('setHints'),
    setInvB: $('setInv'),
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
