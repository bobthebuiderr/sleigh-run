/* ================= game state =================
 * The single mutable run-state object. Created once per Game instance
 * (core/game.js) and injected into every system that reads it.
 * Fields and defaults are verbatim from the original implementation. */

export function createState() {
  return {
    mode: 'menu', elapsed: 0, lives: 3, giftScore: 0, giftCount: 0,
    vx: 0, vy: 0, boost: 100, boosting: false, boostCut: false, boostGlide: false, invulnT: 0, magnetT: 0, shieldT: 0, slowT: 0,
    ghostT: 0, x2T: 0, blastCD: 0, obHits: 0,
    avNearT: 0, avNeed: 3, avCooldown: 0, avWarned: false, avForce: false, avaHits: 0, avaSpawned: 0, avaRolled: 0, townHits: 0,
    /* avalanche-defining-feature pass: warning escalation level (0-3), last
       released size/flow profile ids, in-flow proximity flag for the HUD */
    avWarnLvl: 0, avaLastSize: '', avaLastFlow: '', avaInZone: false,
    comboN: 0, comboT: 0, shake: 0, worldSpeed: 0, quality: 2,
    distance: 0, bonusScore: 0, nextDist: 1000, nextGift: 25, bestCombo: 0, nearMisses: 0, skimT: 0, townSpan: -1, windForce: 0, ccCool: 0,
    /* gameplay improvement pass: boost surge, speed scoring, avalanche escape,
       power-up expiry feedback counters */
    boostSurge: 0, speedT: 0, avaEscaped: 0, avaWatch: 0, avaEpHit: false, avaEscT: 0,
    nearCool: 0, powerSeq: 0,
    /* latest steering input (-1..1), read by the team animation for lean/glance */
    inX: 0, inY: 0,
    /* 2026-12-23 polish pass: obstacles that passed behind the ship without a
       hit — reported on the game-over screen as "obstacles avoided" */
    obAvoided: 0,
  };
}
