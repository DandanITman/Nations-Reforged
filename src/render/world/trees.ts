// Instanced trees (docs/TECH.md section 10). Feedback round 8 rebuilt the models in an AOE4-like look and
// play-test round 10 gave them real leaves (painterly leaf cards, as stylised RTS trees are built):
//   - deciduous trees: a slender dark trunk, a few visible branches, a solid leafy core and a cluster of
//     three crossed alpha-tested leaf cards at every clump (rings of clumps on an ellipsoid, one on top),
//     lit warm on top and dark and cool below by per-vertex colour (round, tall, wide oak, young and
//     slender birch with small leaves),
//   - conifers: per tier a solid needle cone and a ring of drooping needle sprays (a sloping card and a
//     crossed upright one each), two upright sprays as the leader (classic, broad, tall spruce, squat fir),
//   - bare dead trees: limbs and twigs only.
// Every leaf normal points out from the crown's centre (CROWN_UP bends it upward), on both faces, so a
// crown shades as one soft round body instead of a pile of flat cards. Leaves deep in the crown are
// darker. Textures come from the foliage atlas (foliage.ts): painted on a canvas, or the PNG files. A wind
// sways crowns in the vertex shader (also in the shadow pass).
// Colours come from the map's biome (palette.ts BIOMES): which share of the map's pines stay conifers,
// how many deciduous trees are dead, and the weighted leaf colours. Leaf tones follow a slow patch noise
// mixed with a per tree random, so groves are a mix with a local colour family.
// One InstancedMesh per crown variant plus one for every trunk and one for the soft contact shadows (a
// dark disc under each tree). Crown parts carry an aLeaf attribute: leaves take the instance colour,
// branches keep their bark colour (makeTreeMaterial).
// Play-test round 5: woodcutters fell trees and stumps grow back (sim/economy/trees.ts). TreeMeshes
// keeps each tree's first matrices, and ForestView rewrites only the instances of trees that changed:
// a felled tree topples, lies a moment and leaves a stump (the trunk instance cut short), a sapling
// grows from small to full size.

import * as THREE from 'three';
import { heightAt, normalAt } from '../../sim/map/heightfield';
import type { MapData, TreeInstance } from '../../sim/map/types';
import { ATLAS_SIZE, BARK_U, BARK_V, cellUV, CELLS, FOLIAGE_GAIN, foliageAtlas, type Cell } from './foliage';
import type { V3 } from './geo';
import { pointHash, rnd, valueNoise } from './noise';
import { BARK, biomeOf, lin, type Biome, type RGB } from './palette';
import { TINT_FRAGMENT, TINT_PARS, type StrategicUniform } from './strategicTint';

/** Trees sink this far into the ground so trunks never float on slopes (m). */
const SINK = 0.35;
/** Largest random lean (radians). */
const LEAN = 0.05;

/** Cone: radius, height, base y. */
type Cone = [number, number, number];

const PINES: Cone[][] = [
  [
    [2.3, 3.3, 1.5],
    [1.8, 2.9, 3.3],
    [1.25, 2.6, 5.0],
  ],
  [
    [2.5, 3.8, 1.4],
    [1.75, 3.4, 3.7],
  ],
  // Tall, narrow spruce.
  [
    [1.75, 2.7, 1.5],
    [1.45, 2.5, 3.0],
    [1.1, 2.3, 4.5],
    [0.72, 2.1, 5.9],
  ],
  // Squat, wide fir.
  [
    [2.8, 2.9, 1.1],
    [2.1, 2.6, 2.7],
    [1.25, 2.3, 4.2],
  ],
];
/** Relative odds of each pine variant. */
const PINE_ODDS = [1, 0.8, 0.9, 0.6];

/**
 * A deciduous canopy: clumps in rings on an ellipsoid from `base` to `top` (m), `radius` wide, each ring's
 * clump count bottom to top, clump radius, and branches from the trunk to the lowest ring.
 */
interface Canopy {
  base: number;
  top: number;
  radius: number;
  rings: number[];
  clump: number;
  branches: number;
}

const BROADS: Canopy[] = [
  // Round.
  { base: 3.3, top: 7.6, radius: 2.6, rings: [5, 4, 1], clump: 1.3, branches: 3 },
  // Tall oval.
  { base: 3.5, top: 8.6, radius: 2.05, rings: [4, 4, 3, 1], clump: 1.08, branches: 3 },
  // Wide, spreading oak.
  { base: 3.1, top: 6.9, radius: 3.3, rings: [6, 4, 1], clump: 1.35, branches: 4 },
  // Young and small.
  { base: 2.6, top: 5.8, radius: 1.9, rings: [4, 3, 1], clump: 1.05, branches: 2 },
  // Slender birch (pale trunk, golden leaves).
  { base: 3.4, top: 8.1, radius: 1.65, rings: [4, 4, 2, 1], clump: 0.88, branches: 3 },
];
/** Relative odds of each deciduous variant, and the birch variant. */
const BROAD_ODDS = [1.2, 1, 0.9, 0.7, 0.45];
const BIRCH = 4;
/** Bare dead trees: limb count, limb length, height span the limbs leave the trunk at, crown top (m). */
const DEADS = [
  { limbs: 5, length: 2.3, from: 2.4, to: 5.0, top: 6.6 },
  { limbs: 4, length: 1.8, from: 1.9, to: 4.0, top: 5.2 },
];
/** Extra size variety on top of the map's scale (0.85 to 1.2). */
const SIZE_MIN = 0.85;
const SIZE_SPAN = 0.35;
/** Leaf tone patch size (m), and how much of the colour pick follows it (the rest is per tree). */
const TONE_PATCH = 45;
const TONE_FOLLOW = 0.35;
/** Leaf colour saturation kept (the rest goes to grey), and the upward bend of crown normals. */
const LEAF_SAT = 0.9;
const CROWN_UP = 0.3;
/** Leaf card half size per meter of clump radius, and the tilt of a cluster's two crossed cards (rad). */
const CARD_SIZE = 1.3;
const CARD_TILT = 0.7;
/** Cap cards on a crown's upper dome per meter of crown radius. */
const CAPS_PER_M = 2.4;
/** Solid leafy core size (of the crown radii), and a conifer tier's solid cone radius (of the tier's). */
const BROAD_CORE = 0.66;
const PINE_CORE = 0.85;
/** Brightness of leaves at the crown's centre (1 on its surface). */
const AO_MIN = 0.62;
/** Wind sway at the crown top (m, before the tree's scale). */
const WIND = 0.14;
/** Trunk sides. */
const TRUNK_SIDES = 7;
/** Alpha test cut, alpha gain per mip level (keeps far crowns full), sun-through-leaves light. */
const ALPHA_TEST = 0.5;
const MIP_ALPHA = 0.3;
const THROUGH = 0.18;
/** Contact shadow: radius per meter of canopy radius, its darkest alpha, lift over the ground (m). */
const BLOB_SCALE = 1.25;
const BLOB_ALPHA = 0.42;
const BLOB_LIFT = 0.06;

/** Drawn tree types. */
const CONIFER = 0;
const BROAD = 1;
const DEAD = 2;

/** Trunk radius and height per drawn type at scale 1 (the trunk runs up into the crown). */
const TRUNK = [
  { radius: 0.21, height: 2.8 },
  { radius: 0.19, height: 4.3 },
  { radius: 0.2, height: 4.6 },
];
/** Birches are slimmer. */
const BIRCH_TRUNK = { radius: 0.15, height: 4.8 };

/** Variant from weighted odds and a random in [0, 1). */
function pickOdds(odds: readonly number[], u: number): number {
  let sum = 0;
  for (const o of odds) sum += o;
  let t = u * sum;
  for (let v = 0; v < odds.length; v++) {
    t -= odds[v]!;
    if (t < 0) return v;
  }
  return odds.length - 1;
}

// ---- Geometry ----

/** A crown volume: centre and radii. Leaf normals point out from it, so a crown shades as one soft body. */
interface Crown {
  c: V3;
  r: V3;
}

/** Normal at a point: out from the crown centre on its ellipsoid, bent upward a little. */
function crownNormal(k: Crown, x: number, y: number, z: number): V3 {
  const nx = (x - k.c[0]) / k.r[0];
  const ny = (y - k.c[1]) / k.r[1] + CROWN_UP;
  const nz = (z - k.c[2]) / k.r[2];
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

/** How deep a point sits in the crown (0 centre, 1 on the ellipsoid). */
function crownDepth(k: Crown, x: number, y: number, z: number): number {
  return Math.hypot((x - k.c[0]) / k.r[0], (y - k.c[1]) / k.r[1], (z - k.c[2]) / k.r[2]);
}

/** Wind sway (m) at height y of a crown `top` m high: none low on the trunk, WIND at the top. */
function swayAt(y: number, top: number): number {
  const t = Math.min(1, Math.max(0, (y - 1.2) / Math.max(0.5, top - 1.2)));
  return WIND * t * t * (3 - 2 * t);
}

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => scale(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));

/**
 * Indexed tree geometry: position, normal, colour, atlas uv, aLeaf (1: takes the instance colour) and
 * aSway (metres of wind sway).
 */
class TreeGeo {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly c: number[] = [];
  private readonly t: number[] = [];
  private readonly leaf: number[] = [];
  private readonly sway: number[] = [];
  private readonly idx: number[] = [];

  get vertexCount(): number {
    return this.p.length / 3;
  }

  vert(p: V3, n: V3, col: RGB, uv: [number, number], leaf: number, sway: number): number {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.c.push(col[0], col[1], col[2]);
    this.t.push(uv[0], uv[1]);
    this.leaf.push(leaf);
    this.sway.push(sway);
    return this.p.length / 3 - 1;
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  /**
   * A tapered limb from a to b (radius ra at a, rb at b), `sides` sided with a uv seam, bark from the atlas
   * (v runs up the bark cell for `vSpan` of its height). `col` colours each vertex by its height share.
   */
  limb(a: V3, b: V3, ra: number, rb: number, sides: number, col: (f: number) => RGB, leaf: number, vSpan: number, top: number): void {
    const d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const e1 = unit(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const e2 = cross(d, e1);
    const base = this.vertexCount;
    for (let ring = 0; ring < 2; ring++) {
      const at = ring === 0 ? a : b;
      const r = ring === 0 ? ra : rb;
      const c = col(ring);
      for (let k = 0; k <= sides; k++) {
        const th = (k / sides) * Math.PI * 2;
        const dir = add(scale(e1, Math.cos(th)), e2, Math.sin(th));
        const sw = top > 0 ? swayAt(at[1], top) : 0;
        this.vert(add(at, dir, r), dir, c, cellUV(CELLS.bark, k / sides, ring * vSpan), leaf, sw);
      }
    }
    // Counter-clockwise seen from outside.
    for (let k = 0; k < sides; k++) {
      const i0 = base + k;
      const j0 = base + sides + 1 + k;
      this.tri(i0, i0 + 1, j0 + 1);
      this.tri(i0, j0 + 1, j0);
    }
  }

  /**
   * A leaf card: four corners with their (s, t) in the atlas cell, normals from the crown, colours from
   * `col` (position, normal, depth in the crown), sway from the height.
   */
  card(corners: V3[], st: [number, number][], cell: Cell, k: Crown, col: (p: V3, n: V3, depth: number) => RGB, top: number): void {
    const base = this.vertexCount;
    for (let i = 0; i < 4; i++) {
      const p = corners[i]!;
      const n = crownNormal(k, p[0], p[1], p[2]);
      this.vert(p, n, col(p, n, crownDepth(k, p[0], p[1], p[2])), cellUV(cell, st[i]![0], st[i]![1]), 1, swayAt(p[1], top));
    }
    this.tri(base, base + 1, base + 2);
    this.tri(base, base + 2, base + 3);
  }

  /** A flat square card around `ctr` spanned by half axes r and u. */
  square(ctr: V3, r: V3, u: V3, cell: Cell, k: Crown, col: (p: V3, n: V3, depth: number) => RGB, top: number): void {
    const corners: V3[] = [add(add(ctr, r, -1), u, -1), add(add(ctr, r), u, -1), add(add(ctr, r), u), add(add(ctr, r, -1), u)];
    this.card(corners, SQUARE_ST, cell, k, col, top);
  }

  /**
   * A solid leaf mass: a lumpy ellipsoid (lat-long, `segs` around, `rings` down) around the crown centre at
   * `size` of its radii, opaque leaves from a mass cell.
   */
  core(k: Crown, size: number, segs: number, rings: number, cell: Cell, col: (p: V3, n: V3) => RGB, top: number, seed: number): void {
    const base = this.vertexCount;
    for (let i = 0; i <= rings; i++) {
      const phi = (i / rings) * Math.PI;
      for (let j = 0; j <= segs; j++) {
        const th = (j / segs) * Math.PI * 2;
        const ux = Math.sin(phi) * Math.cos(th);
        const uy = Math.cos(phi);
        const uz = Math.sin(phi) * Math.sin(th);
        // Seam vertices share a position, so they share the same lump.
        const lump = 0.88 + 0.24 * pointHash(ux, uy, uz, seed);
        const p: V3 = [k.c[0] + ux * k.r[0] * size * lump, k.c[1] + uy * k.r[1] * size * lump, k.c[2] + uz * k.r[2] * size * lump];
        const n = crownNormal(k, p[0], p[1], p[2]);
        // The cell runs across every second segment and back (it cannot wrap in the atlas), so the leaves
        // are not stretched round the whole crown.
        this.vert(p, n, col(p, n), cellUV(cell, j % 2, 1 - i / rings), 1, swayAt(p[1], top));
      }
    }
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segs; j++) {
        const a = base + i * (segs + 1) + j;
        const b = a + segs + 1;
        this.tri(a, b, a + 1);
        this.tri(b, b + 1, a + 1);
      }
    }
  }

  /** An open cone of opaque needles from radius r at y0 up to a point at y1. */
  cone(r: number, y0: number, y1: number, segs: number, turn: number, cell: Cell, k: Crown, col: (p: V3, n: V3) => RGB, top: number): void {
    const base = this.vertexCount;
    for (let ring = 0; ring < 2; ring++) {
      for (let j = 0; j <= segs; j++) {
        const th = (j / segs) * Math.PI * 2 + turn;
        const p: V3 = ring === 0 ? [Math.cos(th) * r, y0, Math.sin(th) * r] : [0, y1, 0];
        // The apex normal follows its side, so each side shades round.
        const n = ring === 0 ? crownNormal(k, p[0], p[1], p[2]) : crownNormal(k, Math.cos(th) * r * 0.3, y1, Math.sin(th) * r * 0.3);
        this.vert(p, n, col(p, n), cellUV(cell, j % 2, ring), 1, swayAt(p[1], top));
      }
    }
    for (let j = 0; j < segs; j++) {
      const i0 = base + j;
      const j0 = base + segs + 1 + j;
      this.tri(i0, j0, i0 + 1);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.t, 2));
    g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(this.leaf, 1));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.sway, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const SQUARE_ST: [number, number][] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

/** Leaf shading: dark and cool low in the crown and on undersides, warm and light on top. */
function leafShade(t: number, up: number, clumpTone: number, hue: number): RGB {
  const v = Math.max(0.38, Math.min(1.04, (0.42 + 0.46 * t + 0.16 * up) * clumpTone));
  const warm = Math.max(0, Math.min(1, (t - 0.45) * 1.6 + up * 0.3));
  const cool = Math.max(0, 1 - t * 1.8);
  return [v * (1 + 0.07 * warm + hue), v * (1 + 0.01 * warm), v * (1 - 0.12 * warm + 0.1 * cool - hue)];
}

/** Bark colour along a limb: a little darker at its base. */
const barkAlong =
  (bark: RGB) =>
  (f: number): RGB => {
    const k = 0.85 + 0.15 * f;
    return [bark[0] * k, bark[1] * k, bark[2] * k];
  };

/** Leaves deep in a crown are darker (light reaches them less). */
const deepShade = (depth: number): number => AO_MIN + (1 - AO_MIN) * Math.min(1, depth);

function trunkGeometry(): THREE.BufferGeometry {
  const g = new TreeGeo();
  // Unit trunk: radius 1 at the ground, 0.55 at the top, 1 high. The instance colour is its bark.
  g.limb([0, 0, 0], [0, 1, 0], 1, 0.55, TRUNK_SIDES, (f) => [0.72 + 0.28 * f, 0.72 + 0.28 * f, 0.72 + 0.28 * f], 1, 1, 0);
  return g.build();
}

function pineGeometry(cones: Cone[], seed: number): THREE.BufferGeometry {
  const g = new TreeGeo();
  const top = cones.reduce((h, [, ch, y0]) => Math.max(h, y0 + ch), 1);
  const bottom = cones[0]![2];
  const maxR = cones.reduce((m, [r]) => Math.max(m, r), 1);
  const k: Crown = { c: [0, (bottom + top) / 2, 0], r: [maxR, (top - bottom) / 2, maxR] };
  const needles = CELLS.needles;
  cones.forEach(([r, h, y0], tier) => {
    const tone = 1.0 + 0.05 * tier;
    const shade = (p: V3, n: V3, depth = 1): RGB => leafShade(Math.min(1, Math.max(0, p[1] / top)), n[1], tone * deepShade(depth), 0);
    // Solid inner cone, so the layers never show sky through the middle.
    g.cone(r * PINE_CORE, y0 + h * 0.2, y0 + h, 8, tier * 0.45, CELLS.massPine, k, (p, n) => shade(p, n, 0.7), top);
    // Drooping needle sprays around the tier: a sloping sheet out from the trunk and a crossed upright one.
    const nb = Math.max(5, Math.round(4 + r * 1.4));
    for (let b = 0; b < nb; b++) {
      const a = (b / nb) * Math.PI * 2 + tier * 0.45 + (rnd(b + tier * 16, 0, seed) - 0.5) * 0.5;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const reach = r * (0.98 + 0.16 * rnd(b + tier * 16, 1, seed));
      const from: V3 = [ca * r * 0.42, y0 + h * 0.48, sa * r * 0.42];
      const to: V3 = [ca * reach * 1.12, y0 + h * 0.02 - 0.3 * rnd(b + tier * 16, 2, seed), sa * reach * 1.12];
      const ht = r * Math.sin(Math.PI / nb) * 1.45;
      const hb = ht * 0.5;
      const side: V3 = [-sa, 0, ca];
      const st: [number, number][] = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
      g.card([add(from, side, -hb), add(to, side, -ht), add(to, side, ht), add(from, side, hb)], st, needles, k, shade, top);
      const upv: V3 = [0, 1, 0];
      g.card([add(from, upv, -hb * 0.5), add(to, upv, -ht * 0.55), add(to, upv, ht * 0.55), add(from, upv, hb * 0.5)], st, needles, k, shade, top);
    }
  });
  // The leader at the top: two crossed upright sprays, base down.
  const last = cones[cones.length - 1]!;
  const apex = last[2] + last[1];
  for (let c = 0; c < 2; c++) {
    const a = c * (Math.PI / 2) + 0.4;
    const s: V3 = [Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45];
    const y0 = apex - 1.5;
    const y1 = apex + 0.35;
    const st: [number, number][] = [
      [0, 0],
      [0, 1],
      [1, 1],
      [1, 0],
    ];
    g.card([add([0, y0, 0], s, -1), add([0, y0, 0], s), add([0, y1, 0], s), add([0, y1, 0], s, -1)], st, needles, k, (p, n, d) => leafShade(Math.min(1, p[1] / top), n[1], 0.98 * deepShade(d), 0), top);
  }
  return g.build();
}

function broadGeometry(c: Canopy, seed: number, birch: boolean): THREE.BufferGeometry {
  const g = new TreeGeo();
  const bark = birch ? BARK.birch : BARK.broad;
  const centres: V3[] = [];
  const midY = (c.base + c.top) / 2;
  const halfH = (c.top - c.base) / 2;
  const k: Crown = { c: [0, midY, 0], r: [c.radius, halfH, c.radius] };
  const n = c.rings.length;
  let idx = 0;
  c.rings.forEach((count, ring) => {
    // Ring heights from just over the base to just under the top; radius from the ellipsoid.
    const y = c.base + c.clump * 0.7 + ((c.top - c.base - c.clump * 1.55) * ring) / Math.max(1, n - 1);
    const e = (y - midY) / halfH;
    const rr = count === 1 ? 0 : Math.max(0.35, c.radius * Math.sqrt(Math.max(0.05, 1 - e * e)) - c.clump * 0.55);
    for (let j = 0; j < count; j++, idx++) {
      const a = ((j + 0.5 * ring) / count) * Math.PI * 2 + (rnd(idx, 0, seed) - 0.5) * 0.7;
      const d = rr * (0.85 + 0.3 * rnd(idx, 1, seed));
      centres.push([Math.cos(a) * d, y + (rnd(idx, 2, seed) - 0.5) * c.clump * 0.5, Math.sin(a) * d]);
    }
  });
  // A solid leafy core fills the crown, so gaps between the cards show leaves, not sky.
  g.core(k, BROAD_CORE, 8, 5, CELLS.massBroad, (p, nn) => leafShade(Math.min(1, Math.max(0, (p[1] - c.base) / (c.top - c.base))), nn[1], 0.8, 0), c.top, seed);
  // Each clump is a cluster of three crossed leaf cards: one turned out of the crown and two tilted
  // from it across each other, so it reads full from any side.
  centres.forEach((ctr, j) => {
    const dir = unit([(ctr[0] - k.c[0]) / k.r[0], (ctr[1] - k.c[1]) / k.r[1], (ctr[2] - k.c[2]) / k.r[2]]);
    const hs = c.clump * CARD_SIZE * (0.9 + 0.25 * rnd(j, 3, seed));
    const at = add(ctr, dir, c.clump * 0.2);
    const r0 = unit(cross(Math.abs(dir[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0], dir));
    const u0 = cross(dir, r0);
    const spin = rnd(j, 7, seed) * Math.PI * 2;
    const r1 = add(scale(r0, Math.cos(spin)), u0, Math.sin(spin));
    const u1 = add(scale(u0, Math.cos(spin)), r0, -Math.sin(spin));
    const tone = 0.92 + 0.16 * rnd(j, 4, seed);
    const hue = (rnd(j, 5, seed) - 0.5) * 0.08;
    const col = (p: V3, nn: V3, depth: number): RGB =>
      leafShade(Math.min(1, Math.max(0, (p[1] - c.base) / (c.top - c.base))), nn[1], tone * deepShade(depth), hue);
    const cell = birch ? CELLS.birch : rnd(j, 6, seed) < 0.5 ? CELLS.broadA : CELLS.broadB;
    g.square(at, scale(r1, hs), scale(u1, hs), cell, k, col, c.top);
    const tilt = CARD_TILT;
    g.square(at, scale(unit(add(scale(r1, Math.cos(tilt)), dir, Math.sin(tilt))), hs), scale(u1, hs), cell, k, col, c.top);
    g.square(at, scale(r1, hs), scale(unit(add(scale(u1, Math.cos(tilt)), dir, -Math.sin(tilt))), hs), cell, k, col, c.top);
  });
  // Cap cards over the upper dome (the camera looks down on it): single cards turned out of the crown,
  // spread by the golden angle from near the top out to about 57 degrees.
  const caps = Math.round(c.radius * CAPS_PER_M);
  for (let q = 0; q < caps; q++) {
    const th = 0.25 + 0.75 * Math.sqrt((q + 0.5) / caps);
    const az = q * 2.39996 + rnd(q, 10, seed) * 0.8;
    const dir: V3 = [Math.sin(th) * Math.cos(az), Math.cos(th), Math.sin(th) * Math.sin(az)];
    const at: V3 = [k.c[0] + dir[0] * k.r[0] * 0.9, k.c[1] + dir[1] * k.r[1] * 0.9, k.c[2] + dir[2] * k.r[2] * 0.9];
    const out = unit([dir[0] / k.r[0], dir[1] / k.r[1], dir[2] / k.r[2]]);
    const r0 = unit(cross(Math.abs(out[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0], out));
    const u0 = cross(out, r0);
    const spin = rnd(q, 11, seed) * Math.PI * 2;
    const hs = c.clump * CARD_SIZE * (0.85 + 0.25 * rnd(q, 12, seed));
    const tone = 0.95 + 0.14 * rnd(q, 13, seed);
    const col = (p: V3, nn: V3, depth: number): RGB =>
      leafShade(Math.min(1, Math.max(0, (p[1] - c.base) / (c.top - c.base))), nn[1], tone * deepShade(depth), 0);
    const cell = birch ? CELLS.birch : q % 2 === 0 ? CELLS.broadA : CELLS.broadB;
    g.square(at, scale(add(scale(r0, Math.cos(spin)), u0, Math.sin(spin)), hs), scale(add(scale(u0, Math.cos(spin)), r0, -Math.sin(spin)), hs), cell, k, col, c.top);
  }
  // Branches from the trunk out to the lowest ring, so they show under the canopy.
  const low = centres.slice(0, c.rings[0]);
  for (let b = 0; b < c.branches && low.length > 0; b++) {
    const tgt = low[Math.floor((b * low.length) / c.branches)]!;
    const from: V3 = [0, c.base * (0.72 + 0.12 * rnd(b, 6, seed)), 0];
    const to: V3 = [tgt[0] * 0.75, tgt[1] - c.clump * 0.2, tgt[2] * 0.75];
    g.limb(from, to, 0.11, 0.05, 5, barkAlong(bark), 0, 0.5, c.top);
  }
  return g.build();
}

function deadGeometry(d: (typeof DEADS)[number], seed: number): THREE.BufferGeometry {
  const bark = barkAlong(BARK.dead);
  const g = new TreeGeo();
  // The trunk's thin top, then limbs with twigs.
  g.limb([0, d.to - 0.6, 0], [0.2, d.top, -0.1], 0.13, 0.04, 5, bark, 0, 0.6, d.top);
  for (let k = 0; k < d.limbs; k++) {
    const a = (k / d.limbs) * Math.PI * 2 + rnd(k, 0, seed) * 0.9;
    const y = d.from + ((d.to - d.from) * k) / Math.max(1, d.limbs - 1);
    const len = d.length * (0.75 + 0.4 * rnd(k, 1, seed));
    const rise = 0.55 + 0.35 * rnd(k, 2, seed);
    const from: V3 = [0, y, 0];
    const to: V3 = [Math.cos(a) * len * (1 - rise * 0.5), y + len * rise, Math.sin(a) * len * (1 - rise * 0.5)];
    g.limb(from, to, 0.1, 0.035, 4, bark, 0, 0.4, d.top);
    for (let t = 0; t < 2; t++) {
      const f = 0.55 + 0.3 * t;
      const at: V3 = [from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f, from[2] + (to[2] - from[2]) * f];
      const ta = a + (t === 0 ? 0.8 : -0.8) + (rnd(k, 3 + t, seed) - 0.5) * 0.6;
      const tl = len * (0.35 + 0.2 * rnd(k, 5 + t, seed));
      g.limb(at, [at[0] + Math.cos(ta) * tl, at[1] + tl * 0.8, at[2] + Math.sin(ta) * tl], 0.04, 0.015, 3, bark, 0, 0.2, d.top);
    }
  }
  return g.build();
}

/** Flat disc, dark in the middle and clear at the rim (vertex alpha), radius 1. */
function blobGeometry(): THREE.BufferGeometry {
  const seg = 14;
  const pos: number[] = [];
  const col: number[] = [];
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * Math.PI * 2;
    const a1 = ((k + 1) / seg) * Math.PI * 2;
    // Wound so every face points up (front side seen from above).
    pos.push(0, 0, 0, Math.cos(a1) * 0.55, 0, Math.sin(a1) * 0.55, Math.cos(a0) * 0.55, 0, Math.sin(a0) * 0.55);
    col.push(1, 1, 1, 1, 1, 1, 1, 0.7, 1, 1, 1, 0.7);
    pos.push(Math.cos(a0) * 0.55, 0, Math.sin(a0) * 0.55, Math.cos(a1) * 0.55, 0, Math.sin(a1) * 0.55, Math.cos(a1), 0, Math.sin(a1));
    col.push(1, 1, 1, 0.7, 1, 1, 1, 0.7, 1, 1, 1, 0);
    pos.push(Math.cos(a0) * 0.55, 0, Math.sin(a0) * 0.55, Math.cos(a1), 0, Math.sin(a1), Math.cos(a0), 0, Math.sin(a0));
    col.push(1, 1, 1, 0.7, 1, 1, 1, 0, 1, 1, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.computeBoundingSphere();
  return g;
}

let blobMat: THREE.MeshBasicMaterial | null = null;
/** Shared contact shadow material when the caller gives none (tests). */
function blobMaterial(): THREE.MeshBasicMaterial {
  blobMat ??= makeTreeShadowMaterial();
  return blobMat;
}

/** Contact shadow material: dark, soft, drawn over the ground without writing depth. The caller adds the ground fog. */
export function makeTreeShadowMaterial(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({
    color: 0x0b0f08,
    vertexColors: true,
    transparent: true,
    opacity: BLOB_ALPHA,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  m.name = 'tree-shadow';
  return m;
}

// ---- Shader ----

/** Wind clock (render seconds), shared by the tree material and its shadow depth material. */
const TREE_TIME = { value: 0 };

const WIND_PARS = /* glsl */ `
uniform float uTreeTime;
attribute float aSway;
`;

// Runs on the local position: the whole crown leans with a slow gusty wind (phase from the tree's place,
// so gusts roll across a forest) and leaves flutter faster. aSway is the reach in metres.
const WIND_VERTEX = /* glsl */ `
#include <begin_vertex>
#ifdef USE_INSTANCING
{
  vec2 twO = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
  float twP = dot(twO, vec2(0.173, 0.117));
  float twG = 0.55 + 0.45 * sin(uTreeTime * 0.37 + twO.x * 0.021 + twO.y * 0.013);
  vec2 twW = vec2(sin(uTreeTime * 1.1 + twP), cos(uTreeTime * 0.83 + twP * 1.3)) * twG;
  float twF = sin(uTreeTime * 3.7 + dot(position, vec3(2.1, 1.3, 1.7)) + twP) * 0.3;
  transformed.xz += (twW + vec2(twF, -0.6 * twF)) * aSway;
  transformed.y += twF * aSway * 0.3;
}
#endif
`;

/** Alpha kept at a distance: mip levels average leaves with the clear gaps, so alpha grows with the level. */
const COVER_FN = /* glsl */ `
float rowTreeCover(float a, vec2 uv) {
  vec2 tu = uv * ${ATLAS_SIZE.toFixed(1)};
  vec2 tdx = dFdx(tu);
  vec2 tdy = dFdy(tu);
  float lod = max(0.0, 0.5 * log2(max(dot(tdx, tdx), dot(tdy, tdy))));
  return a * (1.0 + lod * ${MIP_ALPHA.toFixed(2)});
}
`;

const BARK_TEST = `(step(${BARK_U.toFixed(4)}, vMapUv.x) * step(vMapUv.y, ${BARK_V.toFixed(4)}))`;

// The texture gives brightness (normalised to an average of 1) and a share of its own hue; the vertex
// and instance colours give the colour.
const MAP_FRAGMENT = /* glsl */ `
#ifdef USE_MAP
{
  vec4 trT = texture2D(map, vMapUv);
  float trL = dot(trT.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb *= mix(vec3(trL), trT.rgb, uTreeTex.z) * mix(uTreeTex.x, uTreeTex.y, ${BARK_TEST});
  diffuseColor.a *= rowTreeCover(trT.a, vMapUv);
}
#endif
`;

// Depth pass for the sun's shadow: the same cut-out leaves.
const DEPTH_MAP_FRAGMENT = /* glsl */ `
#ifdef USE_MAP
  diffuseColor.a *= rowTreeCover(texture2D(map, vMapUv).a, vMapUv);
#endif
`;

// Double-sided cards keep their crown normal on the back face (no flip), so a crown shades as one body.
const NORMAL_FRAGMENT = /* glsl */ `
#include <normal_fragment_begin>
normal = normalize(vNormal);
`;

// Sun shining through the leaves toward the camera lights them a little.
const THROUGH_FRAGMENT = /* glsl */ `
#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0 && defined(USE_MAP)
{
  float trB = max(0.0, dot(-normalize(vViewPosition), directionalLights[0].direction));
  reflectedLight.indirectDiffuse += diffuseColor.rgb * directionalLights[0].color * (trB * trB * ${THROUGH.toFixed(2)} * (1.0 - ${BARK_TEST}));
}
#endif
`;

/**
 * Tree material: Lambert with vertex colours where only aLeaf vertices take the instance colour, the
 * foliage atlas cut out by alpha test (alpha to coverage under MSAA), crown normals on both faces, wind
 * sway and the strategic tint. The caller adds the ground fog.
 */
export function makeTreeMaterial(tint: StrategicUniform): THREE.MeshLambertMaterial {
  const map = foliageAtlas();
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, map, alphaTest: ALPHA_TEST, side: THREE.DoubleSide });
  m.alphaToCoverage = map !== null;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uStrategic = tint;
    shader.uniforms.uTreeTime = TREE_TIME;
    shader.uniforms.uTreeTex = FOLIAGE_GAIN;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aLeaf;${WIND_PARS}`)
      .replace('#include <begin_vertex>', WIND_VERTEX)
      .replace('vColor.rgb *= instanceColor.rgb;', 'vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, aLeaf);');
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
  // The wind clock follows the render clock (never the sim).
  m.onBeforeRender = () => {
    TREE_TIME.value = performance.now() / 1000;
  };
  m.customProgramCacheKey = () => 'row-tree2';
  return m;
}

let depthMat: THREE.MeshDepthMaterial | null = null;
/** Shadow depth material of every tree mesh: the wind sway and the mip-safe cut-out (map and alpha test come from the tree material). */
function treeDepthMaterial(): THREE.MeshDepthMaterial {
  if (depthMat !== null) return depthMat;
  const m = new THREE.MeshDepthMaterial();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTreeTime = TREE_TIME;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${WIND_PARS}`).replace('#include <begin_vertex>', WIND_VERTEX);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${COVER_FN}`).replace('#include <map_fragment>', DEPTH_MAP_FRAGMENT);
  };
  m.customProgramCacheKey = () => 'row-tree-depth';
  depthMat = m;
  return m;
}

function makeMesh(geometry: THREE.BufferGeometry, material: THREE.Material, count: number, name: string): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.customDepthMaterial = treeDepthMaterial();
  return mesh;
}

/** The tree meshes and, per tree, where its instances are. */
export interface TreeMeshes {
  /** Every mesh (empty when the map has no trees). */
  meshes: THREE.InstancedMesh[];
  /** Trunk instance i is tree i. */
  trunks: THREE.InstancedMesh | null;
  /** Contact shadow instance i is tree i. */
  blobs: THREE.InstancedMesh | null;
  /** Each tree's crown mesh and its instance in it. */
  crown: THREE.InstancedMesh[];
  crownSlot: Int32Array;
  /** Each tree's first trunk, crown and contact shadow matrices (16 floats per tree). */
  trunkBase: Float32Array;
  crownBase: Float32Array;
  blobBase: Float32Array;
}

/** Move flooded trees without recreating all crowns or resetting saplings.
 * The sim leaves the valley clear on generated maps, but authored maps may
 * have trees in it. Both the current pose and the base for future poses move. */
export function settleTrees(map: MapData, trees: TreeMeshes): void {
  const { trunks, blobs } = trees;
  if (!trunks || !blobs) return;
  let drop = 0;
  const lift = (mesh: THREE.InstancedMesh, slot: number, base: Float32Array, tree: number, y: number): void => {
    const at = tree * 16 + 13;
    const m = mesh.instanceMatrix;
    m.array[slot * 16 + 13]! += y - base[at]!;
    base[at] = y;
    m.addUpdateRange(slot * 16, 16);
    m.needsUpdate = true;
  };
  for (let i = 0; i < map.trees.length; i++) {
    const p = map.trees[i]!;
    const y = heightAt(map, p.x, p.z);
    const delta = Math.abs(trees.trunkBase[i * 16 + 13]! - (y - SINK));
    if (delta < 0.0001) continue;
    drop = Math.max(drop, delta);
    lift(trunks, i, trees.trunkBase, i, y - SINK);
    lift(trees.crown[i]!, trees.crownSlot[i]!, trees.crownBase, i, y - SINK);
    lift(blobs, i, trees.blobBase, i, y + BLOB_LIFT);
  }
  if (drop > 0) for (const m of trees.meshes) if (m.boundingSphere) m.boundingSphere.radius += drop;
}

/** Leaf colour from a biome's weighted list at u in [0, 1) (the list order is the patch order). */
function leafColour(biome: Biome, odds: number[], u: number): RGB {
  const c = lin(biome.leaves[pickOdds(odds, u)]![0]);
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return [l + (c[0] - l) * LEAF_SAT, l + (c[1] - l) * LEAF_SAT, l + (c[2] - l) * LEAF_SAT];
}

/**
 * Builds all tree meshes for the map (`shadow`: the contact shadow material, see makeTreeShadowMaterial).
 * `extra` trees are drawn after the map's own (groves.ts).
 */
export function buildTrees(map: MapData, material: THREE.Material, shadow: THREE.Material = blobMaterial(), extra: readonly TreeInstance[] = []): TreeMeshes {
  const own = map.trees.length;
  const trees = [...map.trees, ...extra];
  if (trees.length === 0) {
    return {
      meshes: [],
      trunks: null,
      blobs: null,
      crown: [],
      crownSlot: new Int32Array(0),
      trunkBase: new Float32Array(0),
      crownBase: new Float32Array(0),
      blobBase: new Float32Array(0),
    };
  }
  const seed = Math.imul(map.seed, 0x3c6ef372) ^ 0x1f2e;
  const biome = biomeOf(map.kind);
  // Tree i's k-th random number. An extra tree keeps its look when players plant more trees.
  const roll = (i: number, k: number): number => rnd(i < own ? i : 1e6 + i - own, k, seed);

  // Pick a drawn type and crown variant per tree, then count. The sim's kind only steers the pick.
  const type = new Uint8Array(trees.length);
  const variant = new Uint8Array(trees.length);
  const counts = [new Array<number>(PINES.length).fill(0), new Array<number>(BROADS.length).fill(0), new Array<number>(DEADS.length).fill(0)];
  for (let i = 0; i < trees.length; i++) {
    let ty = trees[i]!.kind === 0 && roll(i, 8) < biome.keepPines ? CONIFER : BROAD;
    if (ty === BROAD && trees[i]!.planter === undefined && roll(i, 9) < biome.dead) ty = DEAD;
    const v = ty === CONIFER ? pickOdds(PINE_ODDS, roll(i, 0)) : ty === BROAD ? pickOdds(BROAD_ODDS, roll(i, 0)) : Math.floor(roll(i, 0) * DEADS.length);
    type[i] = ty;
    variant[i] = v;
    counts[ty]![v]!++;
  }

  const trunks = makeMesh(trunkGeometry(), material, trees.length, 'tree-trunks');
  const blobs = new THREE.InstancedMesh(blobGeometry(), shadow, trees.length);
  blobs.name = 'tree-shadows';
  blobs.castShadow = false;
  blobs.receiveShadow = false;
  blobs.matrixAutoUpdate = false;
  blobs.renderOrder = -1;
  const crowns: (THREE.InstancedMesh | null)[][] = [
    PINES.map((cones, v) => (counts[CONIFER]![v]! > 0 ? makeMesh(pineGeometry(cones, seed + v * 613), material, counts[CONIFER]![v]!, `conifer-${v}`) : null)),
    BROADS.map((c, v) => (counts[BROAD]![v]! > 0 ? makeMesh(broadGeometry(c, seed + v * 7919, v === BIRCH), material, counts[BROAD]![v]!, `broadleaf-${v}`) : null)),
    DEADS.map((d, v) => (counts[DEAD]![v]! > 0 ? makeMesh(deadGeometry(d, seed + v * 4241), material, counts[DEAD]![v]!, `deadtree-${v}`) : null)),
  ];
  const fill = counts.map((c) => new Array<number>(c.length).fill(0));
  const crown: THREE.InstancedMesh[] = new Array(trees.length);
  const crownSlot = new Int32Array(trees.length);
  const trunkBase = new Float32Array(trees.length * 16);
  const crownBase = new Float32Array(trees.length * 16);
  const blobBase = new Float32Array(trees.length * 16);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'YXZ');
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const n = new THREE.Vector3();
  const c = new THREE.Color();
  const tint = (base: RGB, bright: number): THREE.Color => c.setRGB(base[0] * bright, base[1] * bright, base[2] * bright);
  const conifers = biome.conifers.map(lin);
  const odds = biome.leaves.map((leaf) => leaf[1]);

  for (let i = 0; i < trees.length; i++) {
    const t = trees[i]!;
    const ty = type[i]!;
    const sc = t.scale * (SIZE_MIN + SIZE_SPAN * roll(i, 7));
    const v = variant[i]!;
    const birch = ty === BROAD && v === BIRCH;
    const widen = 0.9 + 0.22 * roll(i, 1);
    e.set((roll(i, 2) - 0.5) * 2 * LEAN, t.rot, (roll(i, 3) - 0.5) * 2 * LEAN);
    q.setFromEuler(e);
    const ground = heightAt(map, t.x, t.z);
    p.set(t.x, ground - SINK, t.z);

    const tr = birch ? BIRCH_TRUNK : TRUNK[ty]!;
    s.set(tr.radius * sc * widen, tr.height * sc + SINK, tr.radius * sc * widen);
    trunks.setMatrixAt(i, m.compose(p, q, s));
    m.toArray(trunkBase, i * 16);
    const bark = birch ? BARK.birch : ty === CONIFER ? BARK.pine : ty === DEAD ? BARK.dead : BARK.broad;
    trunks.setColorAt(i, tint(bark, 0.85 + 0.3 * roll(i, 4)));

    // Contact shadow: lies on the ground, as wide as the crown.
    const reach = ty === CONIFER ? 2.2 : ty === DEAD ? 1.4 : BROADS[v]!.radius;
    const [nx, ny, nz] = normalAt(map, t.x, t.z);
    qb.setFromUnitVectors(up, n.set(nx, ny, nz).normalize());
    const br = reach * sc * widen * BLOB_SCALE;
    blobs.setMatrixAt(i, m.compose(p.set(t.x, ground + BLOB_LIFT, t.z), qb, s.set(br, 1, br)));
    m.toArray(blobBase, i * 16);
    p.set(t.x, ground - SINK, t.z);

    s.set(sc * widen, sc, sc * widen);
    m.compose(p, q, s);
    m.toArray(crownBase, i * 16);
    const patch = valueNoise(t.x / TONE_PATCH, t.z / TONE_PATCH, seed ^ 0x3b1d);
    const u = TONE_FOLLOW * patch + (1 - TONE_FOLLOW) * roll(i, 5);
    const bright = 0.9 + 0.2 * roll(i, 6);
    // Birches lean to the golden end of the leaf list.
    const leaf = ty === CONIFER ? conifers[Math.min(conifers.length - 1, Math.floor(u * conifers.length))]! : leafColour(biome, odds, birch ? 0.35 + 0.4 * u : u);
    const mesh = crowns[ty]![v]!;
    const k = fill[ty]![v]!;
    fill[ty]![v] = k + 1;
    mesh.setMatrixAt(k, m);
    // Cooler in sheltered hollows, warmer at forest edges and on ridges.
    const tone = Math.max(-1, Math.min(1, (ground - map.waterLevel - 6) * 0.045 + (patch - 0.5) * 0.95));
    tint(leaf, bright);
    c.r *= 1 + tone * 0.2;
    c.b *= 1 - tone * 0.22;
    mesh.setColorAt(k, c);
    crown[i] = mesh;
    crownSlot[i] = k;
  }

  const out: THREE.InstancedMesh[] = [blobs, trunks];
  for (const list of crowns) for (const mesh of list) if (mesh) out.push(mesh);
  for (const mesh of out) mesh.computeBoundingSphere();
  return { meshes: out, trunks, blobs, crown, crownSlot, trunkBase, crownBase, blobBase };
}

// The leafy bushes in the ground cover (bushes.ts) are built and shaded the same way as the crowns.
export { TreeGeo, leafShade, deepShade, ALPHA_TEST, CARD_SIZE, CARD_TILT, COVER_FN, MAP_FRAGMENT, DEPTH_MAP_FRAGMENT, NORMAL_FRAGMENT, THROUGH_FRAGMENT };
export type { Crown };
