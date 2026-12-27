// Ground cover (graphics round): low poly grass tufts, flower clusters, bushes, pebbles and fallen leaves
// scattered over the ground by noise, deterministic from the map seed. Feedback round 8 (the ground looked
// gritty): open grass is a soft carpet with only a few tufts, tufts gather at forest edges, in clumps and
// in the dry golden grass patches (tall golden tufts, terrainGeometry.dryGrassAt); pebbles mostly by
// rocks; fallen leaves in the biome's litter colours lie under trees. Sparse on dirt and sand, none in
// water, on cliffs or on steep slopes. A biome's cover look (the Desert, play-test round 14) thins the
// flowers and puts straw tufts and the odd dry scrub bush on the sand and gravel.
//
// Bushes (play-test round 14) are leafy shrubs built like the tree crowns, with the trees' leaf texture
// (bushes.ts): their own material, and the only cover that casts sun shadows.
//
// Cost: one InstancedMesh per kind plus one in the shadow pass for bushes. The whole map's cover is scattered
// once into tiles. Only instances near the look point (a smaller radius at close zoom) are copied
// into the meshes, again only when that point moves MOVE meters or what is built changes. The vertex
// shader fades the window's rim, sways grass in the wind and shrinks everything to nothing as the camera
// pulls out; past ZOOM_NONE the meshes draw zero instances.
//
// Nothing pokes through what is built: a mask over the nav grid hides cover under every building footprint
// (farms and sites too), under cells the nav grid blocks for structures (walls, fieldworks, objectives)
// and under trade roads. The mask is checked every MASK_PERIOD seconds and rebuilt when it changed.

import * as THREE from 'three';
import { lineArcs, roadLaid, roadLaidAt, roadShown, tradeRoads } from '../../sim/economy/roads';
import { heightAt, normalAt, terrainAt } from '../../sim/map/heightfield';
import { TerrainKind, type MapData } from '../../sim/map/types';
import type { World } from '../../sim/World';
import { applyGroundFog, type GroundUniforms } from '../fog/groundShader';
import { bushGeometry, makeBushDepthMaterial, makeBushMaterial } from './bushes';
import { deformPart, flatPart, type V3 } from './geo';
import { fbm2, pointHash, rnd } from './noise';
import { biomeOf, COVER, lin, type RGB } from './palette';
import { dryGrassAt } from './terrainGeometry';
import { TINT_FRAGMENT, TINT_PARS, type StrategicUniform } from './strategicTint';

/** Scatter cell size (m): the nav grid's cell, so an instance's mask cell is its scatter cell. */
const STEP = 2;
/** Tile size (m) the scattered instances are sorted into. */
const TILE = 32;
/** Instances within this radius (m) of the camera's look point are drawn; the rim fades from FADE_FROM. */
const WINDOW = 125;
const FADE_FROM = 0.7;
/** The look point moves this far (m) before the window is filled again. */
const MOVE = 10;
/** Camera distance (m) to its look point: full cover up to ZOOM_FULL, none from ZOOM_NONE. */
const ZOOM_FULL = 70;
const ZOOM_NONE = 120;
/** Seconds between checks of what is built. */
const MASK_PERIOD = 0.5;
/** Building footprints are grown by this much (m) for the mask. */
const FOOT_MARGIN = 1;
/** A road being laid clears more cover each time it grows this many meters. */
const ROAD_LAY_STEP = 8;
/** Half width (m) of the strip a trade road clears. */
const ROAD_HALF = 2.6;
/** No cover on ground steeper than this (up component of the normal). */
const MIN_UP = 0.87;
/** No cover this close (m) above the water level. */
const SHORE = 0.3;
/** Clearance around deposits (m, past their radius), rare sites and objective sites. */
const DEPOSIT_CLEAR = 2;
const RARE_CLEAR = 6;
const SITE_CLEAR = 12;
/** No bush this near a start (m): the first people and soldiers stand there (round 18). */
const START_CLEAR = 24;
/** Tree proximity grid cell (m), and the reach (m) of a forest edge. */
const EDGE_REACH = 9;
// A three-by-three neighbourhood covers the entire search disc.
const TREE_BIN = EDGE_REACH;
/** Wind sway amplitude (m per m of height). */
const SWAY = 0.09;

/** Cover kinds, one mesh each. */
const TUFT = 0;
const CLUMP = 1;
const FLOWERS = 2;
const BUSH = 3;
const PEBBLES = 4;
const LEAVES = 5;
const REEDS = 6;
const KINDS = 7;
const NAMES = ['cover-tufts', 'cover-clumps', 'cover-flowers', 'cover-bushes', 'cover-pebbles', 'cover-leaves', 'cover-reeds'];
/** Ground this far (m) from a cliff face's foot gets scree. */
const SCREE_REACH = 3;
/** Fallen leaves lie within this distance (m) of a trunk. */
const LEAF_REACH = 4.5;

// ---- Geometry ----

/** Triangle soup with the attributes the cover shader reads. */
class Soup {
  readonly p: number[] = [];
  readonly n: number[] = [];
  readonly c: number[] = [];
  readonly sway: number[] = [];
  readonly tint: number[] = [];

  /**
   * One triangle, wound to face `hint`. `up` (0..1) bends its normal toward straight up, so thin blades
   * light like the ground. Colours per corner; `flex` is how much the corners sway per meter of height.
   */
  tri(a: V3, b: V3, c: V3, hint: V3, ca: RGB, cb: RGB, cc: RGB, up: number, flex: number, tint: number): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    let p1 = b;
    let p2 = c;
    let c1 = cb;
    let c2 = cc;
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
      p1 = c;
      p2 = b;
      c1 = cc;
      c2 = cb;
    }
    nx = (nx / l) * (1 - up);
    ny = (ny / l) * (1 - up) + up;
    nz = (nz / l) * (1 - up);
    const m = Math.hypot(nx, ny, nz);
    for (const [q, col] of [
      [a, ca],
      [p1, c1],
      [p2, c2],
    ] as const) {
      this.p.push(q[0], q[1], q[2]);
      this.n.push(nx / m, ny / m, nz / m);
      this.c.push(col[0], col[1], col[2]);
      this.sway.push(Math.max(0, q[1]) * flex);
      this.tint.push(tint);
    }
  }

  /** A three sided spike from a small base at (x, z) to a tip. */
  spike(x: number, z: number, r: number, tip: V3, rot: number, base: RGB, top: RGB, up: number, flex: number, tint: number): void {
    const b: V3[] = [];
    for (let k = 0; k < 3; k++) {
      const a = rot + (k * Math.PI * 2) / 3;
      b.push([x + Math.cos(a) * r, -0.06, z + Math.sin(a) * r]);
    }
    for (let k = 0; k < 3; k++) {
      const p = b[k]!;
      const q = b[(k + 1) % 3]!;
      const hint: V3 = [(p[0] + q[0]) / 2 - x, 0, (p[2] + q[2]) / 2 - z];
      this.tri(p, q, tip, hint, base, base, top, up, flex, tint);
    }
  }

  /** Every face of a flat (non-indexed) geometry, coloured per face by `shade` of its centre and normal. */
  solid(g: THREE.BufferGeometry, centre: V3, shade: (cy: number, ny: number, f: number) => RGB, flex: number, tint: number): void {
    const pos = g.getAttribute('position');
    for (let f = 0; f < pos.count; f += 3) {
      const a: V3 = [pos.getX(f), pos.getY(f), pos.getZ(f)];
      const b: V3 = [pos.getX(f + 1), pos.getY(f + 1), pos.getZ(f + 1)];
      const c: V3 = [pos.getX(f + 2), pos.getY(f + 2), pos.getZ(f + 2)];
      const cx = (a[0] + b[0] + c[0]) / 3;
      const cy = (a[1] + b[1] + c[1]) / 3;
      const cz = (a[2] + b[2] + c[2]) / 3;
      const hint: V3 = [cx - centre[0], cy - centre[1], cz - centre[2]];
      const hl = Math.hypot(hint[0], hint[1], hint[2]) || 1;
      const col = shade(cy, hint[1] / hl, f / 3);
      this.tri(a, b, c, hint, col, col, col, 0, flex, tint);
    }
    g.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.sway, 1));
    g.setAttribute('aTint', new THREE.Float32BufferAttribute(this.tint, 1));
    g.computeBoundingSphere();
    return g;
  }
}

const grey = (v: number): RGB => [v, v, v];

/** A tuft of `blades` grass spikes leaning out, `h` tall, `spread` wide. */
function tuftGeometry(blades: number, h: number, spread: number, seed: number): THREE.BufferGeometry {
  const s = new Soup();
  for (let k = 0; k < blades; k++) {
    const a = (k / blades) * Math.PI * 2 + rnd(k, 0, seed) * 0.9;
    const d = spread * (0.15 + 0.5 * rnd(k, 1, seed));
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const bh = h * (0.6 + 0.4 * rnd(k, 2, seed));
    const lean = spread * (0.5 + 0.6 * rnd(k, 3, seed));
    // Slender folded blades: a dark root, a sunlit crease and a tip bending
    // outwards. Two triangles per blade instead of the old solid spikes.
    const dx = Math.cos(a), dz = Math.sin(a);
    const width = 0.076 + 0.046 * rnd(k, 4, seed);
    const left: V3 = [x - dz * width, -0.06, z + dx * width];
    const right: V3 = [x + dz * width, -0.06, z - dx * width];
    const middle: V3 = [x + dx * lean * 0.2, bh * 0.62, z + dz * lean * 0.2];
    const tip: V3 = [x + dx * lean * 1.22, bh, z + dz * lean * 1.22];
    const lit: RGB = [1.38, 1.2, 0.91];
    const hint: V3 = [-dx, 0.5, -dz];
    s.tri(left, right, middle, hint, grey(0.45), grey(0.52), grey(0.94), 0.75, 1, 1);
    s.tri(middle, right, tip, hint, grey(0.88), grey(0.52), lit, 0.75, 1, 1);
  }
  return s.build();
}

/** Green stems and leaves with a few white heads (the heads take the instance's flower colour). */
function flowerGeometry(seed: number): THREE.BufferGeometry {
  const s = new Soup();
  const stem = COVER.stem;
  const dark: RGB = [stem[0] * 0.6, stem[1] * 0.6, stem[2] * 0.6];
  // Leaves.
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + rnd(k, 0, seed);
    const tip: V3 = [Math.cos(a) * 0.32, 0.22 + 0.1 * rnd(k, 1, seed), Math.sin(a) * 0.32];
    s.spike(Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0.05, tip, a, dark, stem, 0.7, 1, 0);
  }
  // Stems with heads.
  const heads = 5;
  for (let k = 0; k < heads; k++) {
    const a = (k / heads) * Math.PI * 2 + rnd(k, 2, seed) * 1.2;
    const d = 0.08 + 0.2 * rnd(k, 3, seed);
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const h = 0.32 + 0.22 * rnd(k, 4, seed);
    const tip: V3 = [x * 1.4, h, z * 1.4];
    s.spike(x, z, 0.022, tip, a, dark, stem, 0.6, 1, 0);
    // A shallow floret with a honey-coloured eye and individually
    // tilted petals, readable as a fleck of colour at tactical zoom.
    const r = 0.115 + 0.042 * rnd(k, 5, seed);
    const point = (angle: number, d: number, y: number): V3 =>
      [tip[0] + Math.cos(angle) * d, h + y, tip[2] + Math.sin(angle) * d];
    const eye: RGB = [0.96, 0.46, 0.038];
    const up: V3 = [0, 1, 0];
    for (let j = 0; j < 5; j++) {
      const f = a + j * Math.PI * 0.4;
      const left = point(f - Math.PI * 0.2, r * 0.38, r * 0.13);
      const right = point(f + Math.PI * 0.2, r * 0.38, r * 0.13);
      const rim = point(f, r, r * (0.25 + rnd(j, k, seed) * 0.36));
      s.tri(left, right, rim, up, grey(0.75), grey(0.94), grey(1.32), 0.8, 1, 1);
      s.tri(left, tip, right, up, eye, eye, eye, 1, 1, 0);
    }
  }
  return s.build();
}

/** Small groups of rushes with ochre seed heads rooted on the dry bank. */
function reedGeometry(seed: number): THREE.BufferGeometry {
  const s = new Soup();
  for (let k = 0; k < 13; k++) {
    const a = k * 2.4;
    const x = Math.cos(a), z = Math.sin(a);
    const d = 0.08 + 0.31 * rnd(k, 7, seed);
    const h = 0.52 + 0.44 * rnd(k, 8, seed);
    const tip: V3 = [x * (d + 0.32), h, z * (d + 0.32)];
    s.spike(x * d, z * d, 0.065, tip, a, grey(0.42), [1.4, 1.2, 0.9], 0.66, 0.65, 1);
  }
  for (let k = 0; k < 4; k++) {
    const angle = k * 2.4;
    const x = Math.cos(angle) * 0.25, z = Math.sin(angle) * 0.25;
    const h = 0.91 + 0.38 * rnd(k, 9, seed);
    s.spike(x, z, 0.036, [x, h, z], angle, grey(0.46), grey(1.2), 0.68, 0.65, 1);
    const cap = flatPart(new THREE.OctahedronGeometry(1));
    deformPart(cap, (p) => {
      p[0] = x + p[0] * 0.064;
      p[1] = h + 0.072 + p[1] * 0.15;
      p[2] = z + p[2] * 0.064;
    });
    s.solid(cap, [x, h + 0.072, z], (_y, ny) => ny > 0 ? [0.64, 0.35, 0.11] : [0.32, 0.13, 0.042], 0.65, 0);
  }
  return s.build();
}

/** A drift of small fallen leaves lying flat (they take the instance's litter colour). */
function leavesGeometry(seed: number): THREE.BufferGeometry {
  const s = new Soup();
  const up: V3 = [0, 1, 0];
  for (let k = 0; k < 11; k++) {
    const a = rnd(k, 0, seed) * Math.PI * 2;
    const d = 0.85 * Math.sqrt(rnd(k, 1, seed));
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const y = 0.02 + 0.03 * rnd(k, 2, seed);
    const r = rnd(k, 3, seed) * Math.PI * 2;
    const l = 0.13 + 0.06 * rnd(k, 4, seed);
    const w = l * 0.55;
    const tip: V3 = [x + Math.cos(r) * l, y, z + Math.sin(r) * l];
    const tail: V3 = [x - Math.cos(r) * l * 0.6, y, z - Math.sin(r) * l * 0.6];
    const side: V3 = [x - Math.sin(r) * w, y + 0.01, z + Math.cos(r) * w];
    const other: V3 = [x + Math.sin(r) * w, y + 0.01, z - Math.cos(r) * w];
    const v = grey(0.82 + 0.3 * rnd(k, 5, seed));
    s.tri(tail, tip, side, up, v, v, v, 1, 0, 1);
    s.tri(tail, other, tip, up, v, v, v, 1, 0, 1);
  }
  return s.build();
}

/** Three or four small flat stones. */
function pebbleGeometry(seed: number): THREE.BufferGeometry {
  const s = new Soup();
  const stones: [number, number, number][] = [
    [0, 0, 0.26],
    [0.36, 0.14, 0.16],
    [-0.28, 0.22, 0.13],
    [0.08, -0.34, 0.11],
  ];
  stones.forEach(([cx, cz, r], k) => {
    const g = flatPart(new THREE.DodecahedronGeometry(1, 0));
    deformPart(g, (p) => {
      const j = 0.75 + 0.45 * pointHash(p[0], p[1], p[2], seed + k * 17);
      p[0] = cx + p[0] * r * j;
      p[1] = Math.max(p[1] * r * j * 0.6, -r * 0.2);
      p[2] = cz + p[2] * r * j;
    });
    const tone = 0.9 + 0.2 * rnd(k, 9, seed);
    s.solid(g, [cx, -r * 0.2, cz], (_y, ny, f) => grey(tone * (0.82 + 0.22 * Math.max(0, ny) + 0.06 * rnd(f, k, seed))), 0, 1);
  });
  return s.build();
}

// ---- Shader ----

interface CoverUniforms {
  uCoverTime: THREE.IUniform<number>;
  /** x, z: window centre; z: window radius; w: zoom fade (1 close, 0 off). */
  uCoverView: THREE.IUniform<THREE.Vector4>;
}

const VERT_PARS = /* glsl */ `
uniform float uCoverTime;
uniform vec4 uCoverView;
attribute float aSway;
attribute float aTint;
`;

// Runs on the local position: shrinks the instance about its root at the window rim and with the zoom,
// and bends its tips with a gusty wind.
const VERT = /* glsl */ `
#include <begin_vertex>
{
  vec2 cvO = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
  float cvD = length(cvO - uCoverView.xy);
  float cvK = (1.0 - smoothstep(uCoverView.z * ${FADE_FROM.toFixed(2)}, uCoverView.z, cvD)) * uCoverView.w;
  float cvP = dot(cvO, vec2(0.21, 0.13));
  float cvG = 0.55 + 0.45 * sin(uCoverTime * 0.6 + cvO.x * 0.031 + cvO.y * 0.017);
  vec2 cvW = vec2(sin(uCoverTime * 2.1 + cvP), cos(uCoverTime * 1.7 + cvP * 1.3)) * vec2(1.0, 0.6);
  transformed.xz += cvW * (aSway * ${SWAY.toFixed(3)} * cvG);
  transformed *= cvK;
}
`;

function makeCoverMaterial(tint: StrategicUniform, ground: GroundUniforms, u: CoverUniforms): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uStrategic = tint;
    shader.uniforms.uCoverTime = u.uCoverTime;
    shader.uniforms.uCoverView = u.uCoverView;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <begin_vertex>', VERT)
      .replace('vColor.rgb *= instanceColor.rgb;', 'vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, aTint);');
    shader.fragmentShader = TINT_PARS + shader.fragmentShader.replace('#include <tonemapping_fragment>', TINT_FRAGMENT);
  };
  mat.customProgramCacheKey = () => 'row-cover';
  applyGroundFog(mat, ground);
  return mat;
}

// ---- Scatter ----

/** One cover kind: its mesh and every instance on the map, sorted by tile. */
interface KindData {
  mesh: THREE.InstancedMesh;
  /** 16 floats per instance. */
  mats: Float32Array;
  /** 3 floats per instance. */
  cols: Float32Array;
  /** Nav cell per instance (mask lookup). */
  cell: Int32Array;
  /** Instances of tile t are tileStart[t] .. tileStart[t + 1]. */
  tileStart: Int32Array;
}

/** Instances gathered for one kind before sorting. */
interface Pending {
  x: number[];
  y: number[];
  z: number[];
  /** yaw, scale x/z, scale y, tilt x, tilt z */
  t: number[];
  col: number[];
  cell: number[];
}

const pending = (): Pending => ({ x: [], y: [], z: [], t: [], col: [], cell: [] });

/** Distance (m) from (x, z) to the nearest tree, up to `reach`. */
function nearestTree(map: MapData, start: Int32Array, list: Int32Array, bw: number, bd: number, x: number, z: number, reach: number): number {
  const r = Math.ceil(reach / TREE_BIN);
  const bx = Math.floor(x / TREE_BIN);
  const bz = Math.floor(z / TREE_BIN);
  let best = reach * reach;
  for (let j = Math.max(0, bz - r); j <= Math.min(bd - 1, bz + r); j++) {
    for (let i = Math.max(0, bx - r); i <= Math.min(bw - 1, bx + r); i++) {
      const b = j * bw + i;
      for (let k = start[b]!; k < start[b + 1]!; k++) {
        const t = map.trees[list[k]!]!;
        const d = (t.x - x) * (t.x - x) + (t.z - z) * (t.z - z);
        if (d < best) best = d;
      }
    }
  }
  return Math.sqrt(best);
}

const pick = (list: readonly RGB[], u: number): RGB => list[Math.min(list.length - 1, Math.floor(u * list.length))]!;

export class GroundCover {
  readonly group = new THREE.Group();
  /** Instances drawn now, per kind (tests and debug). */
  readonly drawn = new Int32Array(KINDS);
  /** Window fills so far (tests and debug). */
  fills = 0;
  private readonly material: THREE.MeshLambertMaterial;
  /** The leafy bushes' own material and shadow depth material (bushes.ts). */
  private readonly bushMaterial: THREE.MeshLambertMaterial;
  private readonly bushDepth: THREE.MeshDepthMaterial;
  private readonly uniforms: CoverUniforms;
  private kinds: KindData[] = [];
  private readonly tilesX: number;
  private readonly tilesZ: number;
  /** Nav cells where cover hides (1), and cells trees and rocks block from the start (not structures). */
  private readonly mask: Uint8Array;
  private readonly natural: Uint8Array;
  private maskSig = '';
  private maskClock = MASK_PERIOD;
  private maskDirty = true;
  /** Window centre and whether it is drawn. */
  private cx = Number.NaN;
  private cz = Number.NaN;
  private on = false;
  private radius = 0;
  private readonly dir = new THREE.Vector3();

  constructor(
    private readonly map: MapData,
    private readonly world: World | null,
    tint: StrategicUniform,
    ground: GroundUniforms,
  ) {
    this.group.name = 'ground-cover';
    this.uniforms = { uCoverTime: { value: 0 }, uCoverView: { value: new THREE.Vector4(0, 0, WINDOW, 0) } };
    this.material = makeCoverMaterial(tint, ground, this.uniforms);
    this.bushMaterial = makeBushMaterial(tint, ground, this.uniforms, FADE_FROM);
    this.bushDepth = makeBushDepthMaterial(this.uniforms, FADE_FROM);
    this.tilesX = Math.ceil(map.width / TILE);
    this.tilesZ = Math.ceil(map.depth / TILE);
    const nav = map.nav;
    this.mask = new Uint8Array(nav.cols * nav.rows);
    this.natural = new Uint8Array(nav.cols * nav.rows);
    for (const t of map.trees) {
      const cx = nav.cellX(t.x);
      const cz = nav.cellZ(t.z);
      if (nav.inBounds(cx, cz)) this.natural[nav.index(cx, cz)] = 1;
    }
    for (const r of map.rocks) {
      const rr = Math.ceil(r.radius / nav.cell) + 1;
      const cx = nav.cellX(r.x);
      const cz = nav.cellZ(r.z);
      for (let dz = -rr; dz <= rr; dz++) for (let dx = -rr; dx <= rr; dx++) if (nav.inBounds(cx + dx, cz + dz)) this.natural[nav.index(cx + dx, cz + dz)] = 1;
    }
    this.build();
  }

  /** Scatter the whole map again (after the ground changed). */
  build(): void {
    for (const k of this.kinds) {
      this.group.remove(k.mesh);
      k.mesh.geometry.dispose();
      k.mesh.dispose();
    }
    this.drawn.fill(0);
    this.kinds = this.scatter();
    for (const k of this.kinds) this.group.add(k.mesh);
    this.cx = Number.NaN;
  }

  /** The dam only sinks ground. Re-seat existing cover on the affected
   * tiles, hiding flooded roots, without regenerating the entire landscape. */
  flood(vertices: ArrayLike<number>): void {
    if (!vertices.length) return;
    const { hw, heightRes, waterLevel } = this.map;
    const changed = new Uint8Array(this.tilesX * this.tilesZ);
    for (let i = 0; i < vertices.length; i++) {
      const v = vertices[i]!;
      const x = (v % hw) * heightRes;
      const z = Math.floor(v / hw) * heightRes;
      const x0 = Math.max(0, Math.floor((x - heightRes) / TILE));
      const x1 = Math.min(this.tilesX - 1, Math.floor((x + heightRes) / TILE));
      const z0 = Math.max(0, Math.floor((z - heightRes) / TILE));
      const z1 = Math.min(this.tilesZ - 1, Math.floor((z + heightRes) / TILE));
      for (let tz = z0; tz <= z1; tz++) changed.fill(1, tz * this.tilesX + x0, tz * this.tilesX + x1 + 1);
    }
    for (const kd of this.kinds) {
      for (let t = 0; t < changed.length; t++) {
        if (!changed[t]) continue;
        for (let i = kd.tileStart[t]!; i < kd.tileStart[t + 1]!; i++) {
          const j = i * 16 + 12;
          const x = kd.mats[j]!, z = kd.mats[j + 2]!;
          const y = heightAt(this.map, x, z);
          kd.mats[j + 1] = y;
          if (y < waterLevel + SHORE || normalAt(this.map, x, z)[1] < MIN_UP) kd.cell[i] = -1;
        }
      }
    }
    this.cx = Number.NaN;
  }

  /** Wind and what is built. Call once per frame with render seconds. */
  update(time: number, dt: number): void {
    this.uniforms.uCoverTime.value = time;
    if (this.world === null) return;
    this.maskClock += dt;
    if (this.maskClock < MASK_PERIOD) return;
    this.maskClock = 0;
    const sig = this.signature(this.world);
    if (sig !== this.maskSig) {
      this.maskSig = sig;
      this.maskDirty = true;
    }
  }

  /** Fill around the camera before Three uploads its instance buffers and runs the shadow pass. */
  view(camera: THREE.Camera): void {
    const e = camera.matrixWorld.elements;
    const d = this.dir.set(-e[8]!, -e[9]!, -e[10]!).normalize();
    const px = e[12]!;
    const py = e[13]!;
    const pz = e[14]!;
    let dist = Infinity;
    let tx = px;
    let tz = pz;
    if (d.y < -0.05) {
      let gy = this.map.waterLevel;
      for (let k = 0; k < 3; k++) {
        const t = (py - gy) / -d.y;
        tx = px + d.x * t;
        tz = pz + d.z * t;
        dist = t;
        gy = heightAt(this.map, Math.min(this.map.width, Math.max(0, tx)), Math.min(this.map.depth, Math.max(0, tz)));
      }
    }
    const zoom = 1 - smooth(ZOOM_FULL, ZOOM_NONE, dist);
    const on = zoom > 0;
    const view = this.uniforms.uCoverView.value;
    view.w = zoom;
    // At close zoom most of the old 250 m wide disc was behind or outside
    // the camera. Keep a padded ring of instances around the fading rim so
    // panning and scrolling need only occasional GPU buffer updates.
    const wide = Math.max(1, 0.6 / camera.projectionMatrix.elements[0]!);
    const visible = Math.min(WINDOW, Math.max(28, dist * (1.35 + Math.max(0, 0.7 + d.y)) * wide));
    const radius = Math.min(WINDOW, Math.ceil((visible + MOVE * 1.5) / 16) * 16);
    view.z = visible;
    view.x = tx;
    view.y = tz;
    if (this.maskDirty && on) this.rebuildMask();
    const moved = !(Math.abs(tx - this.cx) < MOVE && Math.abs(tz - this.cz) < MOVE);
    if (on === this.on && !(on && (moved || this.maskDirty || this.radius !== radius))) return;
    this.on = on;
    if (!on) {
      for (let k = 0; k < this.kinds.length; k++) {
        this.kinds[k]!.mesh.count = 0;
        this.drawn[k] = 0;
      }
      this.cx = Number.NaN;
      return;
    }
    this.maskDirty = false;
    this.cx = tx;
    this.cz = tz;
    this.radius = radius;
    for (let k = 0; k < this.kinds.length; k++) this.fill(k, tx, tz);
    this.fills++;
  }

  dispose(): void {
    for (const k of this.kinds) {
      k.mesh.geometry.dispose();
      k.mesh.dispose();
    }
    this.material.dispose();
    this.bushMaterial.dispose();
    this.bushDepth.dispose();
    this.group.removeFromParent();
  }

  /** Copy the instances within WINDOW of (x, z) that the mask leaves into kind k's mesh. */
  private fill(k: number, x: number, z: number): void {
    const kd = this.kinds[k]!;
    const mesh = kd.mesh;
    const dm = mesh.instanceMatrix.array as Float32Array;
    const dc = mesh.instanceColor!.array as Float32Array;
    const r = this.radius;
    const r2 = r * r;
    const t0x = Math.max(0, Math.floor((x - r) / TILE));
    const t1x = Math.min(this.tilesX - 1, Math.floor((x + r) / TILE));
    const t0z = Math.max(0, Math.floor((z - r) / TILE));
    const t1z = Math.min(this.tilesZ - 1, Math.floor((z + r) / TILE));
    const mask = this.mask;
    let n = 0;
    for (let tz = t0z; tz <= t1z; tz++) {
      for (let tx = t0x; tx <= t1x; tx++) {
        const nx = Math.max(tx * TILE, Math.min(x, (tx + 1) * TILE)) - x;
        const nz = Math.max(tz * TILE, Math.min(z, (tz + 1) * TILE)) - z;
        if (nx * nx + nz * nz > r2) continue;
        const t = tz * this.tilesX + tx;
        for (let i = kd.tileStart[t]!; i < kd.tileStart[t + 1]!; i++) {
          const cell = kd.cell[i]!;
          if (cell < 0 || mask[cell] === 1) continue;
          const s = i * 16;
          const ox = kd.mats[s + 12]! - x;
          const oz = kd.mats[s + 14]! - z;
          if (ox * ox + oz * oz > r2) continue;
          const o = n * 16;
          for (let q = 0; q < 16; q++) dm[o + q] = kd.mats[s + q]!;
          dc[n * 3] = kd.cols[i * 3]!;
          dc[n * 3 + 1] = kd.cols[i * 3 + 1]!;
          dc[n * 3 + 2] = kd.cols[i * 3 + 2]!;
          n++;
        }
      }
    }
    mesh.count = n;
    this.drawn[k] = n;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, Math.max(1, n) * 16);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.clearUpdateRanges();
    mesh.instanceColor!.addUpdateRange(0, Math.max(1, n) * 3);
    mesh.instanceColor!.needsUpdate = true;
  }

  /** A cheap fingerprint of what is built: nav obstacles, buildings and shown trade roads. */
  private signature(world: World): string {
    let ids = 0;
    for (const b of world.buildings) ids = (Math.imul(ids, 31) + b.id) | 0;
    let roads = 0;
    // A road being laid changes the mask every ROAD_LAY_STEP meters it grows.
    for (const r of tradeRoads(world)) {
      if (!roadShown(r)) continue;
      const laid = roadLaid(r) ? -1 : Math.floor((r.laidA + r.laidB) / ROAD_LAY_STEP);
      roads = (Math.imul(roads, 31) + r.version * 7 + r.route + laid * 131) | 0;
    }
    return `${this.map.nav.version}:${world.buildings.length}:${ids}:${roads}`;
  }

  /** Mark the cells cover hides on: structures in the nav grid, building footprints and trade roads. */
  private rebuildMask(): void {
    const nav = this.map.nav;
    const mask = this.mask;
    const speed = nav.speed;
    for (let i = 0; i < mask.length; i++) mask[i] = speed[i] === 0 && this.natural[i] === 0 ? 1 : 0;
    const world = this.world;
    if (world !== null) {
      for (const b of world.buildings) {
        const hx = b.w / 2 + FOOT_MARGIN;
        const hz = b.d / 2 + FOOT_MARGIN;
        const c = Math.cos(b.rot);
        const s = Math.sin(b.rot);
        const ex = Math.abs(c) * hx + Math.abs(s) * hz;
        const ez = Math.abs(s) * hx + Math.abs(c) * hz;
        for (let cz = Math.max(0, nav.cellZ(b.z - ez)); cz <= Math.min(nav.rows - 1, nav.cellZ(b.z + ez)); cz++) {
          for (let cx = Math.max(0, nav.cellX(b.x - ex)); cx <= Math.min(nav.cols - 1, nav.cellX(b.x + ex)); cx++) {
            // Nearest point of the cell to the centre, in footprint space (footX / footZ inverse).
            const dx = Math.max(cx * nav.cell, Math.min(b.x, (cx + 1) * nav.cell)) - b.x;
            const dz = Math.max(cz * nav.cell, Math.min(b.z, (cz + 1) * nav.cell)) - b.z;
            const wx = (cx + 0.5) * nav.cell - b.x;
            const wz = (cz + 0.5) * nav.cell - b.z;
            const lx = wx * c - wz * s;
            const lz = wx * s + wz * c;
            const near = Math.abs(lx) <= hx + nav.cell * 0.5 && Math.abs(lz) <= hz + nav.cell * 0.5;
            if (near || (dx === 0 && dz === 0)) mask[cz * nav.cols + cx] = 1;
          }
        }
      }
      const rc = Math.ceil(ROAD_HALF / nav.cell);
      for (const road of tradeRoads(world)) {
        if (!roadShown(road)) continue;
        const pts = road.points;
        const arcs = lineArcs(pts);
        for (let p = 0; p + 1 < pts.length; p++) {
          const a = pts[p]!;
          const b = pts[p + 1]!;
          const len = Math.hypot(b.x - a.x, b.z - a.z);
          const steps = Math.max(1, Math.ceil(len / nav.cell));
          for (let k = 0; k <= steps; k++) {
            const x = a.x + ((b.x - a.x) * k) / steps;
            const z = a.z + ((b.z - a.z) * k) / steps;
            // Only the part the first caravan has laid so far.
            if (!roadLaidAt(road, arcs[p]! + (len * k) / steps)) continue;
            const ccx = nav.cellX(x);
            const ccz = nav.cellZ(z);
            for (let dz = -rc; dz <= rc; dz++) {
              for (let dx = -rc; dx <= rc; dx++) {
                const cx = ccx + dx;
                const cz = ccz + dz;
                if (!nav.inBounds(cx, cz)) continue;
                const ox = (cx + 0.5) * nav.cell - x;
                const oz = (cz + 0.5) * nav.cell - z;
                if (ox * ox + oz * oz <= (ROAD_HALF + 0.5) * (ROAD_HALF + 0.5)) mask[cz * nav.cols + cx] = 1;
              }
            }
          }
        }
      }
    }
  }

  /** Scatter every kind over the map and sort it into tiles. */
  private scatter(): KindData[] {
    const map = this.map;
    const nav = map.nav;
    const seed = Math.imul(map.seed, 0x2545f491) ^ 0x6c3b;

    // Trees binned for the forest edge test.
    const bw = Math.ceil(map.width / TREE_BIN) + 1;
    const bd = Math.ceil(map.depth / TREE_BIN) + 1;
    const start = new Int32Array(bw * bd + 1);
    const binOf = (x: number, z: number): number =>
      Math.min(bd - 1, Math.max(0, Math.floor(z / TREE_BIN))) * bw + Math.min(bw - 1, Math.max(0, Math.floor(x / TREE_BIN)));
    for (const t of map.trees) start[binOf(t.x, t.z) + 1]!++;
    for (let b = 0; b < bw * bd; b++) start[b + 1]! += start[b]!;
    const list = new Int32Array(map.trees.length);
    const fillAt = start.slice(0, bw * bd);
    map.trees.forEach((t, i) => {
      const b = binOf(t.x, t.z);
      list[fillAt[b]!++] = i;
    });

    // Places kept clear from the start.
    // Bin obstacle influence discs once instead of walking every deposit
    // and rock for every scatter point. The 3.5 m apron includes all scree.
    type Disc = { x: number; z: number; radius: number };
    const bins = this.tilesX * this.tilesZ;
    const clear: Disc[][] = Array.from({ length: bins }, () => []);
    const stones: Disc[][] = Array.from({ length: bins }, () => []);
    const bin = (dest: Disc[][], disc: Disc, margin = 0): void => {
      const r = disc.radius + margin;
      const x0 = Math.max(0, Math.floor((disc.x - r) / TILE));
      const x1 = Math.min(this.tilesX - 1, Math.floor((disc.x + r) / TILE));
      const z0 = Math.max(0, Math.floor((disc.z - r) / TILE));
      const z1 = Math.min(this.tilesZ - 1, Math.floor((disc.z + r) / TILE));
      for (let tz = z0; tz <= z1; tz++) {
        for (let tx = x0; tx <= x1; tx++) dest[tz * this.tilesX + tx]!.push(disc);
      }
    };
    for (const d of map.deposits) bin(clear, { x: d.x, z: d.z, radius: d.radius + DEPOSIT_CLEAR });
    for (const r of map.rares) bin(clear, { x: r.x, z: r.z, radius: RARE_CLEAR });
    for (const s of map.sites) bin(clear, { x: s.x, z: s.z, radius: SITE_CLEAR });
    for (const r of map.rocks) bin(stones, r, 3.5);
    const cleared = (x: number, z: number, t: number): boolean => {
      for (const d of clear[t]!) if ((x - d.x) ** 2 + (z - d.z) ** 2 < d.radius ** 2) return true;
      return false;
    };
    const nearRock = (x: number, z: number, t: number): number => {
      let best = Infinity;
      for (const r of stones[t]!) {
        const d = Math.sqrt((r.x - x) ** 2 + (r.z - z) ** 2) - r.radius;
        if (d < best) best = d;
      }
      return best;
    };

    const biome = biomeOf(map.kind);
    const litter = biome.litter.map(lin);
    const dry = lin(biome.dryGrass);
    const reeds = [0x77933b, 0x899f43, 0x6d8d43].map(lin);
    const golden: RGB[] = [0.82, 0.94, 1.06].map((k, j): RGB => [dry[0] * k * (1 + 0.06 * j), dry[1] * k, dry[2] * k * (1 - 0.08 * j)]);
    const look = biome.cover;
    const flowerOdds = look?.flowers ?? 1;
    const sandTufts: readonly RGB[] = look !== undefined ? look.tufts.map(lin) : COVER.dryGrass;
    const sandScale = look?.sandTufts ?? 1;
    const bushes: readonly RGB[] = look !== undefined ? look.bushes.map(lin) : COVER.bush;
    const scrub = look?.scrub ?? 0;
    const out: Pending[] = [];
    for (let k = 0; k < KINDS; k++) out.push(pending());
    // The centre candidate has already sampled five heights for the slope
    // test. Only offset details need another interpolation.
    let pointX = 0, pointZ = 0, pointY = 0;
    let pointNormal: [number, number, number] = [0, 1, 0];
    const add = (k: number, x: number, z: number, i: number, scale: number, sy: number, col: RGB, bright: number): void => {
      const p = out[k]!;
      const same = x === pointX && z === pointZ;
      const [nx, , nz] = same ? pointNormal : normalAt(map, x, z);
      p.x.push(x);
      p.y.push(same ? pointY : heightAt(map, x, z));
      p.z.push(z);
      p.t.push(rnd(i, 20 + k, seed) * Math.PI * 2, scale, sy, nx * 0.6, nz * 0.6);
      p.col.push(col[0] * bright, col[1] * bright, col[2] * bright);
      p.cell.push(nav.index(Math.min(nav.cols - 1, nav.cellX(x)), Math.min(nav.rows - 1, nav.cellZ(z))));
    };

    const cols = Math.floor(map.width / STEP);
    const rows = Math.floor(map.depth / STEP);
    for (let cz = 0; cz < rows; cz++) {
      for (let cx = 0; cx < cols; cx++) {
        const i = cz * cols + cx;
        const x = (cx + 0.1 + 0.8 * rnd(i, 0, seed)) * STEP;
        const z = (cz + 0.1 + 0.8 * rnd(i, 1, seed)) * STEP;
        const kind = terrainAt(map, x, z);
        if (kind === TerrainKind.Shallow || kind === TerrainKind.Deep || kind === TerrainKind.Cliff) continue;
        pointX = x;
        pointZ = z;
        pointY = heightAt(map, x, z);
        const above = pointY - map.waterLevel;
        if (above < SHORE) continue;
        pointNormal = normalAt(map, x, z);
        const up = pointNormal[1];
        if (up < MIN_UP) continue;
        const tile = Math.floor(z / TILE) * this.tilesX + Math.floor(x / TILE);
        if (cleared(x, z, tile)) continue;
        // Lush patches (large) and clumps (small) drive grass and flowers.
        const lush = fbm2(x / 46, z / 46, seed);
        const clump = fbm2(x / 7, z / 7, seed ^ 0x51ed);
        const tree = nearestTree(map, start, list, bw, bd, x, z, EDGE_REACH);
        if (tree < 0.9) continue;
        const edge = tree < EDGE_REACH ? 1 - tree / EDGE_REACH : 0;
        const rock = nearRock(x, z, tile);
        if (rock < 0.15) continue;
        const flat = Math.min(1, (up - MIN_UP) / (1 - MIN_UP) + 0.3);
        const u = (c: number): number => rnd(i, c, seed);

        // Check for actual water close by: level lowland and inland sand
        // are often just as low, but should retain their own biome.
        if (above < 1.5 && u(48) < 0.07 + 0.7 * clump && (
          heightAt(map, x - 5, z) <= map.waterLevel || heightAt(map, x + 5, z) <= map.waterLevel ||
          heightAt(map, x, z - 5) <= map.waterLevel || heightAt(map, x, z + 5) <= map.waterLevel
        )) {
          add(REEDS, x, z, i, 0.78 + u(50) * 0.46, 0.85 + 0.25 * u(51), pick(reeds, u(52)), 0.87 + 0.25 * u(53));
          continue;
        }
        let grass = 0;
        let palette: readonly RGB[] = COVER.grass;
        // Open grass is a soft carpet: tufts in clumps, at forest edges and in the dry golden patches.
        const dryAt = kind === TerrainKind.Grass ? dryGrassAt(map, x, z) : 0;
        if (kind === TerrainKind.Grass) grass = 0.03 + 0.1 * lush + 0.45 * clump * clump * clump + 0.5 * edge + 0.3 * dryAt;
        else if (kind === TerrainKind.Forest) {
          grass = 0.1 + 0.25 * clump + 0.3 * edge;
          palette = COVER.forestGrass;
        } else if (kind === TerrainKind.Dirt) {
          grass = (0.02 + 0.12 * clump) * sandScale;
          palette = sandTufts;
        } else if (kind === TerrainKind.Sand) {
          grass = 0.03 * clump * sandScale;
          palette = sandTufts;
        }
        grass *= flat;
        if (lush < 0.34 && kind === TerrainKind.Grass && u(31) < 0.7) palette = COVER.dryGrass;
        if (dryAt > 0.45 && u(32) < dryAt) palette = golden;
        if (u(2) < grass) {
          const tall = u(3) < (palette === golden ? 0.85 : 0.6);
          add(tall ? TUFT : CLUMP, x, z, i, 0.75 + 0.6 * u(4), 0.75 + 0.6 * u(5), pick(palette, u(6)), 0.88 + 0.24 * u(7));
        }
        // A second tuft in thick grass.
        for (let extra = 0; extra < 2; extra++) {
          if (u(8 + extra * 30) >= grass - 0.45 - 0.35 * extra) continue;
          const ox = x + (u(9 + extra * 30) - 0.5) * 1.7;
          const oz = z + (u(10 + extra * 30) - 0.5) * 1.7;
          const j = i + (extra + 1) * 7_000_000;
          add(CLUMP, ox, oz, j, 0.7 + 0.5 * u(11 + extra * 30), 0.7 + 0.5 * u(12 + extra * 30), pick(palette, u(13 + extra * 30)), 0.9 + 0.2 * u(14 + extra * 30));
        }
        if (kind === TerrainKind.Grass && lush > 0.45 && clump > 0.63 && dryAt < 0.3 && u(15) < 0.34 * flat * flowerOdds) {
          // Flower patches: one colour per patch, now and then another.
          const hue = fbm2(x / 15, z / 15, seed ^ 0x2a17);
          const col = u(16) < 0.8 ? pick(COVER.flowers, hue) : pick(COVER.flowers, u(17));
          add(FLOWERS, x + 0.3, z - 0.2, i, 1.1 + 0.5 * u(18), 0.85 + 0.4 * u(19), col, 0.92 + 0.16 * u(20));
        }
        const open = kind === TerrainKind.Sand || kind === TerrainKind.Dirt ? scrub : 0;
        const bush =
          (kind === TerrainKind.Grass || kind === TerrainKind.Forest ? 0.012 + 0.22 * edge * edge * (tree > 1.8 ? 1 : 0) : 0.002 + open) * flat;
        if (u(21) < bush && !map.starts.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < START_CLEAR ** 2)) add(BUSH, x, z, i, 1.0 + 0.9 * u(22), 0.7 + 0.5 * u(23), pick(bushes, u(24)), 0.88 + 0.24 * u(25));
        let pebble = kind === TerrainKind.Dirt ? 0.012 : kind === TerrainKind.Sand ? 0.01 : kind === TerrainKind.Rock ? 0.12 : 0.0015;
        if (rock < 3.5) pebble += 0.3 * (1 - rock / 3.5);
        // Scree: bigger stones on flat ground at the foot of a cliff.
        let scree = false;
        if (up > 0.95) {
          for (let q = 0; q < 4 && !scree; q++) {
            const sx = x + (q === 0 ? SCREE_REACH : q === 1 ? -SCREE_REACH : 0);
            const sz = z + (q === 2 ? SCREE_REACH : q === 3 ? -SCREE_REACH : 0);
            if (sx < 0 || sz < 0 || sx > map.width || sz > map.depth) continue;
            scree = terrainAt(map, sx, sz) === TerrainKind.Cliff && heightAt(map, sx, sz) > pointY + 1;
          }
        }
        if (scree) pebble += 0.3;
        if (u(26) < pebble) {
          const big = scree ? 1.6 + 1.4 * u(37) : 0.9 + 0.9 * u(27);
          add(PEBBLES, x, z, i, big, 0.8 + 0.4 * u(28), pick(COVER.pebble, u(29)), 0.85 + 0.3 * u(30));
        }
        // A few plants along the cliff foot.
        if (scree && u(38) < 0.06) add(BUSH, x, z, i, 0.8 + 0.7 * u(39), 0.7 + 0.4 * u(40), pick(bushes, u(41)), 0.85 + 0.25 * u(42));
        // Fallen leaves under trees.
        if (litter.length > 0 && tree < LEAF_REACH && u(33) < 0.08 + 0.4 * (1 - tree / LEAF_REACH)) {
          add(LEAVES, x, z, i, 0.9 + 0.7 * u(34), 1, pick(litter, u(35)), 0.85 + 0.3 * u(36));
        }
      }
    }

    const geos = [
      tuftGeometry(7, 1.0, 0.26, seed),
      tuftGeometry(11, 0.62, 0.42, seed ^ 0x77),
      flowerGeometry(seed),
      bushGeometry(seed),
      pebbleGeometry(seed),
      leavesGeometry(seed),
    ];
    if (out[REEDS]!.x.length) geos.push(reedGeometry(seed));
    else out.pop();
    return out.map((p, k) => this.pack(p, geos[k]!, k));
  }

  /** Sort one kind's instances into tiles and make its mesh. */
  private pack(p: Pending, geometry: THREE.BufferGeometry, k: number): KindData {
    const n = p.x.length;
    const nt = this.tilesX * this.tilesZ;
    const tileOf = new Int32Array(n);
    const tileStart = new Int32Array(nt + 1);
    for (let i = 0; i < n; i++) {
      const tx = Math.min(this.tilesX - 1, Math.max(0, Math.floor(p.x[i]! / TILE)));
      const tz = Math.min(this.tilesZ - 1, Math.max(0, Math.floor(p.z[i]! / TILE)));
      tileOf[i] = tz * this.tilesX + tx;
      tileStart[tileOf[i]! + 1]!++;
    }
    for (let t = 0; t < nt; t++) tileStart[t + 1]! += tileStart[t]!;
    const at = tileStart.slice(0, nt);
    const mats = new Float32Array(n * 16);
    const cols = new Float32Array(n * 3);
    const cell = new Int32Array(n);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const qa = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const s = new THREE.Vector3();
    const upV = new THREE.Vector3(0, 1, 0);
    const nv = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const o = at[tileOf[i]!]!++;
      const yaw = p.t[i * 5]!;
      const sc = p.t[i * 5 + 1]!;
      const sy = p.t[i * 5 + 2]!;
      q.setFromAxisAngle(upV, yaw);
      nv.set(p.t[i * 5 + 3]!, 1, p.t[i * 5 + 4]!).normalize();
      q.premultiply(qa.setFromUnitVectors(upV, nv));
      pos.set(p.x[i]!, p.y[i]!, p.z[i]!);
      s.set(sc, sc * sy, sc);
      m.compose(pos, q, s);
      m.toArray(mats, o * 16);
      cols[o * 3] = p.col[i * 3]!;
      cols[o * 3 + 1] = p.col[i * 3 + 1]!;
      cols[o * 3 + 2] = p.col[i * 3 + 2]!;
      cell[o] = p.cell[i]!;
    }
    const bush = k === BUSH;
    // Allocate the two GPU attributes for the densest possible camera
    // window, not for every blade on the entire map. A radius-WINDOW
    // disc crosses at most 'span' tile rows and columns, even on a seam.
    const span = Math.ceil(WINDOW * 2 / TILE) + 1;
    const windowCols = new Int32Array(this.tilesX);
    let capacity = 1;
    for (let tz = 0; tz < this.tilesZ; tz++) {
      let count = 0;
      for (let tx = 0; tx < this.tilesX; tx++) {
        const tile = tz * this.tilesX + tx;
        const old = tile - span * this.tilesX;
        windowCols[tx]! += tileStart[tile + 1]! - tileStart[tile]!;
        if (old >= 0) windowCols[tx]! -= tileStart[old + 1]! - tileStart[old]!;
        count += windowCols[tx]!;
        if (tx >= span) count -= windowCols[tx - span]!;
        if (count > capacity) capacity = count;
      }
    }
    const mesh = new THREE.InstancedMesh(geometry, bush ? this.bushMaterial : this.material, capacity);
    mesh.name = NAMES[k]!;
    mesh.count = 0;
    // Leafy bushes cast shadows like the trees, so they sit on the ground; the rest of the cover does not.
    mesh.castShadow = bush;
    if (bush) mesh.customDepthMaterial = this.bushDepth;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    // The window moves anywhere, so never cull by bounds; zero instances cost next to nothing.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    return { mesh, mats, cols, cell, tileStart };
  }
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
