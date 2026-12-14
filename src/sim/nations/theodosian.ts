// Theodosian Walls (Rome, play-test round 10b, data/techs.ts theodosian_walls; tuning THEODOSIAN in
// data/nationTechs.ts). Roman masonry walls, gates and towers (THEODOSIAN.materials) carry
// THEODOSIAN.integrity times their integrity (economy/bonuses.ts integrityMul reads theodosianMul once a
// second, so standing pieces gain it when the tech finishes, as with Masonry) and take THEODOSIAN.roundshot
// of round shot damage (combat/structureHits.ts structureDamage reads theodosianShot). And each city whose
// wall ring is finished and closed gets a free ditch in front, once (forts/ditch.ts freeDitch: the Dig
// ditch band at no cost, already dug); a city that has a ditch already gets none. Checked every
// THEODOSIAN.period seconds. The cities done are kept per world (not saved: saves replay the commands).
// Deterministic: no rng, lists in world order.

import { THEODOSIAN } from '../../data/nationTechs';
import { freeDitch, hasDitch } from '../forts/ditch';
import { cityInside } from '../forts/inside';
import type { Building, City } from '../types';
import type { World } from '../World';
import { nationFx } from './common';

/** True when `b` is a wall, gate or tower of a masonry style whose owner has Theodosian Walls. Pure read. */
export function theodosianPiece(world: World, b: Building): boolean {
  if (b.fort === null || (b.type !== 'wall' && b.type !== 'gate' && b.type !== 'tower')) return false;
  return THEODOSIAN.materials.includes(b.fort.material) && nationFx(world, b.owner).theodosian;
}

/** Integrity multiplier Theodosian Walls give `b` (1 when they do not apply). */
export const theodosianMul = (world: World, b: Building): number => (theodosianPiece(world, b) ? THEODOSIAN.integrity : 1);

/** Round shot damage multiplier Theodosian Walls give `b` (1 when they do not apply). */
export const theodosianShot = (world: World, b: Building): number => (theodosianPiece(world, b) ? THEODOSIAN.roundshot : 1);

/** Cities that had their free ditch (or a ditch of their own when the check came), per world. */
const done = new WeakMap<World, Set<number>>();

/**
 * True when the city's wall ring is finished and closed: it has wall pieces, none of them a site or
 * razed, and they close round the Town Hall (forts/inside.ts).
 */
export function ringFinished(world: World, city: City): boolean {
  if (city.fortLayout === null) return false;
  let walls = 0;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.city !== city.id || b.fort === null || (b.type !== 'wall' && b.type !== 'gate' && b.type !== 'tower')) continue;
    if (b.state !== 'done') return false;
    if (b.type === 'wall') walls++;
  }
  return walls > 0 && cityInside(world, city) !== null;
}

/** One sim tick: every THEODOSIAN.period seconds, give each finished Roman ring with the tech its free ditch. */
export function stepTheodosian(world: World, dt: number): void {
  if (!(dt > 0)) return;
  const ticks = Math.max(1, Math.round(THEODOSIAN.period / dt));
  if (world.tick % ticks !== 0) return;
  const cities = world.cities;
  for (let i = 0; i < cities.length; i++) {
    const city = cities[i]!;
    if (city.ruined || city.fortLayout === null || !nationFx(world, city.owner).theodosian) continue;
    let set = done.get(world);
    if (set !== undefined && set.has(city.id)) continue;
    if (!ringFinished(world, city)) continue;
    if (set === undefined) {
      set = new Set();
      done.set(world, set);
    }
    set.add(city.id);
    if (!hasDitch(world, city.id)) freeDitch(world, city);
  }
}
