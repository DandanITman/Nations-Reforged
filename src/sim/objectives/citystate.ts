// Neutral city-states (docs/TECH.md section 26.2, GDD 12.2): a neutral city with a Town Hall, a few
// buildings, a wall ring of the era and a garrison of its nation flavour. Players capture it like a
// non-capital city (sim/capture), bribe it, or win its quest: now and then raiders march on it, and
// the first player whose army comes to its aid takes over its defenses (Town Hall, walls and garrison)
// for the raid; if that army still holds the square when the raid ends, with no raider in it, the
// city joins that player. Once a player's, its Town Hall trains its unique unit (the economy's
// trainProblem reads Objective.unit).

import { FARMS_PER_LEVEL, type BuildingTypeId } from '../../data/buildings';
import { RAIDERS } from '../../data/events';
import { WALL_LIMIT } from '../../data/forts';
import { BRIBE_COST, OBJECTIVES, QUEST } from '../../data/objectives';
import { RESOURCES } from '../../data/resources';
import type { NationId } from '../../data/nations';
import { unitForAge } from '../../data/roster';
import { getUnitType } from '../../data/units';
import { flipCity } from '../capture';
import { checkPlacement, checkPlacementOffFields, cityRadiusOf } from '../cities';
import { hostile } from '../cities/sides';
import { placeBuilding } from '../economy/construction';
import { foundCity, updateCityLevel } from '../economy/growth';
import { transferBuilding } from '../economy/ownership';
import { missing, notEnough, pay } from '../economy/players';
import { econOf } from '../economy/state';
import { applyFortCommand, cityInside, insideAt, planFortify, type Inside } from '../forts';
import { circleSide } from '../forts/inside';
import type { MapSite } from '../map/types';
import type { Building, City, Objective, Squad } from '../types';
import type { World } from '../World';
import { pushOwnerChange } from './owners';
import { announceRaid, endRaid } from './raiders';
import { recOf, type ObjRec, type ObjState, type Raid } from './state';
import {
  CITY_RING_MAX,
  CITY_RING_MIN,
  CITY_STATE_BUILDINGS,
  CITY_STATE_GARRISON,
  POST_MIN,
  POST_RADIUS,
  POST_ROOM,
  QUEST_GRACE,
} from './tuning';
import { ageOf, changeOwner, fighter, flavourOf, refuse, soldiersIn, spawnNear } from './util';

/** Buildings a city-state may have besides its Town Hall and temple, in the order they are tried. */
const TOWN_POOL: readonly BuildingTypeId[] = ['market', 'farm', 'barracks', 'library', 'farm', 'farm'];

/** The city of a city-state objective, or undefined. */
export const cityOf = (world: World, o: Objective): City | undefined => (o.city >= 0 ? world.getCity(o.city) : undefined);

/** Square centre of a city: its Town Hall, or the city centre. */
function squareOf(world: World, city: City, out: { x: number; z: number }): void {
  const th = world.getBuilding(city.townHall);
  out.x = th !== undefined ? th.x : city.x;
  out.z = th !== undefined ? th.z : city.z;
}

const sq0 = { x: 0, z: 0 };
const NONE: readonly number[] = [];

/** The raid of a quest (by its event id), or undefined. */
function raidOf(st: ObjState, event: number): Raid | undefined {
  const raids = st.raids;
  for (let i = 0; i < raids.length; i++) if (raids[i]!.event.id === event) return raids[i];
  return undefined;
}

/** Place one city building with the placement rules (farms on the city's unlocked farm slots). */
export function placeTownBuilding(world: World, st: ObjState, city: City, th: Building, type: BuildingTypeId): Building | null {
  const owner = city.owner;
  if (type === 'farm') {
    const open = Math.min(city.farmSlots.length, FARMS_PER_LEVEL[city.level] ?? 0);
    for (let i = 0; i < open; i++) {
      const s = city.farmSlots[i]!;
      if (s.building !== -1 || !checkPlacement(world, owner, 'farm', s.x, s.z, s.rot).ok) continue;
      const b = placeBuilding(world, owner, 'farm', s.x, s.z, s.rot, city.id, true);
      s.building = b.id;
      return b;
    }
    return null;
  }
  const a0 = st.rng.range(0, Math.PI * 2);
  for (let r = CITY_RING_MIN; r <= CITY_RING_MAX; r += 6) {
    const n = 10;
    for (let k = 0; k < n; k++) {
      const a = a0 + (k * Math.PI * 2) / n + r * 0.05;
      const x = th.x + Math.sin(a) * r;
      const z = th.z + Math.cos(a) * r;
      // Doors face the Town Hall.
      const rot = Math.atan2(th.x - x, th.z - z);
      if (!checkPlacementOffFields(world, owner, type, x, z, rot).ok) continue;
      return placeBuilding(world, owner, type, x, z, rot, city.id, true);
    }
  }
  return null;
}

/**
 * Wall the city in with a Tight ring of its owner's era (sim/forts plans and places it; the
 * pieces stand finished from the start). Nothing when no ring fits or it would pass the wall limit.
 */
export function wallUp(world: World, city: City): void {
  const plan = planFortify(world, city.id, 'tight');
  if (plan === null || plan.pieces.length === 0) return;
  if (plan.wallLength > (WALL_LIMIT[Math.max(1, Math.min(5, city.level))] ?? 0)) return;
  const ps = world.player(city.owner);
  const saved = { ...ps.resources };
  for (const r of RESOURCES) ps.resources[r] = Math.max(ps.resources[r], plan.cost[r] ?? 0);
  const before = world.buildings.length;
  applyFortCommand(world, { kind: 'fortify', player: city.owner, city: city.id, layout: 'tight' });
  for (const r of RESOURCES) ps.resources[r] = saved[r];
  const list = world.buildings;
  for (let i = before; i < list.length; i++) {
    const b = list[i]!;
    if (b.fort === null || b.city !== city.id || b.state !== 'site') continue;
    b.state = 'done';
    b.progress = b.fort.buildTime;
    b.integrity = b.maxIntegrity;
  }
}

const post = { x: 0, z: 0 };

/**
 * The post at angle `a` round (cx, cz), into `post`: POST_RADIUS out, or nearer the centre when the
 * city's walls (`region`) close in, since a walled square counts only soldiers inside them (TECH 30).
 * The first open spot inside with POST_ROOM m of inside ground round it, else any open spot inside,
 * else the plain one.
 */
function postAt(world: World, region: Inside | null, cx: number, cz: number, a: number): void {
  const sx = Math.sin(a);
  const sz = Math.cos(a);
  post.x = cx + sx * POST_RADIUS;
  post.z = cz + sz * POST_RADIUS;
  if (region === null) return;
  const nav = world.map.nav;
  for (let pass = 0; pass < 2; pass++) {
    for (let r = POST_RADIUS; r >= POST_MIN; r--) {
      const x = cx + sx * r;
      const z = cz + sz * r;
      if (!nav.isWalkable(x, z)) continue;
      if (pass === 0 ? circleSide(region, x, z, POST_ROOM) > 0 : insideAt(region, x, z)) {
        post.x = x;
        post.z = z;
        return;
      }
    }
  }
}

/**
 * Garrison squads at posts around (cx, z), facing out, standing guard (defensive: they fight what comes
 * and go back to their posts). With `region` (a walled city-state) the posts stand inside the walls.
 */
export function garrisonAt(
  world: World,
  st: ObjState,
  rec: ObjRec,
  typeIds: readonly string[],
  cx: number,
  cz: number,
  a0: number,
  region: Inside | null = null,
): void {
  const n = typeIds.length;
  for (let k = 0; k < n; k++) {
    const a = a0 + (k * Math.PI * 2) / n;
    postAt(world, region, cx, cz, a);
    const sq = spawnNear(world, st.neutral, typeIds[k]!, post.x, post.z, a);
    if (sq === null) continue;
    sq.stance = 'defensive';
    rec.guards.push({ squad: sq.id, x: sq.anchor.x, z: sq.anchor.z, facing: a });
  }
}

/** Line units of `nation` at `age` for a garrison of `count` squads (the unique unit as the last one when it fits). */
function garrisonTypes(nation: NationId, age: number, count: number, unique: string): string[] {
  const out: string[] = [];
  const lines = ['spear', 'archers', 'shock', 'spear'] as const;
  for (let k = 0; k < count; k++) {
    let id: string | null = null;
    if (k === 3 && unique !== '' && getUnitType(unique).age <= age) id = unique;
    id ??= unitForAge(nation, lines[k % lines.length]!, age) ?? unitForAge(nation, 'spear', age);
    if (id !== null) out.push(id);
  }
  return out;
}

/** Build a city-state from its map site into objective `o`, its Town Hall at `spot` (where it fits). */
export function placeCityState(world: World, st: ObjState, o: Objective, site: MapSite, spot: { x: number; z: number }, unique: string, free = false): void {
  const neutral = st.neutral;
  const nation = flavourOf(site.nation, st);
  const econ = econOf(world);
  const th = placeBuilding(world, neutral, 'town_hall', spot.x, spot.z, site.rot, -1, true);
  const city = foundCity(world, econ, th, true, nation);
  o.x = th.x;
  o.z = th.z;
  o.city = city.id;
  o.building = th.id;
  o.owner = neutral;
  o.unit = unique;
  const rec = recOf(world, st, o);

  // A temple (relics can be housed there once it is yours) and a few more by the seed.
  const count = st.rng.int(CITY_STATE_BUILDINGS.min, CITY_STATE_BUILDINGS.max);
  const pool = TOWN_POOL.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = st.rng.int(0, i);
    const t = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = t;
  }
  // Give independent trading towns a caravanserai before the walls close.
  let placed = free && placeTownBuilding(world, st, city, th, 'market') ? 1 : 0;
  if (placeTownBuilding(world, st, city, th, 'temple')) placed++;
  for (let i = 0; i < pool.length && placed < count; i++) if (placeTownBuilding(world, st, city, th, pool[i]!) !== null) placed++;
  updateCityLevel(world, city, true);
  wallUp(world, city);

  const n = st.rng.int(CITY_STATE_GARRISON.min, CITY_STATE_GARRISON.max);
  garrisonAt(world, st, rec, garrisonTypes(nation, ageOf(world, neutral), n, unique), th.x, th.z, th.rot, cityInside(world, city));
  // The first quest raid comes some time after raids may start (with the player raids).
  o.timer = Math.max(world.time, RAIDERS.first) + st.rng.range(0, QUEST.cooldown) - world.time;
}

/** The highest age among the players still in the match (quest raiders come at it). */
function topAge(world: World, neutral: number): number {
  let top = 1;
  for (const p of world.players) {
    const ps = world.playerStates[p.id];
    if (p.id === neutral || ps === undefined || ps.defeated) continue;
    top = Math.max(top, ageOf(world, p.id));
  }
  return top;
}

/** Hostile (to `player`) military soldiers of the players in a city's square, the neutral garrison aside. */
function enemiesInSquare(world: World, st: ObjState, city: City, player: number): number {
  squareOf(world, city, sq0);
  const r = OBJECTIVES.cityState.holdRadius;
  let n = 0;
  for (const sq of world.squads) {
    if (!fighter(sq) || sq.owner === st.neutral || !hostile(world, sq.owner, player)) continue;
    n += soldiersIn(sq, sq0.x, sq0.z, r);
  }
  return n;
}

/** Why `player` cannot bribe city-state `o` now (short UI text), or null when they can. */
export function bribeProblem(world: World, st: ObjState, player: number, o: Objective): string | null {
  const ps = world.playerStates[player];
  if (ps === undefined || player === st.neutral) return 'Unknown player';
  if (ps.defeated) return 'You are out of the match';
  const city = cityOf(world, o);
  if (city === undefined || city.ruined) return 'The city is in ruins';
  if (city.owner === player) return 'Already yours';
  if (city.owner !== st.neutral) return 'Taken by another player';
  if (enemiesInSquare(world, st, city, player) > 0) return 'Enemies in its square';
  const short = missing(ps, BRIBE_COST[Math.max(1, Math.min(BRIBE_COST.length - 1, ps.age))]!);
  return short !== null ? notEnough(short) : null;
}

/** Price of a bribe for `player` now. */
export const bribeCost = (world: World, player: number): (typeof BRIBE_COST)[number] =>
  BRIBE_COST[Math.max(1, Math.min(BRIBE_COST.length - 1, world.playerStates[player]?.age ?? 1))]!;

/** The `bribe` command: pay, and the city-state with its garrison joins the player (no unrest). */
export function bribe(world: World, st: ObjState, player: number, o: Objective): void {
  if (o.kind !== 'cityState') {
    refuse(world, player, 'Only city-states take bribes');
    return;
  }
  const why = bribeProblem(world, st, player, o);
  if (why !== null) {
    refuse(world, player, why);
    return;
  }
  pay(world.player(player), bribeCost(world, player));
  const rec = recOf(world, st, o);
  abortQuest(world, st, rec);
  world.events.push({ kind: 'bribed', objective: o.id, owner: player }, world.tick);
  joinCity(world, st, rec, player);
}

/** The city-state joins `player` (a bribe or a won quest): its garrison and every building go over in peace. */
function joinCity(world: World, st: ObjState, rec: ObjRec, player: number): void {
  const city = cityOf(world, rec.o);
  if (city === undefined) return;
  const join: Squad[] = [];
  for (const g of rec.guards) {
    const sq = world.getSquad(g.squad);
    if (sq !== undefined && !sq.destroyed && sq.owner === st.neutral) join.push(sq);
  }
  changeOwner(world, join, player);
  rec.guards.length = 0;
  rec.lentSquads.length = 0;
  rec.lentBuildings.length = 0;
  flipCity(world, city, player, true);
  syncCityState(world, st, rec);
}

/** The questing player takes over the city's defenses for the raid: Town Hall, wall pieces and garrison. */
function takeQuest(world: World, st: ObjState, rec: ObjRec, city: City, player: number): void {
  const o = rec.o;
  o.questBy = player;
  rec.questAway = 0;
  // Nobody captures the city while its quest runs.
  city.shieldUntil = Math.max(city.shieldUntil, world.time + o.questLeft + QUEST_GRACE);
  for (const b of world.buildings) {
    if (b.city !== city.id || b.owner !== st.neutral || b.state === 'razed') continue;
    if (b.type !== 'town_hall' && b.fort === null) continue;
    transferBuilding(world, b, player);
    rec.lentBuildings.push(b.id);
  }
  const lend: Squad[] = [];
  for (const g of rec.guards) {
    const sq = world.getSquad(g.squad);
    if (sq !== undefined && !sq.destroyed && sq.owner === st.neutral) {
      lend.push(sq);
      rec.lentSquads.push(sq.id);
    }
  }
  changeOwner(world, lend, player);
  world.events.push({ kind: 'questStarted', objective: o.id, owner: player }, world.tick);
}

/** The loan ends without a win: lent buildings and surviving garrison squads go back to the neutral side. */
function returnLoan(world: World, st: ObjState, rec: ObjRec, city: City | undefined): void {
  const p = rec.o.questBy;
  if (city !== undefined && city.owner === st.neutral) {
    for (const id of rec.lentBuildings) {
      const b = world.getBuilding(id);
      if (b !== undefined && b.owner === p) transferBuilding(world, b, st.neutral);
    }
    const back: Squad[] = [];
    for (const id of rec.lentSquads) {
      const sq = world.getSquad(id);
      if (sq !== undefined && !sq.destroyed && sq.owner === p) back.push(sq);
    }
    changeOwner(world, back, st.neutral);
    city.shieldUntil = world.time;
  }
  rec.lentBuildings.length = 0;
  rec.lentSquads.length = 0;
}

/** The questing player failed (left, fell, or lost the square): `questDone` (lost) and the loan returns. */
function failQuest(world: World, st: ObjState, rec: ObjRec, city: City | undefined): void {
  const o = rec.o;
  if (o.questBy < 0) return;
  returnLoan(world, st, rec, city);
  world.events.push({ kind: 'questDone', objective: o.id, owner: o.questBy, won: false }, world.tick);
  o.questBy = -1;
  rec.questAway = 0;
}

/** Clear a quest's state; its raid turns back. */
function closeQuest(world: World, st: ObjState, rec: ObjRec): void {
  const o = rec.o;
  const raid = raidOf(st, rec.questEvent);
  if (raid !== undefined) endRaid(world, st, raid);
  rec.questEvent = -1;
  o.questBy = -1;
  o.questLeft = 0;
  o.timer = QUEST.cooldown;
}

/** Any running quest stops (a bribe, or the city taken another way); a questing player loses it. */
export function abortQuest(world: World, st: ObjState, rec: ObjRec): void {
  if (rec.questEvent < 0) return;
  failQuest(world, st, rec, cityOf(world, rec.o));
  closeQuest(world, st, rec);
}

/**
 * Fighting soldiers of `player` (or of the neutral side's raiders) within `r` of (x, z). Squads in
 * `skip` (a garrison lent for the quest) do not count as the player's own army.
 */
function soldiersOf(world: World, player: number, x: number, z: number, r: number, skip: readonly number[] = NONE): number {
  let n = 0;
  for (const sq of world.squads) {
    if (sq.owner !== player || !fighter(sq) || skip.includes(sq.id)) continue;
    n += soldiersIn(sq, x, z, r);
  }
  return n;
}

/** The player with the most fighting soldiers within `r` of (x, z), the neutral side aside, or -1. */
function strongestNear(world: World, neutral: number, x: number, z: number, r: number): number {
  let best = -1;
  let most = 0;
  for (const p of world.players) {
    const ps = world.playerStates[p.id];
    if (p.id === neutral || ps === undefined || ps.defeated) continue;
    const n = soldiersOf(world, p.id, x, z, r);
    if (n > most) {
      most = n;
      best = p.id;
    }
  }
  return best;
}

/**
 * One hold pass of a city-state's quest (`dt` = the pass's time): the timer to the next raid, the
 * raid's announcement, the first player to come to the city's aid taking over its defenses, that
 * player leaving or falling, and the end of the raid deciding it.
 */
export function stepQuest(world: World, st: ObjState, rec: ObjRec, dt: number): void {
  if (world.rules.raiders === false) return;
  const o = rec.o;
  const city = cityOf(world, o);
  if (city === undefined || city.ruined || city.owner !== st.neutral || city.freeCity) {
    abortQuest(world, st, rec);
    return;
  }
  squareOf(world, city, sq0);
  if (rec.questEvent < 0) {
    o.timer = Math.max(0, o.timer - dt);
    if (o.timer > 0) return;
    const at = { x: sq0.x, z: sq0.z, city: city.id };
    const raid = announceRaid(world, st, -1, o.id, at, topAge(world, st.neutral), QUEST.raiderSquads);
    if (raid === null) {
      o.timer = QUEST.cooldown;
      return;
    }
    rec.questEvent = raid.event.id;
    o.questLeft = QUEST.defendTime;
    return;
  }
  const raid = raidOf(st, rec.questEvent);
  if (raid === undefined || raid.leaving) {
    // Every raider fell before the end: whoever holds the square has won it.
    finishQuest(world, st, rec, city);
    return;
  }
  if (raid.event.state === 'announced') return;
  o.questLeft = Math.max(0, o.questLeft - dt);
  const near = Math.max(cityRadiusOf(city), OBJECTIVES.cityState.holdRadius * 2);
  if (o.questBy < 0) {
    const p = strongestNear(world, st.neutral, sq0.x, sq0.z, near);
    if (p >= 0) takeQuest(world, st, rec, city, p);
  } else if (soldiersOf(world, o.questBy, sq0.x, sq0.z, near, rec.lentSquads) === 0) {
    rec.questAway += dt;
    if (rec.questAway >= QUEST_GRACE) failQuest(world, st, rec, city);
  } else {
    rec.questAway = 0;
  }
  if (o.questLeft <= 0) finishQuest(world, st, rec, city);
}

/** The raid is over: the questing player wins the city if their soldiers hold its square with no raider in it. */
function finishQuest(world: World, st: ObjState, rec: ObjRec, city: City): void {
  const o = rec.o;
  const p = o.questBy;
  const r = OBJECTIVES.cityState.holdRadius;
  squareOf(world, city, sq0);
  const won =
    p >= 0 && soldiersOf(world, p, sq0.x, sq0.z, r, rec.lentSquads) > 0 && soldiersOf(world, st.neutral, sq0.x, sq0.z, r) === 0;
  if (!won) {
    failQuest(world, st, rec, city);
    closeQuest(world, st, rec);
    return;
  }
  // The loan stays with the winner: joinCity hands over the rest.
  closeQuest(world, st, rec);
  world.events.push({ kind: 'questDone', objective: o.id, owner: p, won: true }, world.tick);
  joinCity(world, st, rec, p);
}

/**
 * Keep a city-state objective in line with its city: the hold bar mirrors the capture bar, and an
 * owner change (captured, bribed, won) moves the objective, ends any quest and dismisses the old
 * garrison's posts.
 */
export function syncCityState(world: World, st: ObjState, rec: ObjRec): void {
  const o = rec.o;
  const city = cityOf(world, o);
  if (city === undefined) return;
  o.capture = city.capture;
  o.capturer = city.capturer;
  if (city.owner === o.owner) return;
  if (city.freeCity && city.owner !== st.neutral) {
    city.freeCity.embassies = [];
    city.freeCity.protector = -1;
  }
  const from = o.owner;
  if (rec.questEvent >= 0) abortQuest(world, st, rec);
  rec.guards.length = 0;
  o.owner = city.owner;
  pushOwnerChange(world, st, o, from, city.owner);
}
