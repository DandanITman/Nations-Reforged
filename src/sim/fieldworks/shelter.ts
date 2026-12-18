// How many citizens shelter in a Town Hall or a fort (the town bell, docs/TECH.md section 24.4), and
// how many each holds. Combat's structure fire reads it: each TOWN_BELL.citizensPerArrow of them
// (rounded up) add an arrow to every volley of the building they shelter in.
// Play-test round 10: a Town Hall holds TOWN_BELL.capacity plus TOWN_BELL.perLevel per city level,
// a finished own fort TOWN_BELL.fortCapacity and a Watch Fort TOWN_BELL.watchCapacity.
// A leaf of the fieldworks module (state only), so combat can import it without a cycle.

import { TOWN_BELL } from '../../data/alerts';
import { BUILDINGS } from '../../data/buildings';
import { SIGNATURE } from '../../data/signatures';
import type { Building } from '../types';
import type { World } from '../World';
import { fieldStateOf } from './state';

/** Most citizens building `b` shelters when the bell rings (0 when it shelters nobody). */
export function shelterCapacity(world: World, b: Building): number {
  if (b.additions?.includes('by_cellar_escape')) return 8;
  if (b.type === 'town_hall') {
    const level = world.getCity(b.city)?.level ?? 0;
    return TOWN_BELL.capacity + TOWN_BELL.perLevel * Math.max(0, level);
  }
  // Play-test round 10b: England's Royal Keep shelters like a big fort.
  if (b.type === 'royal_keep') return SIGNATURE.keep.shelter;
  if (BUILDINGS[b.type].kind !== 'fort') return 0;
  return b.type === 'watch_fort' ? TOWN_BELL.watchCapacity : TOWN_BELL.fortCapacity;
}

/** Living citizens sheltered in building `id` by a ringing bell (0 when none). */
export function shelteredIn(world: World, id: number): number {
  const bells = fieldStateOf(world).bells;
  let n = 0;
  for (let i = 0; i < bells.length; i++) {
    const inside = bells[i]!.inside;
    for (let k = 0; k < inside.length; k++) {
      const sq = world.getSquad(inside[k]!);
      if (sq === undefined || sq.destroyed || sq.garrison !== id) continue;
      for (let j = 0; j < sq.soldiers.length; j++) if (sq.soldiers[j]!.alive) n++;
    }
  }
  return n;
}

/** Arrows `n` sheltered citizens add to a volley: one per TOWN_BELL.citizensPerArrow, rounded up. */
export const shelterVolley = (n: number): number => Math.ceil(n / TOWN_BELL.citizensPerArrow);
