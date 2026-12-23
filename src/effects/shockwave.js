/* ================= shockwave ring =================
 * Expanding torus ring used by the frost nova and frost blast.
 * Moved verbatim from the original single-file implementation. */
import * as THREE from 'three';
import { clamp } from '../core/utils.js';

export function createShockwave(game) {
  const shock = { shockT: 0, shockMax: 1 };

  const shockRing = new THREE.Mesh(
    new THREE.TorusGeometry(1, 0.07, 6, 40),   // stroke-only ring, not a filled blob
    new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })
  );
  shockRing.rotation.x = Math.PI / 2;
  shockRing.visible = false;
  game.scene.add(shockRing);
  shock.ring = shockRing;

  shock.trigger = function (p, R) {
    shockRing.position.set(p.x, p.y, p.z);
    shockRing.visible = true;
    shock.shockT = 0.55; shock.shockMax = R;
  };

  shock.update = function (dt) {
    if (shock.shockT > 0) {
      shock.shockT -= dt;
      const f = clamp(shock.shockT / 0.55, 0, 1);
      shockRing.scale.setScalar(2 + shock.shockMax * (1 - f));
      shockRing.material.opacity = 0.85 * f;
      if (shock.shockT <= 0) shockRing.visible = false;
    }
  };

  shock.reset = function () { shock.shockT = 0; shockRing.visible = false; };

  return shock;
}
