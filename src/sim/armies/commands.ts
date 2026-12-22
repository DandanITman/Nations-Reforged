// Army commands (docs/TECH.md section 24.2): createArmy, disbandArmy, armyAdd, armyRemove, armyOrder,
// sendAllArmies and armySettings, with the order rules (orderProblem) the UI shows on greyed buttons.
// Also the squad Retreat command (TECH 32): a whole army in the list retreats as an army, the other
// squads leave their armies and run on their own (retreat.ts). A direct squad order ends the army's
// order for the squads it names (manual.ts); a new army order clears that.

import { ARMY, ARMY_ORDERS, ATTACK_AREA, attackAreaRadius, DOCTRINES, GENERAL_SKILLS, RETREATING, type Doctrine, type GeneralSkill } from '../../data/armies';
import { allied, hostile } from '../cities/sides';
import type { Army, ArmyOrder, Command, Squad } from '../types';
import type { World } from '../World';
import { atPeace, offensiveOrder, PEACE_REASON } from '../peace';
import { applyAttackArea } from './groups';
import { clearSquadManual, takeBack } from './manual';
import { disband, firstGeneral, hasGeneral, joinArmy, joinsArmies, leaveArmy, setOrder, soldiersOf } from './members';
import { mustStand } from '../heroes/buffs';
import { canRetreat, nearestOwnCity, retreatArmy, startRetreat } from './retreat';
import { aliveOf, strengthOf } from './strength';

/** "1st", "2nd", "3rd", "4th" ... */
function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  const o = n % 10;
  return `${n}${o === 1 ? 'st' : o === 2 ? 'nd' : o === 3 ? 'rd' : 'th'}`;
}

/** The lowest free army name of a player: "1st Army", "2nd Army" ... */
function armyName(world: World, owner: number): string {
  for (let n = 1; ; n++) {
    const name = `${ordinal(n)} Army`;
    if (!world.armies.some((a) => a.owner === owner && a.name === name)) return name;
  }
}

const refuse = (world: World, owner: number, reason: string): void => {
  world.events.push({ kind: 'refused', owner, reason }, world.tick);
};

/**
 * Own squads among the ids that may join an army (military, supply wagons and priests: members.ts
 * joinsArmies; not sheltered), without duplicates. A retreating squad may join an army: it keeps running
 * and the army takes it on arrival.
 */
function eligible(world: World, player: number, ids: readonly number[]): Squad[] {
  const out: Squad[] = [];
  for (let i = 0; i < ids.length; i++) {
    const sq = world.getSquad(ids[i]!);
    if (sq === undefined || sq.destroyed || sq.owner !== player || !joinsArmies(sq) || sq.garrison >= 0) continue;
    if (!out.includes(sq)) out.push(sq);
  }
  return out;
}

/** The player's own army by id, or undefined. */
function ownArmy(world: World, player: number, id: number): Army | undefined {
  const a = world.getArmy(id);
  return a !== undefined && a.owner === player ? a : undefined;
}

/** Make a new army from own military squads (they leave any other army). Returns it, or null when refused. */
export function createArmy(world: World, player: number, ids: readonly number[]): Army | null {
  const squads = eligible(world, player, ids);
  // Priests go with an army; they do not make one on their own.
  if (!squads.some((sq) => sq.type.role !== 'priest')) {
    refuse(world, player, 'Select military squads');
    return null;
  }
  // Armies the player keeps (one whose every squad moves into the new army is disbanded by the move).
  let count = 0;
  for (const a of world.armies) {
    if (a.owner !== player) continue;
    let emptied = a.squads.length > 0;
    for (let k = 0; k < a.squads.length && emptied; k++) {
      const id = a.squads[k]!;
      if (!squads.some((q) => q.id === id)) emptied = false;
    }
    if (!emptied) count++;
  }
  if (count >= ARMY.maxArmies) {
    refuse(world, player, `At most ${ARMY.maxArmies} armies`);
    return null;
  }
  const army: Army = {
    id: world.newArmyId(),
    owner: player,
    name: '',
    squads: [],
    general: -1,
    doctrine: 'methodical',
    order: { kind: 'none' },
    label: 'Idle',
    path: [],
    reinforce: false,
    autoSkills: { rally: true, inspire: true, forcedMarch: true, ...world.playerStates[player]?.autoSkills },
    strength0: 0,
  };
  // A stance chosen on the selection before Make Army should carry through too.
  const shared = squads[0]!.stanceWish;
  if (shared && squads.every(sq => sq.stanceWish === shared)) army.stance = shared;
  world.addArmy(army);
  for (let i = 0; i < squads.length; i++) {
    clearSquadManual(world, squads[i]!.id);
    joinArmy(world, army, squads[i]!, true);
  }
  // Named once the squads joined: an army they emptied is gone and its name is free again.
  army.name = armyName(world, player);
  army.strength0 = soldiersOf(world, army);
  world.events.push({ kind: 'armyCreated', army: army.id, owner: player }, world.tick);
  return army;
}

/**
 * Attack Area on region `region`: the circle around the region's centre, `r` m wide
 * (ATTACK_AREA.ai by default). Null when the map has no such region.
 */
export function attackAreaOnRegion(world: World, region: number, r: number = ATTACK_AREA.ai): ArmyOrder | null {
  const reg = world.map.regions.find((g) => g.id === region);
  return reg === undefined ? null : { kind: 'attackRegion', x: reg.x, z: reg.z, r };
}

/**
 * Attack Region took a whole region; Attack Area (same kind) takes a circle on the
 * ground. An old order with a region (a save's or a replay's record) attacks the circle around that
 * region's centre, sized for `army`. Any other order comes back as it is.
 */
export function upgradeOrder(world: World, army: Army | null, order: ArmyOrder): ArmyOrder {
  if (order.kind !== 'attackRegion') return order;
  const old = (order as { region?: unknown }).region;
  if (typeof old !== 'number' || (Number.isFinite(order.x) && Number.isFinite(order.z))) return order;
  const r = army !== null ? attackAreaRadius(army.squads.length) : ATTACK_AREA.radius;
  return attackAreaOnRegion(world, old, r) ?? { kind: 'attackRegion', x: Number.NaN, z: Number.NaN, r };
}

/** Give an army an order (squads hand-ordered out of the last one follow it again); Retreat also starts every member's run to the city. */
function giveOrder(world: World, a: Army, order: ArmyOrder): void {
  takeBack(world, a.id);
  setOrder(world, a, order, true);
  if (order.kind === 'retreat') retreatArmy(world, a);
}

/** The Retreat command (GDD 10.3): selected squads run to the nearest own city. */
function retreatSquads(world: World, player: number, ids: readonly number[]): void {
  const squads: Squad[] = [];
  for (let i = 0; i < ids.length; i++) {
    const sq = world.getSquad(ids[i]!);
    if (sq !== undefined && sq.owner === player && canRetreat(sq) && !squads.includes(sq)) squads.push(sq);
  }
  if (squads.length === 0) {
    const stand = ids.some((id) => {
      const sq = world.getSquad(id);
      return sq !== undefined && sq.owner === player && mustStand(sq);
    });
    refuse(world, player, stand ? 'They stand with Theodora: no retreat' : 'Select military squads');
    return;
  }
  if (nearestOwnCity(world, player, squads[0]!.anchor.x, squads[0]!.anchor.z) === null) {
    refuse(world, player, 'No city to fall back to');
    return;
  }
  // A whole army in the list retreats as an army (it defends the city once there).
  for (let i = 0; i < squads.length; i++) {
    const a = world.getArmy(squads[i]!.army);
    if (a === undefined || a.owner !== player || a.order.kind === 'retreat') continue;
    let whole = true;
    for (let k = 0; k < a.squads.length && whole; k++) {
      const m = world.getSquad(a.squads[k]!);
      if (m !== undefined && !m.destroyed && !squads.includes(m)) whole = false;
    }
    if (whole) giveOrder(world, a, { kind: 'retreat' });
  }
  // The rest leave their armies and run on their own.
  const rest: Squad[] = [];
  let x = 0;
  let z = 0;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.retreating || sq.destroyed) continue;
    clearSquadManual(world, sq.id);
    if (sq.army >= 0) leaveArmy(world, sq);
    rest.push(sq);
    x += sq.anchor.x;
    z += sq.anchor.z;
  }
  if (rest.length === 0) return;
  const city = nearestOwnCity(world, player, x / rest.length, z / rest.length);
  if (city !== null) startRetreat(world, rest, city);
}

/** Apply an army command: createArmy, disbandArmy, armyAdd, armyRemove, armyOrder, sendAllArmies, armySettings, retreat. */
export function applyArmyCommand(world: World, cmd: Command): void {
  switch (cmd.kind) {
    case 'retreat':
      retreatSquads(world, cmd.player, cmd.squadIds);
      return;
    case 'createArmy':
      createArmy(world, cmd.player, cmd.squadIds);
      return;
    case 'disbandArmy': {
      const a = ownArmy(world, cmd.player, cmd.army);
      if (a !== undefined) disband(world, a);
      return;
    }
    case 'armyAdd': {
      const a = ownArmy(world, cmd.player, cmd.army);
      if (a === undefined) {
        refuse(world, cmd.player, 'Unknown army');
        return;
      }
      // A squad of another army moves over; enemy, civil and sheltered squads are refused.
      const squads = eligible(world, cmd.player, cmd.squadIds);
      if (squads.length === 0) {
        refuse(world, cmd.player, addProblem(world, cmd.player, a, cmd.squadIds));
        return;
      }
      for (let i = 0; i < squads.length; i++) {
        // A squad added again follows the army's order.
        clearSquadManual(world, squads[i]!.id);
        joinArmy(world, a, squads[i]!);
      }
      return;
    }
    case 'armyRemove': {
      let removed = 0;
      for (let i = 0; i < cmd.squadIds.length; i++) {
        const sq = world.getSquad(cmd.squadIds[i]!);
        if (sq === undefined || sq.owner !== cmd.player || sq.army < 0) continue;
        clearSquadManual(world, sq.id);
        leaveArmy(world, sq);
        removed++;
      }
      if (removed === 0) refuse(world, cmd.player, 'Select squads of an army');
      return;
    }
    case 'attackArea':
      if (atPeace(world)) return refuse(world, cmd.player, PEACE_REASON);
      applyAttackArea(world, cmd);
      return;
    case 'armyOrder': {
      const a = ownArmy(world, cmd.player, cmd.army);
      if (a === undefined) {
        refuse(world, cmd.player, 'Unknown army');
        return;
      }
      const order = upgradeOrder(world, a, cmd.order);
      const problem = orderProblem(world, a, order);
      if (problem !== null) refuse(world, cmd.player, problem);
      else giveOrder(world, a, order);
      return;
    }
    case 'sendAllArmies': {
      // Armies that cannot take the order are skipped; it is refused only when none could.
      let first: string | null = null;
      let given = 0;
      for (let i = 0; i < world.armies.length; i++) {
        const a = world.armies[i]!;
        if (a.owner !== cmd.player) continue;
        const order = upgradeOrder(world, a, cmd.order);
        const problem = orderProblem(world, a, order);
        if (problem === null) {
          giveOrder(world, a, order);
          given++;
        } else first ??= problem;
      }
      if (given === 0) refuse(world, cmd.player, first ?? 'No armies');
      return;
    }
    case 'armySettings': {
      const a = ownArmy(world, cmd.player, cmd.army);
      if (a === undefined) return;
      if (cmd.doctrine !== null && Object.prototype.hasOwnProperty.call(DOCTRINES, cmd.doctrine)) a.doctrine = cmd.doctrine as Doctrine;
      if (cmd.reinforce !== null) a.reinforce = cmd.reinforce === true;
      if (cmd.autoSkills !== null) {
        for (const k of Object.keys(cmd.autoSkills) as GeneralSkill[]) {
          const v = cmd.autoSkills[k];
          // Skills without an auto-cast toggle (Siege Camp, Nagashino Volley) are skipped.
          if (!Object.hasOwn(GENERAL_SKILLS, k) || k === 'siegeCamp' || k === 'nagashino' || typeof v !== 'boolean') continue;
          if (cmd.playerWide && world.players[cmd.player]?.isHuman) {
            (world.player(cmd.player).autoSkills ??= {})[k] = v;
            for (const army of world.armies) if (army.owner === cmd.player) army.autoSkills[k] = v;
          } else {
            // Existing saves and scripted per-army orders have no playerWide flag.
            a.autoSkills[k] = v;
          }
        }
      }
      return;
    }
    default:
      return;
  }
}

/**
 * Why none of `ids` can join `army` (short UI text): an enemy squad, a civil one, one sheltered in a
 * Town Hall, or every one in this army already.
 */
export function addProblem(world: World, player: number, army: Army, ids: readonly number[]): string {
  let enemy = false;
  let civil = false;
  let inside = false;
  let here = false;
  for (let i = 0; i < ids.length; i++) {
    const sq = world.getSquad(ids[i]!);
    if (sq === undefined || sq.destroyed) continue;
    if (sq.owner !== player) enemy = true;
    else if (!joinsArmies(sq)) civil = true;
    else if (sq.garrison >= 0) inside = true;
    else if (sq.army === army.id) here = true;
  }
  if (enemy) return 'Only your own squads can join';
  if (civil) return 'Only troops, supply wagons and priests can join an army';
  if (inside) return 'That squad is sheltering in a Town Hall';
  if (here) return `Already in ${army.name}`;
  return 'Select squads to add';
}

const finite = (v: number): boolean => Number.isFinite(v);

/** Why `army` cannot take `order` now (short UI text, e.g. "Needs a general"), or null when it can. */
export function orderProblem(world: World, army: Army, order: ArmyOrder): string | null {
  if (atPeace(world) && offensiveOrder(order)) return PEACE_REASON;
  const def = ARMY_ORDERS[order.kind];
  if (def === undefined) return 'Unknown order';
  let any = false;
  for (let i = 0; i < army.squads.length && !any; i++) {
    const sq = world.getSquad(army.squads[i]!);
    if (sq !== undefined && !sq.destroyed) any = true;
  }
  if (!any) return 'No squads';
  if (army.order.kind === 'retreat') return order.kind === 'retreat' ? 'Already retreating' : RETREATING;
  if (def.needsGeneral && !hasGeneral(world, army) && firstGeneral(world, army) < 0) return 'Needs a general';
  const owner = army.owner;
  const regionOk = (id: number): boolean => world.map.regions.some((r) => r.id === id);
  switch (order.kind) {
    case 'attackRegion':
      return finite(order.x) && finite(order.z) && finite(order.r) && order.r > 0 ? null : 'Unknown target';
    case 'defendRegion':
    case 'raid':
      return regionOk(order.region) ? null : 'Unknown region';
    case 'conquer':
    case 'siege': {
      const city = world.getCity(order.city);
      if (city === undefined || city.ruined) return 'Unknown city';
      return hostile(world, owner, city.owner) ? null : 'Not an enemy city';
    }
    case 'chainConquest': {
      if (order.cities.length === 0) return 'No cities chosen';
      for (const id of order.cities) {
        const city = world.getCity(id);
        if (city === undefined || city.ruined) return 'Unknown city';
        if (!hostile(world, owner, city.owner)) return 'Not an enemy city';
      }
      return null;
    }
    case 'defendCity': {
      const city = world.getCity(order.city);
      if (city === undefined || city.ruined) return 'Unknown city';
      return allied(world, owner, city.owner) ? null : 'Not your city';
    }
    case 'captureObjective':
      return finite(order.x) && finite(order.z) ? null : 'Unknown target';
    case 'holdArea':
      return finite(order.x) && finite(order.z) ? null : 'Unknown target';
    case 'digIn':
      return finite(order.x) && finite(order.z) && finite(order.facing) ? null : 'Unknown target';
    case 'frontLine':
      if (order.points.length < 2) return 'Draw a line';
      return order.points.every((p) => finite(p.x) && finite(p.z)) ? null : 'Unknown target';
    case 'patrol':
      if (order.points.length === 0) return 'No route';
      return order.points.every((p) => finite(p.x) && finite(p.z)) ? null : 'Unknown target';
    case 'retreat': {
      let can = false;
      for (let i = 0; i < army.squads.length && !can; i++) {
        const sq = world.getSquad(army.squads[i]!);
        if (sq !== undefined && canRetreat(sq)) can = true;
      }
      if (!can) return 'No squad can retreat';
      return nearestOwnCity(world, owner, 0, 0) !== null ? null : 'No city to fall back to';
    }
    case 'escort': {
      const sq = world.getSquad(order.squad);
      if (sq === undefined || sq.destroyed) return 'Unknown squad';
      if (!allied(world, owner, sq.owner)) return 'Not a friendly squad';
      return sq.army === army.id ? 'Already in this army' : null;
    }
    default:
      return null;
  }
}

/** Soldiers alive in the army, and its strength (soldiers weighted by line) for the UI. */
export function armyStrength(world: World, army: Army): { soldiers: number; strength: number } {
  let soldiers = 0;
  let strength = 0;
  for (let i = 0; i < army.squads.length; i++) {
    const sq = world.getSquad(army.squads[i]!);
    if (sq === undefined) continue;
    const n = aliveOf(sq);
    soldiers += n;
    strength += strengthOf(sq, n);
  }
  return { soldiers, strength };
}
