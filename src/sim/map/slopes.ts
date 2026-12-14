// Slopes on the height grid (docs/TECH.md section 7), shared by the map generators.

import type { MapData } from './types';

/** Slope (rise over run) at each vertex from central differences. */
export function vertexSlopes(map: MapData): Float32Array {
  const { hw, hd, heightRes: res, heights } = map;
  const out = new Float32Array(hw * hd);
  for (let iz = 0; iz < hd; iz++) {
    for (let ix = 0; ix < hw; ix++) {
      const x0 = Math.max(0, ix - 1);
      const x1 = Math.min(hw - 1, ix + 1);
      const z0 = Math.max(0, iz - 1);
      const z1 = Math.min(hd - 1, iz + 1);
      const sx = (heights[iz * hw + x1]! - heights[iz * hw + x0]!) / ((x1 - x0) * res);
      const sz = (heights[z1 * hw + ix]! - heights[z0 * hw + ix]!) / ((z1 - z0) * res);
      out[iz * hw + ix] = Math.hypot(sx, sz);
    }
  }
  return out;
}

/** Index of the height-grid vertex nearest (x, z). */
export function vertexIndex(map: MapData, x: number, z: number): number {
  const ix = Math.min(map.hw - 1, Math.max(0, Math.round(x / map.heightRes)));
  const iz = Math.min(map.hd - 1, Math.max(0, Math.round(z / map.heightRes)));
  return iz * map.hw + ix;
}

/** Steepest slope among the 4 vertices around (x, z). */
export function maxSlopeAround(map: MapData, slope: Float32Array, x: number, z: number): number {
  const ix = Math.min(map.hw - 2, Math.max(0, Math.floor(x / map.heightRes)));
  const iz = Math.min(map.hd - 2, Math.max(0, Math.floor(z / map.heightRes)));
  const i = iz * map.hw + ix;
  return Math.max(slope[i]!, slope[i + 1]!, slope[i + map.hw]!, slope[i + map.hw + 1]!);
}
