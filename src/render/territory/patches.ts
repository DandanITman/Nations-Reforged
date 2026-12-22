// Worn ground under the things that stand in the open: rare resources, ruins, mercenary camps and supply
// depots. They join the deposits' bed mesh (deposits.ts): one draw call, on the slope of the ground, faded
// at the edge, dark in the fog with the ground. A model's own flat patch would show a hard rim on the grass.

import type { RareKind } from '../../data/rares';
import type { ObjectiveKind } from '../../data/objectives';
import type { World } from '../../sim/World';
import { lin, type RGB } from '../world/palette';
import type { GroundBed } from './deposits';

/** Radius of the worn ground under a rare resource (m); its props reach 4.3 m. */
const RARE_R = 4.1;

/** Colours (middle, edge). */
const RARE_GROUND: Record<RareKind, readonly [RGB, RGB]> = {
  horses: [lin(0x8d7a55), lin(0x7c7a48)],
  spices: [lin(0xa08658), lin(0x8a7a4c)],
  silk: [lin(0x85804e), lin(0x7c8a48)],
  gems: [lin(0x857a68), lin(0x716a50)],
  wine: [lin(0x76593a), lin(0x72663e)],
  salt: [lin(0xb0a690), lin(0x978a68)],
};

/** Trodden earth (middle, edge): objectives and the ground round buildings (buildings/yards.ts). */
export const DUST = [lin(0x8d7a55), lin(0x7c7a48)] as const;
const OBJECTIVE_R: Partial<Record<ObjectiveKind, number>> = { ruins: 4.6, mercenaryCamp: 5, supplyDepot: 4.6 };

/** The worn ground patches of a map's rare resources and objectives. */
export function groundPatches(world: World): GroundBed[] {
  const out: GroundBed[] = [];
  for (const r of world.map.rares ?? []) out.push({ id: 700 + r.id, x: r.x, z: r.z, radius: RARE_R, bedIn: RARE_GROUND[r.kind][0], bedRim: RARE_GROUND[r.kind][1] });
  for (const o of world.objectives) {
    const radius = OBJECTIVE_R[o.kind];
    if (radius === undefined) continue;
    out.push({ id: 900 + o.id, x: o.x, z: o.z, radius, bedIn: DUST[0], bedRim: DUST[1] });
  }
  return out;
}
