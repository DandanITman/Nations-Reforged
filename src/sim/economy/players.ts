// Players: fresh economy state, prices and payments, derived totals (city limit, population cap with
// its houses, gather caps, territory radii) and research boosts applied to squads (docs/TECH.md section 22).

import { easternPopulation } from '../nations/eastern';
import { POP_PER_CITY_LEVEL } from '../../data/buildings';
import { EXTENSION_POP } from '../../data/districts';
import type { PlayerInfo } from '../../data/players';
import { CAP_BASE, CAP_PER_CITY_LEVEL, RESOURCE_NAMES, RESOURCES, START_RESOURCES, type Cost, type Resource } from '../../data/resources';
import { ROSTER, unitForAge } from '../../data/roster';
import { BASE_CITY_LIMIT } from '../../data/techs';
import { getUnitType, type UnitLine, type UnitTypeDef } from '../../data/units';
import { borderSignature, cityBorderRadius } from '../cities/borders';
import { isImperial } from '../cities/urban';
import { housePop } from '../cities/houses';
import { squadCombatOf } from '../combat/state';
import { hayagakeRun } from '../nations/japan';
import { marianMen } from '../nations/marian';
import { warwolfRun } from '../nations/warwolf';
import { castraSkill, signatureCapMul, signatureFoodCapMul } from '../signature/state';
import type { PlayerState, Squad } from '../types';
import type { World } from '../World';
import { GOVERNOR_WEIGHTS } from './tuning';
import { computeFx } from './fx';
import { econOf, type PlayerEcon } from './state';

const zero = (): Record<Resource, number> => Object.fromEntries(RESOURCES.map((r) => [r, 0])) as Record<Resource, number>;

/**
 * Fresh economy state for a player at the start of a skirmish. The neutral side (city-states,
 * neutral forts, raiders) has no economy of its own: no stock and no governor.
 */
export function createPlayerState(info: PlayerInfo): PlayerState {
  const neutral = info.neutral === true;
  const ps: PlayerState = {
    id: info.id,
    resources: neutral ? zero() : { ...START_RESOURCES },
    rates: zero(),
    caps: zero(),
    capped: Object.fromEntries(RESOURCES.map((r) => [r, false])) as Record<Resource, boolean>,
    age: 1,
    techs: [],
    upkeep: 0,
    pop: 0,
    popCap: 0,
    cityLimit: BASE_CITY_LIMIT,
    governor: neutral ? 'off' : 'balanced',
    weights: { ...GOVERNOR_WEIGHTS.balanced },
    lineUnit: {},
    capital: -1,
    citiesFounded: 0,
    market: { food: 1, timber: 1, stone: 1, metal: 1 },
    defeated: false,
    stats: { gathered: zero(), trained: 0, lost: 0, kills: 0, buildings: 0 },
  };
  for (const r of RESOURCES) ps.caps[r] = CAP_BASE;
  unlockLines(ps, info.nation);
  return ps;
}

/** Lines that have no unit yet get the newest one the player's age allows (no upgrade needed). */
export function unlockLines(ps: PlayerState, nation: PlayerInfo['nation']): UnitLine[] {
  const fresh: UnitLine[] = [];
  const lines = ROSTER[nation];
  for (const line of Object.keys(lines) as UnitLine[]) {
    if (ps.lineUnit[line] !== undefined) continue;
    const id = unitForAge(nation, line, ps.age);
    if (id !== null) {
      ps.lineUnit[line] = id;
      fresh.push(line);
    }
  }
  return fresh;
}

/** True for the neutral side (PlayerInfo.neutral): it never wins, loses, trades or gathers. */
export const isNeutral = (world: World, player: number): boolean => {
  const p = world.players[player];
  return (p !== undefined && p.id === player ? p : world.players.find((q) => q.id === player))?.neutral === true;
};

/** Nation of a player id (players are indexed by id). */
export const nationOf = (world: World, player: number): PlayerInfo['nation'] =>
  (world.players[player] ?? world.players.find((p) => p.id === player)!).nation;

/** The first resource the player lacks for `cost`, or null when it is affordable. */
export function missing(ps: PlayerState, cost: Cost): Resource | null {
  for (let i = 0; i < RESOURCES.length; i++) {
    const r = RESOURCES[i]!;
    const c = cost[r];
    if (c !== undefined && c > 0 && ps.resources[r] + 1e-9 < c) return r;
  }
  return null;
}

export const notEnough = (r: Resource): string => `Not enough ${RESOURCE_NAMES[r]}`;

export function pay(ps: PlayerState, cost: Cost): void {
  for (let i = 0; i < RESOURCES.length; i++) {
    const r = RESOURCES[i]!;
    const c = cost[r];
    if (c !== undefined) ps.resources[r] = Math.max(0, ps.resources[r] - c);
  }
}

/** A short refusal for the UI. */
export function refuse(world: World, owner: number, reason: string): void {
  world.events.push({ kind: 'refused', owner, reason }, world.tick);
}

/** Give back `share` of a paid cost (refunds and age bonuses never count toward gather caps). */
export function refund(ps: PlayerState, cost: Cost, share = 1): void {
  for (let i = 0; i < RESOURCES.length; i++) {
    const r = RESOURCES[i]!;
    const c = cost[r];
    if (c !== undefined) ps.resources[r] += c * share;
  }
}

/** `cost` times `k`, rounded to whole units. */
export function scaleCost(cost: Cost, k: number): Cost {
  const out: Cost = {};
  for (const r of RESOURCES) {
    const c = cost[r];
    if (c !== undefined && c > 0) out[r] = Math.round(c * k);
  }
  return out;
}

/**
 * Work out everything that follows from cities, houses and research: city limit, population cap, gather
 * caps and each city's territory radius (play-test round 13: also ages and border buildings). Ruined cities give nothing. Returns true when a radius
 * changed (territory needs a rebuild).
 */
export function refreshPlayer(world: World, player: number): boolean {
  const ps = world.player(player);
  const pe = econOf(world).players[player]!;
  const fx = computeFx(ps);
  pe.fx = fx;
  pe.types.clear();
  ps.cityLimit = fx.cityLimit;
  const nation = world.players[player]?.nation;
  let levels = 0;
  let cap = 0;
  let changed = false;
  for (const c of world.cities) {
    if (c.owner !== player || c.ruined) continue;
    const level = Math.max(1, Math.min(5, c.level));
    levels += level;
    // The Chinese census scales the city's base only. Research bonuses are additive.
    cap += POP_PER_CITY_LEVEL[level]! * (nation === 'chinese' ? 1.5 : 1) + fx.popPerCity + housePop(world, c);
    // Play-test round 13: level, ages, research and the city's Temple, University and Wonder (sim/cities/borders.ts).
    const radius = cityBorderRadius(world, c);
    if (c.radius !== radius) {
      c.radius = radius;
      changed = true;
    }
  }
  if (isImperial(world, player)) {
    let administration = false;
    for (const c of world.cities) {
      if (c.owner !== player || c.ruined || !c.charter) continue;
      if (c.charter === 'housing') cap += 12;
      if (c.charter === 'administration') administration = true;
    }
    if (administration) ps.cityLimit++;
    for (const b of world.buildings) {
      if (b.owner === player && b.type === 'house' && b.floor && b.state === 'done' && !world.getCity(b.city)?.ruined) cap += 5 * b.floor;
    }
  }
  if (world.players[player]?.nation === 'haudenosaunee' || world.players[player]?.nation === 'persians') {
    for (const b of world.buildings) if (b.owner === player && b.state === 'done' && !world.getCity(b.city)?.ruined) {
      if (b.practice === 'extension') cap += EXTENSION_POP;
      if (b.practice === 'garden') cap += 8;
    }
  }
  if (nation === 'inca' || nation === 'khmer' || nation === 'haudenosaunee') {
    for (const b of world.buildings) {
      if (b.owner !== player || b.state !== 'done' || world.getCity(b.city)?.ruined) continue;
      if (nation === 'inca' && b.type === 'farm') cap += 4 + (b.additions?.includes('in_expand') ? 6 : 0);
      if (nation === 'haudenosaunee' && b.additions?.includes('ha_family')) cap += 6;
      if (nation === 'khmer' && b.annexOf !== undefined && b.type === 'house') cap += 8;
    }
  }
  ps.popCap = cap + easternPopulation(world, player) + (levels > 0 ? fx.militaryPop : 0);
  pe.houses = finishedHouses(world, player);
  pe.borders = borderSignature(world, player);
  pe.baseCap = (CAP_BASE + CAP_PER_CITY_LEVEL * levels) * fx.capMul;
  refreshCaps(world, player);
  return changed;
}

/** The player's finished houses (stepEconomy works the cap out again when this changes). */
export function finishedHouses(world: World, player: number): number {
  let n = 0;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.type === 'house' && b.owner === player && b.state === 'done') n++;
  }
  return n;
}

/**
 * Set a player's gather caps from the base cap (cities and research, worked out by refreshPlayer)
 * and its rare bonuses (Salt raises every cap, Gems the wealth cap; TECH 31).
 */
export function refreshCaps(world: World, player: number): void {
  const ps = world.player(player);
  const pe = econOf(world).players[player]!;
  const rare = pe.rare;
  // Play-test round 10b: Egypt's Royal Stables raise every cap, its Nile Inundation the food cap (sim/signature).
  const cap = pe.baseCap * rare.allCaps * signatureCapMul(world, player);
  const food = signatureFoodCapMul(world, player);
  for (const r of RESOURCES) ps.caps[r] = r === 'wealth' ? cap * rare.wealthCap : r === 'food' ? cap * food : cap;
}

/** Rebuild the territory grid from the cities (radius, level, ownership, ruins) and finished border forts. */
export function rebuildTerritory(world: World): void {
  world.territory.rebuild(world.cities, world.buildings);
}

/**
 * `id` with the player's melee skill boosts: research (Military), relics and wonders (War Banner,
 * Great Shrine) and rare resources (Wine); priests also take Fervor's speed. Unboosted players get the
 * shared type.
 */
export function effectiveType(world: World, owner: number, id: string): UnitTypeDef {
  const base = getUnitType(id);
  const pe: PlayerEcon | undefined = econOf(world).players[owner];
  if (pe === undefined) return base;
  // Play-test round 10b: Rome's Castra Praetoria adds melee skill to Roman infantry (sim/signature).
  const skill = pe.fx.skill + pe.bonus.skill + pe.rare.skill + castraSkill(world, owner, base);
  // Fervor (Temple tech): faster priests. Horseshoes (Forge, play-test round 10b): faster cavalry.
  const speed = base.role === 'priest' ? pe.fx.priestSpeed : cavalry(base) ? pe.fx.cavalryRun : 1;
  // Japan's Hayagake (round 10b, sim/nations/japan.ts): Japanese foot run and charge faster.
  // England's Warwolf Siege Train (round 10b, sim/nations/warwolf.ts): a faster Warwolf.
  const run = hayagakeRun(world, owner, base) * warwolfRun(world, owner, base);
  // Rome's Marian Reforms (round 10b, sim/nations/marian.ts): bigger foot squads.
  const men = marianMen(world, owner, base);
  if (skill === 0 && speed === 1 && run === 1 && men === 0) return base;
  let t = pe.types.get(id);
  if (t === undefined) {
    t = { ...base, skill: Math.min(1, base.skill + skill) };
    if (speed !== 1) {
      t.walkSpeed = base.walkSpeed * speed;
      t.runSpeed = base.runSpeed * speed;
      t.chargeSpeed = base.chargeSpeed * speed;
    }
    if (run !== 1) {
      t.runSpeed = base.runSpeed * speed * run;
      t.chargeSpeed = base.chargeSpeed * speed * run;
    }
    if (men !== 0) t.squadSize = base.squadSize + men;
    pe.types.set(id, t);
  }
  return t;
}

/** Give a squad its owner's research boosts (type, accuracy, Forge gear). */
export function boostSquad(world: World, sq: Squad): void {
  const pe = econOf(world).players[sq.owner];
  if (pe === undefined) return;
  sq.type = effectiveType(world, sq.owner, sq.type.id);
  const sc = squadCombatOf(sq);
  sc.accuracy = pe.fx.accuracy;
  sc.gear = pe.fx.gear;
}

/** A military rider or chariot (Horseshoes): not a crewed gun. */
const cavalry = (t: UnitTypeDef): boolean => t.role === 'military' && t.gun === null && (t.mount === 'horse' || t.mount === 'chariot');

/**
 * A player's military boosts changed (research, relics, wonders, Wine): every squad takes its boosted
 * type now. A bonus that comes and goes never stacks: the type is built from the base each time.
 */
export function boostAll(world: World, player: number): void {
  for (const sq of world.squads) {
    if (sq.owner !== player || sq.destroyed) continue;
    boostSquad(world, sq);
  }
}

/** Spawn a squad for `owner` with its research boosts. */
export function spawnFor(world: World, owner: number, typeId: string, x: number, z: number, facing: number): Squad {
  // Full by the boosted type (Rome's Marian Reforms trains bigger squads, round 10b).
  const sq = world.spawnSquad(owner, typeId, { x, z }, facing, effectiveType(world, owner, typeId).squadSize);
  boostSquad(world, sq);
  return sq;
}
