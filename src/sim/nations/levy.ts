import { unitForAge } from '../../data/roster';
import { getUnitType } from '../../data/units';
import { releaseCombat } from '../combat';
import { dismissed } from '../demolish';
import { boostSquad } from '../economy/players';
import { econOf } from '../economy/state';
import { doorOf, endJob } from '../economy/work';
import { vanish } from '../objectives/util';
import type { Building, Command, Squad } from '../types';
import type { World } from '../World';

const LEVY_AGE = 4;
type Farmer = { citizen: Squad; farm: Building };

/** Pair local workers first, then single farmers across the empire. Leave the last odd farmer at work. */
function assignedFarmers(world: World, owner: number): Farmer[] {
  const pairs: Farmer[] = [];
  const singles = new Map<Building, Farmer>();
  for (const citizen of world.squads) {
    if (citizen.owner !== owner || citizen.destroyed || citizen.type.role !== 'citizen' ||
        citizen.garrison >= 0 || citizen.job?.kind !== 'gather' || dismissed(world, citizen)) continue;
    const farm = world.getBuilding(citizen.job.building);
    if (farm?.type !== 'farm' || farm.owner !== owner || farm.state !== 'done' ||
        !farm.workers.includes(citizen.id) || !citizen.soldiers.some(s => s.alive)) continue;
    const first = singles.get(farm);
    if (first) {
      pairs.push(first, { citizen, farm });
      singles.delete(farm);
    } else singles.set(farm, { citizen, farm });
  }
  return pairs.concat([...singles.values()]);
}

function plan(world: World, hall: Building) {
  const ps = world.player(hall.owner);
  const mexica = world.players[hall.owner]?.nation === 'mexica';
  const assigned = mexica ? assignedFarmers(world, hall.owner) : [];
  const eligible = assigned.length;
  const squads = Math.floor(eligible / 2);
  const typeId = unitForAge('mexica', 'shock', Math.max(LEVY_AGE, ps?.age ?? LEVY_AGE))!;
  const type = getUnitType(typeId);
  const used = !!ps?.levyUsed;
  let reason = '';
  if (!mexica) reason = 'Only the Mexica can call the Final Levy';
  else if (ps.defeated || world.outcome) reason = 'The battle is over';
  else if (hall.type !== 'town_hall' || hall.state !== 'done' ||
      (hall.city >= 0 && world.getCity(hall.city)?.owner !== hall.owner)) reason = 'Requires a finished Town Hall in your city';
  else if (used) reason = 'Final Levy already called';
  else if (ps.age < LEVY_AGE) reason = 'Requires the Gunpowder Age';
  else if (!squads) reason = 'Assign at least two citizens to farms';
  const preview = { eligible, farmers: squads * 2, squads, soldiers: squads * type.squadSize, typeId, unitName: type.name, used, reason };
  return { assigned, preview };
}

export function levyPreview(world: World, hall: Building) {
  return plan(world, hall).preview;
}

export function applyLevy(world: World, c: Extract<Command, { kind: 'mexicaLevy' }>): void {
  const hall = world.getBuilding(c.building);
  if (!hall || hall.owner !== c.player) return;
  const { assigned, preview } = plan(world, hall);
  if (preview.reason || preview.eligible !== c.eligible) {
    world.events.push({ kind: 'refused', owner: c.player, reason: preview.reason || 'Farmer count changed. Confirm the Final Levy again.' }, world.tick);
    return;
  }
  const ps = world.player(c.player);
  ps.levyUsed = true;
  musterLevy(world, c.player, assigned.slice(0, preview.farmers));
}

/** The Last Bell's levy (sim/capture/lastBell.ts): farmers first, then every citizen within `reach` of the hall. */
export function levyPairs(world: World, owner: number, hall: Building, reach: number): Farmer[] {
  const out = assignedFarmers(world, owner);
  const have = new Set(out.map(f => f.citizen));
  for (const citizen of world.squads) {
    if (citizen.owner === owner && !citizen.destroyed && citizen.type.role === 'citizen' && !have.has(citizen) &&
        Math.hypot(citizen.anchor.x - hall.x, citizen.anchor.z - hall.z) <= reach) out.push({ citizen, farm: hall });
  }
  return out;
}

/** Every two of `men` become one Eagle Warrior squad of `size` men (undefined: a full one) on the first one's field, or at the hall's door. */
export function musterLevy(world: World, owner: number, men: Farmer[], size?: number): Squad[] {
  const st = econOf(world);
  const ps = world.player(owner);
  const typeId = unitForAge('mexica', 'shock', Math.max(LEVY_AGE, ps.age))!;
  const spent = men.slice(0, men.length - men.length % 2).map(f => f.citizen);
  const out: Squad[] = [];
  releaseCombat(world, spent);
  for (const citizen of spent) {
    citizen.jobQueue.length = citizen.queue.length = 0;
    endJob(world, st, citizen, false);
    vanish(citizen);
  }
  // Farms are walkable. Muster on the first field of each pair, keeping their population
  // in place so a full empire can mobilize without taking slots from queued training.
  for (let i = 0; i < spent.length; i += 2) {
    const { farm } = men[i]!;
    const at = { x: farm.x, z: farm.z };
    if (farm.type !== 'farm') doorOf(world, farm, 3, at);
    const sq = world.spawnSquad(owner, typeId, at, farm.rot, size);
    boostSquad(world, sq);
    sq.levyPop = spent[i]!.type.pop + spent[i + 1]!.type.pop;
    ps.stats.trained++;
    out.push(sq);
    world.events.push({ kind: 'unitTrained', squad: sq.id, building: farm.id, owner }, world.tick);
  }
  return out;
}
