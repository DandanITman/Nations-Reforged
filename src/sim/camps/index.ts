// Siege camps (play-test round 5): a general's Siege Camp skill (sim/generals castSkill) pitches a
// camp where he stands. It is a lightweight building of type 'siege_camp' (kind 'camp', city -1,
// never in a build menu), so enemies target and torch it like any building (combat/torches.ts:
// it burns as wood, as a site four times faster) and render, fog, selection and vision come with it.
// The general must stand still and out of combat with no hostile military squad or structure within
// SIEGE_CAMP.clear, and the owner pays SIEGE_CAMP.cost. The camp goes up in the type's build time
// (no citizens: economy/work.ts needsBuilders leaves it out), then own squads resting inside its
// radius heal and refill like in a city at SIEGE_CAMP.heal speed (economy/cityHeal.ts), stay in
// supply (economy/attrition.ts) and lose SIEGE_CAMP.rest extra fatigue a second (here). One camp
// per general: it packs up when he goes further than SIEGE_CAMP.leash from it, dies, or casts the
// skill again (Strike Camp). A burned camp's ashes stay SIEGE_CAMP.ashTime, then it leaves.
// Deterministic (no randomness); the record list is rebuilt by replaying the commands.

import { BUILDINGS } from '../../data/buildings';
import { SIEGE_CAMP } from '../../data/camps';
import { hostile } from '../cities/sides';
import { squadCombatOf } from '../combat/state';
import { footprintDistance } from '../combat/structureHits';
import { placeBuilding, removeEconomyBuilding, siteDamage, siteIntegrity } from '../economy/construction';
import { missing, nationOf, notEnough, pay, refund } from '../economy/players';
import { BARRACKS_HINT, supportsSite } from '../../data/militarySites';
import { econOf } from '../economy/state';
import { SUPPLY_TICKS } from '../economy/tuning';
import { campCost, campSpeed, ringCamp, unringCamp } from '../nations/camps';
import { isStructure } from '../structures';
import type { Squad } from '../types';
import type { World } from '../World';
import { campAt, campList, campState, type CampRec } from './state';

export { campAt, campList, campOf, campUp, type CampRec } from './state';

/** Half the camp's footprint (m): its tents stand inside it. */
const HALF = Math.max(BUILDINGS.siege_camp.w, BUILDINGS.siege_camp.d) / 2;

/** First living soldier, or undefined. */
function leadOf(sq: Squad): Squad['soldiers'][number] | undefined {
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) if (s[i]!.alive) return s[i];
  return undefined;
}

/** True when a hostile military squad or structure is within SIEGE_CAMP.clear of (x, z). */
export function enemiesNear(world: World, owner: number, x: number, z: number): boolean {
  const r = SIEGE_CAMP.clear;
  const r2 = r * r;
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const s = squads[i]!;
    if (s.destroyed || s.garrison >= 0 || s.type.role !== 'military' || !hostile(world, owner, s.owner)) continue;
    const dx = s.anchor.x - x;
    const dz = s.anchor.z - z;
    if (dx * dx + dz * dz <= r2) return true;
  }
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.state !== 'done' || !isStructure(b) || !hostile(world, owner, b.owner)) continue;
    if (footprintDistance(b, x, z) <= r) return true;
  }
  return false;
}

/**
 * Why general `g` cannot pitch a camp now (short UI text), or null when he can. The generals module
 * checks first that he is a living general who can be seen and that the skill is ready.
 */
export function campProblem(world: World, g: Squad): string | null {
  const lead = leadOf(g);
  if (lead === undefined) return 'The general cannot be seen';
  // Standing still.
  if (g.moving || g.path.length > 0 || g.order.kind === 'move' || g.charging) return 'The general must stand still';
  // Out of combat.
  const sc = squadCombatOf(g);
  if (g.engaged || g.target !== -1 || g.targetBuilding !== -1) return 'The general is fighting';
  const now = world.time;
  if (now - sc.attackedAt < SIEGE_CAMP.quiet || now - sc.shotAt < SIEGE_CAMP.quiet) return 'The general is under attack';
  const problem = campSiteProblem(world, g.owner, lead.pos.x, lead.pos.z);
  if (problem !== null) return problem;
  // Rome's Castra Aestiva (round 10b, sim/nations/camps.ts): no food.
  const need = missing(world.player(g.owner), campCost(world, g.owner));
  if (need !== null) return notEnough(need);
  return null;
}

/** Both manual and commander camps respect the same separation and enemy exclusion. */
export function campSiteProblem(world: World, owner: number, x: number, z: number): string | null {
  if (!supportsSite(nationOf(world, owner), 'siege_camp')) return BARRACKS_HINT;
  if (enemiesNear(world, owner, x, z)) return 'Enemies are too close';
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.state === 'razed' && b.type === 'siege_camp') continue;
    if (footprintDistance(b, x, z) < HALF + SIEGE_CAMP.room) return 'Too close to a building';
  }
  return null;
}

/** Pay for and place general `g`'s camp where he stands, facing his way. Call after campProblem. */
export function pitchCamp(world: World, g: Squad): CampRec {
  const lead = leadOf(g)!;
  const x = lead.pos.x;
  const z = lead.pos.z;
  pay(world.player(g.owner), campCost(world, g.owner));
  const b = placeBuilding(world, g.owner, 'siege_camp', x, z, g.facing, -1, false);
  const rec: CampRec = { general: g.id, owner: g.owner, b, x, z, razedAt: Number.NaN };
  campState(world).list.push(rec);
  return rec;
}

/** Take a camp down now (Strike Camp, the general left or fell, or its ashes went cold). */
export function strikeCamp(world: World, rec: CampRec, reason: 'order' | 'moved' | 'died' | 'burned'): void {
  const list = campState(world).list;
  const i = list.indexOf(rec);
  if (i >= 0) list.splice(i, 1);
  const b = rec.b;
  unringCamp(world, rec);
  // Packing up cancels every unbuilt engine. Burned camps lose their queue with the building.
  if (b.state !== 'razed') for (const item of b.queue) refund(world.player(rec.owner), item.paid);
  b.queue.length = 0;
  b.repeat = null;
  if (world.getBuilding(b.id) === b) removeEconomyBuilding(world, econOf(world), b);
  // Gone: fires on it and torches still in the air come to nothing.
  b.state = 'razed';
  world.events.push({ kind: 'campStruck', building: b.id, owner: rec.owner, squad: rec.general, reason, x: rec.x, z: rec.z }, world.tick);
}

/** One sim tick of camps: pitching, packing up, ashes, and the extra rest once a second. */
export function stepCamps(world: World, dt: number): void {
  const list = campList(world);
  if (list.length === 0) return;
  const time = world.time;
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i]!;
    const b = c.b;
    if (world.getBuilding(b.id) !== b) {
      // Taken out elsewhere (the owner cancelled the site in its panel).
      strikeCamp(world, c, 'order');
      continue;
    }
    if (b.state === 'razed' || c.razedAt === c.razedAt) {
      if (c.razedAt !== c.razedAt) c.razedAt = time;
      if (time - c.razedAt >= SIEGE_CAMP.ashTime - 1e-9) strikeCamp(world, c, 'burned');
      continue;
    }
    const g = world.getSquad(c.general);
    const lead = g !== undefined && !g.destroyed && g.owner === c.owner && b.owner === c.owner ? leadOf(g) : undefined;
    if (g === undefined || lead === undefined) {
      strikeCamp(world, c, 'died');
      continue;
    }
    const dx = lead.pos.x - c.x;
    const dz = lead.pos.z - c.z;
    if (c.siegeCity !== undefined) {
      const army = world.getArmy(g.army);
      const city = world.getCity(c.siegeCity);
      if (army?.general !== g.id || army.order.kind !== 'siege' || army.order.city !== c.siegeCity ||
          !city || city.ruined || !hostile(world, g.owner, city.owner)) c.siegeCity = undefined;
    }
    if (c.siegeCity === undefined && dx * dx + dz * dz > SIEGE_CAMP.leash * SIEGE_CAMP.leash) {
      strikeCamp(world, c, 'moved');
      continue;
    }
    if (b.state === 'site') pitchStep(world, c, dt);
  }
  if (world.tick % SUPPLY_TICKS === 0) rest(world, SUPPLY_TICKS * dt);
}

/** The tents go up: `dt` seconds of the type's build time; integrity rises with it (hits taken stay). */
function pitchStep(world: World, c: CampRec, dt: number): void {
  const b = c.b;
  const time = BUILDINGS.siege_camp.buildTime;
  const before = siteIntegrity(b);
  // Rome's Castra Aestiva (round 10b): the legion pitches it faster.
  b.progress = Math.min(time, b.progress + dt * campSpeed(world, b.owner));
  b.integrity = Math.min(b.maxIntegrity, b.integrity + siteIntegrity(b) - before);
  if (b.progress < time - 1e-9) return;
  const lost = siteDamage(b);
  b.state = 'done';
  b.progress = time;
  b.integrity = lost > 0 ? Math.max(1, b.maxIntegrity - lost) : b.maxIntegrity;
  world.events.push({ kind: 'buildingDone', building: b.id, owner: b.owner }, world.tick);
  ringCamp(world, c);
}

/** Squads resting in a pitched camp (out of melee, standing) lose SIEGE_CAMP.rest fatigue a second more. */
function rest(world: World, interval: number): void {
  const off = SIEGE_CAMP.rest * interval;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const s = squads[q]!;
    if (s.destroyed || s.garrison >= 0 || s.type.role !== 'military' || s.engaged) continue;
    if (campAt(world, s.owner, s.anchor.x, s.anchor.z) === null) continue;
    for (let k = 0; k < s.soldiers.length; k++) {
      const so = s.soldiers[k]!;
      if (so.alive && so.foe === -1 && so.gait === 'idle' && so.fatigue > 0) so.fatigue = Math.max(0, so.fatigue - off);
    }
  }
}
