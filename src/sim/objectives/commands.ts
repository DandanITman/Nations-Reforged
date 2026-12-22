// Objective commands (docs/TECH.md section 26.2): bribe a city-state, explore ruins, pick up and house
// relics, hire mercenaries. Each checks who gives it (the player, or the owner of the named squads),
// ownership and distance, and refuses with short UI text. objectiveOffer gives the bribe and hire
// buttons their price and what blocks them.

import { MERCENARY, OBJECTIVES } from '../../data/objectives';
import type { Cost } from '../../data/resources';
import { unitForAge } from '../../data/roster';
import { getUnitType } from '../../data/units';
import { allied } from '../cities/sides';
import { missing, nationOf, notEnough, pay } from '../economy/players';
import type { Command, Objective, Squad } from '../types';
import type { World } from '../World';
import { bribe, bribeCost, bribeProblem } from './citystate';
import { freeCityOrder } from './freeCities';
import { carriedBy, dropRelic, templeProblem } from './relics';
import type { ObjState } from './state';
import { setTask } from './tasks';
import { thievesOrder } from './thieves';
import { ageOf, refuse, spawnNear } from './util';

/** Existing, living squads among `ids` (no duplicates), all of the first one's owner. */
function squadsOf(world: World, ids: readonly number[]): Squad[] {
  const out: Squad[] = [];
  if (!Array.isArray(ids)) return out;
  for (const id of ids) {
    const sq = world.getSquad(id);
    if (sq === undefined || sq.destroyed || out.includes(sq)) continue;
    if (out.length > 0 && sq.owner !== out[0]!.owner) continue;
    out.push(sq);
  }
  return out;
}

/** True for a player id that may give orders (in the match, not the neutral side). */
function validPlayer(world: World, st: ObjState, p: number): boolean {
  return Number.isInteger(p) && p >= 0 && p < world.playerStates.length && p !== st.neutral;
}

/** The unit mercenaries come as for `player`: the age's best cavalry, else its best shock infantry. */
export function mercenaryType(world: World, player: number): string | null {
  const nation = nationOf(world, player);
  const age = ageOf(world, player);
  return unitForAge(nation, 'heavyCav', age) ?? unitForAge(nation, 'shock', age);
}

/** True when one of `player`'s squads stands within `r` of (x, z). */
function squadNear(world: World, player: number, x: number, z: number, r: number): boolean {
  for (const sq of world.squads) {
    if (sq.owner !== player || sq.destroyed) continue;
    if ((sq.anchor.x - x) ** 2 + (sq.anchor.z - z) ** 2 <= r * r) return true;
  }
  return false;
}

/** Why `player` cannot hire at camp `o` now, or null when they can. */
function hireProblem(world: World, st: ObjState, player: number, o: Objective): string | null {
  const ps = world.playerStates[player];
  if (ps === undefined || player === st.neutral) return 'Unknown player';
  if (ps.defeated) return 'You are out of the match';
  if (o.timer > 0) return `Ready in ${Math.ceil(o.timer)} s`;
  if (!squadNear(world, player, o.x, o.z, OBJECTIVES.mercenaryCamp.effectRadius)) return 'Needs a squad at the camp';
  const id = mercenaryType(world, player);
  if (id === null) return 'No mercenaries for your age';
  if (ps.pop + getUnitType(id).pop > ps.popCap) return 'Population cap reached. Build houses';
  const short = missing(ps, MERCENARY.cost);
  return short !== null ? notEnough(short) : null;
}

function hire(world: World, st: ObjState, player: number, o: Objective): void {
  if (o.kind !== 'mercenaryCamp') {
    refuse(world, player, 'Not a mercenary camp');
    return;
  }
  const why = hireProblem(world, st, player, o);
  if (why !== null) {
    refuse(world, player, why);
    return;
  }
  const id = mercenaryType(world, player)!;
  // No walkable ground at the camp: nothing is paid.
  const sq = spawnNear(world, player, id, o.x, o.z, 0);
  if (sq === null) {
    refuse(world, player, 'No room at the camp');
    return;
  }
  pay(world.player(player), MERCENARY.cost);
  o.timer = MERCENARY.cooldown;
  world.events.push({ kind: 'mercenariesHired', objective: o.id, owner: player, squad: sq.id }, world.tick);
}

/** Scouts among the squads walk to the ruins and explore them. */
function explore(world: World, st: ObjState, squads: Squad[], o: Objective | undefined): void {
  const owner = squads[0]!.owner;
  if (o === undefined || o.kind !== 'ruins') {
    refuse(world, owner, 'Not ruins');
    return;
  }
  if (o.used) {
    refuse(world, owner, 'Already explored');
    return;
  }
  let any = false;
  for (const sq of squads) {
    if (sq.type.role !== 'scout') continue;
    setTask(world, st, sq, 'explore', o.id);
    any = true;
  }
  if (!any) refuse(world, owner, 'Needs a scout');
}

/** The first priest among the squads walks to the relic and takes it (from the ground or a temple). */
function pick(world: World, st: ObjState, squads: Squad[], relic: number): void {
  const owner = squads[0]!.owner;
  const r = world.getRelic(relic);
  if (r === undefined) return;
  const priests = squads.filter((sq) => sq.type.role === 'priest' && !sq.retreating);
  if (priests.length === 0) {
    refuse(world, owner, 'Needs a priest');
    return;
  }
  if (r.carrier >= 0) {
    refuse(world, owner, r.owner === owner ? 'Already carried' : 'Carried by a priest');
    return;
  }
  if (r.temple >= 0 && r.owner !== owner && r.owner >= 0 && allied(world, r.owner, owner)) {
    refuse(world, owner, 'An allied temple');
    return;
  }
  const free = priests.find((sq) => carriedBy(world, sq.id) === undefined);
  if (free === undefined) {
    refuse(world, owner, 'Already carrying a relic');
    return;
  }
  setTask(world, st, free, 'pick', r.id);
}

/** Carrying priests house their relics in a temple, or drop them where they stand (building -1). */
function house(world: World, st: ObjState, squads: Squad[], building: number): void {
  const owner = squads[0]!.owner;
  const carriers = squads.filter((sq) => sq.type.role === 'priest' && carriedBy(world, sq.id) !== undefined);
  if (carriers.length === 0) {
    refuse(world, owner, 'No relic carried');
    return;
  }
  if (building === -1) {
    for (const sq of carriers) dropRelic(world, carriedBy(world, sq.id)!);
    return;
  }
  const b = world.getBuilding(building);
  const why = templeProblem(world, b, carriers[0]!);
  if (why !== null) {
    refuse(world, owner, why);
    return;
  }
  for (const sq of carriers) setTask(world, st, sq, 'house', building);
}

/** Apply an objective command: bribe, exploreRuin, pickRelic, houseRelic, hireMercenaries, thieves. */
export function applyCommand(world: World, st: ObjState, cmd: Command): void {
  switch (cmd.kind) {
    case 'freeCity':
      if (validPlayer(world, st, cmd.player)) freeCityOrder(world, st, cmd);
      return;
    case 'thieves':
      if (validPlayer(world, st, cmd.player)) thievesOrder(world, st, cmd);
      return;
    case 'bribe': {
      if (!validPlayer(world, st, cmd.player)) return;
      const o = world.getObjective(cmd.objective);
      if (o === undefined) return;
      bribe(world, st, cmd.player, o);
      return;
    }
    case 'hireMercenaries': {
      if (!validPlayer(world, st, cmd.player)) return;
      const o = world.getObjective(cmd.objective);
      if (o === undefined) return;
      hire(world, st, cmd.player, o);
      return;
    }
    case 'exploreRuin':
    case 'pickRelic':
    case 'houseRelic': {
      const squads = squadsOf(world, cmd.squadIds);
      if (squads.length === 0 || !validPlayer(world, st, squads[0]!.owner)) return;
      if (cmd.kind === 'exploreRuin') explore(world, st, squads, world.getObjective(cmd.objective));
      else if (cmd.kind === 'pickRelic') pick(world, st, squads, cmd.relic);
      else house(world, st, squads, cmd.building);
      return;
    }
    default:
      return;
  }
}

/** The bribe, hire or explore button of an objective for a player: its price and what blocks it (null when allowed). */
export function offerFor(world: World, st: ObjState, player: number, o: Objective): { cost: Cost; problem: string | null } | null {
  switch (o.kind) {
    case 'cityState':
      return { cost: { ...bribeCost(world, player) }, problem: bribeProblem(world, st, player, o) };
    case 'mercenaryCamp':
      return { cost: { ...MERCENARY.cost }, problem: hireProblem(world, st, player, o) };
    case 'ruins':
      return { cost: {}, problem: o.used ? 'Already explored' : null };
    default:
      return null;
  }
}
