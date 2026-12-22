// Picking objectives and relics under the cursor (docs/TECH.md section 26.6): an objective with a
// standing building by its footprint, the rest by a circle that fits their render model.

import type { ObjectiveKind } from '../../data/objectives';
import { pointInRect } from '../cities/geometry';
import type { Objective, Relic } from '../types';
import type { World } from '../World';

/** Pick radius of objectives without a building (m). */
const PICK_RADIUS: Record<ObjectiveKind, number> = {
  cityState: 10,
  neutralFort: 8,
  signalTower: 5,
  landmark: 8,
  ruins: 8,
  goldMine: 10,
  dam: 10,
  mercenaryCamp: 10,
  supplyDepot: 8,
  sacredGrove: 14,
  relicSite: 4,
  thievesCamp: 9,
};

/** Pick radius of a relic on the ground or carried (m). */
const RELIC_PICK = 2;

/**
 * The objective whose site contains (x, z) grown by `pad` meters; the nearest centre wins. Null when none.
 * Explored ruins and finished thieves' camps are gone from the map (they crumble to dust): never picked.
 */
export function objectiveAt(world: World, x: number, z: number, pad = 0): Objective | null {
  let best: Objective | null = null;
  let bestD = Infinity;
  const list = world.objectives;
  for (let i = 0; i < list.length; i++) {
    const o = list[i]!;
    if (o.used && (o.kind === 'ruins' || o.kind === 'thievesCamp')) continue;
    const b = o.building >= 0 ? world.getBuilding(o.building) : undefined;
    let hit: boolean;
    if (b !== undefined) hit = pointInRect(x, z, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, pad);
    else {
      const r = PICK_RADIUS[o.kind] + pad;
      hit = (o.x - x) ** 2 + (o.z - z) ** 2 <= r * r;
    }
    if (!hit) continue;
    const d = (o.x - x) ** 2 + (o.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

/** The relic on the ground (or carried) at (x, z) within `pad` more meters, nearest first; null when none. Housed relics are picked through their temple. */
export function relicAt(world: World, x: number, z: number, pad = 0): Relic | null {
  let best: Relic | null = null;
  let bestD = (RELIC_PICK + pad) * (RELIC_PICK + pad);
  const list = world.relics;
  for (let i = 0; i < list.length; i++) {
    const r = list[i]!;
    if (r.temple >= 0) continue;
    const d = (r.x - x) ** 2 + (r.z - z) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}
