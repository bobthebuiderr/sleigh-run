/* ================= shared materials =================
 * Every material shared between systems, created once (single instance per
 * Game, as in the original — materials are never disposed). Ghost-flight
 * variants live with the player system (player/sleigh.js). */
import * as THREE from 'three';

/* frozen-lake ice (lakes.js): one Phong material per texture variant, each
 * extended with a custom ice shader. The crack field is derived from the
 * texture's own luminance (snow-filled cracks are its brightest pixels), which
 * the shader uses for:
 *  - parallax-shifted map samples so recessed crack walls offset and read as
 *    a 3D groove a few centimetres deep (uRecessM),
 *  - groove-wall normals (finite differences of the luminance field) so the
 *    moon catches the crack sides,
 *  - water below the skin showing through the groove core, darkening with
 *    depth, while the crack fringe stays bright white like real snow-filled
 *    ice. (A separate height texture / alpha channel proved unreliable in
 *    headless texture upload, so luminance doubles as the height field.)
 * On top of the existing depth darkening (aDepth) + Fresnel moonlit-sky
 * reflection. vertexColors is off: the texture carries the colour and the pale
 * frozen-edge band is rebuilt in-shader from aDepth (0 at rim → 1 at centre).
 * 2026-12-22 snow-edge pass (user): the sides slowly turn whiter — a noisy
 * world-space gradient fades the outer ice toward snow white, like wind-blown
 * snow settling along the shore; uSnowAmt tunes the strength. */
const LAKE_VARIANTS = 8;
const lakeVariantUrl = (i) => './textures/ice/ice_' + String(i).padStart(2, '0') + '.png';

function makeLakeMaterial() {
  const mat = new THREE.MeshPhongMaterial({ vertexColors: false, flatShading: true, shininess: 70, specular: 0x44567a, side: THREE.DoubleSide });
  /* 1x1 placeholder so USE_MAP is defined at first compile; the real variant
   * texture is swapped in when it loads (same program, no recompile) */
  const ph = new THREE.DataTexture(new Uint8Array([255, 255, 255, 0]), 1, 1);
  ph.needsUpdate = true;
  mat.map = ph;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDeep = { value: new THREE.Color(0x101d40) };    // deep indigo hole (icy, not pure black)
    shader.uniforms.uSkyHi = { value: new THREE.Color(0x9fc4e8) };   // moonlit sky (up-track)
    shader.uniforms.uSkyLo = { value: new THREE.Color(0x243450) };   // dark horizon
    shader.uniforms.uRecessM = { value: 0.10 };                      // crack groove depth (m)
    shader.uniforms.uWaterDeep = { value: new THREE.Color(0x08142e) }; // water under the skin
    shader.uniforms.uGrooveDark = { value: 0.85 };                   // how far cracks show water
    shader.uniforms.uNormalStrength = { value: 0.9 };                // groove-wall normal tilt
    shader.uniforms.uSnowAmt = { value: 0.9 };                       // snow-on-the-sides strength
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aDepth;\nattribute float aTexScale;\nvarying float vDepth;\nvarying float vTexScale;\nvarying vec3 vWorldPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDepth = aDepth;\nvTexScale = aTexScale;\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uDeep;\nuniform vec3 uSkyHi;\nuniform vec3 uSkyLo;\nuniform float uRecessM;\nuniform vec3 uWaterDeep;\nuniform float uGrooveDark;\nuniform float uNormalStrength;\nuniform float uSnowAmt;\nvarying float vDepth;\nvarying float vTexScale;\nvarying vec3 vWorldPos;\nfloat gGroove;\nfloat gCrack;\n/* sine-free value noise (hash12) + fbm for the snow-on-the-sides gradient:\n * deterministic per world position, so every pan gets its own snow pattern */\nfloat iceHash21(vec2 p) {\n  vec3 p3 = fract(vec3(p.xyx) * 0.1031);\n  p3 += dot(p3, p3.yzx + 33.33);\n  return fract((p3.x + p3.y) * p3.z);\n}\nfloat iceVnoise(vec2 p) {\n  vec2 i = floor(p), f = fract(p);\n  vec2 u = f * f * (3.0 - 2.0 * f);\n  return mix(mix(iceHash21(i), iceHash21(i + vec2(1.0, 0.0)), u.x),\n             mix(iceHash21(i + vec2(0.0, 1.0)), iceHash21(i + vec2(1.0, 1.0)), u.x), u.y);\n}\nfloat iceFbm(vec2 p) {\n  float v = 0.0, a = 0.55;\n  for (int o = 0; o < 3; o++) { v += a * iceVnoise(p); p = p * 2.02 + vec2(17.3, 9.1); a *= 0.5; }\n  return v;\n}')
      .replace('#include <map_fragment>', `
        // parallax over recessed cracks: shift the surface sample toward the
        // viewer by the groove depth so walls offset and read as 3D; the crack
        // field is the texture luminance (brightest pixels = snow-filled cracks)
        float hA = dot( texture2D( map, vMapUv ).rgb, vec3(0.333) );
        vec3 iceVw = normalize( vWorldPos - cameraPosition );
        vec2 icePar = iceVw.xz / max( abs( iceVw.y ), 0.25 ) * ( uRecessM / vTexScale ) * hA;
        vec4 iceTexel = texture2D( map, vMapUv + icePar * 0.9 );
        diffuseColor *= iceTexel;
        float iceLum = dot(iceTexel.rgb, vec3(0.333));
        /* crack mask from SATURATION, not luminance: snow-filled cracks stay
         * near-neutral (R≈G≈B) even when mipming blends them with the blue
         * cells, while the cells stay saturated — luminance alone could not
         * separate them at gameplay distance */
        float iceMx = max(iceTexel.r, max(iceTexel.g, iceTexel.b));
        float iceMn = min(iceTexel.r, min(iceTexel.g, iceTexel.b));
        float iceSat = (iceMx - iceMn) / max(iceMx, 0.001);
        gCrack = (1.0 - smoothstep(0.44, 0.54, iceSat)) * smoothstep(0.30, 0.50, iceLum);
        gGroove = gCrack * smoothstep(0.40, 0.60, iceLum);   // groove core (water below)
        /* groove water + white snow fringe applied on diffuseColor here, so
         * they survive whatever the lighting/uniform path does downstream */
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.96, 0.99), gCrack * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.08, 0.16), gGroove * 0.85);`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        {
          // groove-wall normals: finite-difference the luminance field (in
          // metres via vTexScale) and tilt the view-space normal for specular
          float iceE = 0.003;
          float iceHx = dot( texture2D( map, vMapUv + vec2( iceE, 0.0 ) ).rgb, vec3(0.333) )
                      - dot( texture2D( map, vMapUv - vec2( iceE, 0.0 ) ).rgb, vec3(0.333) );
          float iceHz = dot( texture2D( map, vMapUv + vec2( 0.0, iceE ) ).rgb, vec3(0.333) )
                      - dot( texture2D( map, vMapUv - vec2( 0.0, iceE ) ).rgb, vec3(0.333) );
          vec3 iceGrad = vec3( iceHx, 0.0, iceHz ) * ( uRecessM / ( 2.0 * iceE * vTexScale ) );
          normal = normalize( normal - ( viewMatrix * vec4( iceGrad, 0.0 ) ).xyz * uNormalStrength );
        }`)
      .replace('#include <envmap_fragment>', `
        // deep frozen water: lit ice darkens toward the hole colour by depth,
        // the pale frozen-edge band blends the pan into the snow (rebuilt from
        // aDepth now that vertex colors are off), the moonlit sky reflects at
        // grazing angles (Fresnel), and crack recesses show the water below
        vec3 iceV = normalize(vViewPosition);
        float iceFres = pow(1.0 - clamp(dot(normal, iceV), 0.0, 1.0), 3.0);
        /* depth darkening applies to the ice skin only: snow-filled cracks stay
         * white like real ice (gCrack from texture luminance), not grey-indigo */
        vec3 iceLit = mix(outgoingLight, uDeep, vDepth * 0.78 * (1.0 - gCrack * 0.85));
        float iceRim = smoothstep(0.30, 0.0, vDepth);
        iceLit = mix(iceLit, vec3(0.72, 0.78, 0.91), iceRim * 0.6);
        /* snow on the lake sides (2026-12-22 user pass): the outer ice slowly
         * turns whiter, like wind-blown snow settling along the shore. World-space
         * fbm wanders the snow line and varies accumulation around the pan, and a
         * fine octave grains the edge, so the band never reads as a painted ring */
        vec2 snowP = vWorldPos.xz;
        float snWide = iceFbm(snowP * 0.055 + vec2(3.1, 7.7));   // which sides hold more snow
        float snPatch = iceFbm(snowP * 0.30 + vec2(11.3, 5.9));  // patchiness inside the band
        float snGrain = iceVnoise(snowP * 1.9 + vec2(2.2, 8.4)); // fine grain at the edge
        float snowLine = 0.30 + (snWide - 0.48) * 0.20 + (snPatch - 0.48) * 0.10;
        float snowT = smoothstep(snowLine, 0.0, vDepth);
        snowT *= 0.60 + 0.40 * snPatch;
        snowT = clamp(snowT * (0.90 + 0.10 * snGrain), 0.0, 1.0) * uSnowAmt;
        iceLit = mix(iceLit, vec3(0.93, 0.96, 0.99), snowT);
        vec3 iceRefl = reflect(-iceV, normal);
        vec3 iceSky = mix(uSkyLo, uSkyHi, clamp(iceRefl.y * 0.5 + 0.5, 0.0, 1.0));
        outgoingLight = mix(iceLit, iceSky, iceFres * 0.6);
        #include <envmap_fragment>`);
    mat.userData.shader = shader;   // live handle for debug/tuning
  };
  return mat;
}

/* ---- blizzard snow accumulation (2026-12-22, user) ----
 * One shared uniform drives every snow-gathering material: weather.js ramps it
 * 0→1 slowly while a blizzard blows (and sheds it slowly once it clears), so
 * hillside pines, village trees and the obstacle-mountain pines gradually
 * whiteen on their up-facing surfaces instead of snapping. The shader blends
 * diffuse toward snow white by world-up normal × world-space patch noise. */
export const snowLoadUniform = { value: 0 };

function addSnowAccumulation(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = snowLoadUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWNormal;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vWNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
          vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vWNormal = normalize(mat3(modelMatrix) * normal);
          vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uSnow;
        varying vec3 vWNormal;
        varying vec3 vWPos;
        float snHash21(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        float snVnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(snHash21(i), snHash21(i + vec2(1.0, 0.0)), u.x),
                     mix(snHash21(i + vec2(0.0, 1.0)), snHash21(i + vec2(1.0, 1.0)), u.x), u.y);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          // snow settles on up-facing surfaces, patchy via world-space noise so
          // it never reads as a uniform white coat; uSnow ramps with the weather.
          // NOTE: locals are sn-prefixed — 'patch'/'up' clash with GLSL keywords.
          // The up-facing threshold is low (0.05→0.45) so the whole upper half of
          // every bough catches snow — a blizzard coat reads clearly at range.
          float snUp = clamp(vWNormal.y, 0.0, 1.0);
          float snPatch = snVnoise(vWPos.xz * 0.30 + vec2(vWPos.y * 0.18));
          float snT = uSnow * smoothstep(0.05, 0.45, snUp) * (0.62 + 0.45 * snPatch);
          snT = clamp(snT, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 0.99), snT);
        }`);
    mat.userData.shader = shader;
  };
  return mat;
}

export function createMaterials() {
  return {
    terrainMat: new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 0 }),
    treeMat: addSnowAccumulation(new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 0 })),
    townSolidMat: addSnowAccumulation(new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 4 })),
    townGlowMat: new THREE.MeshBasicMaterial({ vertexColors: true }),
    /* candle-flicker window material (2026-12-21 environment pass): village.js
     * breathes this colour gently so settlements read as lived-in */
    townWindowMat: new THREE.MeshBasicMaterial({ vertexColors: true }),
    /* frozen-lake ice discs (lakes.js): one material per variant texture,
     * selected per pan by seed; textures load async and swap in on arrival.
     * Headless Node tests have no DOM/fetch pipeline (see effects/textures.js),
     * so the loads are skipped there and the placeholder map stays. */
    lakeMats: (() => {
      const mats = [];
      const headless = typeof document === 'undefined';
      const loader = headless ? null : new THREE.TextureLoader();
      for (let i = 0; i < LAKE_VARIANTS; i++) {
        const m = makeLakeMaterial();
        if (loader) {
          loader.load(lakeVariantUrl(i), (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;   // planar per pan, no wrap seams
            tex.anisotropy = 4;
            m.map = tex;
          });
        }
        mats.push(m);
      }
      return mats;
    })(),
    sleighMat: new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 32, specular: 0x444c5c, emissive: 0x160507 }),
    deerMat: new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 4 }),
    obMat: new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 24, emissive: 0x0a1626 }),
    /* obstacle-snow material: terrain-seeded obstacles with pines (the big
     * side mountain and the pine ridge) gather blizzard snow on their pines and
     * up-facing rock; flying hazards keep the plain obMat (they spin) */
    obSnowMat: addSnowAccumulation(new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 24, emissive: 0x0a1626 })),
    giftMat: new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 30, emissive: 0x26262e }),
    starMat: new THREE.MeshPhongMaterial({ color: 0xffd75e, emissive: 0x6b5518, flatShading: true, shininess: 60 }),
  };
}
