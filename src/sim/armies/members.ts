// Army membership (docs/TECH.md section 24.2): squads join and leave armies, Squad.army stays in step
// with Army.squads, the first general squad becomes the army's general, and an army left without
// squads is disbanded.

import { ARMY_ORDERS } from '../../data/armies';
import { leadsArmies } from '../../data/units';
import { orderStance } from '../combat';
import { endSiege } from '../combat/siege';
import { squadCombatOf } from '../combat/state';
import { endAttack } from '../combat/targeting';
import type { Army, ArmyOrder, Squad, Stance } from '../types';
import type { World } from '../World';
import { usesOwnTargets } from './drive';
import { isManual } from './manual';
import { armiesOf, brainOf, resetBrain } from './state';
import { aliveOf } from './strength';

/** Ticks per think at the default tick. */
export const THINK_TICKS = 20;

/**
 * True for a squad that may be in an army: military squads, supply wagons and priests (play-test round 10:
 * priests march with the army behind the line and heal it; they never set its pace, march.ts).
 */
export function joinsArmies(sq: Squad): boolean {
  const role = sq.type.role;
  return role === 'military' || role === 'supply' || role === 'priest';
}

/** A partial selection sets local exceptions. A full selection sets the default for
 * future members too, even if another squad in the selection belongs elsewhere. */
export function chooseStance(world: World, squads: Squad[], stance: Stance): void {
  const selected = new Set(squads);
  for (const army of world.armies) {
    let member = false;
    let whole = true;
    for (const id of army.squads) {
      const sq = world.getSquad(id);
      if (!sq || sq.destroyed) continue;
      if (!selected.has(sq)) {
        whole = false;
        break;
      }
      member = true;
    }
    if (member && whole) army.stance = stance;
  }
  for (const sq of squads) applyChoice(world, sq, stance);
  orderStance(squads, stance);
}

/** Interrupt the army's forced pursuit, never the player's own target or queued orders. */
function applyChoice(world: World, sq: Squad, stance: Stance): void {
  sq.stanceWish = stance;
  if (sq.army < 0 || !usesOwnTargets(sq) || sq.order.sweep || isManual(world, sq)) return;
  if (sq.order.kind === 'attack') endAttack(sq, squadCombatOf(sq));
  if (stance === 'holdFire' && sq.order.kind === 'attackBuilding') endSiege(world, sq, squadCombatOf(sq));
}

/** The army's first living general squad, or -1. */
export function firstGeneral(world: World, army: Army): number {
  for (let i = 0; i < army.squads.length; i++) {
    const sq = world.getSquad(army.squads[i]!);
    if (sq !== undefined && !sq.destroyed && leadsArmies(sq.type)) return sq.id;
  }
  return -1;
}

/** True when the army's general is alive. */
export function hasGeneral(world: World, army: Army): boolean {
  if (army.general < 0) return false;
  const g = world.getSquad(army.general);
  return g !== undefined && !g.destroyed;
}

/** Soldiers alive in the army. */
export function soldiersOf(world: World, army: Army): number {
  let n = 0;
  for (let i = 0; i < army.squads.length; i++) {
    const sq = world.getSquad(army.squads[i]!);
    if (sq !== undefined) n += aliveOf(sq);
  }
  return n;
}

/**
 * Put a squad into an army (it leaves any other army first). Its soldiers count toward the start
 * strength of the current order, so the AI General's fall-back check weighs losses against the army it now is.
 */
export function joinArmy(world: World, army: Army, sq: Squad, forming = false): void {
  if (sq.army === army.id && army.squads.includes(sq.id)) return;
  if (sq.army >= 0) leaveArmy(world, sq);
  // Only later additions need to catch up. Keep them out of the formation's centre until they arrive.
  if (!forming && (army.order.kind === 'none' || world.players[army.owner]?.isHuman || sq.gun !== null)) {
    brainOf(armiesOf(world), army.id, THINK_TICKS).joining.add(sq.id);
  }
  army.squads.push(sq.id);
  sq.army = army.id;
  if (army.stance !== undefined) {
    applyChoice(world, sq, army.stance);
    orderStance([sq], army.stance);
  }
  army.strength0 += aliveOf(sq);
  if (army.general < 0 && leadsArmies(sq.type)) army.general = sq.id;
}

/**
 * Take a living squad out of its army (the player's remove, a move to another army, a garrison left
 * behind); the army is disbanded when it was the last one. Its living soldiers leave the start
 * strength too: a squad sent away is not a loss for the AI General's fall-back check (dead squads leave through prune).
 */
export function leaveArmy(world: World, sq: Squad): void {
  const army = world.getArmy(sq.army);
  sq.army = -1;
  if (army === undefined) return;
  armiesOf(world).brains.get(army.id)?.joining.delete(sq.id);
  const i = army.squads.indexOf(sq.id);
  if (i >= 0) {
    army.squads.splice(i, 1);
    army.strength0 = Math.max(0, army.strength0 - aliveOf(sq));
  }
  if (army.general === sq.id) army.general = firstGeneral(world, army);
  if (army.squads.length === 0) disband(world, army);
}

/** Disband an army: its squads stay where they are and keep their current orders. */
export function disband(world: World, army: Army): void {
  for (let i = 0; i < army.squads.length; i++) {
    const sq = world.getSquad(army.squads[i]!);
    if (sq !== undefined && sq.army === army.id) sq.army = -1;
  }
  army.squads.length = 0;
  army.path.length = 0;
  world.removeArmy(army.id);
  armiesOf(world).brains.delete(army.id);
  world.events.push({ kind: 'armyDisbanded', army: army.id, owner: army.owner }, world.tick);
}

/** A copy of an order (points and city lists are copied so the caller's arrays can change). */
export function copyOrder(o: ArmyOrder): ArmyOrder {
  switch (o.kind) {
    case 'chainConquest':
      return { kind: 'chainConquest', cities: o.cities.slice() };
    case 'frontLine':
      return { kind: 'frontLine', points: o.points.map((p) => ({ x: p.x, z: p.z })), push: o.push };
    case 'patrol':
      return { kind: 'patrol', points: o.points.map((p) => ({ x: p.x, z: p.z })) };
    default:
      return { ...o };
  }
}

/**
 * Give an army a new order: its start strength is taken now (for the AI General's fall-back check), the brain starts
 * the order afresh on the next tick, and `armyOrdered` is pushed.
 */
export function setOrder(world: World, army: Army, order: ArmyOrder, commanded = false): void {
  army.order = copyOrder(order);
  army.strength0 = soldiersOf(world, army);
  army.label = ARMY_ORDERS[order.kind].name;
  army.path.length = 0;
  resetBrain(brainOf(armiesOf(world), army.id, THINK_TICKS), world.time);
  world.events.push({ kind: 'armyOrdered', army: army.id, owner: army.owner, order: order.kind, ...(commanded ? { command: copyOrder(order) } : {}) }, world.tick);
}
