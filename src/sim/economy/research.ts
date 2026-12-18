// Research and ages (docs/TECH.md section 22.2, GDD 6.5): a Library (tracks, upgrades), a Temple
// (priest techs), a Woodcutter Camp, Mine or Farm (its gather upgrade line) or a Town Hall (the next
// age; play-test round 10 moved it there from the Library) works one item at a time with up to
// RESEARCH_QUEUE_MAX in all, each paid when queued (refunded on cancel), times shortened by Science,
// age-ups cheaper with Science 3 and 4. Finishing a tech applies its effects; reaching an age grants
// its bonus, updates building eras, unlocks new line units and fires `ageUp`.
// Play-test round 12: a line upgrade ('line:<line>') is researched the same way at a building that trains
// the line (one per line per player at a time); finishing it swaps the line's squads (lines.ts).

import { DIFFICULTY } from '../../data/ai';
import { AGES, LAST_AGE, eraOfAge } from '../../data/ages';
import { BUILDINGS } from '../../data/buildings';
import type { Cost } from '../../data/resources';
import { getTech } from '../../data/techs';
import { supportsResearch } from '../../data/militarySites';
import type { UnitLine } from '../../data/units';
import type { Building, ResearchItem } from '../types';
import type { World } from '../World';
import { advanceAgeLines, applyLineUpgrade, lineOfResearch, lineResearchId, lineUpgradeFor } from './lines';
import { boostAll, nationOf, pay, rebuildTerritory, refreshPlayer, refund, scaleCost } from './players';
import { econOf, type EconState } from './state';
import { RESEARCH_QUEUE_MAX } from './tuning';
import { TYPE_TECHS } from '../nations/japan';
import { easternResearchMul } from '../nations/easternRules';
import { journeys } from '../nations/wagonCargo';

/** Research id of the next age. */
export const AGE_RESEARCH = 'age';

export interface ResearchOffer {
  cost: Cost;
  time: number;
}

/** Price and time of `tech` (or 'age') for a player now, or null when the id is unknown or there is no next age. */
export function researchOffer(world: World, player: number, tech: string): ResearchOffer | null {
  const ps = world.player(player);
  const fx = econOf(world).players[player]!.fx;
  if (tech === AGE_RESEARCH) {
    if (ps.age >= Math.min(LAST_AGE, world.rules.lastAge)) return null;
    const next = AGES[ps.age]!;
    // Science 3 and 4 and Stonehenge make age-ups cheaper.
    const bonus = econOf(world).players[player]!.bonus;
    const info = world.players[player];
    // AIs pay by difficulty: Expert less, Easy and Normal more (play-test round 11).
    const level = info !== undefined && !info.isHuman && info.difficulty !== undefined ? DIFFICULTY[info.difficulty].ageCostMul : 1;
    return { cost: scaleCost(next.cost, fx.ageCostMul * bonus.ageCost * level), time: next.time * fx.researchMul };
  }
  const line = lineOfResearch(tech);
  if (line !== null) {
    const up = lineUpgradeFor(world, player, line);
    return up === null ? null : { cost: { ...up.cost }, time: up.time };
  }
  const def = getTech(tech);
  if (def === undefined || !supportsResearch(nationOf(world, player), def)) return null;
  return { cost: { ...def.cost }, time: def.time * fx.researchMul };
}

/** The item in progress and the queue behind it, in order (a fresh array). */
export function researchItems(b: Building): ResearchItem[] {
  return b.research === null ? [] : [b.research, ...b.researchQueue];
}

/** True when `b` has `id` in progress or queued. */
export function queuedAt(b: Building, id: string): boolean {
  if (b.research === null) return false;
  if (b.research.id === id) return true;
  const q = b.researchQueue;
  for (let i = 0; i < q.length; i++) if (q[i]!.id === id) return true;
  return false;
}

/** True while any own building has `id` in progress or queued. */
export function researchPlanned(world: World, player: number, id: string, buildings = world.buildings): boolean {
  for (const b of buildings) if (b.owner === player && queuedAt(b, id)) return true;
  if (journeys.get(world)?.some(({b}) => b.owner === player && queuedAt(b,id))) return true;
  return false;
}

/** Items `b` holds now: the one in progress and its queue. */
export const researchCount = (b: Building): number => (b.research === null ? 0 : 1 + b.researchQueue.length);

/**
 * Why `b` cannot queue `tech` now, or '' when it can (cost aside). Items queued at `b` count: a queued
 * level opens the next one. The next age is researched at any own Town Hall, one at a time per player
 * (play-test round 10); techs wait for the age itself (an age queued at an older save's Library still
 * opens that age's techs behind it there).
 */
export function researchProblem(world: World, b: Building, tech: string, buildings = world.buildings): string {
  if (tech === AGE_RESEARCH) return ageProblem(world, b, buildings);
  const line = lineOfResearch(tech);
  if (line !== null) return lineProblem(world, b, line, buildings);
  // A Town Hall researches its nation's own techs too (round 10b: England's and Rome's), besides the age.
  if (!BUILDINGS[b.type].research && getTech(tech)?.at !== b.type) return 'Research happens at a Library';
  if (b.state !== 'done') return 'Not built yet';
  if (researchCount(b) >= RESEARCH_QUEUE_MAX) return 'Research queue is full';
  const ps = world.player(b.owner);
  const def = getTech(tech);
  if (def === undefined) return 'Unknown research';
  if (!supportsResearch(nationOf(world, b.owner), def)) return def.at === 'library'
    ? 'This nation does not offer that Library upgrade'
    : 'This nation has no troops that use this upgrade';
  if (def.at !== b.type) return `Researched at a ${BUILDINGS[def.at].name}`;
  // A nation-unique tech (play-test round 10b): only its nation sees and buys it.
  if (def.nation !== undefined && def.nation !== nationOf(world, b.owner)) return 'Not for this nation';
  if (ps.techs.includes(tech)) return 'Already researched';
  if (queuedAt(b, tech)) return 'Already queued';
  if (researchPlanned(world, b.owner, tech, buildings)) return `Being researched at another ${BUILDINGS[def.at].name}`;
  const age = ps.age + (queuedAt(b, AGE_RESEARCH) ? 1 : 0);
  if (def.minAge > age) return `Needs the ${AGES[def.minAge - 1]!.name}`;
  if (def.requires !== null && !ps.techs.includes(def.requires) && !queuedAt(b, def.requires)) {
    return `Needs ${getTech(def.requires)?.name ?? def.requires} first`;
  }
  return '';
}

/** Why Town Hall `b` cannot start the next age now, or '' when it can (cost aside). */
function ageProblem(world: World, b: Building, buildings: Building[]): string {
  if (b.type !== 'town_hall') return 'Ages are researched at a Town Hall';
  if (b.state !== 'done') return 'Not built yet';
  if (researchCount(b) >= RESEARCH_QUEUE_MAX) return 'Research queue is full';
  if (world.player(b.owner).age >= Math.min(LAST_AGE, world.rules.lastAge)) return 'Final age reached';
  if (queuedAt(b, AGE_RESEARCH)) return 'Already queued';
  if (researchPlanned(world, b.owner, AGE_RESEARCH, buildings)) return 'Another Town Hall is researching it';
  return '';
}

/** Why `b` cannot start `line`'s upgrade now, or '' when it can (cost aside). One per line per player at a time. */
function lineProblem(world: World, b: Building, line: UnitLine, buildings: Building[]): string {
  if (lineUpgradeFor(world, b.owner, line) === null) return 'Nothing to upgrade';
  if (b.type === 'siege_camp') return 'Upgrade siege engines at Siege Works';
  if (!BUILDINGS[b.type].trainsLines.includes(line)) return 'Upgraded where the line is trained';
  if (b.state !== 'done') return 'Not built yet';
  const id = lineResearchId(line);
  if (queuedAt(b, id)) return 'Upgrade in progress';
  for (const o of buildings) {
    if (o.owner === b.owner && queuedAt(o, id)) return `Upgrade in progress at another ${BUILDINGS[o.type].name}`;
  }
  if (researchCount(b) >= RESEARCH_QUEUE_MAX) return 'Research queue is full';
  return '';
}

/**
 * Where `player` can research `line`'s upgrade now: the own building that trains the line with the fewest
 * research items (the first on a tie), or why none can (an upgrade order that names no building).
 */
export function lineUpgradeSite(world: World, player: number, line: UnitLine, buildings = world.buildings): Building | string {
  let best: Building | null = null;
  let why = '';
  for (const b of buildings) {
    if (b.owner !== player || b.state === 'razed' || !BUILDINGS[b.type].trainsLines.includes(line)) continue;
    const problem = lineProblem(world, b, line, buildings);
    if (problem !== '') {
      if (why === '') why = problem;
      continue;
    }
    if (best === null || researchCount(b) < researchCount(best)) best = b;
  }
  if (best !== null) return best;
  if (lineUpgradeFor(world, player, line) === null) return 'Nothing to upgrade';
  return why || 'Needs a building that trains the line';
}

/** Queue `tech` at `b` and pay for it (the caller checked researchProblem and the cost). */
export function queueResearch(world: World, b: Building, tech: string, offer: ResearchOffer, ps = world.player(b.owner)): void {
  pay(ps, offer.cost);
  const item: ResearchItem = { id: tech, progress: 0, time: offer.time, paid: offer.cost };
  // A line upgrade keeps the unit it was bought for (a later age-up does not change what it gives).
  const line = lineOfResearch(tech);
  const typeId = line !== null ? lineUpgradeFor(world, b.owner, line)?.typeId : undefined;
  if (typeId !== undefined) item.typeId = typeId;
  if (b.research === null) b.research = item;
  else b.researchQueue.push(item);
}

/**
 * Cancel item `index` of `b` (0 = in progress) with a full refund. Items behind it that needed it (the
 * level after it, techs of a cancelled age) are cancelled and refunded too. False when there is none.
 */
export function cancelResearch(world: World, b: Building, index: number, ps = world.player(b.owner)): boolean {
  const items = researchItems(b);
  if (!Number.isInteger(index) || index < 0 || index >= items.length) return false;
  refund(ps, items[index]!.paid);
  items.splice(index, 1);
  // Keep what still holds in order; refund the rest.
  const kept: ResearchItem[] = [];
  let age = ps.age;
  for (const item of items) {
    let ok = true;
    // A line upgrade needs nothing queued before it.
    if (item.id !== AGE_RESEARCH && lineOfResearch(item.id) === null) {
      const def = getTech(item.id);
      const req = def?.requires ?? null;
      ok = def !== undefined && def.minAge <= age && (req === null || ps.techs.includes(req) || kept.some((k) => k.id === req));
    } else if (item.id === AGE_RESEARCH) age++;
    if (ok) kept.push(item);
    else refund(ps, item.paid);
  }
  const active = b.research;
  b.research = kept[0] ?? null;
  b.researchQueue = kept.slice(1);
  if (b.research !== null && b.research !== active) b.research.time = itemTime(world, b.owner, b.research.id, b.research.time);
  return true;
}

/** Research time of `id` for a player now (research speed may have changed since it was queued). */
function itemTime(world: World, player: number, id: string, fallback: number): number {
  return researchOffer(world, player, id)?.time ?? fallback;
}

/** One tick of a building's research (relics, wonders and the Observatory landmark speed it up); the queue moves up. */
export function stepResearch(world: World, st: EconState, b: Building, dt: number): void {
  const item = b.research!;
  const speed = (st.players[b.owner]?.bonus.research ?? 1) * easternResearchMul(world, b);
  item.progress = Math.min(item.time, item.progress + dt * speed);
  if (item.progress < item.time) return;
  b.research = null;
  complete(world, st, b, item);
  const ps = world.player(b.owner);
  while (b.researchQueue.length > 0) {
    const next = b.researchQueue.shift()!;
    // A tech that came in meanwhile (a ruins reward) is refunded.
    if (next.id !== AGE_RESEARCH && ps.techs.includes(next.id)) {
      refund(ps, next.paid);
      continue;
    }
    next.time = itemTime(world, b.owner, next.id, next.time);
    b.research = next;
    break;
  }
}

function complete(world: World, st: EconState, b: Building, item: ResearchItem): void {
  if (item.id === AGE_RESEARCH) {
    ageUp(world, b.owner, b);
    return;
  }
  const line = lineOfResearch(item.id);
  if (line !== null) {
    // The line's squads, queued training and repeat take the new unit; event `lineUpgraded`.
    const typeId = item.typeId ?? lineUpgradeFor(world, b.owner, line)?.typeId;
    if (typeId !== undefined && world.player(b.owner).lineUnit[line] !== typeId) applyLineUpgrade(world, b.owner, line, typeId);
    return;
  }
  const ps = world.player(b.owner);
  if (!ps.techs.includes(item.id)) ps.techs.push(item.id);
  applyResearch(world, st, b.owner);
  // Nation techs that change unit types (Japan's Hayagake, round 10b): every squad takes its new type.
  if (TYPE_TECHS.has(item.id)) boostAll(world, b.owner);
  world.events.push({ kind: 'researchDone', owner: b.owner, tech: item.id }, world.tick);
}

/** Research changed: recompute derived totals, rebuild territory if radii grew, boost squads. */
export function applyResearch(world: World, st: EconState, player: number): void {
  const before = st.players[player]!.fx;
  if (refreshPlayer(world, player)) rebuildTerritory(world);
  const after = st.players[player]!.fx;
  const gear = after.gear !== before.gear || after.cavalryRun !== before.cavalryRun;
  if (gear || after.skill !== before.skill || after.accuracy !== before.accuracy || after.priestSpeed !== before.priestSpeed) boostAll(world, player);
}

/** Reach the next age: bonus resources, new eras, line unlocks, event `ageUp` at the capital. */
export function ageUp(world: World, player: number, at: Building | null): void {
  const ps = world.player(player);
  if (ps.age >= AGES.length) return;
  ps.age++;
  const def = AGES[ps.age - 1]!;
  refund(ps, def.bonus);
  const era = eraOfAge(ps.age);
  // Wall pieces keep their style's era until their walls are upgraded (GDD 8.1).
  for (const b of world.buildings) if (b.owner === player && b.fort === null) b.era = era;
  advanceAgeLines(world, player);
  // Play-test round 13: each age past the first pushes every city's border out (AgeDef.borderBonus).
  if (refreshPlayer(world, player)) rebuildTerritory(world);
  const capital = world.getCity(ps.capital);
  const x = capital?.x ?? at?.x ?? 0;
  const z = capital?.z ?? at?.z ?? 0;
  world.events.push({ kind: 'ageUp', owner: player, age: ps.age, x, z }, world.tick);
}
