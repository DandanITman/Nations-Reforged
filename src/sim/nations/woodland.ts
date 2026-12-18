import type { Vec2 } from '../../core/math';
import { hash01 } from '../../core/rng';
import { GARDEN_WIDTH } from '../../data/districts';
import { pointInRect } from '../cities/geometry';
import { treeCountNear, unitInCell } from '../economy/trees';
import { bridgeAt, heightAt } from '../map/heightfield';
import type { TreeInstance } from '../map/types';
import type { World } from '../World';

export const FOREST_GROWTH = 35;
export const FOREST_RADIUS = 20;
const THICKET = 12;
const MIN_TREES = 24;

/** Keep clear of existing sites and paths around obstacles. Adjacent new trunks can touch. */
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
  if (treeCountNear(world, x, z, 2)) return false;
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

/** The centre fills every free nav cell. Irregular stands thin towards the edge.
 * Keep each tree inside its cell so chopping it reopens exactly that tile. */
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
  const cells = Math.floor(FOREST_RADIUS / nav.cell);
  for (let j = -cells; j <= cells; j++) for (let i = -cells; i <= cells; i++) {
    const r = nav.cell * Math.hypot(i, j);
    if (r >= FOREST_RADIUS) continue;
    const tx = x + i * nav.cell, tz = z + j * nav.cell;
    if (unitInCell(world, nav.cellX(tx), nav.cellZ(tz))) {
      // A skipped cell in the middle would strand the unit among solid trunks.
      if (r <= THICKET + nav.cell) return 'Move units out of the forest centre first';
      continue;
    }
    const n = key + (j * (2 * cells + 1) + i) * 6;
    if (r > THICKET && hash01(n) > .5 * (FOREST_RADIUS - r) / (FOREST_RADIUS - THICKET)) continue;
    if (!canPlant(world, owner, tx, tz)) continue;
    trees.push({
      x: tx + (hash01(n+1)-.5)*.8, z: tz + (hash01(n+2)-.5)*.8,
      planter: owner, kind: hash01(n+3) < .35 ? 0 : 1,
      scale: .8 + hash01(n+4)*.56, rot: 2 * Math.PI * hash01(n+5),
    });
  }
  return trees.length < MIN_TREES ? 'Choose a larger patch of open land' : trees;
}
