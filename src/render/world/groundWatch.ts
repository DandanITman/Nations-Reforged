// Watches height-grid vertices that the sim may change during a match (the dam's flood zone, TECH 26.2:
// after the dam breaks and the flood delay passes, those vertices sink below the water). Polled a few
// times a second by TerrainView: a cheap compare of the watched heights and kinds, no sim events needed,
// so it also catches a flood that sinks over several ticks. Trees and rocks the sim removes are noticed
// by count.

import type { MapData } from '../../sim/map/types';

export class GroundWatch {
  private readonly map: MapData;
  private readonly vertices: Int32Array;
  private readonly heights: Float32Array;
  private readonly kinds: Uint8Array;
  private trees: number;
  private rocks: number;

  constructor(map: MapData, vertices: readonly number[]) {
    this.map = map;
    const n = map.hw * map.hd;
    const list: number[] = [];
    for (const v of vertices) if (v >= 0 && v < n) list.push(v);
    this.vertices = Int32Array.from(list);
    this.heights = new Float32Array(this.vertices.length);
    this.kinds = new Uint8Array(this.vertices.length);
    for (let k = 0; k < this.vertices.length; k++) {
      const v = this.vertices[k]!;
      this.heights[k] = map.heights[v]!;
      this.kinds[k] = map.kinds[v]!;
    }
    this.trees = map.trees.length;
    this.rocks = map.rocks.length;
  }

  /** Vertices watched. */
  get size(): number {
    return this.vertices.length;
  }

  /** Writes the vertices whose height or kind changed since the last poll into `out` (cleared first). */
  poll(out: number[]): number {
    out.length = 0;
    const { heights, kinds } = this.map;
    const vs = this.vertices;
    for (let k = 0; k < vs.length; k++) {
      const v = vs[k]!;
      const h = heights[v]!;
      const kind = kinds[v]!;
      if (h === this.heights[k] && kind === this.kinds[k]) continue;
      this.heights[k] = h;
      this.kinds[k] = kind;
      out.push(v);
    }
    return out.length;
  }

  /** True once when the map's tree or rock count changed since the last call. */
  propsChanged(): boolean {
    const t = this.map.trees.length;
    const r = this.map.rocks.length;
    if (t === this.trees && r === this.rocks) return false;
    this.trees = t;
    this.rocks = r;
    return true;
  }
}
