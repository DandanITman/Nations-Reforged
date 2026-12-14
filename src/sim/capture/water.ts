// Water access (docs/TECH.md section 23.2, GDD 8.9): a city whose Town Hall is within WATER.reach of
// water gets a water point (the nearest dry bank next to water). Enemies who hold it for
// WATER.holdTime with no defenders there cut it; while cut every defending squad of the city grows
// thirsty: its fatigue cannot rest below a floor that rises WATER.thirst per second (up to
// WATER.thirstMax), until a defender stands there again with no enemy.

import type { Vec2 } from '../../core/math';
import { WATER } from '../../data/forts';
import type { City } from '../types';
import type { World } from '../World';
import { ensureThirst, type CaptureState, type CityCap } from './state';

/**
 * The water point of a Town Hall at (x, z): the nearest height-grid vertex within WATER.reach that
 * stands dry, has a 4-neighbour under the water level and is walkable. Null when there is none.
 */
export function findWaterPoint(world: World, x: number, z: number): Vec2 | null {
  const map = world.map;
  const res = map.heightRes;
  const hw = map.hw;
  const hd = map.hd;
  const h = map.heights;
  const sea = map.waterLevel;
  const r = WATER.reach;
  const ix0 = Math.max(0, Math.floor((x - r) / res));
  const ix1 = Math.min(hw - 1, Math.ceil((x + r) / res));
  const iz0 = Math.max(0, Math.floor((z - r) / res));
  const iz1 = Math.min(hd - 1, Math.ceil((z + r) / res));
  const nav = map.nav;
  const prev = nav.mover;
  nav.mover = -1;
  let best = r * r;
  let bx = Number.NaN;
  let bz = 0;
  for (let iz = iz0; iz <= iz1; iz++) {
    const pz = iz * res;
    const dz = pz - z;
    for (let ix = ix0; ix <= ix1; ix++) {
      const px = ix * res;
      const dx = px - x;
      const d2 = dx * dx + dz * dz;
      if (d2 > best) continue;
      const i = iz * hw + ix;
      if (h[i]! < sea) continue;
      const wet =
        (ix > 0 && h[i - 1]! < sea) ||
        (ix < hw - 1 && h[i + 1]! < sea) ||
        (iz > 0 && h[i - hw]! < sea) ||
        (iz < hd - 1 && h[i + hw]! < sea);
      if (!wet || !nav.isWalkable(px, pz)) continue;
      best = d2;
      bx = px;
      bz = pz;
    }
  }
  nav.mover = prev;
  return bx === bx ? { x: bx, z: bz } : null;
}

/** Look up and cache a city's water point the first time it is needed. */
export function ensureWater(world: World, city: City, cap: CityCap): void {
  if (!cap.waterKnown) {
    cap.waterKnown = true;
    if (city.water === null) {
      const th = world.getBuilding(city.townHall);
      city.water = findWaterPoint(world, th !== undefined ? th.x : city.x, th !== undefined ? th.z : city.z);
    }
  }
  const w = city.water;
  cap.wx = w !== null ? w.x : Number.NaN;
  cap.wz = w !== null ? w.z : Number.NaN;
}

/** Cut or restore a city's water and tell everyone (event `waterCut`). */
export function setWaterCut(world: World, city: City, cut: boolean): void {
  if (city.waterCut === cut) return;
  city.waterCut = cut;
  const w = city.water;
  world.events.push(
    { kind: 'waterCut', city: city.id, owner: city.owner, cut, x: w !== null ? w.x : city.x, z: w !== null ? w.z : city.z },
    world.tick,
  );
}

/** One tick of a city's water point from this tick's tallies. */
export function stepWater(world: World, city: City, cap: CityCap, dt: number): void {
  if (city.water === null) return;
  const enemies = cap.waterEnemies;
  const defenders = cap.waterDefenders;
  if (!city.waterCut) {
    if (enemies > 0 && defenders === 0) {
      cap.holdT += dt;
      if (cap.holdT >= WATER.holdTime) {
        cap.holdT = 0;
        setWaterCut(world, city, true);
      }
    } else {
      cap.holdT = 0;
    }
  } else if (defenders > 0 && enemies === 0) {
    cap.holdT = 0;
    setWaterCut(world, city, false);
  }
}

/**
 * Thirst: every military squad of a city's owner standing in that city's territory while its water
 * is cut gets a fatigue floor that rises WATER.thirst per second up to WATER.thirstMax; its soldiers
 * cannot rest below it. Leaving the city or retaking the water ends it. Runs while any city is cut
 * (and once more to clear the table).
 */
export function stepThirst(world: World, st: CaptureState, anyCut: boolean, dt: number): void {
  if (!anyCut) {
    if (st.anyCut) st.thirst.fill(0);
    st.anyCut = false;
    return;
  }
  st.anyCut = true;
  const squads = world.squads;
  const territory = world.territory;
  const rise = WATER.thirst * dt;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    ensureThirst(st, sq.id + 1);
    const thirst = st.thirst;
    if (sq.destroyed || sq.type.role !== 'military') {
      thirst[sq.id] = 0;
      continue;
    }
    const city = world.getCity(territory.cityAt(sq.anchor.x, sq.anchor.z));
    if (city === undefined || !city.waterCut || city.owner !== sq.owner || city.ruined) {
      thirst[sq.id] = 0;
      continue;
    }
    const t = Math.min(WATER.thirstMax, thirst[sq.id]! + rise);
    thirst[sq.id] = t;
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (so.alive && so.fatigue < t) so.fatigue = t;
    }
  }
}
