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
  if (!city || city.owner !== owner || city.ruined || city.fortLayout !== 'squareFort' || !squareManaged(type)) return 'Requires a Square Fort';
  const hall = world.getBuilding(city.townHall);
  if (hall?.state !== 'done' || hall.owner !== owner) return 'Requires a finished Town Hall';
  const def = BUILDINGS[type];
  if (def.minAge > world.player(owner).age) return `Needs the ${ageDef(def.minAge).name}`;
  const queued = pending.filter(p => p.city === cityId && p.type === type).length;
  if (def.perCity && queued + world.buildings.filter(b => b.city === cityId && b.type === type && b.state !== 'razed').length >= def.perCity) {
    return queued ? `${def.name} already queued` : `Only one ${def.name} per city`;
  }
  if (type === 'house' && housesIn(world, cityId).placed + queued >= houseLimit(city)) return 'House limit reached for this city';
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
