// Ruins (docs/TECH.md section 26.2, GDD 12.2): a scout that stands at the ruins for RUIN_EXPLORE_TIME
// seconds gets their one-time reward for its owner: resources, a free squad of the age, a map reveal
// around the ruins (Objective.sight for a while; the vision module reads it), or a free tech.

import { RUIN_RESOURCES } from '../../data/objectives';
import { TECHS } from '../../data/techs';
import { libraryOffers } from '../../data/library';
import { unitForAge } from '../../data/roster';
import { nationOf, refund } from '../economy/players';
import { applyResearch, researchPlanned } from '../economy/research';
import { econOf } from '../economy/state';
import type { Objective } from '../types';
import type { World } from '../World';
import { recOf, type ObjState } from './state';
import { REVEAL_RADIUS, REVEAL_TIME } from './tuning';
import { ageOf, spawnNear } from './util';

/** The cheapest Library tech `player` could research now (age, prerequisite), or null. */
function freeTech(world: World, player: number): string | null {
  const ps = world.player(player);
  const nation = nationOf(world, player);
  let best: string | null = null;
  let bestCost = Infinity;
  for (const t of TECHS) {
    if (t.at !== 'library' || !libraryOffers(nation, t) || ps.techs.includes(t.id) || t.minAge > ps.age) continue;
    if (t.requires !== null && !ps.techs.includes(t.requires)) continue;
    // Skip one a building is researching or has queued.
    if (researchPlanned(world, player, t.id)) continue;
    let cost = 0;
    for (const v of Object.values(t.cost)) cost += v ?? 0;
    if (cost < bestCost) {
      bestCost = cost;
      best = t.id;
    }
  }
  return best;
}

/** The scout's owner explores the ruins: the reward, once; `ruinExplored`. */
export function exploreRuins(world: World, st: ObjState, o: Objective, player: number): void {
  if (o.used || o.reward === null) return;
  o.used = true;
  o.owner = player;
  let reward = o.reward;
  if (reward === 'tech') {
    const tech = freeTech(world, player);
    if (tech === null) reward = 'resources';
    else {
      const ps = world.player(player);
      ps.techs.push(tech);
      applyResearch(world, econOf(world), player);
      world.events.push({ kind: 'researchDone', owner: player, tech }, world.tick);
    }
  }
  if (reward === 'squad') {
    const ps = world.player(player);
    const age = ageOf(world, player);
    const nation = nationOf(world, player);
    const id = ps.lineUnit.shock ?? ps.lineUnit.spear ?? unitForAge(nation, 'shock', age) ?? unitForAge(nation, 'spear', age);
    if (id === null || id === undefined || spawnNear(world, player, id, o.x, o.z + 6, 0) === null) reward = 'resources';
  }
  if (reward === 'reveal') {
    o.sight = REVEAL_RADIUS;
    recOf(world, st, o).revealUntil = world.time + REVEAL_TIME;
  }
  if (reward === 'resources') refund(world.player(player), RUIN_RESOURCES);
  o.reward = reward;
  world.events.push({ kind: 'ruinExplored', objective: o.id, owner: player, reward, x: o.x, z: o.z }, world.tick);
}
