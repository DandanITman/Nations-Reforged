// Tutorial match setup (docs/TECH.md section 29): the scripted extras after the skirmish start. Command
// gets a few squads and a band of neutral raiders camped nearby; Build only marks good spots; Conquer
// gets an army (a general, infantry and siege engines) and a small walled neutral town; Defend gets more
// citizens, defenders, stock for walls and traps, and a neutral raid waiting out of sight. Random map
// events stay off, so nothing but the lesson happens. Deterministic: fixed searches, no randomness, so a
// save rebuilds the same match. The enemies are the neutral side's: tutorials have no AI player.

import type { BuildingTypeId } from '../data/buildings';
import { RESOURCES, type Resource } from '../data/resources';
import { FORT_STYLES, WALL_LIMIT, type FortLayout } from '../data/forts';
import type { NationId } from '../data/nations';
import { unitForAge } from '../data/roster';
import { UNIT_TYPES, type UnitLine } from '../data/units';
import { checkPlacementOffFields } from '../sim/cities';
import { placeBuilding } from '../sim/economy/construction';
import { foundCity, updateCityLevel } from '../sim/economy/growth';
import { nationOf, rebuildTerritory, refreshPlayer, spawnFor } from '../sim/economy/players';
import { civilTypeId } from '../sim/economy/skirmish';
import { econOf } from '../sim/economy/state';
import { nearestFor } from '../sim/economy/work';
import { applyFortCommand, planFortify } from '../sim/forts';
import { objOf } from '../sim/objectives/state';
import type { Building, City, Squad, Stance } from '../sim/types';
import type { World } from '../sim/World';
import { tutorialSpec, type TutorialId } from './defs';
import { angleFrom, frontOf, mineSpot, reachable, searchArc, townSpot, towardCentre, woodSpot, type Spot } from './places';

/** What a tutorial's setup made, for its steps (ids and places). */
export interface TutorialSetup {
  id: TutorialId;
  /** The human player and the neutral side (-1 when the match has none). */
  player: number;
  neutral: number;
  /** The human's capital (city id) and its Town Hall (building id). */
  capital: number;
  hall: number;
  /** Squads the lesson gave the human (troops, the general, siege engines). */
  troops: number[];
  /** Conquer: the general (squad id, else -1) and the siege engines among the troops. */
  general: number;
  siege: number[];
  /** Command: the raider band. Defend: the raid. */
  enemies: number[];
  /** Soldiers in `enemies` at the start. */
  enemySoldiers: number;
  /** Where the enemies wait at the start (the raider camp, the raid's muster point); NaN without one. */
  enemyX: number;
  enemyZ: number;
  /** Conquer: the walled neutral town (city id), else -1. */
  town: number;
  /** Build: a woodcutter spot and a mine spot near the hall (NaN when none was found). */
  woodX: number;
  woodZ: number;
  mineX: number;
  mineZ: number;
}

const setups = new WeakMap<World, TutorialSetup>();

/** The setup of the tutorial on `world`, or null when it is not a tutorial match. */
export function tutorialSetupOf(world: World): TutorialSetup | null {
  return setups.get(world) ?? null;
}

/** Nation flavour of the neutral side's tutorial troops (raiders, the town, the raid). */
const ENEMY_NATION: NationId = 'england';

/** Command: the raider camp's distance from the hall (m), and the troops' line in front of the hall. */
const CAMP_DISTANCES: readonly number[] = [125, 135, 115, 145];
const TROOP_OUT = 24;
const TROOP_GAP = 13;
/** Conquer: the town's distance from the home hall (m). */
const TOWN_MIN = 150;
const TOWN_MAX = 215;
/** Conquer: the army's rows stand this far out from the hall's edge, toward the town but on home ground (m). */
const ARMY_OUT = 36;
/** Conquer: the town's wall layouts in order of choice. */
const TOWN_LAYOUTS: readonly FortLayout[] = ['tight', 'roomy'];
/** Conquer: the town's other buildings stand this far from its hall (m), so its ring leaves room for the square. */
const TOWN_RING = 22;
/** Conquer: integrity share the old town's hall and wall pieces start with. */
const TOWN_WEAR = { hall: 0.2, gate: 0.2, wall: 0.15 } as const;
/** Defend: the raid's muster point (m from the hall), extra citizens and the wall stock. */
const MUSTER_DISTANCES: readonly number[] = [190, 175, 205, 160, 220];
const EXTRA_CITIZENS = 4;
const DEFEND_STOCK: Partial<Record<Resource, number>> = { food: 600, timber: 1500, stone: 3000, metal: 300, wealth: 600 };
/** Build: how far from the hall the lesson looks for a woodcutter spot (m). */
const WOOD_SEARCH = 80;

const spot: Spot = { x: 0, z: 0 };

/** Extra setup after the skirmish start (scripted units, buildings, enemies) for tutorial `id`. */
export function setupTutorial(world: World, id: string): void {
  const spec = tutorialSpec(id);
  if (spec === undefined || setups.has(world)) return;
  const player = humanOf(world);
  if (player < 0) return;
  const capital = world.getCity(world.player(player).capital);
  const hall = capital !== undefined ? world.getBuilding(capital.townHall) : undefined;
  if (capital === undefined || hall === undefined) return;
  const s: TutorialSetup = {
    id: spec.id,
    player,
    neutral: neutralOf(world),
    capital: capital.id,
    hall: hall.id,
    troops: [],
    general: -1,
    siege: [],
    enemies: [],
    enemySoldiers: 0,
    enemyX: Number.NaN,
    enemyZ: Number.NaN,
    town: -1,
    woodX: Number.NaN,
    woodZ: Number.NaN,
    mineX: Number.NaN,
    mineZ: Number.NaN,
  };
  setups.set(world, s);
  // No raider waves or gold rushes: only the lesson's own events.
  const obj = objOf(world);
  obj.nextRaid = Infinity;
  obj.nextRush = Infinity;
  switch (s.id) {
    case 'command':
      setupCommand(world, s, hall);
      break;
    case 'build':
      setupBuild(world, s, hall);
      break;
    case 'conquer':
      setupConquer(world, s, hall);
      break;
    case 'defend':
      setupDefend(world, s, hall);
      break;
  }
  for (const id of s.enemies) s.enemySoldiers += world.getSquad(id)?.soldiers.length ?? 0;
}

// ---- The four setups ----

function setupCommand(world: World, s: TutorialSetup, hall: Building): void {
  const a0 = towardCentre(world, hall);
  const lines: UnitLine[] = ['spear', 'shock', 'shock', 'archers'];
  troopLine(world, s, hall, lines, a0, TROOP_OUT);
  if (s.neutral < 0) return;
  // The camp: out of the Town Hall's bow range and sight, on ground the troops can walk to.
  const from = frontOf(hall, TROOP_OUT, { x: 0, z: 0 });
  const camp: Spot = { x: 0, z: 0 };
  const ok = (x: number, z: number): boolean => reachable(world, s.player, from, { x, z }, 1.6);
  if (!searchArc(world, s.neutral, hall.x, hall.z, a0, CAMP_DISTANCES, 0.25, 6, ok, camp)) return;
  s.enemyX = camp.x;
  s.enemyZ = camp.z;
  const facing = angleFrom(camp.x, camp.z, hall.x, hall.z);
  const age = world.player(s.neutral).age;
  enemyBand(world, s, ['shock', 'spear'], age, camp, facing, 12, 'defensive');
}

function setupBuild(world: World, s: TutorialSetup, hall: Building): void {
  if (woodSpot(world, s.player, hall, WOOD_SEARCH, spot)) {
    s.woodX = spot.x;
    s.woodZ = spot.z;
  }
  if (mineSpot(world, s.player, hall, spot)) {
    s.mineX = spot.x;
    s.mineZ = spot.z;
  }
}

function setupConquer(world: World, s: TutorialSetup, hall: Building): void {
  let a0 = towardCentre(world, hall);
  if (s.neutral >= 0) {
    const at = townSpot(world, s.neutral, s.player, hall, a0, TOWN_MIN, TOWN_MAX);
    if (at !== null) {
      const city = buildTown(world, s.neutral, at, angleFrom(at.x, at.z, hall.x, hall.z));
      s.town = city.id;
      a0 = angleFrom(hall.x, hall.z, at.x, at.z);
    }
  }
  // The army: infantry in front, the general and the siege engines behind them.
  const nation = nationOf(world, s.player);
  troopLine(world, s, hall, ['spear', 'shock', 'archers', 'shock', 'spear'], a0, ARMY_OUT + 12);
  const back: string[] = [];
  const ram = UNIT_TYPES.find((u) => u.nation === nation && u.gun === 'ram');
  const engine = unitForAge(nation, 'siege', world.player(s.player).age);
  const general = UNIT_TYPES.find((u) => u.nation === nation && u.special === 'general');
  if (ram !== undefined) back.push(ram.id);
  if (general !== undefined) back.push(general.id);
  if (engine !== null) back.push(engine);
  if (ram !== undefined) back.push(ram.id);
  const made = spawnRow(world, s.player, hall, back, a0, ARMY_OUT, TROOP_GAP + 2);
  for (const sq of made) {
    s.troops.push(sq.id);
    if (sq.type.special === 'general') s.general = sq.id;
    else if (sq.type.line === 'siege') {
      s.siege.push(sq.id);
      // An idle aggressive engine shoots the nearest enemy structure in range on its own: the bolt
      // thrower would start (and finish) the breach while the first cards are read. Ordered and army
      // shots ignore the stance.
      if (sq.type.ranged !== null) sq.stance = 'defensive';
    }
  }
}

function setupDefend(world: World, s: TutorialSetup, hall: Building): void {
  const ps = world.player(s.player);
  for (const r of RESOURCES) {
    const want = DEFEND_STOCK[r];
    if (want !== undefined) ps.resources[r] = Math.max(ps.resources[r], want);
  }
  // More hands for the walls, waiting beside the first citizens.
  const nation = nationOf(world, s.player);
  const citizen = civilTypeId(nation, 'citizen');
  const door = frontOf(hall, 3, { x: 0, z: 0 });
  for (let i = 0; i < EXTRA_CITIZENS; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const lx = side * (5.5 + Math.floor(i / 2) * 2.4);
    if (!nearestFor(world, s.player, door.x + Math.cos(hall.rot) * lx, door.z - Math.sin(hall.rot) * lx, 20, spot)) continue;
    spawnFor(world, s.player, citizen, spot.x, spot.z, hall.rot);
  }
  troopLine(world, s, hall, ['archers', 'spear', 'shock', 'archers'], hall.rot, TROOP_OUT);
  if (s.neutral < 0) return;
  // The raid waits out of sight, on ground it can march from to the city.
  const a0 = towardCentre(world, hall);
  const target = frontOf(hall, 6, { x: 0, z: 0 });
  const muster: Spot = { x: 0, z: 0 };
  const ok = (x: number, z: number): boolean => reachable(world, s.neutral, { x, z }, target, 1.8);
  if (!searchArc(world, s.neutral, hall.x, hall.z, a0, MUSTER_DISTANCES, 0.3, 10, ok, muster)) return;
  s.enemyX = muster.x;
  s.enemyZ = muster.z;
  const facing = angleFrom(muster.x, muster.z, hall.x, hall.z);
  const age = world.player(s.neutral).age;
  enemyBand(world, s, ['spear', 'shock', 'shock', 'shock', 'spear'], age, muster, facing, 13, 'standGround');
  const ram = UNIT_TYPES.find((u) => u.nation === ENEMY_NATION && u.gun === 'ram');
  if (ram !== undefined) {
    const sq = spawnNear(world, s.neutral, ram.id, muster.x - Math.sin(facing) * 14, muster.z - Math.cos(facing) * 14, facing);
    if (sq !== null) {
      sq.stance = 'standGround';
      s.enemies.push(sq.id);
    }
  }
}

// ---- Helpers ----

/** The first human player, or -1. */
function humanOf(world: World): number {
  for (const p of world.players) if (p.isHuman && p.neutral !== true) return p.id;
  return -1;
}

/** Player id of the neutral side, or -1. */
function neutralOf(world: World): number {
  for (const p of world.players) if (p.neutral === true) return p.id;
  return -1;
}

/** Spawn a squad on walkable ground near (x, z), or null when there is none. */
function spawnNear(world: World, owner: number, typeId: string, x: number, z: number, facing: number): Squad | null {
  if (!nearestFor(world, owner, x, z, 24, spot)) return null;
  return spawnFor(world, owner, typeId, spot.x, spot.z, facing);
}

/** Spawn `typeIds` in a row `out` m in front of the hall along `facing`, `gap` m apart. */
function spawnRow(world: World, owner: number, hall: Building, typeIds: readonly string[], facing: number, out: number, gap: number): Squad[] {
  const made: Squad[] = [];
  const cx = hall.x + Math.sin(facing) * (hall.d / 2 + out);
  const cz = hall.z + Math.cos(facing) * (hall.d / 2 + out);
  const rx = Math.cos(facing);
  const rz = -Math.sin(facing);
  for (let k = 0; k < typeIds.length; k++) {
    const off = (k - (typeIds.length - 1) / 2) * gap;
    const sq = spawnNear(world, owner, typeIds[k]!, cx + rx * off, cz + rz * off, facing);
    if (sq !== null) made.push(sq);
  }
  return made;
}

/** The human's troops of `lines` (their age's units) in a row in front of the hall; ids into s.troops. */
function troopLine(world: World, s: TutorialSetup, hall: Building, lines: readonly UnitLine[], facing: number, out: number): void {
  const nation = nationOf(world, s.player);
  const age = world.player(s.player).age;
  const ids: string[] = [];
  for (const line of lines) {
    const id = unitForAge(nation, line, age);
    if (id !== null) ids.push(id);
  }
  for (const sq of spawnRow(world, s.player, hall, ids, facing, out, TROOP_GAP)) s.troops.push(sq.id);
}

/** A neutral band of `lines` at `at` facing `facing`, `gap` m apart, in `stance`; ids into s.enemies. */
function enemyBand(world: World, s: TutorialSetup, lines: readonly UnitLine[], age: number, at: Spot, facing: number, gap: number, stance: Stance): void {
  const rx = Math.cos(facing);
  const rz = -Math.sin(facing);
  for (let k = 0; k < lines.length; k++) {
    const id = unitForAge(ENEMY_NATION, lines[k]!, age) ?? unitForAge(ENEMY_NATION, 'spear', age);
    if (id === null) continue;
    const off = (k - (lines.length - 1) / 2) * gap;
    const sq = spawnNear(world, s.neutral, id, at.x + rx * off, at.z + rz * off, facing);
    if (sq === null) continue;
    sq.stance = stance;
    s.enemies.push(sq.id);
  }
}

/**
 * A small walled neutral town at `at`: a finished Town Hall facing `rot` with a temple, a barracks and a
 * library around it, an old wall ring of the neutral side's era, and a garrison of a spear and a sword
 * squad in its square.
 */
function buildTown(world: World, neutral: number, at: Spot, rot: number): City {
  const th = placeBuilding(world, neutral, 'town_hall', at.x, at.z, rot, -1, true);
  const city = foundCity(world, econOf(world), th, true, ENEMY_NATION);
  for (const t of TOWN_BUILDINGS) placeNear(world, city, th, t.type, t.side);
  updateCityLevel(world, city, true);
  wallUp(world, city);
  // An old hall: fewer places left to shoot from (volleys shrink with its integrity).
  th.integrity = Math.round(th.maxIntegrity * TOWN_WEAR.hall);
  const age = world.player(neutral).age;
  const door = frontOf(th, 5, { x: 0, z: 0 });
  const lines: UnitLine[] = ['spear', 'shock'];
  for (let k = 0; k < lines.length; k++) {
    const id = unitForAge(ENEMY_NATION, lines[k]!, age);
    if (id === null) continue;
    const lx = (k === 0 ? -1 : 1) * 6;
    const sq = spawnNear(world, neutral, id, door.x + Math.cos(rot) * lx, door.z - Math.sin(rot) * lx, rot);
    if (sq !== null) sq.stance = 'defensive';
  }
  refreshPlayer(world, neutral);
  rebuildTerritory(world);
  return city;
}

/** The town's buildings besides its hall, each with the side of the hall it stands on (radians from its front). */
const TOWN_BUILDINGS: readonly { type: BuildingTypeId; side: number }[] = [
  { type: 'temple', side: Math.PI },
  { type: 'barracks', side: Math.PI / 2 },
  { type: 'library', side: -Math.PI / 2 },
];

/**
 * A finished `type` of the town on the first spot around its hall that passes placement, starting on
 * `side` (radians from the hall's front) and turning away from it step by step.
 */
function placeNear(world: World, city: City, th: Building, type: BuildingTypeId, side: number): void {
  for (let r = TOWN_RING; r <= TOWN_RING + 18; r += 6) {
    for (let k = 0; k < 10; k++) {
      const a = th.rot + side + ((k % 2 === 1 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 10;
      const x = th.x + Math.sin(a) * r;
      const z = th.z + Math.cos(a) * r;
      const rot = angleFrom(x, z, th.x, th.z);
      if (!checkPlacementOffFields(world, city.owner, type, x, z, rot).ok) continue;
      placeBuilding(world, city.owner, type, x, z, rot, city.id, true);
      return;
    }
  }
}

/**
 * Wall the town in with a Tight ring of its owner's era, standing finished from the start (the owner's
 * stock is lent for the order and put back); Roomy when Tight does not fit. It is an old town: nobody
 * mans its towers any more (they stand as plain wall blocks and do not shoot) and every piece starts
 * worn (TOWN_WEAR), so a ram opens the gate in a few blows. The Town Hall and the garrison defend it.
 * Nothing when no ring fits within the wall limit.
 */
function wallUp(world: World, city: City): void {
  const limit = WALL_LIMIT[Math.max(1, Math.min(5, city.level))] ?? 0;
  const style = FORT_STYLES[nationOf(world, city.owner)];
  for (const layout of TOWN_LAYOUTS) {
    const plan = planFortify(world, city.id, layout);
    if (plan === null || plan.pieces.length === 0 || plan.wallLength > limit) continue;
    const ps = world.player(city.owner);
    const saved = { ...ps.resources };
    for (const r of RESOURCES) ps.resources[r] = Math.max(ps.resources[r], plan.cost[r] ?? 0);
    const before = world.buildings.length;
    applyFortCommand(world, { kind: 'fortify', player: city.owner, city: city.id, layout });
    for (const r of RESOURCES) ps.resources[r] = saved[r];
    const list = world.buildings;
    let placed = false;
    for (let i = before; i < list.length; i++) {
      const b = list[i]!;
      const fort = b.fort;
      if (fort === null || b.city !== city.id || b.state !== 'site') continue;
      if (b.type === 'tower') {
        b.type = 'wall';
        fort.weapon = null;
        fort.height = style[fort.era - 1]?.wallHeight ?? fort.height;
      }
      b.state = 'done';
      b.progress = fort.buildTime;
      b.integrity = Math.max(1, Math.round(b.maxIntegrity * (b.type === 'gate' ? TOWN_WEAR.gate : TOWN_WEAR.wall)));
      placed = true;
    }
    if (placed) return;
  }
}
