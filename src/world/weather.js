/* ================= snow & weather =================
 * Capped snow Points system + the weather state machine (calm night →
 * snowfall → blizzard, or a fixed regime from settings). Fog distance and
 * snow opacity lerp toward the target regime; D5 lets the HUD show which
 * regime is actually being flown.
 *
 * 2026-12-21 environment pass: a second capped Points layer of wind-driven
 * ground snow that hugs the terrain (its ground height is re-sampled only when
 * a flake wraps, so heightAt stays cheap), fog-colour lerp so the horizon,
 * fog and sky stay coherent across regimes, and hemi/moon lerp so lighting
 * never collapses in a blizzard. Falling-snow behaviour is unchanged. */
import * as THREE from 'three';
import { rand, lerp, clamp } from '../core/utils.js';
import { SNOW_CAP, GROUND_SNOW_N, WEATHER } from '../core/config.js';
import { circleTex } from '../effects/textures.js';
import { snowLoadUniform } from './materials.js';

export function createWeather(game) {
  const weather = {
    weatherCur: Object.assign({}, WEATHER[1]),
    weatherTarget: WEATHER[1],
    weatherTimer: rand(25, 45),
    fogCol: new THREE.Color(WEATHER[1].fog),
    /* blizzard snow accumulation (2026-12-22, user): 0-1 load that trees and
     * mountain pines gather while a blizzard blows and slowly shed after */
    snowLoad: 0,
  };

  const snowSeed = new Float32Array(SNOW_CAP);
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SNOW_CAP * 3), 3));
  snowGeo.setDrawRange(0, 1100);
  const snowMat = new THREE.PointsMaterial({ color: 0xffffff, size: 2.0, map: circleTex, transparent: true, opacity: 0.9, depthWrite: false });
  const snowPts = new THREE.Points(snowGeo, snowMat);
  snowPts.frustumCulled = false;
  game.scene.add(snowPts);

  /* wind-driven ground snow: a capped drifting layer seated near the terrain */
  const gsSeed = new Float32Array(GROUND_SNOW_N);
  const gsGround = new Float32Array(GROUND_SNOW_N);
  const gsGeo = new THREE.BufferGeometry();
  gsGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GROUND_SNOW_N * 3), 3));
  gsGeo.setDrawRange(0, 0);
  const gsMat = new THREE.PointsMaterial({ color: 0xe6f0fb, size: 1.5, map: circleTex, transparent: true, opacity: 0, depthWrite: false });
  const gsPts = new THREE.Points(gsGeo, gsMat);
  gsPts.frustumCulled = false;
  game.scene.add(gsPts);

  function recenterSnow() {
    const pos = snowGeo.attributes.position.array;
    for (let i = 0; i < SNOW_CAP; i++) {
      snowSeed[i] = Math.random();
      pos[i * 3] = rand(-170, 170);
      pos[i * 3 + 1] = rand(-90, 90);
      pos[i * 3 + 2] = rand(-170, 170);
    }
    snowGeo.attributes.position.needsUpdate = true;
    const gp = gsGeo.attributes.position.array;
    for (let i = 0; i < GROUND_SNOW_N; i++) {
      gsSeed[i] = Math.random();
      const x = rand(-160, 160), z = rand(-160, 160);
      gsGround[i] = game.terrain.heightAt(x, z) + rand(0.3, 1.8);
      gp[i * 3] = x; gp[i * 3 + 1] = gsGround[i] + 0.5; gp[i * 3 + 2] = z;
    }
    gsGeo.attributes.position.needsUpdate = true;
  }

  weather.update = function (dt) {
    weather.weatherTimer -= dt;
    if (weather.weatherTimer <= 0) {
      let idx;
      if (game.settings.weather === 'calm') idx = 0;
      else if (game.settings.weather === 'snowfall') idx = 1;
      else if (game.settings.weather === 'blizzard') idx = 2;
      else {
        /* gameplay pass: late-run weather leans heavier — the blizzard share
           grows with difficulty (0.38 → 0.58), calm nights thin out (0.18 →
           0.09) but never vanish, so the ramp stays gradual and fair. */
        const d = game.difficulty();
        const r = Math.random();
        const calmP = 0.18 * (1 - 0.5 * d);
        const snowP = 0.44 * (1 - 0.25 * d);
        idx = r < calmP ? 0 : (r < calmP + snowP ? 1 : 2);
      }
      weather.weatherTarget = WEATHER[idx];
      weather.weatherTimer = rand(28, 55);
    }
    const k = Math.min(1, dt * 0.4);
    weather.weatherCur.count = lerp(weather.weatherCur.count, weather.weatherTarget.count, k);
    weather.weatherCur.fall = lerp(weather.weatherCur.fall, weather.weatherTarget.fall, k);
    weather.weatherCur.wind = lerp(weather.weatherCur.wind, weather.weatherTarget.wind, k);
    weather.weatherCur.fogFar = lerp(weather.weatherCur.fogFar, weather.weatherTarget.fogFar, k);
    weather.weatherCur.aurora = lerp(weather.weatherCur.aurora, weather.weatherTarget.aurora, k);
    weather.weatherCur.snowOp = lerp(weather.weatherCur.snowOp, weather.weatherTarget.snowOp, k);
    weather.weatherCur.hemi = lerp(weather.weatherCur.hemi, weather.weatherTarget.hemi, k);
    weather.weatherCur.moon = lerp(weather.weatherCur.moon, weather.weatherTarget.moon, k);
    game.scene.fog.far = weather.weatherCur.fogFar;
    /* fog colour lerps with the regime so horizon / fog / sky stay coherent;
       sky.js reads scene.fog.color to tie the dome horizon to it */
    weather.fogCol.lerp(_fogTmp.set(weather.weatherTarget.fog), k);
    game.scene.fog.color.copy(weather.fogCol);
    /* snow opacity is set in updateSnow (it adds the avalanche dust boost and
       also runs on the game-over screen, so the dust can never linger there) */
    /* snow accumulation ramp (2026-12-22, user): target load by the regime being
       flown toward (by flake count — calm 400 / snowfall 1100 / blizzard 2200);
       gather ~0.05/s (≈20 s to a full blizzard coat), shed ~0.022/s once clear.
       The shared uniform feeds the tree / town / obstacle-snow shaders. */
    const tc = weather.weatherTarget.count;
    const loadTarget = tc >= 2000 ? 1.0 : (tc >= 800 ? 0.30 : 0.05);
    const rate = loadTarget > weather.snowLoad ? 0.05 : 0.022;
    weather.snowLoad += clamp(loadTarget - weather.snowLoad, -rate * dt, rate * dt);
    snowLoadUniform.value = weather.snowLoad;
    if (window.__snowdiag && game.frameN > 0 && game.frameN % 60 === 0) {
      const ts = game.materials.treeMat.userData.shader;
      console.log('SNOWDIAG load=' + weather.snowLoad.toFixed(2) + ' uni=' + snowLoadUniform.value.toFixed(2) + ' treeShader=' + !!ts + ' treeUSnow=' + (ts ? ts.uniforms.uSnow.value.toFixed(2) : 'n/a') + ' sameObj=' + (ts ? (ts.uniforms.uSnow === snowLoadUniform) : false));
    }
  };

  /* D5/F8: which weather regime is actually being flown right now */
  weather.curWeatherIdx = function () {
    let bi = 0, bd = 1e9;
    for (let i = 0; i < WEATHER.length; i++) {
      const d = Math.abs(weather.weatherCur.count - WEATHER[i].count);
      if (d < bd) { bd = d; bi = i; }
    }
    return bi;
  };

  /* shipPos is the sleigh's world position (injected — weather never imports the player) */
  weather.updateSnow = function (dt, ts, gameT, shipPos) {
    /* reduced particle effects (accessibility): falling snow thins with the flag */
    const rpK = (game.settings && game.settings.reduceParticles) ? 0.6 : 1;
    const cnt = Math.floor(weather.weatherCur.count * (game.state.quality >= 2 ? 1 : 0.6) * rpK);
    snowGeo.setDrawRange(0, cnt);
    /* avalanche dust: an active flow / rumbling warning thickens the falling
       snow a little on top of the regime opacity (bounded, no allocation) */
    snowMat.opacity = Math.min(0.98, weather.weatherCur.snowOp + (game.avalanche ? game.avalanche.visibility.dust : 0));
    const pos = snowGeo.attributes.position.array;
    const px = shipPos.x, py = shipPos.y, pz = shipPos.z;
    const fall = weather.weatherCur.fall, wind = weather.weatherCur.wind;
    for (let i = 0; i < cnt; i++) {
      const s = snowSeed[i];
      pos[i * 3 + 1] -= fall * (0.6 + s * 0.8) * dt * (0.6 + 0.4 * ts);
      pos[i * 3] += (wind * Math.sin(gameT * 0.7 + s * 9) + 0.6) * dt;
      /* AUDIT FIX (2026-12-20, N26): symmetric Y wrap — snow only ever falls, so the
         upper bound is unreachable today, but the guard keeps the box closed if fall
         ever goes ≤0 (X/Z already wrap both directions). */
      if (pos[i * 3 + 1] < py - 90) pos[i * 3 + 1] += 180;
      else if (pos[i * 3 + 1] > py + 90) pos[i * 3 + 1] -= 180;
      if (pos[i * 3] > px + 170) pos[i * 3] -= 340; else if (pos[i * 3] < px - 170) pos[i * 3] += 340;
      if (pos[i * 3 + 2] > pz + 170) pos[i * 3 + 2] -= 340; else if (pos[i * 3 + 2] < pz - 170) pos[i * 3 + 2] += 340;
    }
    snowGeo.attributes.position.needsUpdate = true;
  };

  weather.recenterSnow = recenterSnow;

  /* ground snow: drifts with the wind, settles toward the terrain, wraps around
     the ship and re-samples its ground height on every wrap (bounded cost) */
  weather.updateGroundSnow = function (dt, ts, gameT, shipPos) {
    const wind = weather.weatherCur.wind;
    const qScale = game.state.quality >= 2 ? 1 : 0.6;
    const rpK = (game.settings && game.settings.reduceParticles) ? 0.6 : 1;
    const cnt = Math.floor(clamp(wind * 62 + weather.weatherCur.count * 0.10, 0, GROUND_SNOW_N) * qScale * rpK);
    gsGeo.setDrawRange(0, cnt);
    gsMat.opacity = weather.weatherCur.snowOp * clamp((wind - 1.2) / 7, 0, 0.8);
    if (cnt <= 0) return;
    const pos = gsGeo.attributes.position.array;
    const px = shipPos.x, py = shipPos.y, pz = shipPos.z;
    for (let i = 0; i < cnt; i++) {
      const s = gsSeed[i];
      pos[i * 3] += (wind * 2.0 + 1.5 + wind * Math.sin(gameT * 0.8 + s * 9)) * dt * ts;
      /* settle toward the ground band with a slow bob (cheap, no simulation) */
      const ty = gsGround[i] + 0.4 + 0.5 * Math.sin(gameT * 1.6 + s * 7);
      pos[i * 3 + 1] += (ty - pos[i * 3 + 1]) * Math.min(1, dt * 1.6);
      pos[i * 3 + 2] += wind * 0.6 * Math.sin(gameT * 0.5 + s * 4) * dt * ts;
      if (pos[i * 3] > px + 160) { pos[i * 3] -= 320; gsGround[i] = game.terrain.heightAt(pos[i * 3], pos[i * 3 + 2]) + rand(0.3, 1.8); }
      else if (pos[i * 3] < px - 160) { pos[i * 3] += 320; gsGround[i] = game.terrain.heightAt(pos[i * 3], pos[i * 3 + 2]) + rand(0.3, 1.8); }
      if (pos[i * 3 + 2] > pz + 160) { pos[i * 3 + 2] -= 320; gsGround[i] = game.terrain.heightAt(pos[i * 3], pos[i * 3 + 2]) + rand(0.3, 1.8); }
      else if (pos[i * 3 + 2] < pz - 160) { pos[i * 3 + 2] += 320; gsGround[i] = game.terrain.heightAt(pos[i * 3], pos[i * 3 + 2]) + rand(0.3, 1.8); }
      /* keep the layer near the flight band even over deep valleys */
      if (pos[i * 3 + 1] < py - 70) pos[i * 3 + 1] += 140;
      else if (pos[i * 3 + 1] > py + 70) pos[i * 3 + 1] -= 140;
    }
    gsGeo.attributes.position.needsUpdate = true;
  };

  weather.reset = function () {
    weather.weatherTarget = WEATHER[1];
    weather.weatherCur = Object.assign({}, WEATHER[1]);
    weather.weatherTimer = rand(25, 45);
    weather.fogCol.set(WEATHER[1].fog);
    game.scene.fog.color.copy(weather.fogCol);
    weather.snowLoad = 0;
    snowLoadUniform.value = 0;
  };

  return weather;
}

const _fogTmp = new THREE.Color();
