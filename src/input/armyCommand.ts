// Sending army orders (docs/TECH.md sections 24.2 and 24.7): one army takes an order when the sim's
// orderProblem allows it; Send All gives it to every army of the player (the sim skips the ones that cannot
// take it). Refusals become a short red card through `toast`.

import { ARMY_ORDERS } from '../data/armies';
import { orderProblem } from '../sim/armies';
import type { Army, ArmyOrder, Command } from '../sim/types';
import type { World } from '../sim/World';

/** The player's armies, in id order (new array). */
export function armiesOf(world: World, player: number): Army[] {
  const out: Army[] = [];
  for (const a of world.armies) if (a.owner === player) out.push(a);
  out.sort((p, q) => p.id - q.id);
  return out;
}

/** True when the army's general squad is alive. */
export function hasGeneral(world: World, army: Army): boolean {
  if (army.general < 0) return false;
  const g = world.getSquad(army.general);
  return g !== undefined && !g.destroyed && g.owner === army.owner;
}

/**
 * Why `order` cannot go to `army` ('' when it can): no squads, a smart order without a general, then the
 * sim's own rule.
 */
export function armyOrderProblem(world: World, army: Army, order: ArmyOrder): string {
  if (army.squads.length === 0) return 'The army has no squads';
  if (ARMY_ORDERS[order.kind].needsGeneral && !hasGeneral(world, army)) return 'Needs a general';
  return orderProblem(world, army, order) ?? '';
}

/** Why Send All cannot give `order` ('' when at least one army can take it). */
export function sendAllProblem(world: World, player: number, order: ArmyOrder): string {
  const armies = armiesOf(world, player);
  if (armies.length === 0) return 'You have no armies';
  let first = '';
  for (const a of armies) {
    const p = armyOrderProblem(world, a, order);
    if (p === '') return '';
    if (first === '') first = p;
  }
  return first;
}

/**
 * Give `order` to army `army` (-1: every army of the player). True when the command went out; otherwise
 * `toast` says why.
 */
export function sendArmyOrder(
  world: World,
  issue: (cmd: Command) => void,
  toast: (text: string) => void,
  player: number,
  army: number,
  order: ArmyOrder,
): boolean {
  if (army < 0) {
    const why = sendAllProblem(world, player, order);
    if (why !== '') {
      toast(why);
      return false;
    }
    issue({ kind: 'sendAllArmies', player, order });
    return true;
  }
  const a = world.getArmy(army);
  if (!a || a.owner !== player) {
    toast('That army is gone');
    return false;
  }
  const why = armyOrderProblem(world, a, order);
  if (why !== '') {
    toast(why);
    return false;
  }
  issue({ kind: 'armyOrder', player, army, order });
  return true;
}
