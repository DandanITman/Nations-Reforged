// Leafy bushes for the ground cover (play-test round 14: the old bushes were faceted low poly balls next to
// trees with real leaves). A bush is built the way a deciduous crown is (trees.ts), only low and round:
//   - a solid leafy core (a lumpy ellipsoid with the opaque leaf mass picture), so gaps never show ground,
//   - a ring of leaf clumps round it and one on top, each three crossed alpha-tested leaf cards,
//   - a few single cap cards on the upper dome, which the camera looks down on.
// Every leaf normal points out from the bush's centre, so it shades as one soft body; leaves are dark and
// cool low down and deep inside, warm and light on top (leafShade). The texture is the shared foliage atlas
// (foliage.ts), so bushes and trees show the same leaves. The instance colour is the bush colour of the
// map's biome (palette.ts COVER.bush, or the biome's cover look, e.g. the Desert's dry scrub).
//
// Cost: one geometry of 90 triangles (119 vertices) drawn as one InstancedMesh, as before; it also casts
// sun shadows (one more draw in the shadow pass) through a depth material with the same cut-out and sway.
// The vertex shader shares the ground cover's window fade, zoom shrink and gusty wind (groundCover.ts).

import * as THREE from 'three';
import { applyGroundFog, type GroundUniforms } from '../fog/groundShader';
import { CELLS, FOLIAGE_GAIN, foliageAtlas, type Cell } from './foliage';
import type { V3 } from './geo';
import { rnd } from './noise';
import { TINT_FRAGMENT, TINT_PARS, type StrategicUniform } from './strategicTint';
import {
  ALPHA_TEST,
  CARD_SIZE,
  CARD_TILT,
  COVER_FN,
  deepShade,
  DEPTH_MAP_FRAGMENT,
  leafShade,
  MAP_FRAGMENT,
  NORMAL_FRAGMENT,
  THROUGH_FRAGMENT,
  TreeGeo,
  type Crown,
} from './trees';
import type { RGB } from './palette';

/** The bush body at scale 1: centre height and radii (m). Instances scale it 0.8 to 1.9 times. */
const BODY: Crown = { c: [0, 0.44, 0], r: [0.8, 0.5, 0.8] };
/** Solid leafy core size (of the body radii), segments round and rings down. */
const CORE = 0.8;
const CORE_SEGS = 6;
const CORE_RINGS = 4;
/** Leaf clumps in the ring round the body (one more sits on top), and a clump's radius (m). */
const RING = 5;
const CLUMP = 0.34;
/** Cap cards on the upper dome. */
const CAPS = 3;
/** Bushes stand in the open sun: their leaves a little lighter than a crown's. */
const GAIN = 1.1;
/** Wind sway (m per m of height) and leaf flutter share. */
const SWAY = 0.05;
const FLUTTER = 0.3;

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => scale(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));

/** Leaf colour at a point: its height share of the bush, its normal's up and its depth in the body. */
const shadeAt =
  (top: number, tone: number, hue: number) =>
  (p: V3, n: V3, depth = 1): RGB =>
    leafShade(Math.min(1, Math.max(0, p[1] / top)), n[1], tone * deepShade(depth) * GAIN, hue);

/** Three crossed leaf cards round `ctr`: one turned out along `dir`, two tilted from it across each other. */
function clump(g: TreeGeo, ctr: V3, dir: V3, hs: number, spin: number, cell: Cell, col: (p: V3, n: V3, d: number) => RGB, top: number): void {
  const r0 = unit(cross(Math.abs(dir[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0], dir));
  const u0 = cross(dir, r0);
  const r1 = add(scale(r0, Math.cos(spin)), u0, Math.sin(spin));
  const u1 = add(scale(u0, Math.cos(spin)), r0, -Math.sin(spin));
  g.square(ctr, scale(r1, hs), scale(u1, hs), cell, BODY, col, top);
  g.square(ctr, scale(unit(add(scale(r1, Math.cos(CARD_TILT)), dir, Math.sin(CARD_TILT))), hs), scale(u1, hs), cell, BODY, col, top);
  g.square(ctr, scale(r1, hs), scale(unit(add(scale(u1, Math.cos(CARD_TILT)), dir, -Math.sin(CARD_TILT))), hs), cell, BODY, col, top);
}

/**
 * A low, round leafy bush, rooted at the origin: indexed position, normal, colour (grey leaf shading the
 * instance colour multiplies) and atlas uv.
 */
export function bushGeometry(seed: number): THREE.BufferGeometry {
  const g = new TreeGeo();
  const k = BODY;
  const top = k.c[1] + k.r[1];
  g.core(k, CORE, CORE_SEGS, CORE_RINGS, CELLS.massBroad, (p, n) => shadeAt(top, 0.82, 0)(p, n, 0.75), top, seed);
  // Clump centres: a ring a little below the middle, leaning out, and one on top.
  const centres: V3[] = [];
  for (let j = 0; j < RING; j++) {
    const a = (j / RING) * Math.PI * 2 + (rnd(j, 0, seed) - 0.5) * 0.8;
    const d = (k.r[0] - CLUMP * 0.75) * (0.85 + 0.3 * rnd(j, 1, seed));
    centres.push([Math.cos(a) * d, k.c[1] - 0.06 + (rnd(j, 2, seed) - 0.5) * 0.14, Math.sin(a) * d]);
  }
  centres.push([(rnd(9, 0, seed) - 0.5) * 0.2, top - CLUMP * 0.75, (rnd(9, 1, seed) - 0.5) * 0.2]);
  centres.forEach((ctr, j) => {
    const dir = unit([(ctr[0] - k.c[0]) / k.r[0], (ctr[1] - k.c[1]) / k.r[1], (ctr[2] - k.c[2]) / k.r[2]]);
    const hs = CLUMP * CARD_SIZE * (0.9 + 0.25 * rnd(j, 3, seed));
    const tone = 0.92 + 0.16 * rnd(j, 4, seed);
    const hue = (rnd(j, 5, seed) - 0.5) * 0.08;
    const cell = rnd(j, 6, seed) < 0.5 ? CELLS.broadA : CELLS.broadB;
    clump(g, add(ctr, dir, CLUMP * 0.2), dir, hs, rnd(j, 7, seed) * Math.PI * 2, cell, shadeAt(top, tone, hue), top);
  });
  // Cap cards over the upper dome, spread by the golden angle.
  for (let q = 0; q < CAPS; q++) {
    const th = 0.35 + 0.6 * Math.sqrt((q + 0.5) / CAPS);
    const az = q * 2.39996 + rnd(q, 10, seed) * 0.8;
    const dir: V3 = [Math.sin(th) * Math.cos(az), Math.cos(th), Math.sin(th) * Math.sin(az)];
    const at: V3 = [k.c[0] + dir[0] * k.r[0] * 0.85, k.c[1] + dir[1] * k.r[1] * 0.85, k.c[2] + dir[2] * k.r[2] * 0.85];
    const out = unit([dir[0] / k.r[0], dir[1] / k.r[1], dir[2] / k.r[2]]);
    const r0 = unit(cross(Math.abs(out[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0], out));
    const u0 = cross(out, r0);
    const spin = rnd(q, 11, seed) * Math.PI * 2;
    const hs = CLUMP * CARD_SIZE * (0.85 + 0.25 * rnd(q, 12, seed));
    const cell = q % 2 === 0 ? CELLS.broadA : CELLS.broadB;
    const col = shadeAt(top, 0.95 + 0.14 * rnd(q, 13, seed), 0);
    g.square(at, scale(add(scale(r0, Math.cos(spin)), u0, Math.sin(spin)), hs), scale(add(scale(u0, Math.cos(spin)), r0, -Math.sin(spin)), hs), cell, k, col, top);
  }
  const geo = g.build();
  // Every vertex is leaf (the instance colour) and the shader sways by height: the tree attributes go.
  geo.deleteAttribute('aLeaf');
  geo.deleteAttribute('aSway');
  return geo;
}

// ---- Shader ----

/** The ground cover's uniforms the bushes share (groundCover.ts CoverUniforms). */
export interface BushUniforms {
  uCoverTime: THREE.IUniform<number>;
  /** x, z: window centre; z: window radius; w: zoom fade (1 close, 0 off). */
  uCoverView: THREE.IUniform<THREE.Vector4>;
}

const VERT_PARS = /* glsl */ `
uniform float uCoverTime;
uniform vec4 uCoverView;
`;

// Runs on the local position, like the rest of the cover: shrinks the bush about its root at the window
// rim and with the zoom; the body leans with the gusty cover wind (more toward its top) and leaves flutter.
const vert = (fadeFrom: number): string => /* glsl */ `
#include <begin_vertex>
#ifdef USE_INSTANCING
{
  vec2 bsO = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
  float bsD = length(bsO - uCoverView.xy);
  float bsK = (1.0 - smoothstep(uCoverView.z * ${fadeFrom.toFixed(2)}, uCoverView.z, bsD)) * uCoverView.w;
  float bsP = dot(bsO, vec2(0.21, 0.13));
  float bsG = 0.55 + 0.45 * sin(uCoverTime * 0.6 + bsO.x * 0.031 + bsO.y * 0.017);
  vec2 bsW = vec2(sin(uCoverTime * 2.1 + bsP), cos(uCoverTime * 1.7 + bsP * 1.3)) * vec2(1.0, 0.6) * bsG;
  float bsF = sin(uCoverTime * 3.7 + dot(position, vec3(2.1, 1.3, 1.7)) * 3.0 + bsP) * ${FLUTTER.toFixed(2)};
  float bsS = max(0.0, position.y) * ${SWAY.toFixed(3)};
  transformed.xz += (bsW + vec2(bsF, -0.6 * bsF)) * bsS;
  transformed.y += bsF * bsS * 0.3;
  transformed *= bsK;
}
#endif
`;

/**
 * Bush material: the tree material's look (foliage atlas cut out by alpha test, alpha to coverage under
 * MSAA, brightness from the texture and colour from the vertex and instance colours, crown normals on both
 * faces, sun through the leaves) with the ground cover's window fade and wind, the strategic tint and the
 * ground fog. `fadeFrom` is the share of the window radius where its rim fade starts.
 */
export function makeBushMaterial(tint: StrategicUniform, ground: GroundUniforms, u: BushUniforms, fadeFrom: number): THREE.MeshLambertMaterial {
  const map = foliageAtlas();
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, map, alphaTest: ALPHA_TEST, side: THREE.DoubleSide });
  m.alphaToCoverage = map !== null;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uStrategic = tint;
    shader.uniforms.uCoverTime = u.uCoverTime;
    shader.uniforms.uCoverView = u.uCoverView;
    shader.uniforms.uTreeTex = FOLIAGE_GAIN;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`).replace('#include <begin_vertex>', vert(fadeFrom));
    shader.fragmentShader =
      TINT_PARS +
      'uniform vec3 uTreeTex;\n' +
      shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${COVER_FN}`)
        .replace('#include <map_fragment>', MAP_FRAGMENT)
        .replace('#include <normal_fragment_begin>', NORMAL_FRAGMENT)
        .replace('#include <lights_fragment_end>', THROUGH_FRAGMENT)
        .replace('#include <tonemapping_fragment>', TINT_FRAGMENT);
  };
  m.customProgramCacheKey = () => 'row-bush';
  m.name = 'cover-bush';
  applyGroundFog(m, ground);
  return m;
}

/** Shadow depth material of the bushes: the same window fade, sway and cut-out (map and alpha test come from the bush material). */
export function makeBushDepthMaterial(u: BushUniforms, fadeFrom: number): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uCoverTime = u.uCoverTime;
    shader.uniforms.uCoverView = u.uCoverView;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`).replace('#include <begin_vertex>', vert(fadeFrom));
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${COVER_FN}`).replace('#include <map_fragment>', DEPTH_MAP_FRAGMENT);
  };
  m.customProgramCacheKey = () => 'row-bush-depth';
  m.name = 'cover-bush-depth';
  return m;
}
