/* ================= power-ups & frost blasts =================
 * Power-up application (magnet / shield / slow time / extra life / frost nova /
 * ghost flight / double gifts) and the ring shatter that clears obstacles AND
 * caught presents without scoring them (D1 — intentional: smashed gifts pay 0).
 * Gameplay improvement pass: every power has a clear purpose, a balanced
 * duration from the POWER_BALANCE table, distinct activation feedback (toast +
 * chime + colour burst at the sleigh) and an expiry toast so the player always
 * knows when a power runs out. Stacking rule: timed powers EXTEND (capped at
 * stackCap so they can never be stacked indefinitely); instant powers re-fire;
 * the extra life keeps its heart cap. Durations were tuned so no power is
 * strictly better than skipping it — see GAMEPLAY_CHANGES.md. */
import { POWER_TYPES, POWER_BALANCE, giftHex, GIFT_TYPES } from '../core/config.js';

export function createPowerups(game) {
  const powerups = {};

  powerups.apply = function (t) {
    const state = game.state;
    const def = POWER_TYPES[t];
    const B = POWER_BALANCE;
    if (def.id === 'magnet') {
      state.magnetT = Math.min(B.stackCap, state.magnetT + B.magnet);
    } else if (def.id === 'shield') {
      state.shieldT = Math.min(B.stackCap, state.shieldT + B.shield);
      game.sleigh.shieldMesh.visible = true;
    } else if (def.id === 'slow') {
      state.slowT = Math.min(B.stackCap, state.slowT + B.slow);
    } else if (def.id === 'nova') {
      powerups.frostNova();
    } else if (def.id === 'ghost') {
      state.ghostT = Math.min(B.stackCap, state.ghostT + B.ghost);
    } else if (def.id === 'x2') {
      state.x2T = Math.min(B.stackCap, state.x2T + B.x2);
    } else {
      state.lives = Math.min(B.lifeMax, state.lives + 1);
    }
    /* activation feedback: per-power motif + toast + colour burst at the sleigh */
    game.audio.sfx.power(def.id);
    game.feedback.toast(def.icon + ' ' + def.label + '!');
    const p = game.sleigh.shipGroup.position;
    game.fx.burstAt(p, def.color, 18, 9);
  };

  /* Countdown every power timer here (single source) so expiry fires exactly
     once, with feedback. Called from Game.update() for the playing/menu modes. */
  powerups.tickTimers = function (dt) {
    const state = game.state;
    function tick(key, icon, label) {
      if (state[key] > 0) {
        state[key] -= dt;
        if (state[key] <= 0) {
          state[key] = 0;
          if (key === 'shieldT') game.sleigh.shieldMesh.visible = false;
          game.feedback.toast(icon + ' ' + label + ' faded');
        }
      }
    }
    tick('magnetT', '🧲', 'GIFT MAGNET');
    tick('shieldT', '🛡️', 'SHIELD');
    tick('slowT', '⏳', 'SLOW TIME');
    tick('ghostT', '👻', 'GHOST FLIGHT');
    tick('x2T', '✨', 'DOUBLE GIFTS');
    if (state.blastCD > 0) state.blastCD -= dt;
  };

  /* frost nova & frost blast shatter everything in the ring: ice obstacles AND
     the presents floating in it — caught gifts are smashed, not collected */
  powerups.shatterAround = function (cx, cy, cz, R) {
    let n = 0;
    for (const o of game.obstacles.list) {
      if (!o.active) continue;
      const dx = o.mesh.position.x - cx, dy = o.mesh.position.y - cy, dz = o.mesh.position.z - cz;
      const rr = R + o.boundR;
      if (dx * dx + dy * dy + dz * dz < rr * rr) {
        /* AUDIT FIX (2026-12-20, N4): a shattered gate wall must mark its gate hit —
           otherwise gliding through the now-empty gap still paid the +35 "clean
           glide" refill for a force-cleared gate. */
        if (o.gate != null) o.gate.hit = true;
        o.active = false; o.mesh.visible = false; n++;
        game.fx.burstAt(o.mesh.position, 0xcfe8ff, 16, 11);
      }
    }
    for (const p of game.collectibles.list) {
      if (!p.active) continue;
      const dx = p.mesh.position.x - cx, dy = p.mesh.position.y - cy, dz = p.mesh.position.z - cz;
      const rr = R + 2;
      if (dx * dx + dy * dy + dz * dz < rr * rr) {
        p.active = false; p.mesh.visible = false; n++;
        game.fx.burstAt(p.mesh.position, giftHex(GIFT_TYPES[p.type]), 14, 9);
      }
    }
    return n;
  };

  powerups.frostNova = function () {
    const state = game.state;
    const p = game.sleigh.shipGroup.position;
    powerups.shatterAround(p.x, p.y, p.z, POWER_BALANCE.novaR);
    game.shockwave.trigger(p, POWER_BALANCE.novaR - 20);
    state.shake = Math.max(state.shake, 0.7);
    game.audio.sfx.nova();
  };

  powerups.frostBlast = function () {
    const state = game.state;
    if (state.mode !== 'playing' || state.blastCD > 0) return;
    state.blastCD = POWER_BALANCE.blastCD;
    const p = game.sleigh.shipGroup.position;
    powerups.shatterAround(p.x, p.y, p.z, POWER_BALANCE.blastR);
    game.shockwave.trigger(p, POWER_BALANCE.blastR - 2);
    state.shake = Math.max(state.shake, 0.55);
    game.audio.sfx.blast();
    game.feedback.toast('❄️ FROST BLAST!');
  };

  return powerups;
}