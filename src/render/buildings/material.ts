// Building materials (docs/TECH.md 22.4): Lambert with vertex colours, patched to read per-vertex info
// (paint, layer, banner sway) and per-instance data (iData: player colour rgb, clip height):
//   - player-colour faces take the owner's colour,
//   - construction sites clip the model above the build height (site extras are never clipped),
//     drawn double-sided with darker inner faces so the walls read as walls going up,
//   - banners sway in the wind and brazier flames flicker,
//   - strategic zoom fades props first and then the whole model, with an ordered dither (no sorting),
//   - the shared strategic map tint, like the world props,
//   - play-test round 12: fire on a finished building (char and heat ride in its clip, above 9000, see
//     render/effects/burning.ts encodeFireClip): char darkens it in patches, more up high, and while it
//     burns its charred parts glow ember red with a flicker.
// Matching depth materials keep shadows in step (clip, sway, hidden props).

import * as THREE from 'three';
import { patchFaceDepth } from '../faceDepth';
export { patchFaceDepth } from '../faceDepth';
import { Layer } from './kit/Mesher';
import { TINT_FRAGMENT, TINT_PARS } from '../world/strategicTint';

/** Uniforms shared by every building material. */
export interface BuildingUniforms {
  uTime: THREE.IUniform<number>;
  /** Visibility of props (layer 1) and of everything else, 0 to 1 (dithered). */
  uPropFade: THREE.IUniform<number>;
  uCoreFade: THREE.IUniform<number>;
  /** Strategic map tint amount. */
  uStrategic: THREE.IUniform<number>;
}

export function createUniforms(): BuildingUniforms {
  return { uTime: { value: 0 }, uPropFade: { value: 1 }, uCoreFade: { value: 1 }, uStrategic: { value: 0 } };
}

const VERT_PARS = /* glsl */ `
attribute vec3 bInfo;
uniform float uTime;
uniform float uPropFade;
uniform float uCoreFade;
varying float vBY;
varying vec2 vBXZ;
varying float vBLayer;
varying float vBFade;
flat varying float vBClip;
#ifdef USE_INSTANCING
attribute vec4 iData;
mat2 bTurn() {
  float a = uTime * 0.48 + instanceMatrix[3].x * 0.17;
  return mat2(cos(a), sin(a), -sin(a), cos(a));
}
#endif
`;

/** Shared by the main and depth vertex shaders: sway, prop collapse, clip and fade varyings. */
const VERT_BEGIN = /* glsl */ `
vec3 transformed = vec3( position );
vBY = position.y;
vBXZ = position.xz;
vBLayer = bInfo.y;
bool bProp = bInfo.y > 0.5 && bInfo.y < 1.5;
vBFade = bProp ? uPropFade : uCoreFade;
vBClip = 1e4;
#ifdef USE_INSTANCING
vBClip = iData.w;
float bSw = abs( bInfo.z );
if ( bInfo.y == ${Layer.Rotor} ) {
  vec2 radius = vec2(position.x, bInfo.z);
  transformed.xz += bTurn() * radius - radius;
} else if ( bInfo.y == ${Layer.Flame} ) {
  float ph = uTime * 9.0 + dot(instanceMatrix[3].xz, vec2(0.51, 0.77)) + position.x * 1.5 + position.z;
  transformed += bSw * vec3(0.13 * sin(ph), 0.18 * sin(ph * 1.63), 0.075 * cos(ph));
} else if ( bSw > 0.0 ) {
  float ph = uTime * 2.3 + ( instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.29 ) + position.y * 0.5;
  float dsp = bSw * ( 0.3 * sin( ph + bSw * 2.8 ) + 0.08 * sin( ph * 2.3 + 1.7 ) );
  if ( bInfo.z > 0.0 ) transformed.z += dsp; else transformed.x += dsp;
}
#endif
if ( bProp && uPropFade <= 0.0 ) transformed = vec3( 0.0 );
`;

const COLOR_VERTEX = /* glsl */ `
#include <color_vertex>
#ifdef USE_INSTANCING
vColor.rgb = mix( vColor.rgb, vColor.rgb * iData.rgb, bInfo.x );
#endif
`;

/** Main shader only: a per-vertex soot pattern (patchy char on low-poly faces). */
const MAIN_VERT_PARS = /* glsl */ `
varying float vBSoot;
`;

const SOOT_VERTEX = /* glsl */ `
vBSoot = fract( sin( dot( position.xz + position.y * 1.7, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
`;

/**
 * Fire on a finished building: its clip is 1e4 + 10 x char (0 to 99) + heat (0 to 9). Char darkens the
 * faces (patchy, more up high where the roof burns); heat adds a flickering ember glow to the charred parts.
 */
const FIRE_FRAGMENT = /* glsl */ `
vec3 bFireGlow = vec3( 0.0 );
if ( abs(vBLayer - ${Layer.Flame}) < 0.01 ) {
  bFireGlow = diffuseColor.rgb * (1.2 + 0.25 * sin(11.0 * uTime + vBY * 5.0));
}
{
  if ( vBClip > 1e4 ) {
    float bFireV = mod(vBClip - 1e4, 1000.0);
    float bCharN = floor( ( bFireV + 0.5 ) / 10.0 );
    float bChar = bCharN / 99.0;
    float bHeat = floor( bFireV - bCharN * 10.0 + 0.5 ) / 9.0;
    // Stationary scorch patches with narrow, flickering embers in the cracks.
    // Model-space detail continues over adjacent faces, including the crop rows.
    vec2 p = vBXZ + vBY * vec2(0.47, -0.68);
    float grain = sin(13.1*p.x + 2.3*sin(10.7*p.y)) * sin(12.3*p.y - 1.5*cos(9.2*p.x));
    float coal = 0.32*vBSoot + 0.14*grain + 0.19*sin(1.8*p.y + sin(2.7*p.x)) + 0.24;
    float above = smoothstep(0.09, 0.65, vBY);
    float soot = smoothstep(0.05, 1.0, bChar*1.18 + 0.38*bHeat + 0.6*coal - 0.32);
    diffuseColor.rgb *= 1.0 - soot * (0.72 + 0.2*above);
    float flick = 0.76 + 0.15*sin(uTime*7.3 + p.x*3.0) + 0.09*sin(uTime*13.0 + p.y*4.0);
    float hot = smoothstep(0.72, 0.98, coal + 0.04*bChar + 0.05*flick);
    float seam = smoothstep(0.64, 1.0, grain) * smoothstep(0.5, 0.8, coal);
    float rim = 1.0 - smoothstep(0.0, 0.12, bRim);
    float glow = bHeat * flick * above * (0.025 + 0.22*hot + 0.21*seam*soot + 1.5*rim);
    bFireGlow = vec3(1.0, 0.105 + 0.14*hot, 0.008) * glow;
  }
}
`;

// USE_INSTANCING is only defined for the vertex stage, so the fragment side always reads the clip.
const FRAG_PARS = /* glsl */ `
varying float vBY;
varying vec2 vBXZ;
varying float vBLayer;
varying float vBFade;
flat varying float vBClip;
float bBayer( vec2 p ) {
  ivec2 q = ivec2( mod( p, 4.0 ) );
  int i = q.x + q.y * 4;
  const float m[16] = float[16]( 0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0 );
  return ( m[i] + 0.5 ) / 16.0;
}
`;

/** Sites clip the model above the build height; props wait until the building is finished. */
const CLIP_TEST = /* glsl */ `
#include <clipping_planes_fragment>
if ( vBLayer < 1.5 && ( vBY > vBClip || ( vBLayer > 0.5 && vBClip < 9000.0 ) ) ) discard;
// Burn through the roof in patches, exposing the frame. Cut shadows on the same edge.
float bRim = 1e3;
if (vBClip >= 11000.0) {
  float limit = 0.01 * floor((vBClip - 1e4 + 0.5) / 1000.0);
  vec3 ridge = abs(fract(vec3(dot(vBXZ,vec2(0.26,0.12)),dot(vBXZ,vec2(-0.11,0.51)),
                              dot(vBXZ,vec2(2.72,1.05)))) - 0.5) * 4.0 - 1.0;
  float edge = dot(ridge, vec3(0.56, 0.29, 0.14));
  bRim = max(0.3, limit + edge) - vBY;
  if (bRim < 0.0) discard;
}
`;

const FRAG_CLIP = /* glsl */ `
${CLIP_TEST}
if ( vBFade < 0.999 && vBFade <= bBayer( gl_FragCoord.xy ) ) discard;
`;

function replaceOnce(src: string, find: string, repl: string): string {
  if (!src.includes(find)) throw new Error(`building shader patch: '${find}' not found`);
  return src.replace(find, repl);
}

/**
 * Inner faces of a double-sided site: darker, so walls read as walls going up. Finished buildings in
 * their morph scaffolding (no clip) and two-sided cloth (layer + TWO_SIDED, see Mesher.panel) already
 * have a face on each side, so their back faces are dropped instead of shading over the front.
 */
const SITE_BACK = /* glsl */ `
#include <color_fragment>
if ( !gl_FrontFacing ) {
  if ( vBClip > 9000.0 || abs( vBLayer - floor( vBLayer + 0.5 ) ) > 0.1 ) discard;
  diffuseColor.rgb *= 0.45;
}
`;

/** Patch a Lambert shader. `site` adds the darker inner faces of a double-sided site. Exported for tests. */
export function patchMainShader(shader: { vertexShader: string; fragmentShader: string }, site: boolean): void {
  let v = shader.vertexShader;
  v = replaceOnce(v, '#include <common>', `#include <common>\n${VERT_PARS}${MAIN_VERT_PARS}`);
  v = replaceOnce(v, '#include <begin_vertex>', `${VERT_BEGIN}${SOOT_VERTEX}`);
  v = replaceOnce(v, '#include <beginnormal_vertex>', /* glsl */ `
#include <beginnormal_vertex>
#ifdef USE_INSTANCING
if ( bInfo.y == ${Layer.Rotor} ) objectNormal.xz = bTurn() * objectNormal.xz;
#endif
`);
  v = replaceOnce(v, '#include <color_vertex>', COLOR_VERTEX);
  shader.vertexShader = v;
  patchFaceDepth(shader);
  let f = shader.fragmentShader;
  f = replaceOnce(f, '#include <common>', `#include <common>\n${TINT_PARS}${FRAG_PARS}${MAIN_VERT_PARS}uniform float uTime;\n`);
  f = replaceOnce(f, '#include <clipping_planes_fragment>', FRAG_CLIP);
  if (site) f = replaceOnce(f, '#include <color_fragment>', SITE_BACK);
  // Fire right after the vertex colour (SITE_BACK keeps the include at its head; both only scale the colour).
  f = replaceOnce(f, '#include <color_fragment>', `#include <color_fragment>\n${FIRE_FRAGMENT}`);
  f = replaceOnce(f, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += bFireGlow;');
  f = replaceOnce(f, '#include <tonemapping_fragment>', TINT_FRAGMENT);
  shader.fragmentShader = f;
}

/**
 * Patch a depth (shadow) shader: same vertex motion, clip, hidden site props and dither fade, so
 * shadows match what is drawn. Like the main shader, the fragment side must not test USE_INSTANCING
 * (three defines it for the vertex stage only; non-instanced draws get vBClip = 1e4). Exported for tests.
 */
export function patchDepthShader(shader: { vertexShader: string; fragmentShader: string }): void {
  let v = shader.vertexShader;
  v = replaceOnce(v, '#include <common>', `#include <common>\n${VERT_PARS}`);
  v = replaceOnce(v, '#include <begin_vertex>', VERT_BEGIN);
  shader.vertexShader = v;
  let f = shader.fragmentShader;
  f = replaceOnce(f, '#include <common>', `#include <common>\n${FRAG_PARS}`);
  f = replaceOnce(f, '#include <clipping_planes_fragment>', FRAG_CLIP);
  shader.fragmentShader = f;
}

export interface BuildingMaterials {
  main: THREE.MeshLambertMaterial;
  site: THREE.MeshLambertMaterial;
  depth: THREE.MeshDepthMaterial;
}

export function createBuildingMaterials(u: BuildingUniforms): BuildingMaterials {
  const bind = (shader: { uniforms: Record<string, THREE.IUniform> }): void => {
    shader.uniforms.uTime = u.uTime;
    shader.uniforms.uPropFade = u.uPropFade;
    shader.uniforms.uCoreFade = u.uCoreFade;
    shader.uniforms.uStrategic = u.uStrategic;
  };
  const main = new THREE.MeshLambertMaterial({ vertexColors: true });
  main.onBeforeCompile = (shader) => {
    bind(shader);
    patchMainShader(shader, false);
  };
  main.customProgramCacheKey = () => 'rw-buildings-main-5';

  const site = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  site.onBeforeCompile = (shader) => {
    bind(shader);
    patchMainShader(shader, true);
  };
  site.customProgramCacheKey = () => 'rw-buildings-site-5';

  const depth = new THREE.MeshDepthMaterial();
  depth.onBeforeCompile = (shader) => {
    bind(shader);
    patchDepthShader(shader);
  };
  depth.customProgramCacheKey = () => 'rw-buildings-depth-4';
  return { main, site, depth };
}
