// Rare site props baked onto the terrain (docs/TECH.md section 31): every site's prop is copied into one
// merged, flat-shaded geometry in world space, each ground item standing on the ground under it (point,
// span or drape, see RareMesher), so one draw (and its shadow pass) shows them all. The sites the
// viewer has explored are picked by rewriting the index buffer (only when that set changes); the
// ground can be baked again in place when the sim changes the heights (the dam's flood).

import * as THREE from 'three';
import { heightAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';
import type { RareModel } from './kit';
import { Follow, GLINT_STRIDE, ITEM_STRIDE } from './RareMesher';

/** Where one site's prop stands: centre, facing (cos, sin) and its model. */
export interface RarePlacement {
  readonly x: number;
  readonly z: number;
  readonly cos: number;
  readonly sin: number;
  readonly model: RareModel;
}

export class RareBake {
  readonly geometry = new THREE.BufferGeometry();
  /** Per site: first vertex and end vertex in the merged buffers. */
  readonly starts: Int32Array;
  readonly ends: Int32Array;
  /** Per site: first glint and end glint; glint world positions (x, y, z each). */
  readonly glintStarts: Int32Array;
  readonly glintEnds: Int32Array;
  readonly glints: Float32Array;
  /** Vertices drawn (the shown sites'). */
  drawn = 0;

  private readonly places: readonly RarePlacement[];
  private readonly pos: Float32Array;
  private readonly nor: Float32Array;
  private readonly index: Uint32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly norAttr: THREE.BufferAttribute;
  private readonly indexAttr: THREE.BufferAttribute;

  constructor(map: MapData, places: readonly RarePlacement[]) {
    this.places = places;
    const n = places.length;
    this.starts = new Int32Array(n);
    this.ends = new Int32Array(n);
    this.glintStarts = new Int32Array(n);
    this.glintEnds = new Int32Array(n);
    let total = 0;
    let glints = 0;
    for (let k = 0; k < n; k++) {
      const md = places[k]!.model;
      this.starts[k] = total;
      total += md.vertices;
      this.ends[k] = total;
      this.glintStarts[k] = glints;
      glints += md.glints.length / GLINT_STRIDE;
      this.glintEnds[k] = glints;
    }
    this.glints = new Float32Array(glints * 3);
    this.pos = new Float32Array(total * 3);
    this.nor = new Float32Array(total * 3);
    const col = new Float32Array(total * 3);
    const info = new Float32Array(total * 3);
    const depth = new Uint8Array(total);
    for (let k = 0; k < n; k++) {
      const md = places[k]!.model;
      col.set(md.colors, this.starts[k]! * 3);
      info.set(md.info, this.starts[k]! * 3);
      depth.set(md.depth, this.starts[k]!);
    }
    this.index = new Uint32Array(Math.max(1, total));
    const g = this.geometry;
    g.name = 'rares:props';
    this.posAttr = new THREE.BufferAttribute(this.pos, 3);
    this.norAttr = new THREE.BufferAttribute(this.nor, 3);
    this.indexAttr = new THREE.BufferAttribute(this.index, 1);
    g.setAttribute('position', this.posAttr);
    g.setAttribute('normal', this.norAttr);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('bInfo', new THREE.BufferAttribute(info, 3));
    g.setAttribute('bDepth', new THREE.BufferAttribute(depth, 1));
    g.setIndex(this.indexAttr);
    g.setDrawRange(0, 0);
    this.bake(map);
  }

  /** Stand every site on the ground as it is now (positions, normals, glints and bounds). */
  bake(map: MapData): void {
    for (let k = 0; k < this.places.length; k++) this.bakeSite(map, k);
    this.posAttr.needsUpdate = true;
    this.norAttr.needsUpdate = true;
    this.geometry.computeBoundingSphere();
  }

  /** Show the sites flagged in `show` (by site index); returns the vertices drawn. */
  show(show: ArrayLike<boolean>): number {
    const idx = this.index;
    let o = 0;
    for (let k = 0; k < this.places.length; k++) {
      if (!show[k]) continue;
      const e = this.ends[k]!;
      for (let v = this.starts[k]!; v < e; v++) idx[o++] = v;
    }
    this.drawn = o;
    this.geometry.setDrawRange(0, o);
    const a = this.indexAttr;
    a.clearUpdateRanges();
    if (o > 0) {
      a.addUpdateRange(0, o);
      a.needsUpdate = true;
    }
    return o;
  }

  dispose(): void {
    this.geometry.dispose();
  }

  /** One site: world positions with each item on the ground, flat normals, glints. */
  private bakeSite(map: MapData, k: number): void {
    const p = this.places[k]!;
    const md = p.model;
    const src = md.positions;
    const items = md.items;
    const out = this.pos;
    const c = p.cos;
    const s = p.sin;
    const x0 = p.x;
    const z0 = p.z;
    const base = this.starts[k]! * 3;
    const centre = heightAt(map, x0, z0);
    const nv = md.vertices;
    let v = 0;
    let it = 0;
    while (v < nv) {
      const has = it < items.length;
      const first = has ? items[it]! : nv;
      // Vertices outside every item stand on the ground at the centre.
      for (; v < first; v++) {
        const i = v * 3;
        const lx = src[i]!;
        const lz = src[i + 2]!;
        out[base + i] = x0 + c * lx + s * lz;
        out[base + i + 1] = src[i + 1]! + centre;
        out[base + i + 2] = z0 - s * lx + c * lz;
      }
      if (!has) break;
      const end = items[it + 1]!;
      const mode = items[it + 2]!;
      const ax = x0 + c * items[it + 3]! + s * items[it + 4]!;
      const az = z0 - s * items[it + 3]! + c * items[it + 4]!;
      const bx = x0 + c * items[it + 5]! + s * items[it + 6]!;
      const bz = z0 - s * items[it + 5]! + c * items[it + 6]!;
      const ha = mode === Follow.Drape ? 0 : heightAt(map, ax, az);
      const hb = mode === Follow.Span ? heightAt(map, bx, bz) : ha;
      const dx = bx - ax;
      const dz = bz - az;
      const len2 = dx * dx + dz * dz;
      for (; v < end; v++) {
        const i = v * 3;
        const lx = src[i]!;
        const lz = src[i + 2]!;
        const wx = x0 + c * lx + s * lz;
        const wz = z0 - s * lx + c * lz;
        let h = ha;
        if (mode === Follow.Drape) h = heightAt(map, wx, wz);
        else if (mode === Follow.Span && len2 > 1e-9) {
          const t = Math.max(0, Math.min(1, ((wx - ax) * dx + (wz - az) * dz) / len2));
          h = ha + (hb - ha) * t;
        }
        out[base + i] = wx;
        out[base + i + 1] = src[i + 1]! + h;
        out[base + i + 2] = wz;
      }
      it += ITEM_STRIDE;
    }
    // Flat normals from the final positions.
    const nor = this.nor;
    const end = this.ends[k]! * 3;
    for (let i = base; i < end; i += 9) {
      const ux = out[i + 3]! - out[i]!;
      const uy = out[i + 4]! - out[i + 1]!;
      const uz = out[i + 5]! - out[i + 2]!;
      const wx = out[i + 6]! - out[i]!;
      const wy = out[i + 7]! - out[i + 1]!;
      const wz = out[i + 8]! - out[i + 2]!;
      let nx = uy * wz - uz * wy;
      let ny = uz * wx - ux * wz;
      let nz = ux * wy - uy * wx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      for (let q = 0; q < 9; q += 3) {
        nor[i + q] = nx;
        nor[i + q + 1] = ny;
        nor[i + q + 2] = nz;
      }
    }
    // Glints stand with the item they belong to.
    const gl = md.glints;
    let go = this.glintStarts[k]! * 3;
    for (let i = 0; i < gl.length; i += GLINT_STRIDE) {
      const lx = gl[i]!;
      const lz = gl[i + 2]!;
      const ax = x0 + c * gl[i + 3]! + s * gl[i + 4]!;
      const az = z0 - s * gl[i + 3]! + c * gl[i + 4]!;
      this.glints[go++] = x0 + c * lx + s * lz;
      this.glints[go++] = gl[i + 1]! + heightAt(map, ax, az);
      this.glints[go++] = z0 - s * lx + c * lz;
    }
  }
}
