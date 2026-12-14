// Low poly water (docs/TECH.md section 10). One translucent, flat-shaded surface at map.waterLevel,
// built only over grid cells that can hold water. Waves run in the vertex shader (no CPU work per frame).
//
// Z-fighting at fords: the water grid shares the terrain's vertices and diagonals, and every water vertex
// keeps at least WATER_GAP from the ground (lifted when the ground is just under, sunk when just above).
// Wave height fades out in shallow water, so the shoreline never crawls. When the ground changes (the dam
// floods its valley) the surface is built again from the new heights.
//
// Look: colour runs from a pale turquoise shore through teal to deep blue-green. Each vertex carries its
// signed depth (negative under dry ground) and the ground slope, and the water triangles match the
// terrain triangles, so depth / slope is the distance to the true shoreline: a soft foam lip sits there,
// and foam lines run in toward it. Flat shallows (fords) have almost no slope, so they stay clear. Deeper water gets faint moving ripple streaks and small twinkling sun glints.
// Ripples, glints and foam fade when a pixel covers too much ground (no shimmer far out) and with the
// strategic tint (the map look stays clean).

import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import type { MapData } from '../../sim/map/types';
import { WATER } from './palette';
import { TINT_FRAGMENT, TINT_PARS, type StrategicUniform } from './strategicTint';
import { terrainDetail } from './terrainDetail';
import { splitBC } from './terrainGeometry';

/** Minimum vertical gap between the water surface and the ground at each vertex (m). */
const WATER_GAP = 0.12;
/** Largest wave lift (m), reached in water deeper than about 1.4 m. */
const WAVE_AMP = 0.1;
/** Wave time loops over this period (s). All wave speeds are whole multiples of 2 PI / period. */
const WAVE_PERIOD = 60;

const VERT_PARS = /* glsl */ `
uniform float uTime;
attribute vec3 aWater;
varying float vWaterDepth;
varying float vWaterSlope;
varying vec2 vWaterXZ;
`;

const VERT = /* glsl */ `
#include <begin_vertex>
{
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  float wave = sin(wp.x * 0.31 + wp.z * 0.17 + uTime * 1.0471976) * 0.55
             + sin(wp.z * 0.37 - wp.x * 0.23 + uTime * 0.8377580) * 0.35
             + sin(wp.x * 0.53 - wp.z * 0.11 + uTime * 1.3613568) * 0.25;
  transformed.y += wave * aWater.y;
  vWaterDepth = aWater.x;
  vWaterSlope = aWater.z;
  vWaterXZ = wp.xz;
}
`;

// Time constants below are whole multiples of 2 PI / WAVE_PERIOD (0.1047198), so the loop is seamless.
const FRAG_PARS = /* glsl */ `
uniform float uTime;
uniform vec3 uShore;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uFoam;
uniform vec3 uGlint;
uniform vec3 uSky;
uniform sampler2D uWaterDetail;
varying float vWaterDepth;
varying float vWaterSlope;
varying vec2 vWaterXZ;
${TINT_PARS}
float rowWaterHash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;

const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
float waterD = vWaterDepth;
// Metres of ground per pixel: detail fades out before it can shimmer.
float waterPx = max(fwidth(vWaterXZ.x), fwidth(vWaterXZ.y));
float waterDetail = (1.0 - smoothstep(0.07, 0.22, waterPx)) * (1.0 - uStrategic);
{
  vec3 c = mix(uShore, uShallow, smoothstep(0.0, 1.1, waterD));
  c = mix(c, uDeep, smoothstep(0.8, 3.0, waterD));
  diffuseColor.rgb = c;
  diffuseColor.a = mix(0.45, 0.9, smoothstep(0.0, 3.0, waterD));

  // Counter-drifting washes with short broken crests and soft bands of
  // reflected sky. Each drift covers a whole tile in one wave period.
  vec2 p = vWaterXZ;
  float drift = uTime / 60.0;
  vec4 r1 = texture2D(uWaterDetail, mat2(0.022, -0.037, 0.013, 0.061) * p + vec2(drift, 0.0));
  vec4 r2 = texture2D(uWaterDetail, mat2(0.043, 0.024, -0.018, 0.082) * p - vec2(0.0, drift));
  float rip = smoothstep(0.68, 0.88, r1.a * 0.58 + r2.a * 0.42 + (r2.r - 0.5) * 0.36);
  float reflection = smoothstep(0.35, 0.8, r1.a + (r2.a - 0.5) * 0.32);
  float openWater = smoothstep(0.45, 1.6, waterD) * waterDetail;
  diffuseColor.rgb *= 1.0 + (reflection - 0.5) * openWater * 0.24;
  diffuseColor.rgb = mix(diffuseColor.rgb, uSky, rip * 0.21 * openWater);

  // Shore foam by distance (m) to the shoreline: a lip on it and lines that run in and fade.
  float shoreM = waterD / max(vWaterSlope, 0.04);
  float n = (r1.a + r2.a - 1.0) * 1.8;
  shoreM += n * 0.22 * smoothstep(0.0, 0.55, shoreM) * waterDetail;
  // The lip fades in from the waterline, so the edge where the water meets the ground stays soft.
  float lip = smoothstep(-0.15, 0.3, shoreM) * (1.0 - smoothstep(0.45, 0.95 + 0.3 * n, shoreM));
  float lap = fract(shoreM * 0.3 + uTime * 0.2 + n * 0.06);
  float line = smoothstep(0.84, 0.93, lap) * (1.0 - smoothstep(0.93, 1.0, lap));
  line *= smoothstep(0.4, 1.0, shoreM) * (1.0 - smoothstep(1.2, 4.0, shoreM)) * waterDetail;
  lip *= 1.0 + ((r1.g - 0.5) * 0.62 + (r2.a - 0.5) * 0.34 - 0.12) * waterDetail;
  float foam = min(1.0, max(lip, line * 0.8)) * mix(1.0, 0.35, uStrategic);
  diffuseColor.rgb = mix(diffuseColor.rgb, uFoam, foam * 0.9);
  diffuseColor.a = mix(diffuseColor.a, 0.92, foam);
  diffuseColor.a *= smoothstep(-0.25, 0.2, shoreM);
}
`;

const FRAG_FRESNEL = /* glsl */ `
#include <normal_fragment_maps>
{
  float facing = 1.0 - abs(dot(normalize(vViewPosition), normal));
  float f3 = facing * facing * facing;
  diffuseColor.rgb = mix(diffuseColor.rgb, uSky, f3 * 0.45);
  diffuseColor.a = mix(diffuseColor.a, 1.0, f3 * 0.6);

  // Twinkling sun glints: one candidate per cell, drawn as a short dash, on deeper water only.
  vec2 g = vWaterXZ * vec2(0.5, 0.8) + vec2(uTime * 0.1666667, -uTime * 0.1);
  vec2 cell = floor(g);
  float h1 = rowWaterHash(cell);
  float h2 = rowWaterHash(cell + 17.31);
  vec2 off = fract(g) - 0.5 - (vec2(h1, h2) - 0.5) * 0.6;
  float spot = 1.0 - smoothstep(0.02, 0.11, length(off * vec2(0.6, 1.6)));
  float tw = sin(uTime * 0.1047198 * floor(18.0 + h2 * 30.0) + h1 * 6.2831853);
  tw = tw * tw * tw * tw;
  tw *= tw;
  float glint = spot * step(0.92, h1) * tw * smoothstep(0.5, 1.4, waterD) * waterDetail;
  totalEmissiveRadiance += uGlint * glint * 1.6;
  diffuseColor.a = mix(diffuseColor.a, 1.0, glint);
}
`;

export class WaterView {
  /** Null while the map has no water (a flood can bring it later). */
  mesh: THREE.Mesh | null = null;
  readonly material: THREE.MeshPhongMaterial;
  private readonly map: MapData;
  private readonly uTime = { value: 0 };

  constructor(map: MapData, tint: StrategicUniform) {
    this.map = map;
    const material = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      specular: WATER.specular,
      shininess: 60,
      flatShading: true,
      transparent: true,
      depthWrite: false,
    });
    const colour = (c: readonly [number, number, number]): { value: THREE.Color } => ({ value: new THREE.Color().setRGB(c[0], c[1], c[2]) });
    const colours = {
      uWaterDetail: { value: terrainDetail() },
      uShore: colour(WATER.shore),
      uShallow: colour(WATER.shallow),
      uDeep: colour(WATER.deep),
      uFoam: colour(WATER.foam),
      uGlint: colour(WATER.glint),
      uSky: colour(WATER.sky),
    };
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uTime;
      Object.assign(shader.uniforms, colours);
      shader.uniforms.uStrategic = tint;
      shader.vertexShader = VERT_PARS + shader.vertexShader.replace('#include <begin_vertex>', VERT);
      shader.fragmentShader = (FRAG_PARS + shader.fragmentShader)
        .replace('#include <color_fragment>', FRAG_COLOR)
        .replace('#include <normal_fragment_maps>', FRAG_FRESNEL)
        .replace('#include <tonemapping_fragment>', TINT_FRAGMENT);
    };
    material.customProgramCacheKey = () => 'row-water';
    this.material = material;
    this.rebuild();
  }

  /**
   * Build the surface again from the map's current heights (after a flood). Returns the mesh when it
   * was just made (the map had no water before), so the caller can add it to the scene; else null.
   */
  rebuild(): THREE.Mesh | null {
    const geometry = buildWaterGeometry(this.map);
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = geometry ?? new THREE.BufferGeometry();
      this.mesh.visible = geometry !== null;
      return null;
    }
    if (!geometry) return null;
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.name = 'water';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.mesh = mesh;
    return mesh;
  }

  /** Advance the waves. `time` is render seconds. */
  update(time: number): void {
    this.uTime.value = time % WAVE_PERIOD;
  }

  dispose(): void {
    this.mesh?.geometry.dispose();
    this.material.dispose();
  }
}

/** Indexed water surface on the height grid, plus walls where the river leaves the map. Null if dry. */
export function buildWaterGeometry(map: MapData): THREE.BufferGeometry | null {
  const { hw, hd, heightRes: res, heights, waterLevel } = map;
  // Only stage the vertices referenced by wet cells. Dry maps and river
  // valleys used to pay for full-map slope sampling and two full buffers.
  const vertex = new Int32Array(hw * hd);
  const pos: number[] = [];
  const water: number[] = [];
  const put = (i: number): number => {
    if (vertex[i] !== 0) return vertex[i]! - 1;
    const g = heights[i]!;
    const d = waterLevel - g;
    const y = d >= 0 ? Math.max(waterLevel, g + WATER_GAP) : Math.min(waterLevel, g - WATER_GAP);
    const id = pos.length / 3;
    vertex[i] = id + 1;
    const x = i % hw;
    const z = (i / hw) | 0;
    pos.push(x * res, y, z * res);
    // Signed depth crosses zero at the shoreline inside each triangle.
    water.push(d, WAVE_AMP * smoothstep(0.2, 1.4, d), groundSlope(map, x, z));
    return id;
  };

  // Surface: cells with any corner at or under the water line. Same diagonals as the terrain.
  const index: number[] = [];
  const wet = (i: number): boolean => heights[i]! < waterLevel + 0.02;
  for (let iz = 0; iz < hd - 1; iz++) {
    for (let ix = 0; ix < hw - 1; ix++) {
      const a = iz * hw + ix;
      const b = a + 1;
      const c = a + hw;
      const d = c + 1;
      if (!wet(a) && !wet(b) && !wet(c) && !wet(d)) continue;
      const va = put(a), vb = put(b), vc = put(c), vd = put(d);
      if (splitBC(heights[a]!, heights[b]!, heights[c]!, heights[d]!)) index.push(va, vc, vb, vb, vc, vd);
      else index.push(va, vc, vd, va, vd, vb);
    }
  }
  if (index.length === 0) return null;

  // Walls where water meets the map edge, from the surface down to the riverbed, facing out.
  const wall = (i0: number, i1: number, ox: number, oz: number): void => {
    if (heights[i0]! >= waterLevel && heights[i1]! >= waterLevel) return;
    const a = put(i0);
    const b = put(i1);
    const base = pos.length / 3;
    for (const i of [i0, i1]) {
      const j = put(i) * 3;
      pos.push(pos[j]!, Math.min(pos[j + 1]!, heights[i]!) - 0.05, pos[j + 2]!);
      water.push(water[j]!, 0, water[j + 2]!);
    }
    // Triangle (top0, top1, bottom1) has normal (ez, 0, -ex) for edge (ex, ez); keep the one facing out.
    const ex = pos[b * 3]! - pos[a * 3]!;
    const ez = pos[b * 3 + 2]! - pos[a * 3 + 2]!;
    if (ez * ox - ex * oz > 0) index.push(a, b, base + 1, a, base + 1, base);
    else index.push(a, base + 1, b, a, base, base + 1);
  };
  for (let ix = 0; ix < hw - 1; ix++) {
    wall(ix, ix + 1, 0, -1);
    wall((hd - 1) * hw + ix, (hd - 1) * hw + ix + 1, 0, 1);
  }
  for (let iz = 0; iz < hd - 1; iz++) {
    wall(iz * hw, (iz + 1) * hw, -1, 0);
    wall(iz * hw + hw - 1, (iz + 1) * hw + hw - 1, 1, 0);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('aWater', new THREE.Float32BufferAttribute(water, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

/** Ground slope (rise per metre) at a height-grid vertex, from its neighbours (one-sided at the map edge). */
function groundSlope(map: MapData, ix: number, iz: number): number {
  const { hw, hd, heightRes: res, heights } = map;
  const x0 = Math.max(0, ix - 1);
  const x1 = Math.min(hw - 1, ix + 1);
  const z0 = Math.max(0, iz - 1);
  const z1 = Math.min(hd - 1, iz + 1);
  const gx = (heights[iz * hw + x1]! - heights[iz * hw + x0]!) / (Math.max(1, x1 - x0) * res);
  const gz = (heights[z1 * hw + ix]! - heights[z0 * hw + ix]!) / (Math.max(1, z1 - z0) * res);
  return Math.hypot(gx, gz);
}
