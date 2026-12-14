// Viae (Rome, Town Hall, age 2; data/nationTechs.ts VIAE): Roman roads. Every Roman squad (soldiers,
// caravans, merchants, citizens) moves VIAE.road times as fast on an own trade road and VIAE.land times
// as fast elsewhere in own territory. As Japan's Relay Station does (sim/signature), the squad takes a
// faster copy of its type, checked every VIAE.every seconds (squads spread over the ticks); a research
// boost that rebuilds the type (economy/players.ts boostSquad) is fixed at the next check. The copies are
// made once per type and speed and kept (no allocation after that). Sheltered squads are left alone.

import { VIAE } from '../../data/nationTechs';
import type { UnitTypeDef } from '../../data/units';
import { tradeRoads } from '../economy/roads';
import type { Squad } from '../types';
import type { World } from '../World';
import { nationFx } from './common';

/** The road and land copies of a type, and the type each copy was made from. */
const roadTypes = new WeakMap<UnitTypeDef, UnitTypeDef>();
const landTypes = new WeakMap<UnitTypeDef, UnitTypeDef>();
const baseOf = new WeakMap<UnitTypeDef, UnitTypeDef>();

/** The copy of `t` that moves `k` times as fast (walk and run; a charge keeps its pace). */
function copyOf(map: WeakMap<UnitTypeDef, UnitTypeDef>, t: UnitTypeDef, k: number): UnitTypeDef {
  let f = map.get(t);
  if (f === undefined) {
    f = { ...t, walkSpeed: t.walkSpeed * k, runSpeed: t.runSpeed * k };
    map.set(t, f);
    baseOf.set(f, t);
  }
  return f;
}

/** True while the squad moves on a Viae copy of its type (tests and UI). */
export const onViae = (sq: Squad): boolean => baseOf.has(sq.type);

/** Sim tick length (World.SIM_DT; repeated here so this file does not import the World at runtime). */
const SIM_DT = 0.05;
/** Ticks between two looks at a squad. */
const EVERY = Math.max(1, Math.round(VIAE.every / SIM_DT));

/** Every few ticks per squad: Roman squads with Viae take the road, land or plain copy of their type. */
export function stepViae(world: World, dt: number): void {
  void dt;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || (world.tick + sq.id) % EVERY !== 0) continue;
    const cur = sq.type;
    const base = baseOf.get(cur) ?? cur;
    if (base.nation !== 'rome' || !nationFx(world, sq.owner).viae) continue;
    let want = base;
    if (sq.garrison < 0) {
      const x = sq.anchor.x;
      const z = sq.anchor.z;
      if (onOwnRoad(world, sq.owner, x, z)) want = copyOf(roadTypes, base, VIAE.road);
      else if (world.territory.ownerAt(x, z) === sq.owner) want = copyOf(landTypes, base, VIAE.land);
    }
    if (want !== cur) sq.type = want;
  }
}

/** True when (x, z) lies within VIAE.roadReach of a trade road of `owner`. */
function onOwnRoad(world: World, owner: number, x: number, z: number): boolean {
  const r2 = VIAE.roadReach * VIAE.roadReach;
  const roads = tradeRoads(world);
  for (let i = 0; i < roads.length; i++) {
    const road = roads[i]!;
    if (road.owner !== owner || !road.started || road.removed) continue;
    const pts = road.points;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1]!;
      const b = pts[k]!;
      if (segDist2(x, z, a.x, a.z, b.x, b.z) <= r2) return true;
    }
  }
  return false;
}

/** Squared distance from (px, pz) to the segment (ax, az)-(bx, bz). */
function segDist2(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const l2 = vx * vx + vz * vz;
  let t = l2 > 1e-9 ? ((px - ax) * vx + (pz - az) * vz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = ax + vx * t - px;
  const dz = az + vz * t - pz;
  return dx * dx + dz * dz;
}
