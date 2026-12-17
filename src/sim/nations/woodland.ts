import type { Vec2 } from '../../core/math';
import { hash01 } from '../../core/rng';
import { GARDEN_WIDTH } from '../../data/districts';
import { pointInRect } from '../cities/geometry';
import { treeCountNear, unitInCell } from '../economy/trees';
import { bridgeAt, heightAt } from '../map/heightfield';
import type { TreeInstance } from '../map/types';
import type { World } from '../World';

export const FOREST_GROWTH = 35;
export const FOREST_RADIUS = 24;
const MIN_TREES = 8;
const MAX_TREES = 18;

/** Leave a route around every new trunk, including beside gates and existing trees. */
function canPlant(world: World, owner: number, x: number, z: number): boolean {
  const map = world.map;
  const { nav } = map;
  if (world.territory.ownerAt(x, z) !== owner || heightAt(map, x, z) <= map.waterLevel || bridgeAt(map, x, z)) return false;
  const cx = nav.cellX(x), cz = nav.cellZ(z);
  for (let j = cz - 1; j <= cz + 1; j++) {
    for (let i = cx - 1; i <= cx + 1; i++) {
      if (!nav.inBounds(i, j)) return false;
      const k = nav.index(i, j);
      if (nav.speed[k]! < 191 || nav.hasDitch(k)) return false;
    }
  }
  if (treeCountNear(world, x, z, 5) || unitInCell(world, cx, cz)) return false;
  for (const b of world.buildings) {
    if (b.state !== 'razed' && pointInRect(x, z, b.x, b.z, b.w / 2, b.d / 2, b.rot, b.type === 'gate' ? 9 : 4)) return false;
  }
  for (const c of world.cities) {
    for (const f of c.farmSlots) {
      if (f.building < 0 && pointInRect(x, z, f.x, f.z, GARDEN_WIDTH / 2, GARDEN_WIDTH / 2, f.rot, 2)) return false;
    }
  }
  for (const d of map.deposits) if (Math.hypot(x - d.x, z - d.z) < d.radius + 4) return false;
  for (const p of map.rares) if (Math.hypot(x - p.x, z - p.z) < 7) return false;
  for (const p of map.sites) if (Math.hypot(x - p.x, z - p.z) < 10) return false;
  return true;
}

/** Preview and command use the same snapped planting, without consuming the simulation RNG.
 * The middle stays clear for the 16 x 14 m Grand Council or a Woodland Lodge. */
export function forestPlan(world: World, owner: number, target?: Vec2): TreeInstance[] | string {
  if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.z)) return 'Choose a clearing in your territory';
  const { nav, seed } = world.map;
  const centre = (v: number) => (Math.floor(v / nav.cell) + .5) * nav.cell;
  const x = centre(target.x), z = centre(target.z);
  if (world.territory.ownerAt(x, z) !== owner || world.territory.cityAt(x, z) < 0) return 'Plant inside your city borders';
  if (!nav.isWalkable(x, z) || bridgeAt(world.map, x, z) || heightAt(world.map, x, z) <= world.map.waterLevel)
    return 'Choose open ground for the clearing';
  const trees: TreeInstance[] = [];
  const key = seed ^ Math.imul(nav.cellX(x), 73856093) ^ Math.imul(nav.cellZ(z), 19349663);
  for (let i = 0; i < MAX_TREES; i++) {
    const n = key + i * 5;
    const angle = (i + hash01(key) + .24 * hash01(n + 1)) * 2 * Math.PI / MAX_TREES;
    const r = 16 + (FOREST_RADIUS - 17) * hash01(n + 2);
    const tx = centre(x + Math.cos(angle) * r), tz = centre(z + Math.sin(angle) * r);
    if (trees.some(t => Math.hypot(t.x - tx, t.z - tz) < 5) || !canPlant(world, owner, tx, tz)) continue;
    trees.push({ x: tx, z: tz, planter: owner, kind: i % 4 === 0 ? 0 : 1, scale: .85 + hash01(n + 3) * .5, rot: 2 * Math.PI * hash01(n + 4) });
  }
  return trees.length < MIN_TREES ? 'Need room for eight new trees around the clearing' : trees;
}
