// Building placement rules (docs/TECH.md sections 22.2 and 22.5, GDD 6 and 7).

import { DITCH } from '../../data/forts';
import { introductions, localService } from '../../data/legacy';
import type { City } from '../types';
import { nationKit } from '../../data/nations';
import { BARRACKS_HINT, supportsSite } from '../../data/militarySites';
import { ageDef } from '../../data/ages';
import { BUILDINGS, FOUND_REACH, type BuildingTypeId } from '../../data/buildings';
import { getWonder } from '../../data/wonders';
import type { Deposit, MapData } from '../map/types';
import type { World } from '../World';
import { standingNear } from '../economy/trees';
import { farmSiteAt, fieldProblem } from './farms';
import { fortProblem } from './forts';
import { houseProblem } from './houses';
import { CITYFORT_HINT, cityfortOrder, districtProblem, isImperial, isRus, townSpacing } from './urban';
import { journeys } from '../nations/wagonCargo';
import { hostile } from './sides';
import { circleHitsRect, footX, footZ, pointInRect, rectDistance, rectsOverlap } from './geometry';
import { BUILD_CLEARANCE, TIGHT_CLEARANCE, TREE_CLEARANCE, buildingProblem, depositProblem, groundProblem, rareProblem, treesNear } from './site';

/** The Square Fort Town Hall manages ordinary buildings. Resource sites, forts and wonders still need a chosen location. */
export const SQUARE_CIVIC: readonly BuildingTypeId[] = ['market', 'library', 'university', 'temple', 'forge'];
export const SQUARE_OUTSIDE: readonly BuildingTypeId[] = ['house', 'farm', 'barracks', 'stable', 'siege_works'];
export const squareManaged = (type: BuildingTypeId): boolean => SQUARE_CIVIC.includes(type) || SQUARE_OUTSIDE.includes(type);
export const SQUARE_BUILD_HINT = 'Select the Square Fort Town Hall and choose Build';

/** A planner can shift or turn the square to fit the terrain. Recover its actual axes from the
 * ring, including foundations, even while individual towers are being repaired or rebuilt. */
export function squareFrame(world: World, city: City) {
  const ring = world.buildings.filter(b => b.city === city.id && b.fort?.layout === 'squareFort' &&
    (b.type === 'wall' || b.type === 'gate' || b.type === 'tower'));
  const face = ring.find(b => b.type === 'gate') ?? ring.find(b => b.type === 'wall');
  if (!face) return null;
  const rot = face.rot;
  let left = Infinity, right = -Infinity, near = Infinity, far = -Infinity, depth = 0;
  for (const b of ring) {
    const u = footX(0, -rot, b.x, b.z);
    const v = footZ(0, -rot, b.x, b.z);
    left = Math.min(left, u);
    right = Math.max(right, u);
    near = Math.min(near, v);
    far = Math.max(far, v);
    if (b.type === 'wall') depth = Math.max(depth, b.d / 2);
  }
  const cx = (left + right) / 2, cz = (near + far) / 2;
  const half = Math.max(right - left, far - near) / 2;
  return {
    x: footX(0, rot, cx, cz), z: footZ(0, rot, cx, cz), rot,
    inside: half - depth - TIGHT_CLEARANCE,
    // Reserve space even before the first tower has filled the moat.
    outside: half + depth + DITCH.gap + DITCH.width + world.map.nav.cell,
  };
}

export interface PlaceCheck {
  ok: boolean;
  /** Short UI text when not ok, for example "Too close to another city" or "Needs a forest nearby". */
  reason: string;
}

/** A woodcutter camp needs this many trees within WOOD_RADIUS of its centre (TECH 22.2). */
export const WOOD_TREES = 8;
export const WOOD_RADIUS = 25;

const no = (reason: string): PlaceCheck => ({ ok: false, reason });

/**
 * A mine stands next to its deposit (play-test round 5): its footprint keeps off the outcrop and its
 * edge lies within MINE_GAP m of the outcrop's edge.
 */
export const MINE_GAP = 12;
/** A mine works the deposit whose edge is nearest its centre within this distance (MINE_GAP plus half a mine's diagonal). */
export const MINE_LINK = MINE_GAP + 5;

/**
 * The stone, metal or gold deposit a mine centred at (x, z) works: the one whose outcrop edge is
 * nearest, within MINE_LINK m (a point on an outcrop is inside it), or null.
 */
export function mineDepositAt(map: MapData, x: number, z: number): Deposit | null {
  let best: Deposit | null = null;
  let bestD = Infinity;
  for (const d of map.deposits) {
    if (d.kind === 'oil') continue;
    const dist = Math.hypot(d.x - x, d.z - z) - d.radius;
    if (dist <= MINE_LINK && dist < bestD) {
      best = d;
      bestD = dist;
    }
  }
  return best;
}

/** Owner of the 4 corners and the centre of a footprint: true when `test` holds for all 5. */
function allPoints(
  world: World,
  x: number,
  z: number,
  hw: number,
  hd: number,
  rot: number,
  test: (owner: number) => boolean,
): boolean {
  const t = world.territory;
  if (!test(t.ownerAt(x, z))) return false;
  for (let k = 0; k < 4; k++) {
    const lx = k === 0 || k === 3 ? -hw : hw;
    const lz = k < 2 ? -hd : hd;
    if (!test(t.ownerAt(footX(x, rot, lx, lz), footZ(z, rot, lx, lz)))) return false;
  }
  return true;
}

/**
 * Play-test round 13 (Rise of Nations borders): true when a Town Hall of `player` centred at (x, z) may
 * found a city there: the centre lies in the player's own land (city or border fort land) or at most
 * FOUND_REACH past its edge. A player with no land at all (every city lost, or a start without one)
 * founds anywhere.
 */
export function foundingInReach(world: World, player: number, x: number, z: number): boolean {
  const t = world.territory;
  if (t.landOf(player) === 0) return true;
  return t.gapTo(player, x, z, FOUND_REACH) <= FOUND_REACH;
}

/**
 * Why `player` cannot build the wonder `variant` now, or '' when they can (place and cost aside):
 * an unknown wonder, another nation's, too early an age, or one they already have (GDD 5.9: each
 * wonder at most once per player; a razed one is rebuilt from its foundation).
 */
export function wonderProblem(world: World, player: number, variant: string): string {
  const def = getWonder(variant);
  if (def === undefined) return 'Unknown wonder';
  const ps = world.playerStates[player];
  if (ps === undefined) return 'Unknown player';
  const nation = world.players.find((p) => p.id === player)?.nation;
  if (def.nation !== nation) return 'Not your nation';
  if (def.minAge > ps.age) return `Needs the ${ageDef(def.minAge).name}`;
  if (def.bonus === 'greatWall') return 'Draw the Great Wall from the Wonders menu';
  for (const b of world.buildings) if (b.type === 'wonder' && b.owner === player && b.variant === def.id) return 'Already built';
  return '';
}

/**
 * Play-test round 10b: why `player` cannot build the nation building `type` (a signature building,
 * data/signatures.ts), or '' when it can or `type` is for every nation: another nation's, or one the
 * player already has (finished, a site or a razed foundation to rebuild: one per player).
 */
export function nationBuildingProblem(world: World, player: number, type: BuildingTypeId): string {
  const need = BUILDINGS[type]?.nation;
  const nation = world.players.find((p) => p.id === player)?.nation;
  if (nation && !supportsSite(nation, type)) return BARRACKS_HINT;
  if (need === undefined) return '';
  if (!nation || nationKit(nation) !== need) return 'Not your nation';
  for (const b of world.buildings) if (b.type === type && b.owner === player) return 'Already built';
  return '';
}

/**
 * Can `owner` place a `type` site centred at (x, z) facing `rot`? Checks, in order: age; territory
 * (own ground of a city under the centre and corners; a Town Hall needs CITY_MIN_SPACING from every
 * city and Town Hall site, no enemy ground, and its centre in own land or within FOUND_REACH of it; a standalone fort needs no enemy ground under the
 * centre and corners, own, allied or open ground all do; a siege fort may stand on any ground); the
 * per-city limit and the house limit (houseProblem); the standalone fort rules (river fort near a
 * ford, siege fort near an enemy Town Hall, see fortProblem); the site need (mine next to a stone,
 * metal or gold deposit with no mine yet, woodcutter near 8 trees; a farm within FARM_SNAP of a free
 * unlocked farm slot is judged at the slot's own spot and facing, one anywhere else in an own city
 * takes a free open slot of that city over and must suit a field there, see farmSiteAt); the ground
 * (inside the map, dry, gentle, walkable, with a walkable ring of nav cells around solid buildings, no
 * trees or rocks close); deposits; rare resource sites (TECH 31); and other buildings (1 m apart,
 * farms may touch). Play-test round 16 (tight cities): a solid building may stand on a slope it is
 * terraced into, over full grown trees it cuts when placed, and 0.5 m from other solid buildings, cliffs
 * and water, as long as no walking lane is cut and nothing is shut in (site.ts groundProblem, tight). Free farm slots do not block (play-test round 10): the building moves them
 * (clearFieldsUnder, when it is placed). The city limit is the economy's to check. A farm order should
 * go where farmSiteAt puts it and take its slot (claimFarmSlot) when placed.
 * Sizes are the type's, except a wonder's, which come from the WonderDef named by `variant` (also
 * checked with wonderProblem). Wall pieces are planned and placed by Fortify, not here.
 */
export function checkPlacement(
  world: World,
  owner: number,
  type: BuildingTypeId,
  x: number,
  z: number,
  rot: number,
  variant?: string,
  autoCity?: number,
): PlaceCheck {
  const def = BUILDINGS[type];
  if (def === undefined) return no('Unknown building');
  const ps = world.playerStates[owner];
  if (ps === undefined) return no('Unknown player');
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(rot)) return no('Outside the map');
  if (def.kind === 'camp') return no(nationBuildingProblem(world, owner, type) || 'Generals pitch siege camps');
  if (def.minAge > ps.age) return no(`Needs the ${ageDef(def.minAge).name}`);
  // The Great Tent surveys sites with its city id. Manual placement cannot start a workshop.
  if (autoCity === undefined && world.players[owner]?.nation === 'mongols' && localService('mongols', type)) {
    return no(introductions.mongols!);
  }
  // A wonder takes its size from its WonderDef.
  const wonder = type === 'wonder' ? getWonder(variant ?? '') : undefined;
  if (type === 'wonder') {
    const why = wonderProblem(world, owner, variant ?? '');
    if (why !== '') return no(why);
  }
  if (def.nation !== undefined || type === 'stable' || type === 'siege_works') {
    const why = nationBuildingProblem(world, owner, type);
    if (why !== '') return no(why);
  }

  const map = world.map;
  const hw = (wonder?.w ?? def.w) * 0.5;
  const hd = (wonder?.d ?? def.d) * 0.5;

  const district = world.getCity(world.territory.cityAt(x, z));
  if (isRus(world, owner) && district?.owner === owner) {
    if (cityfortOrder(world, owner, type) && autoCity !== district.id) return no(CITYFORT_HINT);
    if (['stable', 'woodcutter', 'mine', 'siege_works'].includes(type) && Math.hypot(district.x - x, district.z - z) < 31) {
      return no('Build rural sites beyond the Cityfort streets');
    }
  }
  if (isImperial(world, owner)) {
    const why = districtProblem(world, owner, type, x, z, rot);
    if (why) return no(why);
  }
  if (district?.owner === owner && district.fortLayout === 'squareFort' && autoCity !== district.id) {
    if (squareManaged(type)) return no(SQUARE_BUILD_HINT);
    // Manually sited resource camps, forts and wonders cannot occupy the courtyard or moat.
    const f = squareFrame(world, district);
    if (f && rectsOverlap(x, z, hw, hd, rot, f.x, f.z, f.outside, f.outside, f.rot)) {
      return no('Choose a site beyond the Square Fort moat');
    }
  }

  // Farms snap onto a free open slot near the order, judged where the slot puts them; anywhere else
  // in an own city they stand where ordered on ground that suits a field (play-test round 10).
  if (type === 'farm') {
    const site = farmSiteAt(world, owner, x, z, rot);
    if (typeof site === 'string') return no(site);
    if (site.city.fortLayout === 'squareFort' && autoCity !== site.city.id) return no(SQUARE_BUILD_HINT);
    x = site.x;
    z = site.z;
    rot = site.rot;
    if (world.territory.ownerAt(x, z) !== owner) return no('Must be in your territory');
    if (!site.onSlot) {
      if (!allPoints(world, x, z, hw, hd, rot, (o) => o === owner)) return no('Must be in your territory');
      // Play-test round 16: a field placed by hand may clear forest floor (its trees are cut).
      const why = fieldProblem(world, site.city, x, z, rot, true);
      if (why !== '') return no(why);
    }
  } else if (type === 'town_hall') {
    for (const c of world.cities) {
      if (Math.hypot(c.x - x, c.z - z) < townSpacing(world, owner, c.owner)) return no('Too close to another city');
      const camp = c.migration?.arrival;
      if (camp && Math.hypot(camp.x - x, camp.z - z) < townSpacing(world, owner, c.owner)) return no('Too close to a moving camp');
    }
    // A Town Hall still being built is a city to be: keep the same spacing from it.
    for (const b of world.buildings) {
      if (b.type === 'town_hall' && b.state === 'site' && Math.hypot(b.x - x, b.z - z) < townSpacing(world, owner, b.owner)) {
        return no('Too close to another city');
      }
    }
    if (!allPoints(world, x, z, hw, hd, rot, (o) => o === -1 || o === owner)) return no('In enemy territory');
    // Play-test round 13 (Rise of Nations borders): inside own land or at most FOUND_REACH past its edge.
    if (!foundingInReach(world, owner, x, z)) return no('Too far from your border');
  } else if (def.kind === 'fort') {
    // Standalone forts (GDD 8.7): own, allied or open ground, never enemy ground. A siege fort goes
    // where its job is (any ground near an enemy Town Hall, see fortProblem).
    if (type !== 'siege_fort' && !allPoints(world, x, z, hw, hd, rot, (o) => !hostile(world, owner, o))) return no('In enemy territory');
  } else {
    if (!allPoints(world, x, z, hw, hd, rot, (o) => o === owner)) return no('Must be in your territory');
    // Ground a border fort outside every city pushed is the player's but no city's: city buildings need a city.
    if (world.territory.cityAt(x, z) < 0) return no('Too far from your cities');
    if (type==='market' && world.players[owner]?.nation==='persians') {
      // Inns can follow the roads through a district. Keep guest catchments
      // apart so a passing cart cannot pay several innkeepers at once.
      if (world.buildings.some(b=>b.owner===owner && b.type==='market' && b.state!=='razed' &&
          Math.hypot(x-b.x,z-b.z)<56)) return no('Build at least 56 m from another Caravanserai');
    } else if (def.perCity > 0) {
      const city = world.territory.cityAt(x, z);
      let n = 0;
      for (const b of world.buildings) if (b.city === city && b.type === type && b.state !== 'razed') n++;
      if (journeys.get(world)?.some(({b}) => b.city === city && b.type === type)) n++;
      if (n >= def.perCity) return no(def.perCity === 1 ? `Only one ${def.name} per city` : `Only ${def.perCity} per city`);
    }
    // Houses: up to HOUSES_PER_LEVEL a city by its level (play-test round 6).
    if (type === 'house') {
      const city = world.getCity(world.territory.cityAt(x, z));
      const why = city !== undefined ? houseProblem(world, city) : '';
      if (why !== '') return no(why);
    }
  }

  if (def.kind === 'fort') {
    const why = fortProblem(world, owner, type, x, z);
    if (why !== '') return no(why);
  }

  let deposit: Deposit | null = null;
  if (type === 'mine') {
    deposit = mineDepositAt(map, x, z);
    if (deposit === null || rectDistance(deposit.x, deposit.z, x, z, hw, hd, rot) - deposit.radius > MINE_GAP) {
      return no('Must be next to a stone, metal or gold deposit');
    }
    if (circleHitsRect(deposit.x, deposit.z, deposit.radius, x, z, hw, hd, rot, 1)) return no('Build beside the deposit, not on it');
    for (const b of world.buildings) {
      if (b.type === 'mine' && b.state !== 'razed' && mineDepositAt(map, b.x, b.z) === deposit) return no('Deposit already has a mine');
    }
  } else if (type === 'woodcutter') {
    if (treesNear(map, x, z, WOOD_RADIUS, WOOD_TREES) < WOOD_TREES) return no('Needs a forest nearby');
  } else if (type === 'castra' && world.players[owner]?.nation === 'haudenosaunee') {
    // The foundation clears its own footprint. Count only the forest that will remain.
    const kept = standingNear(world, x, z, WOOD_RADIUS, t => !pointInRect(t.x, t.z, x, z, hw, hd, rot, TREE_CLEARANCE));
    if (kept < WOOD_TREES) return no(`Needs a forest · ${kept}/${WOOD_TREES} mature trees within ${WOOD_RADIUS} m`);
  }

  // Play-test round 16 (tight cities): terraced slopes, trees cut, closer to other buildings (site.ts).
  const why =
    groundProblem(world, x, z, hw, hd, rot, def.solid, false, true, world.players[owner]?.nation==='inca') ||
    depositProblem(map, x, z, hw, hd, rot, null) ||
    rareProblem(map, x, z, hw, hd, rot) ||
    buildingProblem(world, type, x, z, hw, hd, rot, -1, true);
  if (why !== '') return no(why);
  return { ok: true, reason: '' };
}

/**
 * checkPlacement, and also off `owner`'s free farm fields (with the 1 m gap a farm needs, so every free
 * slot stays buildable where it is). The player may build over free fields (play-test round 10: they
 * move on); the AI, start layouts and the tutorial keep off them so their cities keep tidy rows of fields.
 */
export function checkPlacementOffFields(
  world: World,
  owner: number,
  type: BuildingTypeId,
  x: number,
  z: number,
  rot: number,
  variant?: string,
): PlaceCheck {
  const check = checkPlacement(world, owner, type, x, z, rot, variant);
  if (!check.ok || type === 'farm') return check;
  const wonder = type === 'wonder' ? getWonder(variant ?? '') : undefined;
  const hw = (wonder?.w ?? BUILDINGS[type].w) * 0.5;
  const hd = (wonder?.d ?? BUILDINGS[type].d) * 0.5;
  const fh = BUILDINGS.farm.w * 0.5;
  for (const c of world.cities) {
    if (c.owner !== owner || c.ruined) continue;
    for (const s of c.farmSlots) {
      if (s.building !== -1 && world.getBuilding(s.building) !== undefined) continue;
      if (rectsOverlap(x, z, hw, hd, rot, s.x, s.z, fh, fh, s.rot, BUILD_CLEARANCE)) return no('Keep the farm fields clear');
    }
  }
  return check;
}
