import { ELITE_OF } from '../../data/heroes';
import { COUNCIL } from '../../data/signatures';
import { getUnitType } from '../../data/units';
import { WOOD_RADIUS } from '../cities/placement';
import { econOf } from '../economy/state';
import { spawnTrained } from '../economy/training';
import { standingNear } from '../economy/trees';
import type { Building } from '../types';
import type { World } from '../World';

/** A mature grove may be thinned by loggers. A ready squad waits for cover and
 * population space without taking slots reserved by paid training queues. */
export function wardenProblem(world: World, b: Building): string {
  if (standingNear(world, b.x, b.z, WOOD_RADIUS) < COUNCIL.trees) return `Need ${COUNCIL.trees} mature trees within ${WOOD_RADIUS} m`;
  const ps = world.player(b.owner);
  const queued = econOf(world).players[b.owner]!.queuedPop;
  const pop = getUnitType(ELITE_OF.haudenosaunee).pop;
  return ps.pop + queued + pop > ps.popCap ? `Need ${pop} free population` : '';
}

/** Once per second from the signature scan. Paid Wardens and the signature
 * power remain independent. A full guard only starts training upon a loss. */
export function stepCouncil(world: World, b: Building, guard: NonNullable<Building['council']>): void {
  const city = world.getCity(b.city);
  if (city?.owner !== b.owner || city.ruined || world.player(b.owner).defeated) return;
  for (let i = guard.wardens.length - 1; i >= 0; i--) {
    const squad = world.getSquad(guard.wardens[i]!);
    if (!squad || squad.destroyed || squad.owner !== b.owner) guard.wardens.splice(i, 1);
  }
  if (guard.wardens.length >= COUNCIL.limit) return;
  guard.due ??= world.time + COUNCIL.interval;
  if (world.time + 1e-9 < guard.due || wardenProblem(world, b)) return;
  const squad = spawnTrained(world, econOf(world), b, getUnitType(ELITE_OF.haudenosaunee));
  guard.wardens.push(squad.id);
  guard.due = guard.wardens.length < COUNCIL.limit ? world.time + COUNCIL.interval : undefined;
}
