// Terrain geometry (docs/TECH.md section 10). One non-indexed triangle soup from the 4 m height grid.
// Every corner carries its own data, so colours and light blend smoothly across the ground:
//   - a smooth normal from the height grid (steep faces keep part of their flat normal, so cliffs stay
//     faceted),
//   - a base colour (grass tones, riverbed, rock), the strategic map colour,
//   - softened kind weights (dirt, sand, forest) and a baked hollow shade, which the terrain material
//     (terrainMaterial.ts) turns into noise-broken patches in world space,
//   - a second byte set (feedback round 8): a soft rock weight (rock and cliff kinds), fallen leaf litter
//     under trees and the dry golden grass mask (dryGrassAt, which the ground cover reads too).
// Positions are exactly the sim's height grid triangles (heightAt), so units and buildings sit on them.
//
// Colours come from the map's biome (palette.ts): the temperate GROUND and MAP sets, or a biome's own (the
// Desert, play-test round 14, whose outer ground is laid as sand).
//
// Around the playable surface lies the outer ground: a grid whose rows and columns grow wider away from
// the map. It starts at the map edge heights (no seam) and eases into a gently rolling plain at baseY
// (the mean edge height), so the map does not end in a cliff. The big hills and mountains further out
// are the horizon ring (horizon.ts), which sits just under this plain.
//
// Each height-grid cell owns 6 vertices at a fixed place in the buffer (cell index x 6), so when the
// ground changes (the dam floods its valley, TECH 26.2) TerrainBuilder.rewrite redoes just the cells
// around the changed vertices in place and uploads that range.

import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import { heightAt } from '../../sim/map/heightfield';
import { TerrainKind, type MapData } from '../../sim/map/types';
import { fbm2, valueNoise } from './noise';
import { biomeOf, groundOf, kindMapColours, mapTonesOf, type GroundSet, type MapSet, type RGB } from './palette';

export interface TerrainGeometry {
  geometry: THREE.BufferGeometry;
  /** Vertices of the playable surface. They come first in the buffer (for overlays). */
  surfaceVertexCount: number;
  minHeight: number;
  maxHeight: number;
  /** Level of the outer ground past the blend band (m); it rolls a little (OUTER_ROLL) around it. */
  baseY: number;
}

/** The outer ground reaches this far past the map edge (m). */
const OUTER_REACH = 2500;
/** The outer plain sits at least this far above the water (m). */
const OUTER_ABOVE_WATER = 2;
/** Each outer ground row (and column) is this much wider than the one before. */
const OUTER_GROWTH = 1.3;
/** Over this distance (m) the outer ground eases from the map edge into the outer plain. */
const OUTER_BLEND = 90;
/** The plain rolls this much (m, either way) around baseY. Keep it under the horizon ring's sink. */
const OUTER_ROLL = 1.4;
/** Where the map edge is under water, the outer ground climbs to this far above it within BANK_RUN m. */
const BANK_LIFT = 0.6;
const BANK_RUN = 10;
/** Share of a face's own flat normal kept on steep faces (0 = fully smooth). */
const FACET_MAX = 0.75;
/** Faces flatter than FACET_FLAT (normal y) are fully smooth, faces steeper than FACET_STEEP keep FACET_MAX. */
const FACET_FLAT = 0.93;
const FACET_STEEP = 0.72;
/** Hollow shade: darkening per metre a vertex sits below its neighbours, and its limit. */
const AO_HOLLOW = 0.11;
const AO_HOLLOW_MAX = 0.3;
/** Ridge lift per metre a vertex sits above its neighbours, and its limit. */
const AO_RIDGE = 0.04;
const AO_RIDGE_MAX = 0.06;
/** Kind weight softening: share of the vertex's own weight (the rest is its 8 neighbours' mean). */
const BLUR_SELF = 0.4;
/** Leaf litter reaches this far (m) from a trunk; litter bins are this size (m). */
const LITTER_REACH = 6;
const LITTER_BIN = 8;
/** Dry golden grass patch size (m). */
const DRY_PATCH = 70;

// The split rule and the mesh height live in the sim so every module agrees on the ground.
import { splitBC } from '../../sim/map/heightfield';
export { splitBC };
/** Height of the rendered terrain triangles at (x, z). Same as the sim's heightAt. */
export { heightAt as meshHeightAt } from '../../sim/map/heightfield';

/**
 * Per-point data of a grid of terrain corners (the height grid, or the outer ground grid). Triangles
 * copy it into the vertex buffers.
 */
class PointTable {
  /** Position xyz. */
  readonly p: Float32Array;
  /** Smooth normal xyz. */
  readonly n: Float32Array;
  /** Close view base colour. */
  readonly c: Float32Array;
  /** Strategic map colour. */
  readonly m: Float32Array;
  /** Dirt, sand and forest weights, and the hollow shade (0.5 + shade - 1), as bytes. */
  readonly g: Uint8Array;
  /** Rock weight, leaf litter, dry grass mask and a spare byte. */
  readonly g2: Uint8Array;

  constructor(count: number) {
    this.p = new Float32Array(count * 3);
    this.n = new Float32Array(count * 3);
    this.c = new Float32Array(count * 3);
    this.m = new Float32Array(count * 3);
    this.g = new Uint8Array(count * 4);
    this.g2 = new Uint8Array(count * 4);
  }
}

const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));

/** Writes triangles from point tables into preallocated vertex buffers. */
class VertexWriter {
  readonly pos: Float32Array;
  readonly nor: Float32Array;
  readonly col: Float32Array;
  readonly map: Float32Array;
  readonly gnd: Uint8Array;
  readonly gnd2: Uint8Array;
  /** Next vertex. */
  private v = 0;

  constructor(vertexCount: number) {
    this.pos = new Float32Array(vertexCount * 3);
    this.nor = new Float32Array(vertexCount * 3);
    this.col = new Float32Array(vertexCount * 3);
    this.map = new Float32Array(vertexCount * 3);
    this.gnd = new Uint8Array(vertexCount * 4);
    this.gnd2 = new Uint8Array(vertexCount * 4);
  }

  get vertexCount(): number {
    return this.v;
  }

  /** Continue writing at vertex `v`. */
  seek(v: number): void {
    this.v = v;
  }

  /** One triangle of points a, b, c of table t, wound to face up. Steep faces keep part of their flat normal. */
  tri(t: PointTable, a: number, b: number, c: number): void {
    const p = t.p;
    const a3 = a * 3;
    const b3 = b * 3;
    const c3 = c * 3;
    const ux = p[b3]! - p[a3]!;
    const uy = p[b3 + 1]! - p[a3 + 1]!;
    const uz = p[b3 + 2]! - p[a3 + 2]!;
    const vx = p[c3]! - p[a3]!;
    const vy = p[c3 + 1]! - p[a3 + 1]!;
    const vz = p[c3 + 2]! - p[a3 + 2]!;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    let second = b;
    let third = c;
    if (ny < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
      second = c;
      third = b;
    }
    const f = smoothstep(FACET_FLAT, FACET_STEEP, ny) * FACET_MAX;
    this.put(t, a, nx, ny, nz, f);
    this.put(t, second, nx, ny, nz, f);
    this.put(t, third, nx, ny, nz, f);
  }

  private put(t: PointTable, i: number, fx: number, fy: number, fz: number, f: number): void {
    const o = this.v * 3;
    const i3 = i * 3;
    const tn = t.n;
    let nx = tn[i3]! + (fx - tn[i3]!) * f;
    let ny = tn[i3 + 1]! + (fy - tn[i3 + 1]!) * f;
    let nz = tn[i3 + 2]! + (fz - tn[i3 + 2]!) * f;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    for (let k = 0; k < 3; k++) {
      this.pos[o + k] = t.p[i3 + k]!;
      this.col[o + k] = t.c[i3 + k]!;
      this.map[o + k] = t.m[i3 + k]!;
    }
    this.nor[o] = nx;
    this.nor[o + 1] = ny;
    this.nor[o + 2] = nz;
    const o4 = this.v * 4;
    const i4 = i * 4;
    for (let k = 0; k < 4; k++) {
      this.gnd[o4 + k] = t.g[i4 + k]!;
      this.gnd2[o4 + k] = t.g2[i4 + k]!;
    }
    this.v++;
  }
}

const setRGB = (out: Float32Array, i: number, c: RGB): void => {
  out[i] = c[0];
  out[i + 1] = c[1];
  out[i + 2] = c[2];
};

const mixRGB = (out: Float32Array, i: number, a: RGB, b: RGB, t: number): void => {
  out[i] = a[0] + (b[0] - a[0]) * t;
  out[i + 1] = a[1] + (b[1] - a[1]) * t;
  out[i + 2] = a[2] + (b[2] - a[2]) * t;
};

/** Grass base colour at (x, z): a gentle broad lean to the drier tone. The patches come from the material. */
function grassAt(out: Float32Array, o: number, x: number, z: number, seed: number, ground: GroundSet): void {
  mixRGB(out, o, ground.grassLush, ground.grassDry, smoothstep(0.4, 0.85, fbm2(x / 60, z / 60, seed)) * 0.5);
}

/** Seed of the dry grass mask of a map. */
const drySeed = (map: MapData): number => Math.imul(map.seed, 0x2c1b3c6d) ^ 0x51f3;

/**
 * Dry golden grass mask at (x, z), 0..1: large soft patches, more of them on drier biomes, none right at
 * the water. Render only; the ground cover reads it to put golden tufts in the same patches.
 */
export function dryGrassAt(map: MapData, x: number, z: number): number {
  const amount = biomeOf(map.kind).dry;
  if (amount <= 0) return 0;
  const n = fbm2(x / DRY_PATCH, z / DRY_PATCH, drySeed(map));
  const lo = 0.66 - 0.2 * amount;
  const v = smoothstep(lo, lo + 0.2, n);
  const xc = Math.min(Math.max(x, 0), map.width);
  const zc = Math.min(Math.max(z, 0), map.depth);
  const above = heightAt(map, xc, zc) - map.waterLevel;
  return v * smoothstep(0.6, 3, above);
}

/** Raw dirt, sand, forest and rock weights of a terrain kind. */
const KIND_WEIGHTS: readonly (readonly [number, number, number, number])[] = (() => {
  const out: [number, number, number, number][] = [];
  for (let k = 0; k < 8; k++) out[k] = [0, 0, 0, 0];
  out[TerrainKind.Dirt] = [1, 0, 0, 0];
  out[TerrainKind.Sand] = [0, 1, 0, 0];
  out[TerrainKind.Shallow] = [0, 0.6, 0, 0];
  out[TerrainKind.Forest] = [0, 0, 1, 0];
  out[TerrainKind.Rock] = [0, 0, 0, 1];
  out[TerrainKind.Cliff] = [0, 0, 0, 1];
  return out;
})();

/** Vertex attributes of the terrain, in buffer order. */
const ATTRIBUTES = ['position', 'normal', 'color', 'mapColor', 'terrGround', 'terrGround2'] as const;

/** Outer ground grid positions along one axis: growing steps before 0, the map grid, growing steps past `len`. */
function outerAxis(cells: number, res: number): { at: Float64Array; outer: number } {
  const steps: number[] = [];
  let d = 0;
  let s = res;
  while (d < OUTER_REACH) {
    d = Math.min(OUTER_REACH, d + s);
    steps.push(d);
    s *= OUTER_GROWTH;
  }
  const n = steps.length;
  const at = new Float64Array(cells + 1 + 2 * n);
  for (let k = 0; k < n; k++) at[k] = -steps[n - 1 - k]!;
  for (let k = 0; k <= cells; k++) at[n + k] = k * res;
  const len = cells * res;
  for (let k = 0; k < n; k++) at[n + cells + 1 + k] = len + steps[k]!;
  return { at, outer: n };
}

/**
 * Builds the terrain buffers once, and rewrites the cells around changed height-grid vertices in place.
 * The height range, outer plain level and noise seed stay those of the first build, so
 * untouched cells keep their colours.
 */
export class TerrainBuilder {
  readonly map: MapData;
  readonly minHeight: number;
  readonly maxHeight: number;
  /** Level of the outer plain (m). */
  readonly baseY: number;
  /** Vertices of the playable surface (they come first in the buffer). */
  readonly surfaceVertexCount: number;
  private readonly seed: number;
  /** The biome's colours: close view, strategic, strategic per terrain kind; and whether the outer ground is sand. */
  private readonly ground: GroundSet;
  private readonly tones: MapSet;
  private readonly kindMap: readonly RGB[];
  private readonly outerSand: boolean;
  private readonly w: VertexWriter;
  /** Height-grid corners. */
  private readonly grid: PointTable;
  /** Outer ground corners, and their grid positions. */
  private readonly outer: PointTable;
  private readonly xs: Float64Array;
  private readonly zs: Float64Array;
  /** Outer rows (and columns) on each side of the map. */
  private readonly outerX: number;
  private readonly outerZ: number;
  /** Cells to rewrite, by cell index, and height-grid vertices to repaint (made on the first rewrite). */
  private mark: Uint8Array | null = null;
  private vmark: Uint8Array | null = null;
  /** Scratch for samples of the height-grid table. */
  private readonly s = new Float32Array(18);
  /** Trees binned by LITTER_BIN cells (leaf litter): bin starts and tree indices. */
  private readonly litterStart: Int32Array;
  private readonly litterList: Int32Array;
  private readonly litterW: number;

  constructor(map: MapData) {
    const { hw, hd, heights, waterLevel, heightRes: res } = map;
    this.map = map;
    this.seed = Math.imul(map.seed, 0x2c1b3c6d) ^ 0x7a3f;
    this.ground = groundOf(map.kind);
    this.tones = mapTonesOf(map.kind);
    this.kindMap = kindMapColours(this.tones);
    this.outerSand = biomeOf(map.kind).outerSand === true;
    let minH = Infinity;
    let maxH = -Infinity;
    for (let i = 0; i < heights.length; i++) {
      const h = heights[i]!;
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
    if (!Number.isFinite(minH)) minH = maxH = 0;
    this.minHeight = minH;
    this.maxHeight = maxH;

    let edgeSum = 0;
    let edgeN = 0;
    for (let ix = 0; ix < hw; ix++) {
      edgeSum += heights[ix]! + heights[(hd - 1) * hw + ix]!;
      edgeN += 2;
    }
    for (let iz = 0; iz < hd; iz++) {
      edgeSum += heights[iz * hw]! + heights[iz * hw + hw - 1]!;
      edgeN += 2;
    }
    this.baseY = Math.max(edgeN > 0 ? edgeSum / edgeN : 0, waterLevel + OUTER_ABOVE_WATER);

    const ax = outerAxis(hw - 1, res);
    const az = outerAxis(hd - 1, res);
    this.xs = ax.at;
    this.zs = az.at;
    this.outerX = ax.outer;
    this.outerZ = az.outer;
    const nx = this.xs.length;
    const nz = this.zs.length;

    const surfaceVerts = (hw - 1) * (hd - 1) * 6;
    const outerVerts = ((nx - 1) * (nz - 1) - (hw - 1) * (hd - 1)) * 6;
    this.surfaceVertexCount = surfaceVerts;
    this.w = new VertexWriter(surfaceVerts + outerVerts);
    this.grid = new PointTable(hw * hd);
    this.outer = new PointTable(nx * nz);
    // Trees into bins for the leaf litter.
    const lw = Math.ceil(map.width / LITTER_BIN) + 1;
    const ld = Math.ceil(map.depth / LITTER_BIN) + 1;
    const binOf = (x: number, z: number): number =>
      Math.min(ld - 1, Math.max(0, Math.floor(z / LITTER_BIN))) * lw + Math.min(lw - 1, Math.max(0, Math.floor(x / LITTER_BIN)));
    const start = new Int32Array(lw * ld + 1);
    for (const t of map.trees) start[binOf(t.x, t.z) + 1]!++;
    for (let b = 0; b < lw * ld; b++) start[b + 1]! += start[b]!;
    const list = new Int32Array(map.trees.length);
    const at = start.slice(0, lw * ld);
    map.trees.forEach((t, i) => {
      list[at[binOf(t.x, t.z)]!++] = i;
    });
    this.litterStart = start;
    this.litterList = list;
    this.litterW = lw;
    for (let i = 0; i < hw * hd; i++) this.paintPoint(i);
  }

  /** Write every cell and the outer ground, and wrap the buffers in a geometry. */
  build(): TerrainGeometry {
    const { hw, hd } = this.map;
    for (let iz = 0; iz < hd - 1; iz++) for (let ix = 0; ix < hw - 1; ix++) this.cell(ix, iz);
    this.outerGround();
    const w = this.w;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(w.pos, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(w.nor, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(w.col, 3));
    geometry.setAttribute('mapColor', new THREE.BufferAttribute(w.map, 3));
    geometry.setAttribute('terrGround', new THREE.BufferAttribute(w.gnd, 4, true));
    geometry.setAttribute('terrGround2', new THREE.BufferAttribute(w.gnd2, 4, true));
    geometry.computeBoundingSphere();
    return {
      geometry,
      surfaceVertexCount: this.surfaceVertexCount,
      minHeight: this.minHeight,
      maxHeight: this.maxHeight,
      baseY: this.baseY,
    };
  }

  /**
   * Heights or kinds of these height-grid vertices changed: repaint them and their neighbours (normals,
   * shade and soft kind weights reach one vertex out), rewrite every cell that touches one (and the
   * outer ground when one is on the map edge) in the geometry from build(), and upload just that range.
   * Returns how many vertices of the buffer were rewritten.
   */
  rewrite(geometry: THREE.BufferGeometry, vertices: ArrayLike<number>): number {
    const { hw, hd } = this.map;
    const cw = hw - 1;
    const ch = hd - 1;
    if (this.mark === null) this.mark = new Uint8Array(cw * ch);
    if (this.vmark === null) this.vmark = new Uint8Array(hw * hd);
    const mark = this.mark;
    const vmark = this.vmark;
    // Changed vertices and their ring of neighbours.
    const touched: number[] = [];
    for (let k = 0; k < vertices.length; k++) {
      const v = vertices[k]!;
      if (!(v >= 0 && v < hw * hd)) continue;
      const ix = v % hw;
      const iz = (v / hw) | 0;
      for (let z = Math.max(0, iz - 1); z <= Math.min(hd - 1, iz + 1); z++) {
        for (let x = Math.max(0, ix - 1); x <= Math.min(hw - 1, ix + 1); x++) {
          const u = z * hw + x;
          if (vmark[u] === 1) continue;
          vmark[u] = 1;
          touched.push(u);
        }
      }
    }
    let first = Infinity;
    let last = -1;
    let edge = false;
    for (const v of touched) {
      vmark[v] = 0;
      this.paintPoint(v);
      const ix = v % hw;
      const iz = (v / hw) | 0;
      if (ix === 0 || iz === 0 || ix === hw - 1 || iz === hd - 1) edge = true;
      for (let cz = iz - 1; cz <= iz; cz++) {
        if (cz < 0 || cz >= ch) continue;
        for (let cx = ix - 1; cx <= ix; cx++) {
          if (cx < 0 || cx >= cw) continue;
          const c = cz * cw + cx;
          mark[c] = 1;
          if (c < first) first = c;
          if (c > last) last = c;
        }
      }
    }
    if (last < 0) return 0;
    for (let c = first; c <= last; c++) {
      if (mark[c] === 0) continue;
      mark[c] = 0;
      this.cell(c % cw, (c / cw) | 0);
    }
    const start = first * 6;
    let end = (last + 1) * 6;
    if (edge) {
      this.outerGround();
      end = this.w.vertexCount;
    }
    for (const name of ATTRIBUTES) {
      const attr = geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
      if (!attr) continue;
      attr.clearUpdateRanges();
      attr.addUpdateRange(start * attr.itemSize, (end - start) * attr.itemSize);
      attr.needsUpdate = true;
    }
    // Interior cells retain their x/z coordinates. Expand around just the
    // changed corners instead of rescanning the whole playable mesh and
    // apron twice for a local vertical displacement.
    const bounds = geometry.boundingSphere;
    if (edge || bounds === null) geometry.computeBoundingSphere();
    else {
      const p = this.grid.p;
      const c = bounds.center;
      let r2 = bounds.radius * bounds.radius;
      for (const v of touched) {
        const j = v * 3;
        r2 = Math.max(r2, (p[j]! - c.x) ** 2 + (p[j + 1]! - c.y) ** 2 + (p[j + 2]! - c.z) ** 2);
      }
      bounds.radius = Math.sqrt(r2);
    }
    return end - start;
  }

  /** The 2 faces of cell (ix, iz) at their fixed place in the buffer. */
  private cell(ix: number, iz: number): void {
    const hw = this.map.hw;
    const heights = this.map.heights;
    const c = iz * (hw - 1) + ix;
    this.w.seek(c * 6);
    const a = iz * hw + ix;
    const b = a + 1;
    const cc = a + hw;
    const d = cc + 1;
    const t = this.grid;
    if (splitBC(heights[a]!, heights[b]!, heights[cc]!, heights[d]!)) {
      this.w.tri(t, a, cc, b);
      this.w.tri(t, b, cc, d);
    } else {
      this.w.tri(t, a, cc, d);
      this.w.tri(t, a, d, b);
    }
  }

  /** Position, smooth normal, colours, soft kind weights and hollow shade of height-grid vertex `i`. */
  private paintPoint(i: number): void {
    const { hw, hd, heightRes: res, heights, kinds } = this.map;
    const t = this.grid;
    const o = i * 3;
    const ix = i % hw;
    const iz = (i / hw) | 0;
    const x = ix * res;
    const z = iz * res;
    const h = heights[i]!;
    t.p[o] = x;
    t.p[o + 1] = h;
    t.p[o + 2] = z;

    const xl = Math.max(0, ix - 1);
    const xr = Math.min(hw - 1, ix + 1);
    const zu = Math.max(0, iz - 1);
    const zd = Math.min(hd - 1, iz + 1);
    const dx = xr > xl ? (heights[iz * hw + xr]! - heights[iz * hw + xl]!) / ((xr - xl) * res) : 0;
    const dz = zd > zu ? (heights[zd * hw + ix]! - heights[zu * hw + ix]!) / ((zd - zu) * res) : 0;
    const nl = Math.hypot(dx, 1, dz);
    t.n[o] = -dx / nl;
    t.n[o + 1] = 1 / nl;
    t.n[o + 2] = -dz / nl;

    // Neighbour means: height (hollow or ridge) and kind weights (soft edges).
    let sumH = 0;
    let n = 0;
    let wd = 0;
    let ws = 0;
    let wf = 0;
    let wr = 0;
    for (let z = zu; z <= zd; z++) {
      for (let xx = xl; xx <= xr; xx++) {
        const j = z * hw + xx;
        if (j === i) continue;
        sumH += heights[j]!;
        const kw = KIND_WEIGHTS[kinds[j]!] ?? KIND_WEIGHTS[0]!;
        wd += kw[0];
        ws += kw[1];
        wf += kw[2];
        wr += kw[3];
        n++;
      }
    }
    const kind = kinds[i]!;
    const own = KIND_WEIGHTS[kind] ?? KIND_WEIGHTS[0]!;
    const inv = n > 0 ? 1 / n : 0;
    const rest = 1 - BLUR_SELF;
    const g4 = i * 4;
    t.g[g4] = byte(own[0] * BLUR_SELF + wd * inv * rest);
    t.g[g4 + 1] = byte(own[1] * BLUR_SELF + ws * inv * rest);
    t.g[g4 + 2] = byte(own[2] * BLUR_SELF + wf * inv * rest);
    const hollow = n > 0 ? sumH * inv - h : 0;
    const shade = hollow > 0 ? 1 - Math.min(hollow * AO_HOLLOW, AO_HOLLOW_MAX) : 1 + Math.min(-hollow * AO_RIDGE, AO_RIDGE_MAX);
    t.g[g4 + 3] = byte(shade - 0.5);
    t.g2[g4] = byte(own[3] * BLUR_SELF + wr * inv * rest);
    t.g2[g4 + 1] = byte(this.litterAt(x, z));
    t.g2[g4 + 2] = byte(dryGrassAt(this.map, x, z));
    t.g2[g4 + 3] = 0;

    switch (kind) {
      case TerrainKind.Rock:
        setRGB(t.c, o, this.ground.rock);
        break;
      case TerrainKind.Cliff:
        setRGB(t.c, o, this.ground.cliff);
        break;
      case TerrainKind.Shallow:
        setRGB(t.c, o, this.ground.bedShallow);
        break;
      case TerrainKind.Deep:
        setRGB(t.c, o, this.ground.bedDeep);
        break;
      default:
        // On a sandy biome dirt and sand lie on sand, so no green shows at their soft edges (play-test round 14).
        if (this.outerSand && (kind === TerrainKind.Dirt || kind === TerrainKind.Sand)) {
          mixRGB(t.c, o, this.ground.sand, this.ground.sandAlt, smoothstep(0.4, 0.85, fbm2(x / 60, z / 60, this.seed)));
        } else grassAt(t.c, o, x, z, this.seed, this.ground);
    }

    // Map colour: the kind's flat colour (grass under dirt, sand and forest, which the material lays on
    // with the same soft edges as the close view; sand under dirt and sand on a sandy biome), rock on
    // steep ground, a little lighter up high.
    const layered = kind === TerrainKind.Dirt || kind === TerrainKind.Sand || kind === TerrainKind.Forest;
    const under = this.outerSand && kind !== TerrainKind.Forest ? (this.kindMap[TerrainKind.Sand] ?? this.tones.grass) : this.tones.grass;
    setRGB(t.m, o, layered ? under : (this.kindMap[kind] ?? this.tones.grass));
    const steep = smoothstep(0.88, 0.7, t.n[o + 1]!);
    const lift = this.maxHeight - this.minHeight > 1 ? 0.9 + 0.2 * smoothstep(this.minHeight, this.maxHeight, h) : 1;
    for (let k = 0; k < 3; k++) t.m[o + k] = (t.m[o + k]! + (this.tones.rock[k]! - t.m[o + k]!) * steep) * lift;
  }

  /**
   * Bilinear sample of the height grid at (x, z) inside the map: height, normal, base colour, map colour
   * and the 4 ground bytes (as 0..1) into this.s. On a grid vertex it is that vertex exactly.
   */
  private sampleGrid(x: number, z: number): Float32Array {
    const { hw, hd, heightRes: res, heights } = this.map;
    const t = this.grid;
    const s = this.s;
    const gx = Math.min(Math.max(x / res, 0), hw - 1);
    const gz = Math.min(Math.max(z / res, 0), hd - 1);
    const ix = Math.min(Math.floor(gx), Math.max(0, hw - 2));
    const iz = Math.min(Math.floor(gz), Math.max(0, hd - 2));
    const fx = gx - ix;
    const fz = gz - iz;
    const a = iz * hw + ix;
    const b = Math.min(a + 1, hw * hd - 1);
    const c = Math.min(a + hw, hw * hd - 1);
    const d = Math.min(c + 1, hw * hd - 1);
    const wa = (1 - fx) * (1 - fz);
    const wb = fx * (1 - fz);
    const wc = (1 - fx) * fz;
    const wd = fx * fz;
    s[0] = heights[a]! * wa + heights[b]! * wb + heights[c]! * wc + heights[d]! * wd;
    for (let k = 0; k < 3; k++) {
      s[1 + k] = t.n[a * 3 + k]! * wa + t.n[b * 3 + k]! * wb + t.n[c * 3 + k]! * wc + t.n[d * 3 + k]! * wd;
      s[4 + k] = t.c[a * 3 + k]! * wa + t.c[b * 3 + k]! * wb + t.c[c * 3 + k]! * wc + t.c[d * 3 + k]! * wd;
      s[7 + k] = t.m[a * 3 + k]! * wa + t.m[b * 3 + k]! * wb + t.m[c * 3 + k]! * wc + t.m[d * 3 + k]! * wd;
    }
    for (let k = 0; k < 4; k++) {
      s[10 + k] = (t.g[a * 4 + k]! * wa + t.g[b * 4 + k]! * wb + t.g[c * 4 + k]! * wc + t.g[d * 4 + k]! * wd) / 255;
      s[14 + k] = (t.g2[a * 4 + k]! * wa + t.g2[b * 4 + k]! * wb + t.g2[c * 4 + k]! * wc + t.g2[d * 4 + k]! * wd) / 255;
    }
    return s;
  }

  /** Leaf litter at (x, z), 0..1: more under and near trunks, overlapping under groves. */
  private litterAt(x: number, z: number): number {
    const start = this.litterStart;
    const list = this.litterList;
    const lw = this.litterW;
    const ld = (start.length - 1) / lw;
    const trees = this.map.trees;
    const bx = Math.floor(x / LITTER_BIN);
    const bz = Math.floor(z / LITTER_BIN);
    let sum = 0;
    for (let j = Math.max(0, bz - 1); j <= Math.min(ld - 1, bz + 1); j++) {
      for (let i = Math.max(0, bx - 1); i <= Math.min(lw - 1, bx + 1); i++) {
        const b = j * lw + i;
        for (let k = start[b]!; k < start[b + 1]!; k++) {
          const t = trees[list[k]!]!;
          const d = Math.hypot(t.x - x, t.z - z);
          if (d < LITTER_REACH) sum += 1 - d / LITTER_REACH;
        }
      }
    }
    return Math.min(1, sum * 0.75);
  }

  /** Outer ground height at (x, z): the map edge height easing into the rolling outer plain. */
  private outerHeight(x: number, z: number): number {
    const { hw, hd, heightRes: res, waterLevel } = this.map;
    const width = (hw - 1) * res;
    const depth = (hd - 1) * res;
    const cx = Math.min(Math.max(x, 0), width);
    const cz = Math.min(Math.max(z, 0), depth);
    const d = Math.hypot(x - cx, z - cz);
    const eh = this.sampleGrid(cx, cz)[0]!;
    if (d === 0) return eh;
    const plain = this.baseY + (fbm2(x / 120, z / 120, this.seed + 11) - 0.5) * 2 * OUTER_ROLL;
    let y = eh + (plain - eh) * smoothstep(0, OUTER_BLEND, d);
    if (eh < waterLevel + BANK_LIFT) y = Math.max(y, eh + (waterLevel + BANK_LIFT - eh) * smoothstep(0, BANK_RUN, d));
    return y;
  }

  /** Corner (x, z) of the outer ground into point `i` of the outer table. */
  private paintOuter(i: number, x: number, z: number): void {
    const { hw, hd, heightRes: res } = this.map;
    const t = this.outer;
    const o = i * 3;
    const width = (hw - 1) * res;
    const depth = (hd - 1) * res;
    const cx = Math.min(Math.max(x, 0), width);
    const cz = Math.min(Math.max(z, 0), depth);
    const d = Math.hypot(x - cx, z - cz);
    const y = this.outerHeight(x, z);
    t.p[o] = x;
    t.p[o + 1] = y;
    t.p[o + 2] = z;

    // Slope and hollows from nearby heights; the step grows with the cell size out there.
    const e = Math.max(3, d * 0.08);
    const hl = this.outerHeight(x - e, z);
    const hr = this.outerHeight(x + e, z);
    const hu = this.outerHeight(x, z - e);
    const hdn = this.outerHeight(x, z + e);
    const dx = (hr - hl) / (2 * e);
    const dz = (hdn - hu) / (2 * e);
    const nl = Math.hypot(dx, 1, dz);
    const hollow = (hl + hr + hu + hdn) * 0.25 - y;
    const shade = hollow > 0 ? 1 - Math.min(hollow * AO_HOLLOW * 0.5, AO_HOLLOW_MAX) : 1 + Math.min(-hollow * AO_RIDGE, AO_RIDGE_MAX);

    // The map edge's own data, eased into the outer look.
    const s = this.sampleGrid(cx, cz);
    const k = smoothstep(0, OUTER_BLEND * 0.6, d);
    const ks = smoothstep(0, 30, d);
    let snx = s[1]!;
    let sny = s[2]!;
    let snz = s[3]!;
    const sl = Math.hypot(snx, sny, snz) || 1;
    snx /= sl;
    sny /= sl;
    snz /= sl;
    let nx = snx + (-dx / nl - snx) * ks;
    let ny = sny + (1 / nl - sny) * ks;
    let nz = snz + (-dz / nl - snz) * ks;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    t.n[o] = nx;
    t.n[o + 1] = ny;
    t.n[o + 2] = nz;

    // Close colour: grass with broad deeper patches (sand and its darker tone on a sandy biome), fading to
    // the muted outer tone with distance.
    const gr = this.ground;
    if (this.outerSand) mixRGB(t.c, o, gr.sand, gr.sandAlt, smoothstep(0.4, 0.85, fbm2(x / 60, z / 60, this.seed)));
    else grassAt(t.c, o, x, z, this.seed, gr);
    const deep = smoothstep(0.45, 0.75, valueNoise(x / 140, z / 140, this.seed + 13)) * 0.6;
    const deepTone = this.outerSand ? gr.sandAlt : gr.grassDeep;
    for (let q = 0; q < 3; q++) t.c[o + q] = t.c[o + q]! + (deepTone[q]! - t.c[o + q]!) * deep;
    const mute = smoothstep(60, 900, d) * 0.55;
    const outer = gr.outer;
    for (let q = 0; q < 3; q++) {
      const far = t.c[o + q]! + (outer[q]! - t.c[o + q]!) * mute;
      t.c[o + q] = s[4 + q]! + (far - s[4 + q]!) * k;
    }
    // Map colour: the outer frame tone, a touch lighter on rises.
    const mLift = 0.95 + 0.08 * smoothstep(this.baseY - OUTER_ROLL, this.baseY + OUTER_ROLL, y);
    for (let q = 0; q < 3; q++) {
      const far = this.tones.outer[q]! * mLift;
      t.m[o + q] = s[7 + q]! + (far - s[7 + q]!) * smoothstep(0, 40, d);
    }
    // Weights: the map edge's own, fading out (sand fading in on a sandy biome).
    const g4 = i * 4;
    t.g[g4] = byte(s[10]! * (1 - k));
    t.g[g4 + 1] = byte(this.outerSand ? s[11]! + (1 - s[11]!) * k : s[11]! * (1 - k));
    t.g[g4 + 2] = byte(s[12]! * (1 - k));
    const edgeShade = s[13]! + 0.5;
    t.g[g4 + 3] = byte(edgeShade + (shade - edgeShade) * ks - 0.5);
    t.g2[g4] = byte(s[14]! * (1 - k));
    t.g2[g4 + 1] = byte(s[15]! * (1 - k));
    t.g2[g4 + 2] = byte(s[16]! + (dryGrassAt(this.map, x, z) * (1 - mute) - s[16]!) * ks);
    t.g2[g4 + 3] = 0;
  }

  /** The outer ground: every grid cell around the map, after the surface cells. */
  private outerGround(): void {
    const { hw, hd } = this.map;
    const xs = this.xs;
    const zs = this.zs;
    const nx = xs.length;
    const nz = zs.length;
    const x0 = this.outerX;
    const z0 = this.outerZ;
    const x1 = x0 + hw - 1;
    const z1 = z0 + hd - 1;
    // Corners on or outside the map edge.
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        if (i > x0 && i < x1 && j > z0 && j < z1) continue;
        this.paintOuter(j * nx + i, xs[i]!, zs[j]!);
      }
    }
    const w = this.w;
    const t = this.outer;
    const heights = t.p;
    w.seek(this.surfaceVertexCount);
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        if (i >= x0 && i < x1 && j >= z0 && j < z1) continue;
        const a = j * nx + i;
        const b = a + 1;
        const c = a + nx;
        const d = c + 1;
        if (splitBC(heights[a * 3 + 1]!, heights[b * 3 + 1]!, heights[c * 3 + 1]!, heights[d * 3 + 1]!)) {
          w.tri(t, a, c, b);
          w.tri(t, b, c, d);
        } else {
          w.tri(t, a, c, d);
          w.tri(t, a, d, b);
        }
      }
    }
  }
}

export function buildTerrainGeometry(map: MapData): TerrainGeometry {
  return new TerrainBuilder(map).build();
}
