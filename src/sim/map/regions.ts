// Named regions (GDD 12.1): 8 to 12 centres spread over the map, the first ones on the start areas.
// Seeded from the map seed with their own random stream. The region of a point is the nearest
// centre (sim/cities regionAt).

import { hash32, Rng } from '../../core/rng';
import { heightAt } from './heightfield';
import { regionName, type RegionLook } from './regionNames';
import { TerrainKind, type MapData, type Region } from './types';

export const REGIONS_MIN = 8;
export const REGIONS_MAX = 12;
/** Candidates tried per new centre (best-candidate sampling: the one farthest from the others wins). */
const CANDIDATES = 30;

interface Spot {
  x: number;
  z: number;
}

/** Extra centres keep at least this far from the others (m). */
const EXTRA_SPACING = 85;

/**
 * Spread centres: the starts first, then the extra centres that fit, then best-candidate points on dry
 * land (with `walkable`, on walkable nav cells only, so no centre sits inside a mountain or a lake; an
 * extra centre off walkable ground moves onto the nearest).
 */
function centres(map: MapData, rng: Rng, count: number, extra: readonly Spot[], walkable: boolean): Spot[] {
  const pts: Spot[] = map.starts.slice(0, count).map((s) => ({ x: s.x, z: s.z }));
  for (const e of extra) {
    if (pts.length >= count) break;
    // With `walkable`, an extra centre on water or a cliff (a point on a river) moves onto the open ground beside it.
    const at = walkable && !map.nav.isWalkable(e.x, e.z) ? map.nav.nearestWalkable(e, 40) : e;
    if (at === null) continue;
    if (pts.every((p) => Math.hypot(p.x - at.x, p.z - at.z) >= EXTRA_SPACING)) pts.push({ x: at.x, z: at.z });
  }
  const margin = Math.min(map.width, map.depth) * 0.07;
  const dry = map.waterLevel + 0.3;
  while (pts.length < count) {
    let best: Spot | null = null;
    let bestScore = -1;
    for (let k = 0; k < CANDIDATES; k++) {
      const x = rng.range(margin, map.width - margin);
      const z = rng.range(margin, map.depth - margin);
      if (heightAt(map, x, z) < dry || (walkable && !map.nav.isWalkable(x, z))) continue;
      let score = Infinity;
      for (const p of pts) score = Math.min(score, Math.hypot(p.x - x, p.z - z));
      if (score > bestScore) {
        bestScore = score;
        best = { x, z };
      }
    }
    if (best === null) best = { x: rng.range(margin, map.width - margin), z: rng.range(margin, map.depth - margin) };
    pts.push(best);
  }
  return pts;
}

/** What the ground around (x, z) is like, for picking a fitting name. */
function lookAt(map: MapData, x: number, z: number, fords: readonly Spot[], meanH: number): RegionLook {
  let water = false;
  let rough = 0;
  for (let dz = -36; dz <= 36 && !water; dz += 6) {
    for (let dx = -36; dx <= 36; dx += 6) {
      if (dx * dx + dz * dz > 36 * 36) continue;
      if (heightAt(map, x + dx, z + dz) < map.waterLevel) {
        water = true;
        break;
      }
    }
  }
  const res = map.heightRes;
  const r = 40;
  for (let iz = Math.max(0, Math.floor((z - r) / res)); iz <= Math.min(map.hd - 1, Math.ceil((z + r) / res)); iz++) {
    for (let ix = Math.max(0, Math.floor((x - r) / res)); ix <= Math.min(map.hw - 1, Math.ceil((x + r) / res)); ix++) {
      const k = map.kinds[iz * map.hw + ix];
      if ((k === TerrainKind.Cliff || k === TerrainKind.Rock) && Math.hypot(ix * res - x, iz * res - z) <= r) rough++;
    }
  }
  let trees = 0;
  for (const t of map.trees) if (Math.hypot(t.x - x, t.z - z) < 45) trees++;
  const h = heightAt(map, x, z);
  const compass: string[] = [];
  if (z < map.depth * 0.35) compass.push('North');
  if (z > map.depth * 0.65) compass.push('South');
  if (x > map.width * 0.65) compass.push('East');
  if (x < map.width * 0.35) compass.push('West');
  return {
    ford: fords.some((f) => Math.hypot(f.x - x, f.z - z) < 50),
    water,
    rough: rough >= 6,
    forest: trees >= 12,
    home: map.starts.some((s) => Math.hypot(s.x - x, s.z - z) < s.radius),
    high: h > meanH + 4,
    low: h < meanH - 3,
    compass,
    desert: map.kind === 'desert',
  };
}

/**
 * Named regions for a finished map (deterministic from map.seed). Region ids are their indices.
 * `extra` centres (passes, the island, the basin...) come right after the starts where they fit. With
 * `walkable` (the version 1 maps, after their nav grid) the other centres stand on walkable ground, so an
 * army sent to a region marches to its middle, not to the nearest foot of a cliff (play-test round 8).
 */
export function placeRegions(map: MapData, fords: readonly Spot[], extra: readonly Spot[] = [], walkable = false): Region[] {
  const rng = new Rng(hash32((map.seed ^ 0x2e610a57) >>> 0));
  const count = Math.max(rng.int(REGIONS_MIN, REGIONS_MAX), Math.min(REGIONS_MAX, map.starts.length + extra.length));
  let sum = 0;
  for (const h of map.heights) sum += h;
  const meanH = sum / map.heights.length;
  const used = { first: new Set<string>(), land: new Set<string>(), names: new Set<string>() };
  return centres(map, rng, count, extra, walkable).map((p, id) => ({
    id,
    name: regionName(rng, lookAt(map, p.x, p.z, fords, meanH), used),
    x: p.x,
    z: p.z,
  }));
}
