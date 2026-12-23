/* ================= sky =================
 * Gradient sky dome, moonlight, stars, moon + glow, five shader-driven aurora
 * curtains and a horizon haze band. The whole group follows the ship each
 * frame (it is "infinitely far").
 *
 * 2026-12-21 environment pass:
 *  - the aurora curtains became ShaderMaterial ribbons: vertex waves sway the
 *    ribbon, fragment bands shimmer at different speeds per curtain, and each
 *    curtain carries its own phase/colour/pair — natural movement and variety
 *    instead of three offset textures. Opacity still follows the weather
 *    regime and the F8 calm-night pulse.
 *  - a horizon haze band (open cylinder, vertical gradient) sits behind the
 *    mountains so distant flanks melt into the fog.
 *  - lights and the dome horizon lerp with the weather regime (hemi fill,
 *    moon strength, fog-coloured horizon) so lighting stays coherent across
 *    weather and the sky always matches the fog. */
import * as THREE from 'three';
import { glowTex } from '../effects/textures.js';
import { rand } from '../core/utils.js';

const AURORA_VS = `
uniform float uTime; uniform float uPhase; uniform float uSpeed;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  float sway = sin(p.x * 0.012 + uTime * uSpeed + uPhase) * 10.0
             + sin(p.x * 0.031 - uTime * uSpeed * 0.7 + uPhase * 2.0) * 5.0;
  p.y += sway * (0.35 + 0.65 * vUv.y);
  p.x += sin(p.y * 0.02 + uTime * uSpeed * 0.5 + uPhase) * 6.0;
  p.z += sin(p.x * 0.017 + uTime * uSpeed * 0.6) * 8.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const AURORA_FS = `
uniform vec3 uColorA; uniform vec3 uColorB;
uniform float uOpacity; uniform float uTime; uniform float uPhase;
varying vec2 vUv;
void main() {
  float vert = smoothstep(0.0, 0.22, vUv.y) * pow(1.0 - vUv.y, 1.35);
  float bands = 0.55 + 0.45 * sin(vUv.x * 40.0 + uTime * 0.8 + uPhase * 3.0)
                     * sin(vUv.x * 13.0 - uTime * 0.5 + uPhase);
  bands = clamp(bands, 0.15, 1.0);
  float shimmer = 0.75 + 0.25 * sin(uTime * 1.7 + vUv.x * 20.0);
  vec3 col = mix(uColorA, uColorB, pow(vUv.y, 0.8));
  float a = vert * bands * shimmer * uOpacity;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
}`;

const HAZE_VS = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const HAZE_FS = `
uniform vec3 uColor; uniform float uStrength;
varying vec2 vUv;
void main() {
  float a = pow(1.0 - vUv.y, 2.2) * uStrength;
  gl_FragColor = vec4(uColor, a);
}`;

export function createSky(game) {
  const sky = { auroraMats: [] };

  const skyGroup = new THREE.Group();
  game.scene.add(skyGroup);
  sky.skyGroup = skyGroup;

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { cTop: { value: new THREE.Color(0x081027) }, cMid: { value: new THREE.Color(0x1a2b52) }, cBot: { value: new THREE.Color(0x2a3c66) } },
    vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: 'varying vec3 vP;uniform vec3 cTop,cMid,cBot;void main(){float h=normalize(vP).y;vec3 c=h>0.0?mix(cMid,cTop,pow(h,0.65)):mix(cMid,cBot,pow(-h,0.6));gl_FragColor=vec4(c,1.0);}'
  });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(900, 20, 14), skyMat);
  skyMesh.renderOrder = -1;
  skyGroup.add(skyMesh);
  const baseMid = new THREE.Color(0x1a2b52);

  const hemi = new THREE.HemisphereLight(0x7fa2e8, 0x2b2140, 1.15);
  skyGroup.add(hemi);
  const moonLight = new THREE.DirectionalLight(0xd8e6ff, 2.2);
  moonLight.position.set(-90, 140, 70);
  skyGroup.add(moonLight);
  skyGroup.add(moonLight.target);
  /* faint cool rim fill from the opposite side so snow slopes keep their form
   * under the moon without flattening the shading */
  const rim = new THREE.DirectionalLight(0x5f74a8, 0.55);
  rim.position.set(120, 60, -80);
  skyGroup.add(rim);
  sky.rim = rim;

  /* stars */
  {
    const N = 800, sp = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const th = rand(0, Math.PI * 2), ph = rand(0.05, 1.35), r = 780;
      sp[i * 3] = r * Math.sin(ph) * Math.cos(th);
      sp[i * 3 + 1] = r * Math.cos(ph);
      sp[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.7, sizeAttenuation: false, transparent: true, opacity: 0.9, depthWrite: false, fog: false }));
    stars.frustumCulled = false;
    skyGroup.add(stars);
  }

  /* moon + glow */
  const moon = new THREE.Mesh(new THREE.SphereGeometry(34, 12, 10), new THREE.MeshBasicMaterial({ color: 0xf7f3d9, fog: false }));
  moon.position.set(-300, 320, -620);
  skyGroup.add(moon);
  const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xf7eec9, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  moonGlow.scale.set(240, 240, 1);
  moonGlow.position.copy(moon.position);
  skyGroup.add(moonGlow);
  sky.moonGlow = moonGlow;

  /* horizon haze band: distant mountains melt into the fog */
  const hazeMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0x2a3c66) }, uStrength: { value: 0.5 } },
    vertexShader: HAZE_VS, fragmentShader: HAZE_FS,
    transparent: true, depthWrite: false, side: THREE.BackSide, fog: false,
  });
  const haze = new THREE.Mesh(new THREE.CylinderGeometry(760, 760, 170, 24, 1, true), hazeMat);
  haze.position.y = 40;
  skyGroup.add(haze);
  sky.hazeMat = hazeMat;

  /* aurora curtains: shader ribbons with per-curtain phase / speed / colours */
  function addAurora(colA, colB, phase, speed, x, y, z, w, h, rotY) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uOpacity: { value: 0.35 }, uPhase: { value: phase }, uSpeed: { value: speed },
        uColorA: { value: new THREE.Color(colA) }, uColorB: { value: new THREE.Color(colB) },
      },
      vertexShader: AURORA_VS, fragmentShader: AURORA_FS,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h, 32, 1), mat);
    m.position.set(x, y, z); m.rotation.y = rotY; m.rotation.x = 0.12;
    m.frustumCulled = false;
    skyGroup.add(m); sky.auroraMats.push(mat);
  }
  addAurora(0x3fffc0, 0x1ab389, 0.0, 0.50, -150, 250, -520, 900, 260, 0.4);
  addAurora(0x59dcff, 0x3380e6, 2.1, 0.42, 180, 290, -640, 800, 220, -0.35);
  addAurora(0xa68cff, 0x664dd9, 4.2, 0.36, -40, 330, -720, 1000, 240, 0.15);
  addAurora(0x4dffa0, 0x2bb377, 1.3, 0.60, -320, 210, -420, 700, 200, 0.9);
  addAurora(0xe673b8, 0x804099, 5.5, 0.30, 260, 350, -760, 600, 180, -0.8);

  sky.follow = function (shipPos) { skyGroup.position.copy(shipPos); };

  const _fogB = new THREE.Color(), _fogM = new THREE.Color();

  /* F8: calm nights pulse the aurora brighter; curtains sway via the shader.
   * Lights and horizon lerp with the weather regime for coherence. */
  sky.update = function (dt, gameT, weatherCur, isCalm) {
    const calmPulse = isCalm ? (1 + 0.3 * Math.sin(gameT * 0.8)) : 1;
    for (let i = 0; i < sky.auroraMats.length; i++) {
      const m = sky.auroraMats[i];
      m.uniforms.uOpacity.value = Math.min(1, weatherCur.aurora * (0.7 + 0.3 * Math.sin(gameT * 0.5 + i * 2)) * calmPulse);
      m.uniforms.uTime.value = gameT;
    }
    const k = Math.min(1, dt * 0.4);
    hemi.intensity = weatherCur.hemi;
    moonLight.intensity = weatherCur.moon;
    moonGlow.material.opacity = 0.4 + 0.15 * weatherCur.moon / 2.2;
    /* dome horizon follows the fog colour so sky / fog / haze stay coherent */
    _fogB.copy(game.scene.fog.color).multiplyScalar(1.3);
    _fogM.copy(game.scene.fog.color).lerp(baseMid, 0.5);
    skyMat.uniforms.cBot.value.lerp(_fogB, k);
    skyMat.uniforms.cMid.value.lerp(_fogM, k);
    sky.hazeMat.uniforms.uColor.value.copy(game.scene.fog.color).multiplyScalar(1.15);
    sky.hazeMat.uniforms.uStrength.value = 0.35 + 0.3 * (1 - weatherCur.aurora * 0.4);
  };

  return sky;
}