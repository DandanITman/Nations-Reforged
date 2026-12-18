// Economy: players, gathering and caps, the Economy Governor, construction, training, research and
// ages, line upgrades, trade routes and caravans, attrition and supply (docs/TECH.md section 22),
// plus the milestone 4 parts: wall piece and fort sites, extras, unrest, ruins and ownership
// changes (section 23), the milestone 7 parts: wonders, the main gold mine, relic, wonder and
// landmark bonuses, supply depots, flooded farms and the neutral side (section 26), and the rare
// resources merchants work and wall builders that move along their ring (section 31).
// The parts live beside this file; this one runs the tick and exports the public API.

import { stepMunicipal, stepTier, districtIncome, districtSpeed } from './urban';
import { stepProject } from '../nations/projects';
import { ageKey, borderKey } from '../cities/borders';
import type { SimEvent, Squad } from '../types';
import type { World } from '../World';
import { stepSupply } from './attrition';
import { stepBonuses } from './bonuses';
import { stepCityHeal } from './cityHeal';
import { flushIncome } from './gather';
import { stepMarket } from './market';
import { refreshPlayer } from './players';
import { stepGovernor } from './governor';
import { stepResearch } from './research';
import { stepRares } from './rares';
import { tidyScholars } from './scholars';
import { econOf, type EconState } from './state';
import { stepTownsfolk } from './townsfolk';
import { stepRoutes } from './trade';
import { stepVisitors } from './visitors';
import { countQueued, stepTraining } from './training';
import { stepTrees } from './trees';
import { PATHS_PER_TICK } from './tuning';
import { phaseOf, stepSquads } from './work';

export { applyEconomyCommand } from './commands';
export { createPlayerState } from './players';
export { setupSkirmishPlayer, civilTypeId } from './skirmish';
export { lineOfResearch, lineResearchId, lineUpgradeFor, type LineUpgrade } from './lines';
export {
  researchOffer,
  researchProblem,
  researchPlanned,
  researchItems,
  researchCount,
  queuedAt,
  lineUpgradeSite,
  AGE_RESEARCH,
  type ResearchOffer,
} from './research';
export { extraOf, trainProblem, trainTime, uniqueUnitAt, unitCost, unitsAliveOrQueued } from './training';
export { builderCap, builderCapFor, canGather, countJobs } from './work';
export { basePriceOf, buildTimeOf, sitePriceOf, wonderOf, CASTLE_FOREST_RADIUS } from './construction';
export { releaseWorkers, reopenSite, transferBuilding } from './ownership';
export { bonusOf, refreshBonuses, sightMul } from './bonuses';
export { isNeutral } from './players';
export { cityCoreAt, cityHealCamp, cityHealCity, cityHealNeed, cityHealState, type CityHealState } from './cityHeal';
export { firstHallFree, floodFarms, hallCost } from './growth';
export { marketPrice, isTradeGood } from './market';
export { isCavalry, rareBonusOf, rareEnemyLand, rareSiteInfo, rareSitesOf, SITE_FULL, type RareSiteInfo } from './rares';
export type { RareBonus } from './state';
export { campBare, campHasTree, peekTrees, standingNear, treeFelled, treeStanding, TREE, TREE_SAPLING, TREE_STANDING, TREE_STUMP, type TreeState } from './trees';
export { workAimOf } from './work';
export { scholarActivity } from './scholars';
export { scholarsInside, scholarsOfBuilding } from './scholarState';
export { familyOf, townsfolkOf } from './townsfolk';

/** One economy tick, after combat. */
export function stepEconomy(world: World, dt: number): void {
  if (!(dt > 0)) return;
  const st = econOf(world);
  st.steps++;
  st.pathBudget = PATHS_PER_TICK;
  readStats(world, st);
  stepSquads(world, st, dt);
  tidyScholars(world);
  stepTownsfolk(world, dt);
  stepTrees(world);
  stepSupply(world, st, dt);
  stepCityHeal(world, st, dt);
  stepBuildings(world, st, dt);
  stepRoutes(world, st, dt);
  stepVisitors(world, st, dt);
  stepGovernor(world, st, dt);
  stepBonuses(world, st);
  stepRares(world, st);
  flushIncome(world, st, dt);
  stepMarket(world, dt);
}

/** Finished houses per player this tick (stepBuildings). */
let houseCount = new Int32Array(8);
/** Border signature per player this tick (stepBuildings, play-test round 13). */
let borderSig = new Int32Array(8);

/**
 * Training queues and research (and its queue) at finished buildings; stale worker entries are pruned once a
 * second. A player whose finished houses changed in any way (built, razed, captured, removed) has its
 * population cap worked out again (play-test round 6); so does one whose age or finished border buildings
 * changed (play-test round 13: its city radii; the territory follows on its next sync).
 */
function stepBuildings(world: World, st: EconState, dt: number): void {
  countQueued(world, st);
  const buildings = world.buildings;
  const tick = world.tick;
  const players = st.players.length;
  if (houseCount.length < players) houseCount = new Int32Array(players);
  if (borderSig.length < players) borderSig = new Int32Array(players);
  houseCount.fill(0);
  borderSig.fill(0);
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!;
    if ((b.id + tick) % 20 === 0 && b.workers.length > 0) pruneWorkers(world, b);
    if (b.state === 'site' && b.municipal) stepMunicipal(world, st, b, dt);
    if (b.state !== 'done') continue;
    if (b.type === 'town_hall' || b.floor) districtIncome(world, st, b, dt);
    if (b.type === 'house' && b.owner >= 0 && b.owner < players) houseCount[b.owner]!++;
    if (b.owner >= 0 && b.owner < players) borderSig[b.owner] = (borderSig[b.owner]! + borderKey(b)) | 0;
    if (b.queue.length > 0 || b.repeat !== null) stepTraining(world, st, b, dt * districtSpeed(world, b, 'training'));
    if (b.research !== null) stepResearch(world, st, b, dt * districtSpeed(world, b, 'research'));
    if (b.floorProgress !== undefined) stepTier(world, b, dt);
    if (b.project) stepProject(world, b, dt);
  }
  for (let p = 0; p < players; p++) {
    const ps = world.playerStates[p];
    if (ps === undefined) continue;
    if (houseCount[p] !== st.players[p]!.houses || ((borderSig[p]! + ageKey(ps.age)) | 0) !== st.players[p]!.borders) refreshPlayer(world, p);
  }
}

function pruneWorkers(world: World, b: World['buildings'][number]): void {
  const w = b.workers;
  let n = 0;
  for (let i = 0; i < w.length; i++) {
    const sq = world.getSquad(w[i]!);
    const job = sq?.job;
    if (sq === undefined || sq.destroyed || job == null || job.kind === 'trade' || job.kind === 'rare' || job.building !== b.id) continue;
    w[n++] = w[i]!;
  }
  w.length = n;
}

// ---- Player stats: soldiers lost (from death events) and kills (from squad kill counts) ----

let statWorld: World | null = null;
let statState: EconState | null = null;

const onEvent = (e: SimEvent): void => {
  if (e.kind !== 'death') return;
  const sq = statWorld!.squadOfSoldier(e.soldier);
  const ps = sq !== undefined ? statWorld!.playerStates[sq.owner] : undefined;
  if (ps !== undefined) ps.stats.lost++;
  statState!.deaths++;
};

function readStats(world: World, st: EconState): void {
  st.deaths = 0;
  statWorld = world;
  statState = st;
  st.lastSeq = world.events.forEachSince(st.lastSeq, onEvent);
  statWorld = null;
  statState = null;
  if (st.deaths === 0) return;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const prev = st.lastKills.get(sq) ?? 0;
    if (sq.kills === prev) continue;
    st.lastKills.set(sq, sq.kills);
    const ps = world.playerStates[sq.owner];
    if (ps !== undefined && sq.kills > prev) ps.stats.kills += sq.kills - prev;
  }
}

/** What a civil unit is doing about its job: idle, walking to work, or working (render and UI). */
export function civilPhase(world: World, sq: Squad): 'idle' | 'walking' | 'working' {
  return phaseOf(econOf(world), sq);
}
