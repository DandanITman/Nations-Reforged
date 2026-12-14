// Field defenses, cover, engineers and the town bell (docs/TECH.md section 24.4). The parts live
// beside this file: dig (Dig In: laying, paying and building works), footprint (blocking works on the
// nav grid), damage (siege fire and charges wearing works down, razing), cover (GDD 9.11: what combat
// reads in every ranged hit roll), disarm (engineers and scouts at enemy traps), bell (citizens
// sheltering in the Town Hall and nearby forts) and shelter (how many are inside and fit, for their arrows).
// Combat stops charging horse at anti-cavalry works and lets flat shots strike works
// (sim/combat/fieldworkHits.ts).

import type { Command, Squad } from '../types';
import type { World } from '../World';
import { ringBell, stepBells } from './bell';
import { orderDigIn, stepDig, sweepWorks } from './dig';
import { orderDisarm, stepDisarm } from './disarm';
import { sweepFootprints } from './footprint';
import { fieldStateOf } from './state';

export { coverAt, shieldedBy, squadCover } from './cover';
export { damageFieldwork, dropFieldwork, fieldworkTop, razeFieldwork } from './damage';
export { bellProblem, ringBell } from './bell';
export { canDig, clearWorksUnder, digKind, digSet, isDigging, isEngineer, layGuardWorks, orderDigIn, ownWorksNear, pieceProblem, worksOf } from './dig';
export { canDisarm, disarmProblem, disarmProgress, orderDisarm, trapSeen } from './disarm';
export { holdsCells } from './footprint';
export { shelterCapacity, shelteredIn } from './shelter';
export { FIELDWORK_HEIGHT, FIELDWORK_MATERIAL } from './tuning';

/** One sim tick of field works (building, anti-cavalry), engineers (disarming) and town bells. */
export function stepFieldworks(world: World, dt: number): void {
  if (!(dt > 0)) return;
  const st = fieldStateOf(world);
  if (st.digs.length > 0) stepDig(world, st, dt);
  if (st.disarms.length > 0) stepDisarm(world, st, dt);
  if (st.bells.length > 0) stepBells(world, st, dt);
  if (st.heldIds.length > 0) sweepFootprints(world);
  if (world.tick % 20 === 0 && world.fieldworks.length > 0) sweepWorks(world, st);
}

/** Existing squads for a list of ids, without duplicates. */
function squadsOf(world: World, ids: readonly number[]): Squad[] {
  const out: Squad[] = [];
  for (let i = 0; i < ids.length; i++) {
    const sq = world.getSquad(ids[i]!);
    if (sq === undefined || sq.destroyed || out.includes(sq)) continue;
    out.push(sq);
  }
  return out;
}

/** Apply a command: digIn, disarmTrap, ringBell. */
export function applyFieldworkCommand(world: World, cmd: Command): void {
  switch (cmd.kind) {
    case 'digIn': {
      // Like a move, a direct order: the army leaves these squads alone for a while.
      const squads = squadsOf(world, cmd.squadIds);
      for (let i = 0; i < squads.length; i++) squads[i]!.manualAt = world.time;
      orderDigIn(world, squads, cmd.facing);
      return;
    }
    case 'disarmTrap': {
      const squads = squadsOf(world, cmd.squadIds);
      for (let i = 0; i < squads.length; i++) squads[i]!.manualAt = world.time;
      if (squads.length > 0) orderDisarm(world, squads, cmd.trap);
      return;
    }
    case 'ringBell':
      ringBell(world, cmd.player, cmd.city, cmd.on);
      return;
  }
}
