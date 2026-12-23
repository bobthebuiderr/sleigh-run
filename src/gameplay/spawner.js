/* ================= spawn scheduler =================
 * The frontier walk that seeds the world ahead of the sleigh, the difficulty
 * ramp, and the slice dispatcher (mountain / gate / ridge / clusters / swarm /
 * passage / sweep ball / falling icicles / falling trees / snowdrifts /
 * gift lines / power-ups).
 * Gameplay improvement pass: the slice mix ramps with difficulty — obstacle
 * slices grow from 55% to 70% of the world while gift lines shrink — and the
 * frontier spacing tightens gradually. Every obstacle slice keeps its own
 * escape route (gaps, trigger distances, climbable mounds), so denser worlds
 * stay fair. */
import { rand, lerp, clamp } from '../core/utils.js';

export function createSpawner(game) {
  const spawner = {
    spawnFrontier: -380,
  };

  /* smoothed difficulty for spawn composition (0..1, S-curve so the early
     game stays gentle and the ramp eases in instead of starting at full bite) */
  spawner.d = function () {
    const t = clamp(game.state.elapsed / 240, 0, 1);
    return t * t * (3 - 2 * t);
  };

  /* Slice mix (verified to sum to 1 at every difficulty):
   *   d=0: obstacles 55% · gifts 30% · mixed 8% · power 7%
   *   d=1: obstacles 70% · gifts 18% · mixed 5% · power 7%
   * Denser worlds arrive gradually; each obstacle slice keeps its escape route. */
  spawner.slice = function (z) {
    const r = Math.random(), d = spawner.d();
    if (r < 0.13) game.obstacles.spawnMountain(z);
    else if (r < 0.16 + 0.005 * d) game.obstacles.spawnGate(z);
    else if (r < 0.235 + 0.015 * d) game.obstacles.spawnRidge(z);
    else if (r < 0.375 + 0.065 * d) game.obstacles.spawn(z, 2 + ((Math.random() * (3 + d * 3)) | 0));
    else if (r < 0.42 + 0.08 * d) game.obstacles.spawnSwarm(z);
    else if (r < 0.45 + 0.10 * d) game.obstacles.spawnPassage(z);
    else if (r < 0.48 + 0.12 * d) game.obstacles.spawnSweepBall(z);
    else if (r < 0.51 + 0.135 * d) game.obstacles.spawnFallIcicle(z);
    else if (r < 0.525 + 0.145 * d) game.obstacles.spawnFallTree(z);
    else if (r < 0.55 + 0.15 * d) game.obstacles.spawnDrift(z);
    else if (r < 0.85 + 0.03 * d) game.collectibles.spawnGiftLine(z);
    else if (r < 0.93) { game.obstacles.spawn(z, 2 + ((Math.random() * 2) | 0)); game.collectibles.spawnGiftLine(z + rand(-25, 25)); }
    else {
      if (z < game.collectibles.lastPowerZ - 550) game.collectibles.spawnPower(z);
      else game.collectibles.spawnGiftLine(z);
    }
  };

  /* walk the frontier until the world is seeded 560 units ahead of the ship.
     Slice spacing tightens from ~74-98 to ~50-72 units as difficulty ramps —
     denser worlds arrive gradually, never in a cliff. */
  spawner.runFrontier = function (shipZ) {
    const d = spawner.d();
    while (spawner.spawnFrontier > shipZ - 560) {
      spawner.spawnFrontier -= lerp(74, 50, d) + rand(0, lerp(24, 22, d));
      spawner.slice(spawner.spawnFrontier);
    }
  };

  spawner.reset = function () {
    spawner.spawnFrontier = -380;
    game.collectibles.lastPowerZ = -900;
  };

  return spawner;
}