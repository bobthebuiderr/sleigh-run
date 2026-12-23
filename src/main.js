/* ================= boot =================
 * Entry point: the error banner, the single Game instance, persisted settings,
 * and every URL debug hook the original shipped with (?auto, ?god, ?town,
 * ?calm, ?t, ?stats, ?ridge, ?mtn, ?fx, ?blast, ?ctest, ?mdbg, ?mview,
 * ?showobs, ?ava, ?sideava, ?glide, ?avashot, ?sideavashot, ?giftfall,
 * ?avastat, ?storm, ?novastat, ?diag, ?pre, ?tview, ?over, ?rx).
 * three.js now comes from the local npm dependency (no CDN fallback needed).
 * Moved verbatim from the original single-file implementation. */
import { Game } from './core/game.js';
import { loadBest } from './core/storage.js';
import { POWER_TYPES } from './core/config.js';
import { obVariants, ridgeGeo, mountainGeo, mtnVariant } from './gameplay/geometries.js';
import { runCTest } from './tests/ctest.js';
import * as THREE from 'three';

/* boot error banner (port of the original second <script>): any uncaught error
   or rejected promise surfaces in the #err strip instead of failing silently */
function fail(m) {
  const d = document.getElementById('err');
  d.style.display = 'block'; d.textContent = m;
}
window.addEventListener('error', e => fail('Error: ' + e.message + (e.filename ? (' @ ' + e.filename + ':' + e.lineno) : '')));
window.addEventListener('unhandledrejection', e => fail('Promise error: ' + e.reason));

if (!window.__sleighBooted) {
  /* re-entry guard: mirrors the original — a second boot is a no-op */
  window.__sleighBooted = true;
  const game = new Game();
  if (game.init()) {
    window.sleighGame = game;   // debug/testing access to the central instance
    game.dom.bestVal.textContent = loadBest().toLocaleString();
    game.loadSettings();
    game.reset();
    /* accessibility: land keyboard focus on the primary menu action at boot */
    game.screens.focusStart();
    const qs = new URLSearchParams(location.search);
    const rxParam = (function () { const v = parseFloat(qs.get('rx')); return Number.isFinite(v) ? v : null; })();
    if (qs.has('auto')) {
      game.audio.muted = true;
      game.godMode = qs.has('god');
      game.terrain.forceTown = qs.has('town');
      if (qs.has('calm')) game.settings.weather = 'calm';
      if (qs.has('perf')) window.__perf = true;
      /* environment-pass debug hooks: fixed weather regime + forced event */
      const wq = qs.get('weather');
      if (wq === 'calm' || wq === 'snowfall' || wq === 'blizzard') game.settings.weather = wq;
      if (qs.has('event')) game.events.forceId = qs.get('event');
      if (qs.has('snowdiag')) window.__snowdiag = true;
      game.startRun();
      /* ?noevent: suppress random environmental events for clean screenshots
       * (set after startRun so reset()'s cooldown re-roll cannot undo it) */
      if (qs.has('noevent')) game.events.cooldown = 1e9;
      /* ?nospawn: suppress obstacle/collectible spawning during pre-sim for
       * clean feature screenshots (no flying peaks/gifts in the frame) */
      if (qs.has('nospawn')) window.__noSpawn = true;
      const tt = parseInt(qs.get('t') || '0', 10) || 0;
      if (tt > 0) { for (let i = 0; i < tt * 60; i++) { if (game.state.mode !== 'playing') break; game.update(1 / 60, false); } }
      if (qs.has('stats')) console.log('STATS avaSpawned=' + game.state.avaSpawned + ' avaRolled=' + game.state.avaRolled + ' avaHits=' + game.state.avaHits + ' obHits=' + game.state.obHits + ' townHits=' + game.state.townHits + ' lives=' + game.state.lives + ' mode=' + game.state.mode + ' elapsed=' + game.state.elapsed.toFixed(0));
      if (qs.has('ridge')) game.obstacles.spawnRidge(game.sleigh.shipGroup.position.z - 120, rxParam);
      if (qs.has('mtn')) game.obstacles.spawnMountain(game.sleigh.shipGroup.position.z - 140, rxParam);
      const fx = qs.get('fx');
      if (fx) { const pi = POWER_TYPES.findIndex(p => p.id === fx); if (pi >= 0) game.powerups.apply(pi); }
      if (qs.has('blast')) { game.state.blastCD = 0; game.powerups.frostBlast(); }
      if (qs.has('ctest')) runCTest(game);
      if (qs.has('mdbg')) {
        const md = qs.get('mdbg');
        for (const o of game.obstacles.list) {
          if (o.mesh.geometry === mountainGeo) o.mesh.material = (md === 'basic') ? new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }) : (md === 'terrain' ? game.materials.terrainMat : game.materials.obMat);
        }
      }
      if (qs.has('mview')) {
        game.camFree = true;
        const o = game.obstacles.list.find(ob => ob.mesh.geometry === mountainGeo);
        if (o) { game.camera.position.set(o.mesh.position.x + 70, o.mesh.position.y + 25, o.mesh.position.z + 95); game.camera.lookAt(o.mesh.position.x, o.mesh.position.y - 10, o.mesh.position.z); }
      }
      if (qs.has('showobs')) {
        /* showcase every obstacle variant in a row (framing widened for the
           gameplay-pass variants: 13 instead of 7) */
        game.camFree = true;
        const z0 = game.sleigh.shipGroup.position.z - 42;
        let i = 0;
        for (let vi = 0; vi < obVariants.length; vi++) {
          const ob = game.obstacles.alloc(); if (!ob) break;
          game.obstacles.setObShape(ob, vi);
          ob.mesh.position.set(-60 + i * 10, 60, z0);
          ob.baseX = ob.mesh.position.x; ob.baseY = 60;
          ob.swayAmp = 0; ob.spin.set(0, 0, 0);
          ob.mesh.rotation.set(0, 0.6, 0);
          ob.mesh.visible = true; ob.active = true;
          i++;
        }
        game.camera.position.set(0, 56, z0 + 78);
        game.camera.lookAt(0, 58, z0);
      }
      if (qs.has('ava')) {
        game.obstacles.spawnMountain(game.sleigh.shipGroup.position.z - 70, rxParam);
        game.state.avForce = true;
      }
      /* ?freeze: stop the simulation but keep rendering — paired with the
         inspection cameras below for static model screenshots */
      if (qs.has('freeze')) window.__freezeSim = true;
      /* art-review inspection cameras (2026-12-19): 3/4 front, side profile
         and an aerial of the walled valley — frozen rigs for screenshots */
      if (qs.has('shipview')) {
        /* steep 3/4 like reference image 1: cabin interior over the panel line */
        game.camFree = true;
        const sp = game.sleigh.shipGroup.position;
        game.camera.position.set(sp.x + 9.5, sp.y + 8.5, sp.z - 9.5);
        game.camera.lookAt(sp.x, sp.y + 2.2, sp.z);
      }
      if (qs.has('sideview')) {
        game.camFree = true;
        const sp = game.sleigh.shipGroup.position;
        game.camera.position.set(sp.x + 16, sp.y + 3.5, sp.z + 1);
        game.camera.lookAt(sp.x, sp.y + 2.4, sp.z);
      }
      /* present lineup close-up: all five gift types in a row in front of the
         ship, frozen camera facing them (art review) */
      if (qs.has('giftview')) {
        game.camFree = true;
        const sp = game.sleigh.shipGroup.position;
        for (let i = 0; i < 5; i++) {
          const p = game.collectibles.allocPresent();
          if (p) game.collectibles.setPresent(p, i, sp.x - 8 + i * 4, sp.y + 6, sp.z - 14, false);
        }
        game.camera.position.set(sp.x, sp.y + 7, sp.z - 26);
        game.camera.lookAt(sp.x, sp.y + 5.5, sp.z - 14);
      }
      /* crash-feedback freeze: steer into the flank during pre-sim so the
         bump (snow spray, shake, toast) is on screen in the capture */
      if (qs.has('crashview')) {
        window.__freezeSim = true;
        game.godMode = false;
        game.sleigh.lead.set(61, 40, game.sleigh.shipGroup.position.z - 15);
      }
      /* reindeer close-up: front-side view of the lead team (art review) */
      if (qs.has('deerview')) {
        game.camFree = true;
        const ld = game.sleigh.lead;
        game.camera.position.set(ld.x + 7, ld.y + 3.5, ld.z - 7);
        game.camera.lookAt(ld.x, ld.y + 1.6, ld.z);
      }
      if (qs.has('aerial')) {
        /* hold the ship at its reset z (terrain chunks recycle behind the
           ship, so a fixed world-space rig would end up in the void) and
           frame the walled corridor from behind-above */
        window.__holdShip = true;
        game.camFree = true;
        const sp = game.sleigh.shipGroup.position;
        game.camera.position.set(sp.x + 42, sp.y + 105, sp.z + 95);
        game.camera.lookAt(sp.x, sp.y - 30, sp.z - 170);
      }
      if (qs.has('sideava')) {
        game.sleigh.shipGroup.position.x = 42; game.sleigh.lead.x = 42;
        game.avalanche.triggerSide(42, game.sleigh.shipGroup.position.z - 30);
      }
      if (qs.has('glide')) { game.keys.boost = true; game.state.boost = 0; }
      /* screenshot helpers: hold the sleigh in place so the camera settles and the
         avalanche can be photographed mid-flow */
      if (qs.has('avashot')) {
        window.__holdShip = true;
        game.sleigh.shipGroup.position.x = -22; game.sleigh.lead.x = -22;
        game.obstacles.spawnMountain(game.sleigh.shipGroup.position.z - 110, 18);
        game.state.avForce = true;
      }
      if (qs.has('sideavashot')) {
        window.__holdShip = true;
        game.sleigh.shipGroup.position.x = -12; game.sleigh.lead.x = -12;
        game.avalanche.triggerSide(45, game.sleigh.shipGroup.position.z + 20);
      }
      /* photograph the lost-presents cascade: seed five recent gifts, take an
         avalanche hit so they burst out of the sleigh, then freeze the ship */
      if (qs.has('giftfall')) {
        window.__holdShip = true;
        game.sleigh.shipGroup.position.x = -22; game.sleigh.lead.x = -22;
        game.godMode = false;
        game.scoring.giftScoreLog.length = 0;
        for (let i = 0; i < 5; i++) game.scoring.giftScoreLog.push({ s: 40, t: i % 5 });
        game.state.giftScore = 200; game.state.giftCount = 5; game.state.lives = 4;
        game.avalanche.hit();
        game.godMode = true;
      }
      /* frequency probe: pre-simulate N frames, report avalanche counts to console */
      if (qs.has('avastat')) {
        const an = parseInt(qs.get('avastat') || '0', 10) || 0;
        if (an > 0) for (let i = 0; i < an; i++) { if (game.state.mode !== 'playing') break; game.update(1 / 60, false); }
        console.log('AVASTAT frames=' + an + ' spawned=' + game.state.avaSpawned + ' rolled=' + game.state.avaRolled + ' cc=' + (game.state.nearMisses || 0) + ' elapsed=' + game.state.elapsed.toFixed(1) + 's');
      }
      /* storm-charged gift preview (screenshots / manual checks) */
      if (qs.has('storm')) {
        for (let i = 0; i < 6; i++) {
          const p = game.collectibles.allocPresent(); if (!p) break;
          game.collectibles.setPresent(p, i % 5, game.sleigh.shipGroup.position.x + Math.sin(i * 1.3) * 10, game.sleigh.shipGroup.position.y + 3, game.sleigh.shipGroup.position.z - 26 - i * 7, true);
        }
      }
      if (qs.has('novastat')) {
        const ob = game.obstacles.alloc();
        if (ob) { game.obstacles.setObShape(ob, 0); ob.mesh.position.set(game.sleigh.shipGroup.position.x, game.sleigh.shipGroup.position.y + 2, game.sleigh.shipGroup.position.z - 30); ob.mesh.visible = true; ob.active = true; }
        const pr = game.collectibles.allocPresent();
        if (pr) game.collectibles.setPresent(pr, 0, game.sleigh.shipGroup.position.x + 6, game.sleigh.shipGroup.position.y + 2, game.sleigh.shipGroup.position.z - 30);
        const bP = game.collectibles.list.filter(p => p.active).length, bO = game.obstacles.list.filter(o => o.active).length;
        game.powerups.frostNova();
        const aP = game.collectibles.list.filter(p => p.active).length, aO = game.obstacles.list.filter(o => o.active).length;
        console.log('NOVASTAT presents ' + bP + '->' + aP + ' obstacles ' + bO + '->' + aO + ' (both must drop)');
      }
      if (qs.has('diag')) {
        window.__diagLog = true;
        ridgeGeo.computeBoundingBox(); mountainGeo.computeBoundingBox();
        console.log('DIAG ridgeBB=' + JSON.stringify(ridgeGeo.boundingBox) + ' mtnBB=' + JSON.stringify(mountainGeo.boundingBox));
        const near = game.obstacles.list.filter(o => o.active).map(o => [o.mesh.visible ? 1 : 0, o.mesh.position.x | 0, o.mesh.position.y | 0, o.mesh.position.z | 0, o.mesh.geometry.attributes.position.count, (o.solids ? o.solids.length : 0), (o.chain ? o.chain.length / 4 : 0)].join(','));
        console.log('DIAG shipZ=' + (game.sleigh.shipGroup.position.z | 0) + ' active=' + near.length);
        console.log('DIAG obs=' + near.join(' | '));
        {
          const cg = mountainGeo.attributes.color, cp = mountainGeo.attributes.position;
          let sr = 0, sg = 0, sb = 0, cnt = 0, green = 0;
          for (let i = 0; i < cp.count; i++) {
            if (cp.getY(i) < -20) { sr += cg.getX(i); sg += cg.getY(i); sb += cg.getZ(i); cnt++; }
            if (cg.getX(i) < 0.5 && cg.getY(i) > cg.getX(i) * 1.3 && cg.getY(i) > cg.getZ(i) * 1.3) green++;
          }
          console.log('DIAG mtnCol lowAvg=' + (sr / cnt).toFixed(2) + ',' + (sg / cnt).toFixed(2) + ',' + (sb / cnt).toFixed(2) + ' verts=' + cp.count + ' greenVerts=' + green);
        }
      }
      const preN = parseInt(qs.get('pre') || '0', 10) || 0;
      /* AUDIT FIX (2026-12-20, N7): mode-guard like ?t/?avastat — a ?t pre-sim can
         end the run (mode 'over'), and ?pre must not then simulate a dead run */
      if (preN > 0) for (let i = 0; i < preN; i++) { if (game.state.mode !== 'playing') break; game.update(1 / 60, false); }
      /* aerial village inspection: ?tview=idx freezes a 3/4 camera over a town */
      if (qs.has('tview')) {
        game.camFree = true;
        const ti = parseInt(qs.get('tview') || '0', 10) || 0;
        const t = game.terrain.towns[Math.min(ti, game.terrain.towns.length - 1)];
        if (t) {
          game.camera.position.set(t.x + 26, 150, t.z + 62);
          game.camera.lookAt(t.x, 0, t.z - 6);
        }
      }
      /* street-level village inspection (2026-12-21 environment pass): a low
       * 3/4 rig over a settlement so roofs, fences, lamps and smoke read; the
       * team is held beside the village so chimney smoke + bells are live */
      if (qs.has('vview')) {
        game.camFree = true;
        const ti = parseInt(qs.get('vview') || '0', 10) || 0;
        const t = game.terrain.towns[Math.min(ti, game.terrain.towns.length - 1)];
        if (t) {
          window.__holdShip = true;
          game.sleigh.lead.set(t.x + 6, 22, t.z + 34);
          game.sleigh.shipGroup.position.set(t.x + 6, 20, t.z + 50);
          /* pulled back + raised so no house is clipped at the frame edge and
           * the whole settlement + star hall read in one frame */
          game.camera.position.set(t.x + 34, 28, t.z + 60);
          game.camera.lookAt(t.x, 6, t.z - 14);
        }
      }
      /* free inspection camera: ?cam=x,y,z&look=x,y,z frames any world point
       * (debug screenshots for art iteration — lake basins, slopes, props) */
      /* hillside-tree grounding inspection (2026-12-22): hold the ship and set a
       * low camera at the valley edge looking OUT across the right flank, so the
       * trunk-to-snow contact of every hillside tree reads against the slope */
      if (qs.has('slopeview')) {
        game.camFree = true;
        window.__holdShip = true;
        const sp = game.sleigh.shipGroup.position;
        const cz = sp.z - 30;
        /* look ALONG the right flank over a long z-span so trees from several
         * density zones enter the frame; trunk-to-snow contact reads side-on */
        game.camera.position.set(46, game.terrain.heightAt(46, cz) + 7, cz);
        game.camera.lookAt(104, game.terrain.heightAt(104, cz - 130) + 8, cz - 130);
      }
      /* seated-obstacle grounding inspection (2026-12-22): hold the ship, seat a
       * peak and a rooted fall-tree at known spots, and frame the peak's base
       * from a low side angle so base-vs-snow contact is unambiguous */
      if (qs.has('groundview')) {
        game.camFree = true;
        window.__holdShip = true;
        const sp = game.sleigh.shipGroup.position;
        let z0 = sp.z - 70;
        /* scan forward for a lake-free z so the rig demonstrates clean
         * grounding (peak/tree on snow, never on a lake pan) */
        for (let a = 0; a < 12 && (game.terrain.lakeAt(-18, z0) > 0.2 || game.terrain.lakeAt(8, z0 - 22) > 0.2 || game.terrain.inTown(-18, z0)); a++) z0 -= 30;
        const op = game.obstacles.alloc();
        if (op) {
          game.obstacles.setObShape(op, 4);
          const gp = Math.min(game.terrain.heightAt(-18, z0), game.terrain.heightAt(-23, z0), game.terrain.heightAt(-13, z0), game.terrain.heightAt(-18, z0 - 5), game.terrain.heightAt(-18, z0 + 5));
          op.mesh.position.set(-18, gp + 6.5, z0);
          op.baseX = -18; op.baseY = gp + 6.5;
          op.mesh.rotation.set(0, 0.6, 0); op.spin.set(0, 0, 0);
          op.swayAmp = 0; op.mesh.visible = true; op.active = true;
        }
        const ot = game.obstacles.alloc();
        if (ot) {
          game.obstacles.setObShape(ot, 8);
          const gt = Math.min(game.terrain.heightAt(8, z0 - 22), game.terrain.heightAt(6, z0 - 22), game.terrain.heightAt(10, z0 - 22), game.terrain.heightAt(8, z0 - 26), game.terrain.heightAt(8, z0 - 18));
          ot.mesh.position.set(8, gt - 0.3, z0 - 22);
          ot.baseX = 8; ot.baseY = gt - 0.3;
          ot.mesh.rotation.set(0, 0.4, 0.12); ot.spin.set(0, 0, 0);
          ot.swayAmp = 0; ot.mesh.visible = true; ot.active = true;
        }
        game.camera.position.set(16, game.terrain.heightAt(16, z0 + 8) + 7, z0 + 8);
        game.camera.lookAt(-14, game.terrain.heightAt(-14, z0 - 8) + 3, z0 - 8);
      }
      /* blizzard snow-accumulation inspection (2026-12-22, user): hold the ship,
       * spawn the obstacle mountain ahead, and frame it + the flanks so the
       * snow-gathering pines and up-facing rock read (pair with ?weather=blizzard
       * + ?pre to ramp the snow load) */
      if (qs.has('snowview')) {
        game.camFree = true;
        window.__holdShip = true;
        const sp = game.sleigh.shipGroup.position;
        /* scan ahead for a lake-free, village-free spot, then PLACE the mountain
         * obstacle directly (spawnMountain's rejection can skip the draw) so the
         * snow-gathering pines + up-facing rock are guaranteed in frame */
        let mz = sp.z - 150, fx = 0, found = false;
        for (let zi = 0; zi < 10 && !found; zi++) {
          const zz = sp.z - 150 - zi * 45;
          for (let a = 0; a < 8; a++) {
            const xx = a === 0 ? 0 : (a % 2 ? -1 : 1) * (10 + Math.floor(a / 2) * 9);
            if (game.terrain.lakeAt(xx, zz) < 0.15 && !game.terrain.nearTown(xx, zz, 62)) { mz = zz; fx = xx; found = true; break; }
          }
        }
        const o = game.obstacles.alloc();
        if (o) {
          o.mesh.geometry = mountainGeo;
          o.mesh.material = game.materials.obSnowMat;
          o.solids = mtnVariant.solids; o.chain = mtnVariant.chain; o.boundR = mtnVariant.boundR;
          const g = Math.min(game.terrain.heightAt(fx, mz), game.terrain.heightAt(fx - 3, mz), game.terrain.heightAt(fx + 3, mz), game.terrain.heightAt(fx, mz - 3), game.terrain.heightAt(fx, mz + 3));
          o.mesh.position.set(fx, g + 44, mz);
          o.baseX = fx; o.baseY = g + 44;
          o.mesh.rotation.set(0, 0.7, 0); o.spin.set(0, 0, 0);
          o.swayAmp = 0; o.mesh.visible = true; o.active = true;
        }
        game.camera.position.set(fx + 92, game.terrain.heightAt(fx, mz) + 56, mz + 92);
        game.camera.lookAt(fx, game.terrain.heightAt(fx, mz) + 28, mz);
      }
      /* tree-stand inspection (2026-12-22): scan the live instanced tree meshes
       * for the densest stand and view it side-on — reliable framing for the
       * six-silhouette forest (placement is stochastic, fixed rigs miss it) */
      if (qs.has('treescan')) {
        game.camFree = true;
        window.__holdShip = true;
        /* ?sl forces a full snow coat (pair with ?weather=blizzard so the ramp
         * holds it) — the snow-accumulation shot skips a long pre-sim */
        if (qs.has('sl')) game.weather.snowLoad = 0.95;
        if (qs.has('shaderdiag')) {
          const ts = game.materials.treeMat.userData.shader;
          console.log('SHADERDIAG compiled=' + !!ts + ' uSnow=' + (ts ? ts.uniforms.uSnow.value.toFixed(2) : 'n/a') + ' snowLoad=' + game.weather.snowLoad.toFixed(2) + ' sameObj=' + (ts ? ts.uniforms.uSnow.value === game.weather.snowLoad : false));
        }
        /* scan EVERY chunk's instanced trees for the densest stand (placement is
         * stochastic; a fixed rig lands in clearings) */
        const pts = [];
        const m4 = new THREE.Matrix4(), v3 = new THREE.Vector3();
        for (const ch of game.terrain.chunks) {
          for (const im of ch.treeIMs) {
            for (let i = 0; i < im.count; i++) {
              im.getMatrixAt(i, m4);
              v3.setFromMatrixPosition(m4);
              pts.push(v3.x, v3.y, v3.z);            // x, y, z (read back in order)
            }
          }
        }
        const n = pts.length / 3;
        let bestI = -1, bestN = 0;
        for (let i = 0; i < n; i++) {
          let cnt = 0;
          const ax = pts[i * 3], az = pts[i * 3 + 2];   // x, z
          for (let j = 0; j < n; j++) {
            const dx = pts[j * 3] - ax, dz = pts[j * 3 + 2] - az;
            if (dx * dx + dz * dz < 1600) cnt++;     // 40u neighbourhood
          }
          if (cnt > bestN) { bestN = cnt; bestI = i; }
        }
        if (bestI >= 0) {
          const tx = pts[bestI * 3], ty = pts[bestI * 3 + 1], tz = pts[bestI * 3 + 2];  // x, y, z
          /* side-on view across the stand at tree height: the six silhouettes,
           * the per-tree tints and the trunk-to-snow contact all read together */
          game.camera.position.set(tx - 42, ty + 7, tz + 10);
          game.camera.lookAt(tx + 8, ty + 3, tz - 4);
        }
      }
      /* dense-forest inspection (2026-12-22): force the dense-forest event so a
       * guaranteed wall of six-variant pines spawns ahead; hold the ship and look
       * down the lane at it (forest density noise leaves clearings elsewhere) */
      if (qs.has('forestview')) {
        game.camFree = true;
        window.__holdShip = true;
        game.events.forceId = 'denseforest';
        const sp = game.sleigh.shipGroup.position;
        game.camera.position.set(sp.x - 30, game.terrain.heightAt(sp.x - 30, sp.z - 130) + 18, sp.z - 70);
        game.camera.lookAt(sp.x + 4, game.terrain.heightAt(sp.x + 4, sp.z - 230) + 6, sp.z - 230);
      }
      /* frozen-lake inspection (2026-12-22, user): find a lake pan ahead and
       * frame it 3/4 so the ice reads clean — nothing (trees/peaks/props) may
       * spawn on the ice */
      if (qs.has('lakeview')) {
        game.camFree = true;
        window.__holdShip = true;
        const sp = game.sleigh.shipGroup.position;
        let best = null;
        for (let z = sp.z - 60; z > sp.z - 420; z -= 15) {
          const pans = game.terrain.lakePansInZ(z, z);
          if (pans.length) { best = pans[0]; break; }
        }
        if (best) {
          game.camera.position.set(best.x + best.r * 0.9, game.terrain.heightAt(best.x + best.r * 0.9, best.z + best.r * 0.9) + 14, best.z + best.r * 0.9);
          game.camera.lookAt(best.x, game.terrain.heightAt(best.x, best.z) - 1, best.z);
        }
      }
      if (qs.has('cam')) {
        game.camFree = true;
        const c = (qs.get('cam') || '').split(',').map(Number);
        const l = (qs.get('look') || '').split(',').map(Number);
        if (c.length === 3 && c.every(Number.isFinite)) {
          game.camera.position.set(c[0], c[1], c[2]);
          if (l.length === 3 && l.every(Number.isFinite)) game.camera.lookAt(l[0], l[1], l[2]);
        }
      }
      /* low-pass rig: hold the team near the valley floor so the powder wake,
       * snow trail and ground snow read in screenshots */
      if (qs.has('lowfly')) {
        window.__holdShip = true;
        game.sleigh.lead.set(0, 10, -15);
        game.sleigh.shipGroup.position.set(0, 8.8, 1);
      }
      if (qs.has('over')) { game.state.lives = 0; game.gameOver(); }
    } else game.state.mode = 'menu';
    /* test-only screen hooks (mirror ?over): headless verification of pause/settings screens */
    if (qs.has('pause')) game.togglePause();
    if (qs.has('settings')) game.screens.toggleSettings();
    /* ?a11y: force the accessibility visual modes (larger UI + high-contrast
       HUD + reduced flashing) for headless verification — production settings
       are untouched unless the flag is present */
    if (qs.has('a11y')) {
      game.settings.largeUI = true; game.settings.highContrast = true; game.settings.reduceFlashing = true;
      game.applySettings();
      game.settingsUI.refreshLabels();
    }
    /* ?touchui: force the touch-control layout for visual verification — a
       headless browser reports a fine pointer, so the touch UI would never
       show itself otherwise (production behaviour is untouched) */
    if (qs.has('touchui')) {
      document.body.classList.add('touch-ui');
      game.dom.touchPauseBtn.classList.remove('hidden');
      game.dom.touchBoostBtn.classList.remove('hidden');
      game.dom.touchBlastBtn.classList.remove('hidden');
    }
    game.start();
  }
}
