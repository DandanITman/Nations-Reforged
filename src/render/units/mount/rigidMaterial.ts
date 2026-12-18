// Materials for rigid instanced models other than soldiers (horses, guns): a MeshStandardMaterial
// plus shadow materials, patched like the soldier material (render/units/material.ts) to read
// per-instance bone matrices and paint from a float data texture. The bone count is per batch.
//
// Texture layout per instance (gl_InstanceID): `texels` texels in a row-major run.
//   texel 3 * bone + r: row r of the bone's 3x4 model-space matrix (m_r0, m_r1, m_r2, t_r)
//   texel 3 * bones:     (player r, g, b in linear space, variation 0..1)
//   texel 3 * bones + 1: (coat r, g, b, decay 0..1): a carcass darkening (play-test round 11)
//   texel 3 * bones + 2: (points r, g, b, unused): mane, tail and lower legs of a horse

import * as THREE from 'three';
import { patchFaceDepth } from '../../faceDepth';

/** Paint modes stored per vertex. Coat and points multiply the vertex colour by per-instance colours. */
export const RigidPaint = { Fixed: 0, Player: 1, Coat: 2, Points: 3 } as const;
export type RigidPaint = (typeof RigidPaint)[keyof typeof RigidPaint];

/** Float in a 12-float paint block (RigidBatch.paintFrom) that holds the decay of a carcass, 0 to 1. */
export const PAINT_DECAY = 7;

/** Paint texels per instance. */
export const PAINT_TEXELS = 3;
/** Widest texture row (texels): inside WebGL2's 2048 minimum. */
const MAX_WIDTH = 2048;

const ROUGH_MATTE = 0.86;
const ROUGH_SHINY = 0.3;

/** Texture layout for a batch with `bones` bones per instance. */
export interface RigidLayout {
  readonly bones: number;
  /** Texels per instance. */
  readonly texels: number;
  /** Instances per texture row. */
  readonly perRow: number;
  /** Texture width in texels. */
  readonly width: number;
}

export function rigidLayout(bones: number): RigidLayout {
  const texels = bones * 3 + PAINT_TEXELS;
  const perRow = Math.floor(MAX_WIDTH / texels);
  return { bones, texels, perRow, width: perRow * texels };
}

function vertexPars(l: RigidLayout): string {
  return /* glsl */ `
uniform highp sampler2D rwBones;
attribute vec3 rwPart;
vec4 rwRow0;
vec4 rwRow1;
vec4 rwRow2;
ivec2 rwTexel(int i) {
  return ivec2(i % ${l.width}, i / ${l.width});
}
void rwFetchBone() {
  int base = gl_InstanceID * ${l.texels} + int(rwPart.x + 0.5) * 3;
  rwRow0 = texelFetch(rwBones, rwTexel(base), 0);
  rwRow1 = texelFetch(rwBones, rwTexel(base + 1), 0);
  rwRow2 = texelFetch(rwBones, rwTexel(base + 2), 0);
}
vec3 rwPoint(vec3 p) {
  vec4 h = vec4(p, 1.0);
  return vec3(dot(rwRow0, h), dot(rwRow1, h), dot(rwRow2, h));
}
vec3 rwDir(vec3 d) {
  return vec3(dot(rwRow0.xyz, d), dot(rwRow1.xyz, d), dot(rwRow2.xyz, d));
}
`;
}

function colorVertex(l: RigidLayout): string {
  return /* glsl */ `
vColor = vec4(1.0);
{
  int rwBase = gl_InstanceID * ${l.texels} + ${l.bones * 3};
  vec4 rwP0 = texelFetch(rwBones, rwTexel(rwBase), 0);
  vec3 rwTint = vec3(0.92 + 0.14 * fract(rwP0.w * 7.31));
  if (rwPart.y > 2.5) rwTint = texelFetch(rwBones, rwTexel(rwBase + 2), 0).rgb;
  else if (rwPart.y > 1.5) rwTint = texelFetch(rwBones, rwTexel(rwBase + 1), 0).rgb;
  else if (rwPart.y > 0.5) rwTint = rwP0.rgb;
  vColor.rgb = color * rwTint;
  // A carcass decays: the colours drain to a dull earth brown and darken.
  float rwDecay = texelFetch(rwBones, rwTexel(rwBase + 1), 0).w;
  if (rwDecay > 0.0) {
    float rwL = dot(vColor.rgb, vec3(0.3, 0.55, 0.15));
    vColor.rgb = mix(vColor.rgb, vec3(rwL) * vec3(0.85, 0.72, 0.52), rwDecay * 0.75) * (1.0 - 0.55 * rwDecay);
  }
}
vRwShine = rwPart.z;
`;
}

function replaceOnce(src: string, find: string, repl: string): string {
  if (!src.includes(find)) throw new Error(`rigid shader patch: '${find}' not found`);
  return src.replace(find, repl);
}

/** Patch a MeshStandardMaterial shader. Exported for tests. */
export function patchRigidMain(shader: { vertexShader: string; fragmentShader: string }, l: RigidLayout): void {
  let v = shader.vertexShader;
  v = replaceOnce(v, '#include <common>', `#include <common>\n${vertexPars(l)}\nvarying float vRwShine;\n`);
  v = replaceOnce(v, '#include <color_vertex>', colorVertex(l));
  v = replaceOnce(v, '#include <beginnormal_vertex>', 'rwFetchBone();\nvec3 objectNormal = rwDir(normal);');
  v = replaceOnce(v, '#include <begin_vertex>', 'vec3 transformed = rwPoint(position);');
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

/** Patch a depth or distance shadow material shader. Exported for tests. */
export function patchRigidShadow(shader: { vertexShader: string }, l: RigidLayout): void {
  let v = shader.vertexShader;
  v = replaceOnce(v, '#include <common>', `#include <common>\n${vertexPars(l)}`);
  v = replaceOnce(v, '#include <begin_vertex>', 'rwFetchBone();\nvec3 transformed = rwPoint(position);');
  shader.vertexShader = v;
}

export interface RigidMaterials {
  main: THREE.MeshStandardMaterial;
  depth: THREE.MeshDepthMaterial;
  distance: THREE.MeshDistanceMaterial;
}

/** Materials for one rigid batch. `bones` is the uniform that holds its data texture. */
export function createRigidMaterials(bones: THREE.IUniform<THREE.DataTexture>, l: RigidLayout): RigidMaterials {
  const key = `rw-rigid-${l.bones}-${l.width}`;
  const main = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: ROUGH_MATTE, metalness: 0 });
  main.onBeforeCompile = (shader) => {
    shader.uniforms.rwBones = bones;
    patchRigidMain(shader, l);
  };
  main.customProgramCacheKey = () => `${key}-main-1`;

  const depth = new THREE.MeshDepthMaterial();
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.rwBones = bones;
    patchRigidShadow(shader, l);
  };
  depth.customProgramCacheKey = () => `${key}-depth-1`;

  const distance = new THREE.MeshDistanceMaterial();
  distance.onBeforeCompile = (shader) => {
    shader.uniforms.rwBones = bones;
    patchRigidShadow(shader, l);
  };
  distance.customProgramCacheKey = () => `${key}-distance-1`;

  return { main, depth, distance };
}
