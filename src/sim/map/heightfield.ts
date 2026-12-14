// Heightfield queries (docs/TECH.md section 7). Allocation free except normalAt's result.

import type { Bridge, MapData, TerrainKind } from './types';

/**
 * True when a grid cell (corners a, b = +x, c = +z, d = +x+z) splits along b-c instead of a-d.
 * The terrain mesh uses the same rule, so heightAt matches the drawn triangles exactly.
 */
export const splitBC = (ha: number, hb: number, hc: number, hd: number): boolean =>
  Math.abs(ha - hd) > Math.abs(hb - hc);

/** Ground height (y) at world (x, z) on the terrain mesh triangles. Clamps outside the map. */
export function heightAt(map: MapData, x: number, z: number): number {
  const res = map.heightRes;
  const hw = map.hw;
  const hd = map.hd;
  let gx = x / res;
  let gz = z / res;
  if (!(gx > 0)) gx = 0;
  else if (gx > hw - 1) gx = hw - 1;
  if (!(gz > 0)) gz = 0;
  else if (gz > hd - 1) gz = hd - 1;
  let ix = Math.floor(gx);
  let iz = Math.floor(gz);
  if (ix > hw - 2) ix = Math.max(0, hw - 2);
  if (iz > hd - 2) iz = Math.max(0, hd - 2);
  const fx = gx - ix;
  const fz = gz - iz;
  const h = map.heights;
  const i = iz * hw + ix;
  const a = h[i]!;
  const b = h[i + 1] ?? a;
  const c = h[i + hw] ?? a;
  const d = h[i + hw + 1] ?? c;
  if (splitBC(a, b, c, d)) {
    // Triangles (a, c, b) and (b, c, d).
    return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }
  // Triangles (a, c, d) and (a, d, b).
  return fx >= fz ? a + (b - a) * fx + (d - b) * fz : a + (c - a) * fz + (d - c) * fx;
}

/** True when (x, z) lies on the deck rectangle of bridge `b`. */
export function onBridge(b: Bridge, x: number, z: number): boolean {
  const dx = b.x2 - b.x1;
  const dz = b.z2 - b.z1;
  const l2 = dx * dx + dz * dz;
  if (l2 <= 1e-9) return false;
  const px = x - b.x1;
  const pz = z - b.z1;
  const t = (px * dx + pz * dz) / l2;
  if (t < 0 || t > 1) return false;
  const cross = px * dz - pz * dx;
  const half = b.width * 0.5;
  return cross * cross <= half * half * l2;
}

/** The bridge whose deck covers (x, z), or null. */
export function bridgeAt(map: MapData, x: number, z: number): Bridge | null {
  const bridges = map.bridges;
  for (let i = 0; i < bridges.length; i++) {
    const b = bridges[i]!;
    if (onBridge(b, x, z)) return b;
  }
  return null;
}

/**
 * Walking surface height at (x, z): the bridge deck when the point is on a bridge, else the ground.
 * Soldiers, markers and picking use this. Terrain rendering uses heightAt.
 */
export function surfaceAt(map: MapData, x: number, z: number): number {
  const ground = heightAt(map, x, z);
  const b = map.bridges.length > 0 ? bridgeAt(map, x, z) : null;
  // Max guards against an abutment that rises a little above the deck end.
  return b !== null && b.deckY > ground ? b.deckY : ground;
}

/** Unit surface normal at (x, z) as [nx, ny, nz], from central differences of the ground. */
export function normalAt(map: MapData, x: number, z: number): [number, number, number] {
  const e = map.heightRes * 0.5;
  const sx = (heightAt(map, x + e, z) - heightAt(map, x - e, z)) / (2 * e);
  const sz = (heightAt(map, x, z + e) - heightAt(map, x, z - e)) / (2 * e);
  const inv = 1 / Math.sqrt(sx * sx + 1 + sz * sz);
  return [-sx * inv, inv, -sz * inv];
}

/** Terrain kind of the nearest height-grid vertex. */
export function terrainAt(map: MapData, x: number, z: number): TerrainKind {
  const res = map.heightRes;
  let ix = Math.round(x / res);
  let iz = Math.round(z / res);
  if (!(ix > 0)) ix = 0;
  else if (ix > map.hw - 1) ix = map.hw - 1;
  if (!(iz > 0)) iz = 0;
  else if (iz > map.hd - 1) iz = map.hd - 1;
  return map.kinds[iz * map.hw + ix] as TerrainKind;
}
