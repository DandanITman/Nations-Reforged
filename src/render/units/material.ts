// Unit materials: MeshStandardMaterial plus matching shadow materials, patched to read per-soldier
// bone matrices and paint from a float data texture (rigid skinning, one draw call per visual).
//
// Texture layout per instance (gl_InstanceID): SOLDIER_TEXELS texels in a row-major run.
//   texel 3 * bone + r: row r of the bone's 3x4 model-space matrix (m_r0, m_r1, m_r2, t_r)
//   texel 3 * BONE_COUNT: (player r, g, b in linear space, skin tone 0..1 + 2 x item group
//                          + DECAY_STRIDE x decay level: a corpse darkening, 0 to DECAY_STEPS)
// The instance matrix holds the soldier's root transform (position, facing, height scale).
// The rwPart attribute holds (bone + 16 x item group, paint mode, shine). A vertex of an item group
// other than 0 is collapsed (its triangle drops out) unless the instance shows that group, so one
// citizen visual carries the hoe, axe, pick and hammer and each soldier shows the tool of his job.

import * as THREE from 'three';
import { patchFaceDepth } from '../faceDepth';
import { BONE_COUNT } from './rig';

/** Texels per soldier: 3 per bone plus one paint texel. */
export const SOLDIER_TEXELS = BONE_COUNT * 3 + 1;
/** Soldiers per texture row. Width = 60 * 34 = 2040 texels, inside WebGL2's 2048 minimum. */
export const SOLDIERS_PER_ROW = 60;
export const TEX_WIDTH = SOLDIER_TEXELS * SOLDIERS_PER_ROW;
/** Floats per soldier in the texture data. */
export const SOLDIER_FLOATS = SOLDIER_TEXELS * 4;

/** A corpse's decay (play-test round 11) rides in the paint texel's w over the tone and item group. */
export const DECAY_STEPS = 63;
export const DECAY_STRIDE = 32;

/** Roughness for matte cloth and for fully shiny parts. */
const ROUGH_MATTE = 0.88;
const ROUGH_SHINY = 0.32;

const VERTEX_PARS = /* glsl */ `
uniform highp sampler2D rwBones;
attribute vec3 rwPart;
vec4 rwRow0;
vec4 rwRow1;
vec4 rwRow2;
int rwId;
ivec2 rwTexel(int i) {
  return ivec2(i % ${TEX_WIDTH}, i / ${TEX_WIDTH});
}
void rwFetchBone() {
  rwId = int(rwPart.x + 0.5);
  int base = gl_InstanceID * ${SOLDIER_TEXELS} + (rwId & 15) * 3;
  rwRow0 = texelFetch(rwBones, rwTexel(base), 0);
  rwRow1 = texelFetch(rwBones, rwTexel(base + 1), 0);
  rwRow2 = texelFetch(rwBones, rwTexel(base + 2), 0);
}
bool rwHidden() {
  int group = rwId >> 4;
  if (group == 0) return false;
  float w = texelFetch(rwBones, rwTexel(gl_InstanceID * ${SOLDIER_TEXELS} + ${BONE_COUNT * 3}), 0).w;
  return (int(w * 0.5) & 15) != group;
}
vec3 rwPoint(vec3 p) {
  vec4 h = vec4(p, 1.0);
  return vec3(dot(rwRow0, h), dot(rwRow1, h), dot(rwRow2, h));
}
vec3 rwDir(vec3 d) {
  return vec3(dot(rwRow0.xyz, d), dot(rwRow1.xyz, d), dot(rwRow2.xyz, d));
}
`;

const COLOR_VERTEX = /* glsl */ `
vColor = vec4(1.0);
{
  vec4 rwPaint = texelFetch(rwBones, rwTexel(gl_InstanceID * ${SOLDIER_TEXELS} + ${BONE_COUNT * 3}), 0);
  float rwTone = rwPaint.w - 2.0 * floor(rwPaint.w * 0.5);
  vec3 rwSkin = color * mix(vec3(1.08, 1.04, 1.0), vec3(0.8, 0.74, 0.7), rwTone);
  vec3 rwFixed = color * (0.92 + 0.14 * fract(rwTone * 7.31));
  vec3 rwPlayer = color * rwPaint.rgb;
  vColor.rgb = rwPart.y > 1.5 ? rwSkin : (rwPart.y > 0.5 ? rwPlayer : rwFixed);
  // A corpse decays: the colours drain to a dull earth brown and darken.
  float rwDecay = float(int(rwPaint.w * 0.5) >> 4) / ${DECAY_STEPS.toFixed(1)};
  if (rwDecay > 0.0) {
    float rwL = dot(vColor.rgb, vec3(0.3, 0.55, 0.15));
    vColor.rgb = mix(vColor.rgb, vec3(rwL) * vec3(0.85, 0.72, 0.52), rwDecay * 0.75) * (1.0 - 0.55 * rwDecay);
  }
}
vRwShine = rwPart.z;
`;

function replaceOnce(src: string, find: string, repl: string): string {
  if (!src.includes(find)) throw new Error(`unit shader patch: '${find}' not found`);
  return src.replace(find, repl);
}

/** Patch a MeshStandardMaterial vertex and fragment shader. Exported for tests. */
export function patchMainShader(shader: { vertexShader: string; fragmentShader: string }): void {
  let v = shader.vertexShader;
  v = replaceOnce(v, '#include <common>', `#include <common>\n${VERTEX_PARS}\nvarying float vRwShine;\n`);
  v = replaceOnce(v, '#include <color_vertex>', COLOR_VERTEX);
  v = replaceOnce(v, '#include <beginnormal_vertex>', 'rwFetchBone();\nvec3 objectNormal = rwDir(normal);');
  v = replaceOnce(v, '#include <begin_vertex>', 'vec3 transformed = rwHidden() ? vec3(0.0) : rwPoint(position);');
  shader.vertexShader = v;
  patchFaceDepth(shader);
  let f = shader.fragmentShader;
  f = replaceOnce(f, '#include <common>', '#include <common>\nvarying float vRwShine;');
  f = replaceOnce(
    f,
    '#include <roughnessmap_fragment>',
    `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, ${ROUGH_SHINY.toFixed(2)}, vRwShine);`,
  );
  shader.fragmentShader = f;
}

/**
 * Patch a depth or distance (shadow) material vertex shader. Exported for tests. Items the soldier
 * does not hold drop out here too, or every tool a citizen carries would cast its shadow.
 */
export function patchShadowShader(shader: { vertexShader: string }): void {
  let v = shader.vertexShader;
  v = replaceOnce(v, '#include <common>', `#include <common>\n${VERTEX_PARS}`);
  v = replaceOnce(v, '#include <begin_vertex>', 'rwFetchBone();\nvec3 transformed = rwHidden() ? vec3(0.0) : rwPoint(position);');
  shader.vertexShader = v;
}

export interface UnitMaterials {
  main: THREE.MeshStandardMaterial;
  depth: THREE.MeshDepthMaterial;
  distance: THREE.MeshDistanceMaterial;
}

/** Materials for one visual batch. `bones` is the shared uniform that holds its data texture. */
export function createUnitMaterials(bones: THREE.IUniform<THREE.DataTexture>): UnitMaterials {
  const main = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: ROUGH_MATTE, metalness: 0 });
  main.onBeforeCompile = (shader) => {
    shader.uniforms.rwBones = bones;
    patchMainShader(shader);
  };
  main.customProgramCacheKey = () => 'rw-units-main-2';

  const depth = new THREE.MeshDepthMaterial();
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.rwBones = bones;
    patchShadowShader(shader);
  };
  depth.customProgramCacheKey = () => 'rw-units-depth-2';

  const distance = new THREE.MeshDistanceMaterial();
  distance.onBeforeCompile = (shader) => {
    shader.uniforms.rwBones = bones;
    patchShadowShader(shader);
  };
  distance.customProgramCacheKey = () => 'rw-units-distance-2';

  return { main, depth, distance };
}
