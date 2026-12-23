/* ================= chase camera =================
 * Third-person follow camera with impact shake and boost/slow-time FOV kicks.
 * `camFree` (debug hook) freezes the rig for inspection cameras.
 * Moved verbatim from the original single-file implementation. */
import { lerp } from '../core/utils.js';
import { rand } from '../core/utils.js';

export function updateCamera(camera, dt, state, px, py, pz, camFree) {
  if (camFree) return;
  const k = 1 - Math.exp(-dt * 6);
  const k2 = 1 - Math.exp(-dt * 10);
  camera.position.x = lerp(camera.position.x, px * 0.85, k);
  camera.position.y = lerp(camera.position.y, py + 7, k);
  camera.position.z = lerp(camera.position.z, pz + 20, k2);
  if (state.shake > 0) {
    camera.position.x += rand(-1, 1) * state.shake * 0.8;
    camera.position.y += rand(-1, 1) * state.shake * 0.8;
    state.shake *= Math.exp(-dt * 4);
    if (state.shake < 0.01) state.shake = 0;
  }
  camera.lookAt(px * 0.6, py + 1.5, pz - 30);
  const targetFov = 62 + (state.boosting ? 9 : 0) + (state.slowT > 0 ? -5 : 0);
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-dt * 6));
    camera.updateProjectionMatrix();
  }
}
