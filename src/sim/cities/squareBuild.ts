// Square Fort orders name a city, not a trusted position. Recompute the site in the simulation
// so successive commands (including a batch on resume) see the buildings already placed.
import { ageDef } from '../../data/ages';
import { BUILDINGS, type BuildingTypeId } from '../../data/buildings';
import { DITCH } from '../../data/forts';
import type { World } from '../World';
import { farmSiteAt, unlockedFarmSlots } from './farms';
import { footX, footZ, rectsOverlap } from './geometry';
import { houseLimit, housesIn } from './houses';
import { checkPlacement, squareFrame, squareManaged, SQUARE_CIVIC } from './placement';
import { buildingProblem } from './site';
import { cityfortOrder } from './urban';

export interface SquareSite {
  city: number;
  type: BuildingTypeId;
  x: number;
  z: number;
  rot: number;
}

export function squareSite(
  world: World,
  owner: number,
  cityId: number,
  type: BuildingTypeId,
  pending: readonly SquareSite[] = [],
): SquareSite | string {
  const city = world.getCity(cityId);
  const rus = cityfortOrder(world, owner, type);
  if (!city || city.owner !== owner || city.ruined || (!rus && (city.fortLayout !== 'squareFort' || !squareManaged(type)))) return 'Requires a Square Fort';
  const hall = world.getBuilding(city.townHall);
  if (hall?.state !== 'done' || hall.owner !== owner) return 'Requires a finished Town Hall';
  const def = BUILDINGS[type];
  if (def.minAge > world.player(owner).age) return `Needs the ${ageDef(def.minAge).name}`;
  const queued = pending.filter(p => p.city === cityId && p.type === type).length;
  if (def.perCity && queued + world.buildings.filter(b => b.city === cityId && b.type === type && b.state !== 'razed').length >= def.perCity) {
    return queued ? `${def.name} already queued` : `Only one ${def.name} per city`;
  }
  if (type === 'house' && housesIn(world, cityId).placed + queued >= houseLimit(city)) return 'House limit reached for this city';
  if (rus) {
    if (def.nation && (queued || pending.some(p => p.type === type) || world.buildings.some(b => b.type === type && b.owner === owner))) {
      return 'Already built or queued';
    }
    // Four outward-growing blocks. The space between the blocks stays open all the way
    // through town. Fit the nearest block first, with at least one walkable lane per lot.
    const hw = def.w / 2, hd = def.d / 2;
    const neighbours = world.buildings.filter(b => Math.abs(b.x - hall.x) < 76 && Math.abs(b.z - hall.z) < 76);
    for (let row = 0; row <= 17; ++row) {
      for (let offset = 0; offset <= row; ++offset) {
        for (let side = 0; side < 4; ++side) {
          const face = hall.rot + side * Math.PI / 2;
          const u = 3.5 + hw + offset * 2;
          const v = 3.5 + hd + (row - offset) * 2;
          if (Math.hypot(u, v) > 40) continue;
          const x = footX(hall.x, face, u, v), z = footZ(hall.z, face, u, v);
          const rot = face + (u > v ? Math.PI : -Math.PI / 2);
          // Orient the entrance toward the nearer of the two reserved avenues.
          const w = u > v ? hw : hd, d = u > v ? hd : hw;
          if (u - w < 3 || v - d < 3 || world.territory.cityAt(x, z) !== city.id) continue;
          if (neighbours.some(b => rectsOverlap(x, z, hw, hd, rot, b.x, b.z, b.w / 2, b.d / 2, b.rot, 3))) continue;
          if (pending.some(p => {
            const prev = BUILDINGS[p.type];
            return rectsOverlap(x, z, hw, hd, rot, p.x, p.z, prev.w / 2, prev.d / 2, p.rot, 3);
          })) continue;
          if (checkPlacement(world, owner, type, x, z, rot, undefined, cityId).ok) return { city: cityId, type, x, z, rot };
        }
      }
    }
    return 'Cityfort full. Found another town for additional blocks.';
  }
  const fields = type === 'farm' ? city.farmSlots.slice(0, unlockedFarmSlots(city)).filter(s => s.building < 0 || !world.getBuilding(s.building)) : [];
  if (type === 'farm' && fields.length <= queued) return 'No free farm slots';
  const f = squareFrame(world, city);
  if (!f) return 'No intact Square Fort ring';
  const hw = def.w / 2, hd = def.d / 2;
  const civic = SQUARE_CIVIC.includes(type);
  const test = (x: number, z: number, rot: number): SquareSite | null => {
    if (world.territory.cityAt(x, z) !== cityId) return null;
    if (type === 'farm') {
      const spot = farmSiteAt(world, owner, x, z, rot);
      if (typeof spot === 'string' || spot.city.id !== cityId) return null;
      x = spot.x;
      z = spot.z;
      rot = spot.rot;
    }
    if (!civic && rectsOverlap(x, z, hw, hd, rot, f.x, f.z, f.outside, f.outside, f.rot)) return null;
    for (const p of pending) {
      const d = BUILDINGS[p.type];
      if (rectsOverlap(x, z, hw, hd, rot, p.x, p.z, d.w / 2, d.d / 2, p.rot, 1)) return null;
    }
    if (buildingProblem(world, type, x, z, hw, hd, rot, -1, true)) return null;
    if (!checkPlacement(world, owner, type, x, z, rot, undefined, cityId).ok) return null;
    return { city: cityId, type, x, z, rot };
  };
  const local = (u: number, v: number, turn: number) =>
    test(footX(f.x, f.rot, u, v), footZ(f.z, f.rot, u, v), f.rot + turn);
  if (civic) {
    // Fill the flanks first, keeping a lane from the Town Hall to each gate. Move inward
    // on a blocked side, e.g. when the city already had a Market before fortifying.
    for (let inset = 0; inset <= f.inside - hd; inset++) {
      const edge = f.inside - hd - inset;
      for (const u of [0, -10.5, 10.5]) {
        if (Math.abs(u) + hw > f.inside) continue;
        for (const sign of [-1, 1]) {
          const spot = local(sign * edge, u, -sign * Math.PI / 2);
          if (spot) return spot;
        }
      }
      for (let u = 0; u <= f.inside - hw; u++) {
        for (const sign of [-1, 1]) {
          const spot = local(sign * edge, u, -sign * Math.PI / 2) ??
            local(sign * edge, -u, -sign * Math.PI / 2) ??
            local(u, sign * edge, sign < 0 ? 0 : Math.PI) ??
            local(-u, sign * edge, sign < 0 ? 0 : Math.PI);
          if (spot) return spot;
        }
      }
    }
    return 'No room inside the Square Fort';
  }
  // Prefer existing fields. A field reserved under the fort can move to a legal site outside it.
  for (const s of fields) {
    const spot = test(s.x, s.z, s.rot);
    if (spot) return spot;
  }
  for (let edge = f.outside + hd; edge < city.radius + 12; edge += 4) {
    for (let u = hw + DITCH.causeway / 2 + 2; u < edge; u += 3) {
      for (const sign of [-1, 1]) {
        for (const side of [-1, 1]) {
          const spot = local(side * u, sign * edge, sign < 0 ? 0 : Math.PI) ??
            local(sign * edge, side * u, -sign * Math.PI / 2);
          if (spot) return spot;
        }
      }
    }
  }
  return 'No room outside the Square Fort moat';
}
