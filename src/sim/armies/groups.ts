// Attack Area for squads outside armies (play-test round 11, docs/TECH.md section 24.2): the 'attackArea'
// command puts the named own military squads (not in an army) into an Attack Area group. A group is an
// Army object kept here, not in World.armies: the army brain thinks for it on the same schedule and runs
// the same order handler (orders/field.ts orderAttackRegion), but the squads stay outside armies
// (Squad.army -1), the group has no name, general, doctrine choice or reinforcements, and no army panel,
// armies bar entry or army count sees it. A squad leaves its group on any direct order (manual.ts calls
// leaveAreaGroups), Dig In, Retreat, joining an army, or when it dies; an empty group is dropped.
// Groups live in the armies state beside the world; a replay makes them again from the recorded commands,
// so saves need nothing new.

import { ATTACK_AREA, attackAreaRadius } from '../../data/armies';
import type { Army, Command, Squad } from '../types';
import type { World } from '../World';
import { THINK_TICKS } from './members';
import { aliveOf } from './strength';
import { armiesOf, brainOf, clearRec, recOf, resetBrain, type ArmiesState } from './state';

/** The widest circle a command may ask for (m); a bad radius takes the default for the squad count. */
const MAX_R = ATTACK_AREA.ai * 2;

/** The Attack Area groups of the world (every player). */
export function areaGroups(world: World): readonly Army[] {
  return armiesOf(world).groups;
}

/** The Attack Area group squad `id` is in, or null. */
export function areaGroupOf(world: World, id: number): Army | null {
  const list = armiesOf(world).groups;
  for (let i = 0; i < list.length; i++) if (list[i]!.squads.includes(id)) return list[i]!;
  return null;
}

/** Squads an Attack Area command takes: own living military squads outside armies, not sheltered or retreating. */
export const takesAttackArea = (sq: Squad, player: number): boolean =>
  !sq.destroyed && sq.owner === player && sq.type.role === 'military' && sq.army < 0 && sq.garrison < 0 && !sq.retreating;

/** Drop group `i` and its brain. */
function drop(st: ArmiesState, i: number): void {
  const g = st.groups[i]!;
  st.brains.delete(g.id);
  st.groups.splice(i, 1);
}

/** The 'attackArea' command: the squads leave any group they are in and make a new one on the order. */
export function applyAttackArea(world: World, cmd: Extract<Command, { kind: 'attackArea' }>): void {
  const squads: Squad[] = [];
  for (let i = 0; i < cmd.squadIds.length; i++) {
    const sq = world.getSquad(cmd.squadIds[i]!);
    if (sq !== undefined && takesAttackArea(sq, cmd.player) && !squads.includes(sq)) squads.push(sq);
  }
  if (squads.length === 0) {
    world.events.push({ kind: 'refused', owner: cmd.player, reason: 'Select military squads outside armies' }, world.tick);
    return;
  }
  if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.z)) {
    world.events.push({ kind: 'refused', owner: cmd.player, reason: 'Unknown target' }, world.tick);
    return;
  }
  const st = armiesOf(world);
  leaveAreaGroups(world, squads);
  const r = Number.isFinite(cmd.r) && cmd.r > 0 ? Math.min(cmd.r, MAX_R) : attackAreaRadius(squads.length);
  let soldiers = 0;
  for (let i = 0; i < squads.length; i++) soldiers += aliveOf(squads[i]!);
  const g: Army = {
    id: -++st.groupSeq,
    owner: cmd.player,
    name: '',
    squads: squads.map((sq) => sq.id),
    general: -1,
    doctrine: 'methodical',
    order: { kind: 'attackRegion', x: cmd.x, z: cmd.z, r },
    label: 'Attack Area',
    path: [],
    reinforce: false,
    autoSkills: { rally: false, inspire: false, forcedMarch: false },
    strength0: soldiers,
  };
  st.groups.push(g);
  world.events.push({ kind: 'armyOrdered', army: g.id, owner: g.owner, order: 'attackRegion', command: { kind: 'attackRegion', x: cmd.x, z: cmd.z, r } }, world.tick);
  resetBrain(brainOf(st, g.id, THINK_TICKS), world.time);
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    // The brain gives every squad its orders afresh; a Shift queue or an attack move sweep would keep it off them.
    clearRec(recOf(st, sq));
    sq.queue.length = 0;
    if (sq.order.sweep !== undefined) delete sq.order.sweep;
  }
}

/** The squads leave the Attack Area groups they are in (a direct order); a group left empty is dropped. */
export function leaveAreaGroups(world: World, squads: readonly Squad[]): void {
  const st = armiesOf(world);
  if (st.groups.length === 0 || squads.length === 0) return;
  for (let i = st.groups.length - 1; i >= 0; i--) {
    const ids = st.groups[i]!.squads;
    let w = 0;
    for (let k = 0; k < ids.length; k++) {
      const id = ids[k]!;
      if (squads.some((sq) => sq.id === id)) continue;
      ids[w++] = id;
    }
    ids.length = w;
    if (w === 0) drop(st, i);
  }
}

/** Squads gone, retreating, sheltered, taken over or in an army leave their groups; empty groups are dropped. */
export function pruneGroups(world: World, st: ArmiesState): void {
  for (let i = st.groups.length - 1; i >= 0; i--) {
    const g = st.groups[i]!;
    const ids = g.squads;
    let w = 0;
    for (let k = 0; k < ids.length; k++) {
      const sq = world.getSquad(ids[k]!);
      if (sq === undefined || sq.destroyed || sq.army >= 0 || sq.retreating || sq.garrison >= 0 || sq.owner !== g.owner) continue;
      ids[w++] = ids[k]!;
    }
    ids.length = w;
    if (w === 0) drop(st, i);
  }
}
