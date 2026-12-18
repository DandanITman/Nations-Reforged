// Rebuild (docs/TECH.md section 23.2, GDD 7.2 and 8.1): the city panel's one button that turns every
// razed foundation of an own city (its buildings and wall pieces, and the standalone forts in its
// territory) back into sites at half price. Pieces cost half of what their plan paid. Citizens then
// build them with the full build time.

import { BUILDINGS } from '../../data/buildings';
import { localService } from '../../data/legacy';
import { RESOURCES, type Cost } from '../../data/resources';
import { collapseOf } from '../demolish';
import { basePriceOf } from '../economy/construction';
import { reopenSite } from '../economy/ownership';
import { heightAt } from '../map/heightfield';
import { missing, notEnough, pay, scaleCost } from '../economy/players';
import { econOf } from '../economy/state';
import type { Building, City } from '../types';
import type { World } from '../World';

/** Share of the price a rebuild costs. */
export const REBUILD_SHARE = 0.5;

/** Scratch list of foundations. */
const found: Building[] = [];

/**
 * Razed foundations the Rebuild button of `city` restores, in world order (into `out`). Foundations
 * under water (the dam's flood) are lost for good.
 */
export function foundationsOf(world: World, city: City, out: Building[]): Building[] {
  out.length = 0;
  if (city.ruined) return out;
  const list = world.buildings;
  const map = world.map;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.state !== 'razed' || b.owner !== city.owner) continue;
    // Replace a lost workshop through the Great Tent. Rebuild must not duplicate a cart in transit.
    if (world.players[city.owner]?.nation === 'mongols' && localService('mongols', b.type)) continue;
    // Play-test round 11: a deleted building coming down (sim/demolish) is not a foundation.
    if (collapseOf(world, b.id) !== undefined) continue;
    if (heightAt(map, b.x, b.z) < map.waterLevel) continue;
    if (b.city === city.id || (BUILDINGS[b.type].kind === 'fort' && world.territory.cityAt(b.x, b.z) === city.id)) out.push(b);
  }
  return out;
}

/** Rebuild price of one foundation: half its full price (its type's cost, a wonder's, or what a wall piece's plan paid). */
export function rebuildPrice(b: Building): Cost {
  return scaleCost(basePriceOf(b), REBUILD_SHARE);
}

/** Sum of the rebuild prices of `list`. */
function total(list: readonly Building[]): Cost {
  const out: Cost = {};
  for (const b of list) {
    const c = rebuildPrice(b);
    for (const r of RESOURCES) {
      const v = c[r];
      if (v !== undefined && v > 0) out[r] = (out[r] ?? 0) + v;
    }
  }
  return out;
}

/** The Rebuild button of a city: how many razed foundations and the price, or null when there are none. */
export function rebuildOffer(world: World, cityId: number): { count: number; cost: Cost; problem: string | null } | null {
  const city = world.getCity(cityId);
  if (city === undefined || city.ruined) return null;
  const list = foundationsOf(world, city, found);
  if (list.length === 0) return null;
  const cost = total(list);
  const ps = world.playerStates[city.owner];
  const short = ps !== undefined ? missing(ps, cost) : null;
  const count = list.length;
  list.length = 0;
  return { count, cost, problem: short !== null ? notEnough(short) : null };
}

/** The `rebuild` command: pay the whole price and turn every foundation into a site (refused with a reason). */
export function applyRebuild(world: World, player: number, cityId: number): void {
  const city = world.getCity(cityId);
  if (city === undefined || city.owner !== player) return;
  const refuse = (reason: string): void => world.events.push({ kind: 'refused', owner: player, reason }, world.tick);
  if (city.ruined) {
    refuse('The city is in ruins');
    return;
  }
  const list = foundationsOf(world, city, []);
  if (list.length === 0) {
    refuse('Nothing to rebuild');
    return;
  }
  const ps = world.player(player);
  const cost = total(list);
  const short = missing(ps, cost);
  if (short !== null) {
    refuse(notEnough(short));
    return;
  }
  pay(ps, cost);
  for (const b of list) reopenSite(world, b, rebuildPrice(b));
  // Idle citizens go to the new sites at the next tick.
  const pe = econOf(world).players[player];
  if (pe !== undefined) pe.govT = Math.min(pe.govT, 0);
}
