// Armies (docs/TECH.md section 24.2): making armies, the army brain and every army order, labels and
// planned paths, reinforcements, doctrines and the player's override. The parts live beside this file:
// commands (army commands and order rules), members (membership), brain (the think schedule and skill
// auto-cast), march (routes, gathering and legs), engage (target rules), sense (what the owner sees and
// remembers), retreat (the Retreat button's per-squad run, TECH 32) and orders/ (one handler per order).

import type { Army, ArmyOrder, Command } from '../types';
import type { World } from '../World';
import { stepArmies as step } from './brain';
import { applyArmyCommand as apply, armyStrength as strength, orderProblem as problem } from './commands';

export { addProblem, attackAreaOnRegion, createArmy, upgradeOrder } from './commands';
export { areaGroupOf, areaGroups, leaveAreaGroups, takesAttackArea } from './groups';
export { chooseStance, hasGeneral, joinsArmies, soldiersOf } from './members';
export { LINE_WEIGHT, soldierWeight, squadStrength } from './strength';
export { canRetreat, nearestOwnCity, retreatCity, stepRetreats } from './retreat';
export { conquerPlanText } from './orders/assault';

/** One sim tick of armies (each army thinks every ARMY.think seconds, staggered). */
export function stepArmies(world: World, dt: number): void {
  step(world, dt);
}

/** Apply an army command: createArmy, disbandArmy, armyAdd, armyRemove, armyOrder, attackArea, sendAllArmies, armySettings. */
export function applyArmyCommand(world: World, cmd: Command): void {
  apply(world, cmd);
}

/** Why `army` cannot take `order` now (short UI text, e.g. "Needs a general"), or null when it can. */
export function orderProblem(world: World, army: Army, order: ArmyOrder): string | null {
  return problem(world, army, order);
}

/** Soldiers alive in the army, and its strength (soldiers weighted by line) for the UI. */
export function armyStrength(world: World, army: Army): { soldiers: number; strength: number } {
  return strength(world, army);
}
