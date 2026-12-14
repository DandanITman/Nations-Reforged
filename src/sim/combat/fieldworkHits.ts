// Field works in combat (docs/TECH.md section 24.4): charging horse and chariots that run into an
// enemy anti-cavalry work (stakes, abatis, palisade, wire, tank traps) are stopped dead with no impact
// bonus, each rider that ran into it rolls a wound, and the work loses integrity. Siege fire hurts
// works through the structure damage table (by the work's material); flat shots strike solid works
// (those that give cover) in their way. Works are not Buildings: sim/fieldworks razes them.

import { FIELDWORKS } from '../../data/fieldworks';
import { rectDistance } from '../cities/geometry';
import { damageFieldwork, fieldworkTop } from '../fieldworks/damage';
import { bandHalfDepth } from '../fieldworks/footprint';
import { ANTICAV_REACH, ANTICAV_RIDERS, ANTICAV_WEAR, ANTICAV_WOUND, FIELDWORK_MATERIAL } from '../fieldworks/tuning';
import type { Fieldwork, Squad, StructureHitCause } from '../types';
import type { World } from '../World';
import { FORCE_CHARGE } from './constants';
import { woundSoldier } from './damage';
import { foe } from './sides';
import { isDown, squadCombatOf, type CombatState } from './state';
import { materialFactor, segmentEntry } from './structureHits';

/** Height above the ground where charging horse strikes a work (m), for its `fieldworkHit`. */
const CHARGE_HIT_Y = 1;

/** Riders and charioteers (the ones stakes stop). */
const horse = (sq: Squad): boolean => sq.type.mount === 'horse' || sq.type.mount === 'chariot';

/**
 * A charging mounted squad that has not hit home: did one of its riders run into an enemy anti-cavalry
 * work this tick? If so the riders that ran into it roll ANTICAV_WOUND each, the work wears, a braced
 * `chargeImpact` (target -1) reports the stop, and it returns true: the caller ends the charge.
 */
export function chargeIntoWorks(world: World, cs: CombatState, sq: Squad): boolean {
  const works = world.fieldworks;
  if (works.length === 0 || !horse(sq)) return false;
  const time = world.time;
  const nav = world.map.nav;
  const reach = sq.type.radius + ANTICAV_REACH;
  const sc = squadCombatOf(sq);
  let hit: Fieldwork | null = null;
  let hx = 0;
  let hz = 0;
  // Works first, each tested against the squad's block before its riders, so a charge far from any
  // work costs one distance check per work.
  for (let k = 0; k < works.length && hit === null; k++) {
    const f = works[k]!;
    if (f.state !== 'done' || !FIELDWORKS[f.kind].antiCav || !foe(cs, f.owner, sq.owner)) continue;
    const r = f.w * 0.5 + f.d + nav.cell + reach;
    const rb = r + sc.radius;
    if ((sc.cx - f.x) * (sc.cx - f.x) + (sc.cz - f.z) * (sc.cz - f.z) > rb * rb) continue;
    const hd = bandHalfDepth(nav, f);
    for (let i = 0; i < sq.soldiers.length; i++) {
      const c = sq.soldiers[i]!;
      if (!c.alive || cs.chargeHit[c.id] !== 0 || isDown(c, time)) continue;
      const dx = c.pos.x - f.x;
      const dz = c.pos.z - f.z;
      if (dx * dx + dz * dz > r * r) continue;
      if (rectDistance(c.pos.x, c.pos.z, f.x, f.z, f.w * 0.5, hd, f.rot) > reach) continue;
      hit = f;
      hx = c.pos.x;
      hz = c.pos.z;
      break;
    }
  }
  if (hit === null) return false;
  const rng = world.rng;
  let riders = 0;
  let force = 0;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const c = sq.soldiers[i]!;
    if (!c.alive) continue;
    if (rectDistance(c.pos.x, c.pos.z, hit.x, hit.z, hit.w * 0.5, bandHalfDepth(nav, hit), hit.rot) > reach + ANTICAV_RIDERS) continue;
    cs.chargeHit[c.id] = 1;
    riders++;
    force = Math.max(force, (sq.type.mass * c.speed) / 1000);
    if (rng.chance(ANTICAV_WOUND)) woundSoldier(world, cs, c, sq, null, 'charge', hit.x, hit.z, FORCE_CHARGE * 0.5);
  }
  world.events.push({ kind: 'chargeImpact', squad: sq.id, target: -1, x: hx, z: hz, force, braced: true }, world.tick);
  damageFieldwork(world, hit, ANTICAV_WEAR * Math.max(1, riders), 'melee', hx, world.groundY(hx, hz) + CHARGE_HIT_Y, hz);
  return true;
}

/** True when flat shots strike this work: a standing work that gives cover (a solid barrier). */
export const stopsShots = (f: Fieldwork): boolean => f.state !== 'razed' && FIELDWORKS[f.kind].cover > 0;

/**
 * Where the segment (ax, ay, az) to (bx, by, bz) first enters work `f` (its footprint, below its top),
 * as t in [0, 1], or -1.
 */
export function workEntry(world: World, f: Fieldwork, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  return segmentEntry(f, world.groundY(f.x, f.z) + fieldworkTop(f), ax, ay, az, bx, by, bz);
}

/**
 * A hit of `cause` with a weapon of `structure` points on work `f` at (x, y, z) (`fieldworkHit`). True
 * when it razed the work.
 */
export function hitFieldwork(world: World, f: Fieldwork, structure: number, cause: StructureHitCause, x: number, y: number, z: number): boolean {
  if (!(structure > 0)) return false;
  const dmg = structure * materialFactor(cause, FIELDWORK_MATERIAL[f.kind]);
  return dmg > 0 && damageFieldwork(world, f, dmg, cause, x, y, z);
}
