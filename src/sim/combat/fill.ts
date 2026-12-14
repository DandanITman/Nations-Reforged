// Filling a castle ditch (docs/TECH.md section 33.x, play-test round 3). Foot squads ordered at an enemy
// ditch piece go to its edge like torch throwers (siege.ts contact goal) and shovel earth into it instead
// of throwing torches: every free soldier within DITCH.fillReach of the footprint plays his work clip and
// fills DITCH.fillRate points a second. A squad's shovelling lands as one hit a second through
// damageBuilding, so a filled piece (0 integrity) is razed and open to all (sim/forts/ditch.ts). Mounted
// and crewed squads cannot fill and are not sent; ranged foot shoot the defenders first. Allocation: one
// small record per squad that ever fills.

import { DITCH } from '../../data/forts';
import { RANGED } from '../../data/weapons';
import { damageBuilding } from '../structures';
import type { Squad } from '../types';
import type { World } from '../World';
import { liveTarget } from './siegeState';
import { isDown } from './state';
import { footprintDistance } from './structureHits';

/** Seconds of shovelling a squad gathers before its fill lands as one structure hit. */
const FILL_TICK = 1;

/** True when `sq` can fill a ditch: military foot with no crewed piece and no fire pots. */
export function fillsDitch(sq: Squad): boolean {
  const t = sq.type;
  if (t.role !== 'military' || t.gun !== null || t.mount !== 'none') return false;
  return t.ranged === null || RANGED[t.ranged].structure <= 0;
}

/** True when the squad's structure target is a ditch piece. */
export function ditchTarget(world: World, sq: Squad): boolean {
  if (sq.targetBuilding === -1) return false;
  return world.getBuilding(sq.targetBuilding)?.type === 'ditch';
}

interface FillAcc {
  t: number;
  amount: number;
}

const accs = new WeakMap<Squad, FillAcc>();

/**
 * A squad with a ditch target, once per tick (siege.ts stepSiege): its men at the edge fill it. A moving
 * squad, men in a duel or knocked down, and ranged squads with someone to shoot do not fill.
 */
export function stepFillSquad(world: World, sq: Squad, dt: number): void {
  const b = !sq.retreating ? liveTarget(world, sq) : null;
  if (b === null || b.type !== 'ditch') return;
  if (sq.path.length > 0 || !fillsDitch(sq) || (sq.type.ranged !== null && sq.target !== -1)) return;
  const time = world.time;
  let men = 0;
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (!so.alive || so.foe !== -1 || isDown(so, time)) continue;
    if (footprintDistance(b, so.pos.x, so.pos.z) > DITCH.fillReach) continue;
    men++;
    sx += so.pos.x;
    sz += so.pos.z;
    if (so.action === 'none' || so.action === 'work' || time >= so.actionStart + so.actionDur) {
      if (so.action !== 'work' || time >= so.actionStart + so.actionDur) {
        so.action = 'work';
        so.actionStart = time;
        so.actionDur = FILL_TICK;
      }
    }
  }
  if (men === 0) return;
  let acc = accs.get(sq);
  if (acc === undefined) {
    acc = { t: 0, amount: 0 };
    accs.set(sq, acc);
  }
  acc.amount += men * DITCH.fillRate * dt;
  acc.t += dt;
  if (acc.t + 1e-9 < FILL_TICK) return;
  const x = sx / men;
  const z = sz / men;
  const amount = acc.amount;
  acc.t = 0;
  acc.amount = 0;
  damageBuilding(world, b, amount, 'melee', x, world.groundY(x, z), z, sq.owner);
}
