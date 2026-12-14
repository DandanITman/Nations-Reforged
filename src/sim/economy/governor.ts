// Economy Governor (docs/TECH.md sections 22.2 and 23.3, GDD 6.2 and 8.2): every 2 s per player
// (staggered), each idle civil unit (no job, no direct order in the last 20 s) takes the best open
// work slot inside its owner's territory (wall pieces of an own city count wherever they stand, and
// standalone forts other than siege forts anywhere that is not enemy territory).
// Unfinished own sites and damaged buildings come first, wall piece sites before the rest of them
// (towers, then gates, then walls); otherwise the score is weight(resource) / (1 + distance / 100).
// A wall ring takes at most RING_BUILDERS builders, spread over its pieces nearest first (TECH 31).
// Scholars only study at universities; caravans, priests, merchants, scouts and supply wagons are
// never assigned (merchants take rare sites on their own, rares.ts).

import { BUILDINGS } from '../../data/buildings';
import type { Resource } from '../../data/resources';
import { hallRepairLock } from '../capture/hall';
import { hostile } from '../cities/sides';
import type { Building, Squad } from '../types';
import type { World } from '../World';
import { checkCityLevels } from './growth';
import type { EconState } from './state';
import { autoAssignCaravans } from './trade';
import {
  CAPPED_WEIGHT,
  GOVERNOR_DIST,
  GOVERNOR_INTERVAL,
  GOVERNOR_MAX_ASSIGN,
  GOVERNOR_WEIGHTS,
  MANUAL_HOLD,
  RING_BUILDERS,
  RING_SPREAD,
} from './tuning';
import { campHasTree } from './trees';
import { assignJob, builderCapFor, countJobs, leadOf, needsBuilders } from './work';

const KIND_BUILD = 0;
const KIND_GATHER = 1;
/** Site score bands: any site beats any gather slot; wall piece sites go towers, gates, walls, then the rest. */
const SITE_SCORE = 1e6;
const PIECE_BAND = 1e5;

/** The ring id of a wall piece site, or -1 for every other building. */
const ringOf = (b: Building): number => (b.state === 'site' && b.fort !== null ? b.fort.ring : -1);

/** Extra site priority of `b` (GDD 8.2: workers build gates and towers first, then wall pieces). */
function siteBand(b: Building): number {
  if (b.state !== 'site') return 0;
  switch (b.type) {
    case 'tower':
      return 3 * PIECE_BAND;
    case 'gate':
      return 2 * PIECE_BAND;
    case 'wall':
      return PIECE_BAND;
    default:
      return 0;
  }
}

/**
 * True when the governor may send `player`'s citizens to `b`: on own ground, a standalone fort other
 * than a siege fort on ground that is not enemy territory (open or allied), or a piece of an own
 * city's ring.
 */
function inReach(world: World, player: number, b: Building): boolean {
  const land = world.territory.ownerAt(b.x, b.z);
  if (land === player) return true;
  // A siege fort stands by the enemy: only the citizens sent to it build it.
  if (BUILDINGS[b.type].kind === 'fort') return b.type !== 'siege_fort' && !hostile(world, player, land);
  if (b.fort === null) return false;
  const city = world.getCity(b.city);
  return city !== undefined && city.owner === player && !city.ruined;
}

/** Run each player's governor (and caravan and city-level upkeep) on its 2 s schedule. */
export function stepGovernor(world: World, st: EconState, dt: number): void {
  for (let p = 0; p < st.players.length; p++) {
    const pe = st.players[p]!;
    pe.govT -= dt;
    if (pe.govT > 0) continue;
    pe.govT += GOVERNOR_INTERVAL;
    runGovernor(world, st, p);
    autoAssignCaravans(world, st, p);
    checkCityLevels(world, p);
  }
}

/** The weights the player's focus gives each resource (all zero when off). */
export function weightsOf(world: World, player: number): Record<Resource, number> | null {
  const ps = world.player(player);
  if (ps.governor === 'off') return null;
  return ps.governor === 'custom' ? ps.weights : GOVERNOR_WEIGHTS[ps.governor];
}

const isWorker = (sq: Squad): boolean => sq.type.role === 'citizen' || sq.type.role === 'scholar';

/** One governor run for a player. */
export function runGovernor(world: World, st: EconState, player: number): void {
  const weights = weightsOf(world, player);
  if (weights === null) return;
  const ps = world.player(player);
  const time = world.time;

  const idle = st.idle;
  idle.length = 0;
  for (const sq of world.squads) {
    if (sq.owner !== player || sq.destroyed || sq.job !== null || sq.garrison >= 0 || !isWorker(sq)) continue;
    if (sq.retreating || sq.engaged || time - sq.manualAt < MANUAL_HOLD) continue;
    idle.push(sq);
  }
  if (idle.length === 0) return;

  // Open slots inside own territory: builders for sites and repairs, workers for gather buildings.
  // Wall piece sites also count the builders each ring already has.
  const slotB = st.slotB;
  const slotOpen = st.slotOpen;
  const slotKind = st.slotKind;
  const slotJobs = st.slotJobs;
  const rings = st.ringBuilders;
  slotB.length = 0;
  slotOpen.length = 0;
  slotKind.length = 0;
  slotJobs.length = 0;
  rings.clear();
  const buildings = world.buildings;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!;
    if (b.owner !== player || b.state === 'razed') continue;
    if (!inReach(world, player, b)) continue;
    const def = BUILDINGS[b.type];
    let open: number;
    let kind: number;
    let jobs: number;
    if (needsBuilders(b)) {
      // A broken Town Hall waits out its repair lock (play-test round 2).
      if (hallRepairLock(world, b) > 0) continue;
      jobs = countJobs(world, b, 'build');
      open = builderCapFor(b) - jobs;
      kind = KIND_BUILD;
      const ring = ringOf(b);
      if (ring >= 0) rings.set(ring, (rings.get(ring) ?? 0) + jobs);
    } else if (b.state === 'done' && def.gathers !== null && b.resource !== null) {
      // A woodcutter camp with no free standing tree in reach takes no one (play-test round 5).
      if (b.type === 'woodcutter' && !campHasTree(world, b)) continue;
      jobs = countJobs(world, b, 'gather');
      open = def.workers - jobs;
      kind = KIND_GATHER;
    } else continue;
    if (open <= 0) continue;
    slotB.push(i);
    slotOpen.push(open);
    slotKind.push(kind);
    slotJobs.push(jobs);
  }
  if (slotB.length === 0) return;

  let assigned = 0;
  for (let u = 0; u < idle.length && assigned < GOVERNOR_MAX_ASSIGN; u++) {
    const sq = idle[u]!;
    const lead = leadOf(sq);
    if (lead === undefined) continue;
    const scholar = sq.type.role === 'scholar';
    const c = st.civ.get(sq);
    const avoid = c !== undefined && time < c.avoidUntil ? c.avoid : -1;
    let best = -1;
    let bestScore = -Infinity;
    let bestBuild = false;
    for (let k = 0; k < slotB.length; k++) {
      if (slotOpen[k]! <= 0) continue;
      const b = buildings[slotB[k]!]!;
      if (b.id === avoid) continue;
      const d = Math.sqrt((b.x - lead.pos.x) ** 2 + (b.z - lead.pos.z) ** 2);
      let score: number;
      let build = false;
      if (slotKind[k] === KIND_BUILD) {
        if (scholar) continue;
        // Sites come first: any site beats any gather slot; towers, gates and walls lead the
        // sites in that order, then the nearest site wins. A ring takes RING_BUILDERS at most,
        // and its pieces without builders come before the ones that have some.
        const ring = ringOf(b);
        if (ring >= 0 && (rings.get(ring) ?? 0) >= RING_BUILDERS) continue;
        score = SITE_SCORE + siteBand(b) - d - (ring >= 0 ? slotJobs[k]! * RING_SPREAD : 0);
        build = true;
      } else {
        const r = b.resource!;
        if (scholar !== (r === 'knowledge')) continue;
        let w = weights[r];
        if (ps.capped[r]) w *= CAPPED_WEIGHT;
        if (!(w > 0)) continue;
        score = w / (1 + d / GOVERNOR_DIST);
      }
      if (score > bestScore) {
        bestScore = score;
        best = k;
        bestBuild = build;
      }
    }
    if (best < 0) continue;
    const b = buildings[slotB[best]!]!;
    assignJob(world, st, sq, b, bestBuild ? 'build' : 'gather');
    slotOpen[best] = slotOpen[best]! - 1;
    slotJobs[best] = slotJobs[best]! + 1;
    const ring = bestBuild ? ringOf(b) : -1;
    if (ring >= 0) rings.set(ring, (rings.get(ring) ?? 0) + 1);
    assigned++;
  }
}
