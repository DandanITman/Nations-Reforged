import { gatherLimit } from '../data/buildings';
// Civil unit queries for the economy input and HUD (docs/TECH.md section 22.5): idle citizens, the next
// idle one in a cycle, the nearest idle worker, and which civil units a building takes as workers.
// Plain functions over sim data, no DOM.

import { BUILDINGS } from '../data/buildings';
import type { NationId } from '../data/nations';
import { UNIT_TYPES, type UnitRole, type UnitTypeDef } from '../data/units';
import { joinsArmies } from '../sim/armies';
import { cityfortSite } from '../sim/cities/urban';
import type { Building, Squad } from '../sim/types';
import type { World } from '../sim/World';

/** True for civil units (citizens, scouts, caravans, ...), false for military squads. */
export const isCivil = (sq: Squad): boolean => !joinsArmies(sq);

/** True when a squad still has a living soldier. */
function alive(sq: Squad): boolean {
  const list = sq.soldiers;
  for (let i = 0; i < list.length; i++) if (list[i]!.alive) return true;
  return false;
}

/** An idle civil unit: no job, not walking somewhere, alive and not fleeing. */
export function isIdleCivil(sq: Squad): boolean {
  return isCivil(sq) && sq.job === null && !sq.moving && !sq.destroyed && !sq.retreating && alive(sq);
}

/** Ids of `player`'s idle units of `role`, in id order, into `out` (cleared first). Units sheltering in a Town Hall are not idle. */
export function idleIds(world: World, player: number, role: UnitRole, out: number[]): number[] {
  out.length = 0;
  const list = world.squads;
  for (let i = 0; i < list.length; i++) {
    const sq = list[i]!;
    if (sq.owner === player && sq.type.role === role && sq.garrison < 0 && isIdleCivil(sq)) out.push(sq.id);
  }
  out.sort((a, b) => a - b);
  return out;
}

/** How many idle units of `role` `player` has (the idle citizen button's count; same rule as idleIds). No allocation. */
export function idleCount(world: World, player: number, role: UnitRole): number {
  let n = 0;
  const list = world.squads;
  for (let i = 0; i < list.length; i++) {
    const sq = list[i]!;
    if (sq.owner === player && sq.type.role === role && sq.garrison < 0 && isIdleCivil(sq)) n++;
  }
  return n;
}

/** The id after `last` in a sorted id list, wrapping to the first. -1 when the list is empty. */
export function nextInCycle(ids: readonly number[], last: number): number {
  if (ids.length === 0) return -1;
  for (let i = 0; i < ids.length; i++) if (ids[i]! > last) return ids[i]!;
  return ids[0]!;
}

/** `player`'s idle unit of `role` nearest (x, z), or null. */
export function nearestIdle(world: World, player: number, role: UnitRole, x: number, z: number): Squad | null {
  let best: Squad | null = null;
  let bestD2 = Infinity;
  const list = world.squads;
  for (let i = 0; i < list.length; i++) {
    const sq = list[i]!;
    if (sq.owner !== player || sq.type.role !== role || !isIdleCivil(sq)) continue;
    const dx = sq.anchor.x - x;
    const dz = sq.anchor.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = sq;
    }
  }
  return best;
}

/** The civil role that gathers at a finished building (scholars study at the university), or null. */
export function gatherRole(b: Building): UnitRole | null {
  if (b.state !== 'done') return null;
  const def = BUILDINGS[b.type];
  if (b.service==='in_sun' && b.type==='temple') return 'scholar';
  if (def.gathers === null || def.workers <= 0) return null;
  return b.type === 'university' ? 'scholar' : 'citizen';
}

/** The civil role the building's plus button sends: builders to a site, else its gatherers, or null. */
export function workerRole(b: Building): UnitRole | null {
  return b.state === 'site' && !cityfortSite(b) ? 'citizen' : gatherRole(b);
}

/**
 * True when a civil unit of `role` can be sent to work at the building: citizens build sites and repair,
 * gatherers gather (scholars study at the university), and caravans take a trade route at a finished market.
 */
export function acceptsWorker(b: Building, role: UnitRole): boolean {
  if (cityfortSite(b)) return false;
  if (role === 'citizen' && (b.state === 'site' || (b.state === 'done' && b.integrity < b.maxIntegrity))) return true;
  if (role === 'caravan') return b.type === 'market' && b.state === 'done';
  return role !== 'military' && gatherRole(b) === role;
}

/** acceptsWorker for one squad: the Khmer work elephant takes farms and woodcutters, never a market. */
export function takesSquad(b: Building, sq: Squad): boolean {
  if (sq.hauls) return b.state === 'done' && (b.type === 'farm' || b.type === 'woodcutter');
  return acceptsWorker(b, sq.type.role);
}

/** Most workers the building takes (gather slots), or 0 for no limit (sites and repairs). */
export function workerSlots(b: Building): number {
  if (b.state !== 'done') return 0;
  const def = BUILDINGS[b.type];
  return def.gathers !== null ? gatherLimit(b) : 0;
}

/** Work spots the sim lays out around every building, at least (its builder limit for a work order). */
export const MIN_WORK_SPOTS = 8;

/** Most builders a work order can put on a site: one per work spot (the sim refuses more). */
export function builderSlots(b: Building): number {
  return cityfortSite(b) ? 0 : Math.max(gatherLimit(b), MIN_WORK_SPOTS);
}

/** The squad that joined `b` last and still works there (gathering or building), or null. */
export function lastWorkerOf(world: World, b: Building): Squad | null {
  const list = b.workers;
  for (let i = list.length - 1; i >= 0; i--) {
    const sq = world.getSquad(list[i]!);
    const job = sq?.job;
    if (!sq || sq.destroyed || !job || job.kind === 'trade' || job.kind === 'rare' || job.building !== b.id) continue;
    return sq;
  }
  return null;
}

const civilByNation = new Map<string, UnitTypeDef>();
for (const u of UNIT_TYPES) if (u.role !== 'military') civilByNation.set(`${u.nation}:${u.role}`, u);

/** The civil unit type of `role` for a nation (citizen, scout, caravan, ...), or null. */
export function civilUnitFor(nation: NationId, role: UnitRole): UnitTypeDef | null {
  return civilByNation.get(`${nation}:${role}`) ?? null;
}
