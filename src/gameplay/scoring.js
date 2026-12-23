/* ================= scoring =================
 * Present collection with combo bonus (F1), storm-charged ×3 (F10), the
 * gained-score log an avalanche refunds from, and milestone celebrations
 * (F5: every 25th gift). Distance milestones live in the game update loop.
 * Moved verbatim from the original single-file implementation. */
import { rand } from '../core/utils.js';
import { cssHex } from '../core/utils.js';
import { giftHex, GIFT_TYPES, FW_COLORS } from '../core/config.js';

export function createScoring(game) {
  const scoring = {
    /* scores of collected gifts, in order — an avalanche takes the last few back.
       Each entry remembers the gained score AND the gift type, so the lost
       presents can be shown as the exact gifts that were taken. */
    giftScoreLog: [],
  };

  scoring.collectPresent = function (p) {
    const state = game.state;
    const t = GIFT_TYPES[p.type];
    /* F1: combo that matters — each chained gift adds +5 (capped +50). The bonus
       rides inside `gained`, so an avalanche refunds the true amount. */
    const comboBonus = 5 * Math.min(state.comboN, 10);
    const base = t.score * ((state.x2T > 0) ? 2 : 1);       // DOUBLE GIFTS actually doubles
    const gained = base * (p.storm ? 3 : 1) + comboBonus;   // F10: storm-charged ×3
    state.giftScore += gained; state.giftCount++;
    scoring.giftScoreLog.push({ s: gained, t: p.type });     // remember what was gained, and which gift
    if (scoring.giftScoreLog.length > 16) scoring.giftScoreLog.shift();   // only the last 5 entries are ever read
    state.comboN++; state.comboT = 2.5;
    if (state.comboN > state.bestCombo) state.bestCombo = state.comboN;
    game.fx.burstAt(p.mesh.position, p.storm ? 0x9fd8ff : giftHex(t), 20, 8);
    game.feedback.popup(p.mesh.position, ((t.star ? '✨' : '') + (p.storm ? '⚡' : '')) + ' +' + gained,
      p.storm ? '#9fd8ff' : cssHex(giftHex(t)));
    game.audio.sfx.collect(state.comboN);
    p.active = false; p.mesh.visible = false;
    /* F5: every 25th gift — a milestone volley */
    if (state.giftCount >= state.nextGift) {
      state.nextGift += 25; state.bonusScore += 200;
      scoring.milestoneVolley(state.giftCount + ' gifts · +200');
    }
  };

  /* F5: milestone celebrations — fireworks volley + toast + bonus points */
  scoring.milestoneVolley = function (msg) {
    game.feedback.toast('🎉 ' + msg);
    const p = game.sleigh.shipGroup.position;
    for (let i = 0; i < 3; i++) {
      const c = FW_COLORS[(Math.random() * FW_COLORS.length) | 0];
      game.fx.fireworksBurst(p.x + rand(-30, 30), p.y + rand(18, 34), p.z - rand(10, 50), c);
    }
    game.audio.sfx.milestone();
    game.state.shake = Math.max(game.state.shake, 0.25);
  };

  /* An avalanche refunds the true gained amounts of the last n gifts.
     Returns { types, points } so the caller can report exactly what the
     flow took: the gift types (for the tumbling lost-present cascade) and
     the refunded score (for the damage feedback). */
  scoring.loseRecentGifts = function (n) {
    const state = game.state;
    const k = Math.min(n, scoring.giftScoreLog.length);
    let s = 0; const types = [];
    for (let i = 0; i < k; i++) { const e = scoring.giftScoreLog.pop(); s += e.s; types.push(e.t); }
    state.giftScore = Math.max(0, state.giftScore - s);
    state.giftCount = Math.max(0, state.giftCount - k);
    return { types: types, points: s };
  };

  return scoring;
}
