// The main menu backdrop's Roman town (play-test round 11, titlescreen): a capital laid out with direct
// sim calls in a few ms, not minutes of play. The Town Hall stands inland of the first start area (townSite),
// facing the map centre; the civic and military buildings go nearest first on a grid squared to the hall (a Roman
// plan), with a clear avenue in front of the door and streets between the blocks; the farms take the
// city's own planned slots as the levels unlock them; houses fill in; then the sim's own Tight ring
// (Rome's Classical castra rampart) goes round it. Everything is placed finished through placeBuilding,
// checked with checkPlacementOffFields, so it is a town the game itself would allow.

import { BUILDINGS, type BuildingTypeId } from '../data/buildings';
import { RESOURCES } from '../data/resources';
import { checkPlacement, checkPlacementOffFields, claimFarmSlot, cityLevelFor, farmSiteAt, houseLimit, unlockedFarmSlots } from '../sim/cities';
import { buildTimeOf, placeBuilding } from '../sim/economy/construction';
import { foundCity, updateCityLevel } from '../sim/economy/growth';
import { refreshPlayer } from '../sim/economy/players';
import { econOf } from '../sim/economy/state';
import { applyFortCommand } from '../sim/forts';
import type { Building, City } from '../sim/types';
import type { World } from '../sim/World';

/** The age the town stands in: Classical, the later age of the first art era (ornate hall, legions). */
export const TOWN_AGE = 2;
/** Civic and military buildings, in build order (nearest the hall first). With the hall and the farms they make level 5. */
export const TOWN_CORE: readonly BuildingTypeId[] = [
  'temple',
  'market',
  'forge',
  'library',
  'university',
  'barracks',
  'stable',
  'barracks',
  'siege_works',
  'barracks',
  'stable',
  'barracks',
];
/** Extra buildings tried, one at a time, when the farms alone do not reach level 5. */
const TOWN_EXTRA: readonly BuildingTypeId[] = ['barracks', 'stable', 'barracks', 'siege_works'];
/** Candidate lattice in hall space: step and reach (m). */
const GRID_STEP = 3;
const GRID_REACH = 60;
/** Half width of the avenue kept clear in front of the hall door, out to AVENUE_LONG (m). */
const AVENUE_HALF = 5;
const AVENUE_LONG = 70;
/** Street between a building and its neighbours (m); houses stand closer. */
const STREET = 3.5;
const HOUSE_STREET = 2;
/** Most placement checks per building (bounds the load time on awkward ground). */
const MAX_CHECKS = 300;
/** The town's share of the way from the first start area to the map centre, and the search for its spot (m). */
const TOWN_INLAND = 0.6;
const SITE_STEP = 6;
const SITE_REACH = 60;
/** Stock the town's owner gets, so the Fortify order and the upkeep never run dry. */
const STOCK = 1e6;

/** A footprint in hall space: centre and half extents (every building is squared to the hall). */
interface Rect {
  x: number;
  z: number;
  hx: number;
  hz: number;
}

export interface Town {
  city: City;
  hall: Building;
}

/** Candidate spots in hall space, nearest the hall first (made once). */
let lattice: Float32Array | null = null;

function candidates(): Float32Array {
  if (lattice !== null) return lattice;
  const pts: [number, number][] = [];
  for (let z = -GRID_REACH; z <= GRID_REACH; z += GRID_STEP) {
    for (let x = -GRID_REACH; x <= GRID_REACH; x += GRID_STEP) {
      if (x * x + z * z <= GRID_REACH * GRID_REACH) pts.push([x, z]);
    }
  }
  pts.sort((a, b) => a[0] * a[0] + a[1] * a[1] - (b[0] * b[0] + b[1] * b[1]) || a[1] - b[1] || a[0] - b[0]);
  lattice = new Float32Array(pts.length * 2);
  pts.forEach((p, i) => {
    lattice![i * 2] = p[0];
    lattice![i * 2 + 1] = p[1];
  });
  return lattice;
}

/**
 * Where the backdrop's town goes: TOWN_INLAND of the way from the first start area to the map centre (a
 * start sits near a corner, too close to the edge for the march round the town), at the nearest spot a
 * Town Hall may stand, its door toward the map centre (straight down the map's middle if that is where
 * it stands). Falls back to the start itself.
 */
export function townSite(world: World, owner: number): { x: number; z: number; rot: number } {
  const map = world.map;
  const cx = map.width / 2;
  const cz = map.depth / 2;
  const home = map.starts[0] ?? { x: cx, z: cz };
  const tx = home.x + (cx - home.x) * TOWN_INLAND;
  const tz = home.z + (cz - home.z) * TOWN_INLAND;
  const rot = Math.atan2(cx - home.x, cz - home.z) || 0;
  for (let r = 0; r <= SITE_REACH; r += SITE_STEP) {
    const n = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / SITE_STEP);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = tx + Math.sin(a) * r;
      const z = tz + Math.cos(a) * r;
      if (checkPlacement(world, owner, 'town_hall', x, z, rot).ok) return { x, z, rot };
    }
  }
  return { x: home.x, z: home.z, rot };
}

/**
 * Lay out a finished Roman capital for `owner` with its Town Hall at (x, z) facing `rot`: the player
 * goes to TOWN_AGE with a full stock and the governor off, the core and the farms bring the city to
 * level 5 (where the ground allows), then up to `houses` houses and a Tight ring of finished walls.
 * Events are not raised (quiet, as a start layout).
 */
export function buildTown(world: World, owner: number, x: number, z: number, rot: number, houses: number): Town {
  const ps = world.player(owner);
  ps.age = Math.max(ps.age, TOWN_AGE);
  ps.governor = 'off';
  for (const r of RESOURCES) ps.resources[r] = STOCK;
  const st = econOf(world);
  const hall = placeBuilding(world, owner, 'town_hall', x, z, rot, -1, true);
  const city = foundCity(world, st, hall, true);
  refreshPlayer(world, owner);

  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const rects: Rect[] = [{ x: 0, z: 0, hx: BUILDINGS.town_hall.w / 2, hz: BUILDINGS.town_hall.d / 2 }];
  const place = (type: BuildingTypeId, street: number): boolean => {
    const at = spotFor(world, owner, type, x, z, rot, c, s, rects, street);
    if (at === null) return false;
    placeBuilding(world, owner, type, at.wx, at.wz, at.rot, city.id, true);
    rects.push(at.rect);
    updateCityLevel(world, city, true);
    return true;
  };

  for (const type of TOWN_CORE) place(type, STREET);
  fillFarms(world, owner, city);
  for (const type of TOWN_EXTRA) {
    if (cityLevelFor(world, city) >= 5) break;
    if (place(type, STREET)) fillFarms(world, owner, city);
  }
  const want = Math.min(houses, houseLimit(city));
  for (let i = 0; i < want; i++) if (!place('house', HOUSE_STREET)) break;
  refreshPlayer(world, owner);

  // The walls: the sim plans and places the ring as sites; they are finished here, as citizens would.
  applyFortCommand(world, { kind: 'fortify', player: owner, city: city.id, layout: 'tight' });
  for (const b of world.buildings) {
    if (b.city !== city.id || b.fort === null || BUILDINGS[b.type].kind !== 'piece' || b.state !== 'site') continue;
    b.state = 'done';
    b.progress = buildTimeOf(b);
    b.integrity = b.maxIntegrity;
  }
  return { city, hall };
}

/** Farms on the city's free unlocked slots, one at a time (each may raise the level and unlock more). */
function fillFarms(world: World, owner: number, city: City): void {
  for (let guard = 0; guard < 16; guard++) {
    const open = Math.min(unlockedFarmSlots(city), city.farmSlots.length);
    let placed = false;
    for (let i = 0; i < open && !placed; i++) {
      const slot = city.farmSlots[i]!;
      if (slot.building !== -1 && world.getBuilding(slot.building) !== undefined) continue;
      if (!checkPlacement(world, owner, 'farm', slot.x, slot.z, slot.rot).ok) continue;
      const site = farmSiteAt(world, owner, slot.x, slot.z, slot.rot);
      if (typeof site === 'string') continue;
      const b = placeBuilding(world, owner, 'farm', site.x, site.z, site.rot, city.id, true);
      claimFarmSlot(world, site, b);
      updateCityLevel(world, city, true);
      placed = true;
    }
    if (!placed) return;
  }
}

/**
 * The nearest lattice spot for a `type` squared to the hall, its door turned to the hall's axis: off the
 * avenue, a street clear of every building placed so far, and passing checkPlacementOffFields. Null when
 * none within MAX_CHECKS checks.
 */
function spotFor(
  world: World,
  owner: number,
  type: BuildingTypeId,
  hx0: number,
  hz0: number,
  rot: number,
  c: number,
  s: number,
  rects: readonly Rect[],
  street: number,
): { wx: number; wz: number; rot: number; rect: Rect } | null {
  const def = BUILDINGS[type];
  const pts = candidates();
  let checks = 0;
  for (let i = 0; i < pts.length; i += 2) {
    const lx = pts[i]!;
    const lz = pts[i + 1]!;
    // Door toward the hall's nearer axis: across the avenue side to side, else toward the cross line.
    const side = Math.abs(lx) >= Math.abs(lz);
    const turn = side ? (lx > 0 ? -Math.PI / 2 : Math.PI / 2) : lz > 0 ? Math.PI : 0;
    const hx = side ? def.d / 2 : def.w / 2;
    const hz = side ? def.w / 2 : def.d / 2;
    // The avenue from the door stays open.
    if (lz + hz > 0 && lz - hz < AVENUE_LONG && Math.abs(lx) - hx < AVENUE_HALF) continue;
    let clash = false;
    for (const r of rects) {
      if (Math.abs(r.x - lx) < r.hx + hx + street && Math.abs(r.z - lz) < r.hz + hz + street) {
        clash = true;
        break;
      }
    }
    if (clash) continue;
    const wx = hx0 + lx * c + lz * s;
    const wz = hz0 - lx * s + lz * c;
    const brot = rot + turn;
    if (++checks > MAX_CHECKS) return null;
    if (!checkPlacementOffFields(world, owner, type, wx, wz, brot).ok) continue;
    return { wx, wz, rot: brot, rect: { x: lx, z: lz, hx, hz } };
  }
  return null;
}
