// Every two seconds, idle citizens take construction and repair jobs first. Then
// eligible gatherers are distributed among available sites by the selected shares.
// Explicit work orders, working builders and specialists keep their assignments.

import { BUILDINGS, gatherLimit } from '../../data/buildings';
import { trapline } from '../../data/districts';
import { buildingFire } from '../combat/torches';
import { hallRepairLock } from '../capture/hall';
import { hostile, inDanger } from '../cities/sides';
import type { Building, Squad } from '../types';
import { leadOf } from '../units/formation';
import type { World } from '../World';
import { allocate, emptySplit, gatherResource, governorWeights } from './governorShares';
import { checkCityLevels } from './growth';
import type { EconState } from './state';
import { autoAssignCaravans } from './trade';
import {
  GOVERNOR_INTERVAL,
  GOVERNOR_MAX_ASSIGN,
  RING_BUILDERS,
  RING_SPREAD,
} from './tuning';
import { campHasTree } from './trees';
import { assignJob, builderCapFor, countJobs, endJob, handHeld, needsBuilders } from './work';

const KIND_BUILD = 0;
const KIND_GATHER = 1;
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
 * city's ring. Never where an enemy army stands.
 */
function inReach(world: World, player: number, b: Building): boolean {
  if (inDanger(world, player, b.x, b.z)) return false;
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

const isWorker = (sq: Squad): boolean => sq.type.role === 'citizen' || sq.type.role === 'scholar';

/** One governor run for a player. */
export function runGovernor(world: World, st: EconState, player: number): void {
  const weights = governorWeights(world.player(player));
  if (weights === null) return;
  const time = world.time;

  const idle = st.idle;
  idle.length = 0;
  const working: Squad[] = [];
  const current = emptySplit();
  const fixed = emptySplit();
  for (const sq of world.squads) {
    if (sq.owner !== player || sq.destroyed || sq.garrison >= 0 || !isWorker(sq)) continue;
    const held = sq.retreating || sq.engaged || handHeld(sq, time) || sq.jobQueue.length > 0;
    if (sq.job === null) {
      if (!held) idle.push(sq);
    } else if (sq.job.kind === 'gather' && sq.type.role === 'citizen') {
      const b = world.getBuilding(sq.job.building);
      if (!b || b.owner !== player || b.state !== 'done') continue;
      const r = gatherResource(b);
      if (r) current[r]++;
      if (held || st.civ.get(sq)?.manualGather || needsBuilders(b) || buildingFire(world, b) > 0) {
        if (r) fixed[r]++;
      } else {
        working.push(sq);
      }
    }
  }
  if (!idle.length && !working.length) return;

  // Existing workers count even at a full site or a camp with no free trees.
  const capacity = { ...current };
  const { slotB, slotOpen, slotKind, slotJobs, ringBuilders: rings } = st;
  slotB.length = slotOpen.length = slotKind.length = slotJobs.length = 0;
  rings.clear();
  const buildings = world.buildings;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!;
    if (b.owner !== player || b.state === 'razed') continue;
    let open: number;
    let kind: number;
    let jobs: number;
    if (needsBuilders(b)) {
      if (!idle.length || !inReach(world, player, b) || hallRepairLock(world, b) > 0) continue;
      jobs = countJobs(world, b, 'build');
      open = builderCapFor(b) - jobs;
      kind = KIND_BUILD;
      const ring = ringOf(b);
      if (ring >= 0) rings.set(ring, (rings.get(ring) ?? 0) + jobs);
    } else if (b.state === 'done' && BUILDINGS[b.type].gathers !== null && b.resource !== null) {
      // Its owner may still send people to cut the trees of a trapline.
      if (!inReach(world, player, b) || trapline(b)) continue;
      jobs = countJobs(world, b, 'gather');
      open = gatherLimit(b) - jobs;
      if (open <= 0 || (b.type === 'woodcutter' && !campHasTree(world, b))) continue;
      if (b.resource === 'knowledge') {
        if (weights.knowledge <= 0 || !idle.length) continue;
      } else {
        const r = gatherResource(b);
        if (!r || weights[r] <= 0) continue;
        capacity[r] += open;
      }
      kind = KIND_GATHER;
    } else continue;
    if (open <= 0) continue;
    slotB.push(i);
    slotOpen.push(open);
    slotKind.push(kind);
    slotJobs.push(jobs);
  }

  // Builders and scholars are separate from the pool of gathering citizens.
  let assigned = 0;
  let free = 0;
  for (const sq of idle) {
    const lead = leadOf(sq);
    if (!lead) continue;
    const scholar = sq.type.role === 'scholar';
    const c = st.civ.get(sq);
    const avoid = c && time < c.avoidUntil ? c.avoid : -1;
    let best = -1;
    let bestScore = -Infinity;
    for (let k = 0; k < slotB.length; k++) {
      if (slotOpen[k]! <= 0) continue;
      const b = buildings[slotB[k]!]!;
      if (b.id === avoid) continue;
      if (scholar ? slotKind[k] !== KIND_GATHER || b.resource !== 'knowledge' : slotKind[k] !== KIND_BUILD) continue;
      const ring = ringOf(b);
      if (ring >= 0 && (rings.get(ring) ?? 0) >= RING_BUILDERS) continue;
      const d = Math.hypot(b.x - lead.pos.x, b.z - lead.pos.z);
      const score = siteBand(b) - d - (ring >= 0 ? slotJobs[k]! * RING_SPREAD : 0);
      if (score > bestScore) {
        bestScore = score;
        best = k;
      }
    }
    if (best < 0) {
      if (!scholar) idle[free++] = sq;
      continue;
    }
    const b = buildings[slotB[best]!]!;
    assignJob(world, st, sq, b, scholar ? 'gather' : 'build');
    slotOpen[best]!--;
    slotJobs[best]!++;
    const ring = ringOf(b);
    if (ring >= 0) rings.set(ring, (rings.get(ring) ?? 0) + 1);
    if (++assigned >= GOVERNOR_MAX_ASSIGN) return;
  }

  // Fill shortfalls with idle citizens first. Only move working citizens from a surplus.
  const target = allocate(weights, free + working.length, fixed, capacity);
  for (let i = 0; i < free + working.length && assigned < GOVERNOR_MAX_ASSIGN; i++) {
    const sq = i < free ? idle[i]! : working[i - free]!;
    const from = sq.job?.kind === 'gather' ? gatherResource(world.getBuilding(sq.job.building)!) : null;
    if (from && current[from] <= target[from]) continue;
    const lead = leadOf(sq);
    if (!lead) continue;
    const c = st.civ.get(sq);
    const avoid = c && time < c.avoidUntil ? c.avoid : -1;
    let best = -1;
    let nearest = Infinity;
    for (let k = 0; k < slotB.length; k++) {
      if (slotKind[k] !== KIND_GATHER || slotOpen[k]! <= 0) continue;
      const b = buildings[slotB[k]!]!;
      const r = gatherResource(b);
      if (!r || current[r] >= target[r] || b.id === avoid) continue;
      const distance = (b.x - lead.pos.x) ** 2 + (b.z - lead.pos.z) ** 2;
      if (distance < nearest) {
        best = k;
        nearest = distance;
      }
    }
    if (best >= 0) {
      const b = buildings[slotB[best]!]!;
      assignJob(world, st, sq, b, 'gather');
      current[gatherResource(b)!]++;
      slotOpen[best]!--;
    } else if (sq.job && (!from || weights[from] <= 0)) {
      // Zero means stop gathering this resource, even when other sites are full.
      endJob(world, st, sq, false);
    } else continue;
    if (from) current[from]--;
    assigned++;
  }
}
