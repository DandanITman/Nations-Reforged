// Fog of war and attack glows in the world materials (docs/TECH.md section 24.7). One set of uniforms per
// scene: TerrainView patches the terrain, water, tree, rock and bridge materials with it, FogView feeds it
// the viewer's vision texture and ArmyOverlay the red glows at the viewer's attack spots. Each fragment
// looks the fog up by its world position (x, z), so the ground, the water and every tree get the same,
// smooth fog without an overlay mesh. Any other lit material can opt in with applyGroundFog.

import * as THREE from 'three';

/** Most attack glows drawn at once (the newest win). */
export const MAX_GLOWS = 8;

export interface GroundUniforms {
  /** Fog texture: previous visible and explored shares in r and g, the newest in b and a. */
  uFogTex: THREE.IUniform<THREE.Texture>;
  /** xy: 1 / the texture's extent in meters; zw: the map's width and depth (m). */
  uFogMap: THREE.IUniform<THREE.Vector4>;
  /** Eased blend from the previous grids (0) to the newest (1). */
  uFogBlend: THREE.IUniform<number>;
  /** 1 while fog of war is on (0: nothing is fogged). */
  uFogOn: THREE.IUniform<number>;
  /** Strategic zoom 0..1: the fog lightens a little so the map stays readable. */
  uFogStrategic: THREE.IUniform<number>;
  /** Per glow: x, z, radius (m), intensity 0..1. */
  uGlows: THREE.IUniform<THREE.Vector4[]>;
  uGlowCount: THREE.IUniform<number>;
}

/** A 1 by 1 "all visible" texture, bound while no fog texture is (keeps the sampler valid). */
let clearTexture: THREE.DataTexture | null = null;
export function clearFogTexture(): THREE.DataTexture {
  if (!clearTexture) {
    clearTexture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    clearTexture.needsUpdate = true;
  }
  return clearTexture;
}

const BY_SCENE = new WeakMap<THREE.Object3D, GroundUniforms>();

/** The ground uniforms of a scene, made on first use (shared by TerrainView, FogView and ArmyOverlay). */
export function groundUniformsFor(scene: THREE.Object3D): GroundUniforms {
  let u = BY_SCENE.get(scene);
  if (!u) {
    const glows: THREE.Vector4[] = [];
    for (let i = 0; i < MAX_GLOWS; i++) glows.push(new THREE.Vector4(0, 0, 1, 0));
    u = {
      uFogTex: { value: clearFogTexture() },
      uFogMap: { value: new THREE.Vector4(1, 1, 1, 1) },
      uFogBlend: { value: 1 },
      uFogOn: { value: 0 },
      uFogStrategic: { value: 0 },
      uGlows: { value: glows },
      uGlowCount: { value: 0 },
    };
    BY_SCENE.set(scene, u);
  }
  return u;
}

const VERT_PARS = /* glsl */ `
varying vec2 vRowGround;
`;

const VERT = /* glsl */ `
#include <project_vertex>
{
  vec4 rowGround = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  rowGround = instanceMatrix * rowGround;
#endif
  vRowGround = (modelMatrix * rowGround).xz;
}
`;

const FRAG_PARS = /* glsl */ `
uniform sampler2D uFogTex;
uniform vec4 uFogMap;
uniform float uFogBlend;
uniform float uFogOn;
uniform float uFogStrategic;
uniform vec4 uGlows[${MAX_GLOWS}];
uniform int uGlowCount;
varying vec2 vRowGround;
`;

// Runs on the lit colour before tone mapping (after the strategic tint), so unexplored ground stays dark
// on the map look too. Visible ground is untouched; explored ground is dimmed and desaturated;
// unexplored ground is near black. Past the map edge the fog fades to the explored look. The glows
// come last, so an attack shows even where the fog is.
const FRAG = /* glsl */ `
{
  vec3 rowC = gl_FragColor.rgb;
  if (uFogOn > 0.5) {
    vec4 rowT = texture2D(uFogTex, vRowGround * uFogMap.xy);
    vec2 rowF = mix(rowT.rg, rowT.ba, uFogBlend);
    vec2 rowPast = max(max(-vRowGround, vRowGround - uFogMap.zw), 0.0);
    rowF = mix(rowF, vec2(0.0, 1.0), smoothstep(4.0, 60.0, max(rowPast.x, rowPast.y)));
    float rowL = dot(rowC, vec3(0.2126, 0.7152, 0.0722));
    vec3 rowDim = mix(vec3(rowL), rowC, 0.35) * mix(0.42, 0.55, uFogStrategic);
    vec3 rowDark = rowC * mix(0.03, 0.08, uFogStrategic) + mix(vec3(0.003, 0.004, 0.006), vec3(0.01, 0.012, 0.018), uFogStrategic);
    rowC = mix(mix(rowDark, rowDim, rowF.y), rowC, rowF.x);
  }
  for (int i = 0; i < ${MAX_GLOWS}; i++) {
    if (i >= uGlowCount) break;
    vec4 g = uGlows[i];
    float d = length(vRowGround - g.xy) / g.z;
    float k = 1.0 - smoothstep(0.2, 1.0, d);
    float w = k * g.w;
    rowC = mix(rowC, rowC * vec3(1.0, 0.4, 0.34), w * 0.55) + vec3(0.36, 0.03, 0.018) * (w * k);
  }
  gl_FragColor.rgb = rowC;
}
#include <tonemapping_fragment>`;

/** Patches a built-in lit material (after its own patches) with the fog of war and the attack glows. */
export function applyGroundFog(material: THREE.Material, u: GroundUniforms): void {
  // The cache key must come from the material's own patch, before ours replaces it.
  const key = material.customProgramCacheKey();
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    shader.uniforms.uFogTex = u.uFogTex;
    shader.uniforms.uFogMap = u.uFogMap;
    shader.uniforms.uFogBlend = u.uFogBlend;
    shader.uniforms.uFogOn = u.uFogOn;
    shader.uniforms.uFogStrategic = u.uFogStrategic;
    shader.uniforms.uGlows = u.uGlows;
    shader.uniforms.uGlowCount = u.uGlowCount;
    shader.vertexShader = VERT_PARS + shader.vertexShader.replace('#include <project_vertex>', VERT);
    shader.fragmentShader = FRAG_PARS + shader.fragmentShader.replace('#include <tonemapping_fragment>', FRAG);
  };
  material.customProgramCacheKey = () => `${key}+row-ground`;
  material.needsUpdate = true;
}
