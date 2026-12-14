// The dam (docs/TECH.md section 26.2, GDD 12.2): a neutral site building across a river. When it is
// razed (siege), DAM.floodDelay seconds later the valley below floods: MapData.flood's height-grid
// vertices sink to flood.depth below the water level (render reads map.heights), the nav cells there
// become shallow water (passable, slow) or deep water (blocked) by the map module's terrain rules,
// soldiers caught on blocked cells are pushed out, paths across are planned again, farms there are
// lost with their slots and other buildings are razed (a city's Town Hall breaks at its floor instead),
// territory updates, and `damBroken` fires.

import { BUILDINGS } from '../../data/buildings';
import { DAM } from '../../data/objectives';
import { holdHall } from '../capture/hall';
import { repathAround } from '../cities';
import { floodFarms } from '../economy/growth';
import { rebuildTerritory } from '../economy/players';
import { econOf } from '../economy/state';
import { terrainChanged } from '../forts/inside';
import { bridgeAt, heightAt, terrainAt } from '../map/heightfield';
import { TerrainKind } from '../map/types';
import { razeBuilding } from '../structures';
import type { Building, Objective } from '../types';
import type { World } from '../World';
import type { ObjState } from './state';
import { DAM_BY_RADIUS, FLOOD_PUSH } from './tuning';

/** Water up to this depth is wadeable (the map module's SHALLOW_MAX, sim/map/generate.ts). */
const SHALLOW_MAX = 0.6;
const TAN25 = Math.tan((25 * Math.PI) / 180);
const TAN35 = Math.tan((35 * Math.PI) / 180);
const spot = { x: 0, z: 0 };

/**
 * Speed byte of nav cell (cx, cz) from the terrain alone, as sim/nav/buildNav.ts writes it: deep
 * water anywhere in the cell or a cliff blocks, shallow water 128, forest 191, rock or a steep slope
 * 230, open ground 255. Trees, rocks, bridges and the border are the caller's to keep.
 */
function terrainByte(world: World, cx: number, cz: number): number {
  const map = world.map;
  const cell = map.nav.cell;
  const half = cell * 0.5;
  const x = (cx + 0.5) * cell;
  const z = (cz + 0.5) * cell;
  const water = map.waterLevel;
  const depth = water - heightAt(map, x, z);
  const low = Math.min(
    heightAt(map, x - half, z - half),
    heightAt(map, x + half, z - half),
    heightAt(map, x - half, z + half),
    heightAt(map, x + half, z + half),
  );
  if (depth > SHALLOW_MAX || water - low > SHALLOW_MAX) return 0;
  if (depth > 0) return 128;
  const sx = (heightAt(map, x + half, z) - heightAt(map, x - half, z)) / cell;
  const sz = (heightAt(map, x, z + half) - heightAt(map, x, z - half)) / cell;
  const s2 = sx * sx + sz * sz;
  const kind = terrainAt(map, x, z);
  if (kind === TerrainKind.Cliff || s2 > TAN35 * TAN35) return 0;
  if (kind === TerrainKind.Forest) return 191;
  if (kind === TerrainKind.Rock || s2 > TAN25 * TAN25) return 230;
  return 255;
}

/** True when any of a footprint's corners or its centre lies under the water. */
function wetFootprint(world: World, x: number, z: number, hw: number, hd: number, rot: number): boolean {
  const map = world.map;
  const sea = map.waterLevel;
  if (heightAt(map, x, z) < sea) return true;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  for (let k = 0; k < 4; k++) {
    const lx = k === 0 || k === 3 ? -hw : hw;
    const lz = k < 2 ? -hd : hd;
    if (heightAt(map, x + lx * c + lz * s, z - lx * s + lz * c) < sea) return true;
  }
  return false;
}

/** The player whose soldiers stand nearest the dam (they broke it), or -1. */
function breaker(world: World, st: ObjState, o: Objective): number {
  let best = -1;
  let bestD = DAM_BY_RADIUS * DAM_BY_RADIUS;
  for (const sq of world.squads) {
    if (sq.destroyed || sq.owner === st.neutral || sq.type.role !== 'military') continue;
    const d = (sq.anchor.x - o.x) ** 2 + (sq.anchor.z - o.z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = sq.owner;
    }
  }
  return best;
}

/** Flood the valley now. */
export function flood(world: World, st: ObjState, o: Objective): void {
  const map = world.map;
  const f = map.flood;
  st.flooded = true;
  o.used = true;
  if (f !== null && f.vertices.length > 0) {
    const nav = map.nav;
    const level = map.waterLevel - f.depth;
    const kind = f.depth > SHALLOW_MAX ? TerrainKind.Deep : TerrainKind.Shallow;
    const res = map.heightRes;
    let ix0 = Infinity;
    let iz0 = Infinity;
    let ix1 = -Infinity;
    let iz1 = -Infinity;
    for (const v of f.vertices) {
      if (v < 0 || v >= map.heights.length) continue;
      const ix = v % map.hw;
      const iz = (v - ix) / map.hw;
      if (ix < ix0) ix0 = ix;
      if (ix > ix1) ix1 = ix;
      if (iz < iz0) iz0 = iz;
      if (iz > iz1) iz1 = iz;
    }
    if (ix0 <= ix1) {
      // Every nav cell touching a sunk height cell, in meters.
      const x0 = Math.max(0, (ix0 - 1) * res);
      const z0 = Math.max(0, (iz0 - 1) * res);
      const x1 = Math.min(map.width, (ix1 + 1) * res);
      const z1 = Math.min(map.depth, (iz1 + 1) * res);
      const cx0 = Math.max(0, nav.cellX(x0));
      const cz0 = Math.max(0, nav.cellZ(z0));
      const cx1 = Math.min(nav.cols - 1, nav.cellX(x1));
      const cz1 = Math.min(nav.rows - 1, nav.cellZ(z1));
      // Buildings near the valley that stand dry now: only the ones the water reaches fall. One that
      // already had a corner in the water (a wall piece on a river bank) is not the flood's doing.
      const dry: Building[] = [];
      for (const b of world.buildings) {
        if (b.state === 'razed') continue;
        if (b.x < x0 - 40 || b.x > x1 + 40 || b.z < z0 - 40 || b.z > z1 + 40) continue;
        if (!wetFootprint(world, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot)) dry.push(b);
      }
      for (const v of f.vertices) {
        if (v < 0 || v >= map.heights.length) continue;
        if (map.heights[v]! > level) map.heights[v] = level;
        map.kinds[v] = kind;
      }
      // Buildings standing in the water: farms go with their slots, the rest fall to foundations.
      const econ = econOf(world);
      const half = BUILDINGS.farm.w * 0.5;
      floodFarms(world, econ, (x, z, rot) => wetFootprint(world, x, z, half, half, rot));
      for (const b of dry) {
        // A farm gone with its slot has left the world.
        if (b.state === 'razed' || world.getBuilding(b.id) !== b) continue;
        if (!wetFootprint(world, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot)) continue;
        // A standing city's Town Hall is never razed (play-test round 12): the water breaks it at its
        // floor like any other blow (holdHall), so a capital still falls only by capture.
        if (cityHall(world, b)) {
          const before = b.integrity;
          b.integrity = 0;
          b.hitAt = world.time;
          holdHall(world, b, before, -1);
        } else razeBuilding(world, b);
      }
      // Cells only ever close or slow down (landmark bounds stay admissible). Bridge decks, trees,
      // rocks and cells under another obstacle keep what they have.
      let changed = false;
      for (let cz = cz0; cz <= cz1; cz++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const i = nav.index(cx, cz);
          const old = nav.speed[i]!;
          if (old === 0 || nav.hasObstacle(i)) continue;
          if (bridgeAt(map, (cx + 0.5) * nav.cell, (cz + 0.5) * nav.cell) !== null) continue;
          const next = Math.min(old, terrainByte(world, cx, cz));
          if (next === old) continue;
          nav.speed[i] = next;
          changed = true;
        }
      }
      if (changed) {
        nav.version++;
        // Walled cities trace the ground inside their rings again (the capture square reads it).
        terrainChanged(world);
        pushOut(world, x0, z0, x1, z1);
        washRelics(world, x0, z0, x1, z1);
        repathAround(world, x0, z0, x1, z1);
      }
    }
  }
  rebuildTerritory(world);
  world.events.push({ kind: 'damBroken', objective: o.id, by: st.damBy, x: o.x, z: o.z }, world.tick);
}

/** True for the finished Town Hall of a standing city (the one holdHall keeps at its floor). */
function cityHall(world: World, b: Building): boolean {
  if (b.type !== 'town_hall' || b.state !== 'done' || !(b.maxIntegrity > 0)) return false;
  const city = world.getCity(b.city);
  return city !== undefined && !city.ruined && city.townHall === b.id;
}

/** Soldiers, anchors and guns on blocked cells in the box step to the nearest walkable spot. */
function pushOut(world: World, x0: number, z0: number, x1: number, z1: number): void {
  const nav = world.map.nav;
  const prev = nav.mover;
  for (const sq of world.squads) {
    if (sq.destroyed) continue;
    nav.mover = sq.owner;
    for (const so of sq.soldiers) {
      const p = so.pos;
      if (!so.alive || p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1 || nav.isWalkable(p.x, p.z)) continue;
      if (!nav.nearestWalkableInto(p.x, p.z, FLOOD_PUSH, spot)) continue;
      p.x = so.prevPos.x = spot.x;
      p.z = so.prevPos.z = spot.z;
    }
    const a = sq.anchor;
    if (a.x >= x0 && a.x <= x1 && a.z >= z0 && a.z <= z1 && !nav.isWalkable(a.x, a.z)) {
      if (nav.nearestWalkableInto(a.x, a.z, FLOOD_PUSH, spot)) {
        a.x = sq.prevAnchor.x = spot.x;
        a.z = sq.prevAnchor.z = spot.z;
        const g = sq.gun;
        if (g !== null) {
          g.pos.x = g.prevPos.x = spot.x;
          g.pos.z = g.prevPos.z = spot.z;
        }
      }
    }
  }
  nav.mover = prev;
}

/** Relics lying on cells the water closed wash up on the nearest walkable ground, so a priest can still reach them. */
function washRelics(world: World, x0: number, z0: number, x1: number, z1: number): void {
  const nav = world.map.nav;
  const prev = nav.mover;
  nav.mover = -1;
  for (const r of world.relics) {
    if (r.carrier >= 0 || r.temple >= 0) continue;
    if (r.x < x0 || r.x > x1 || r.z < z0 || r.z > z1 || nav.isWalkable(r.x, r.z)) continue;
    if (!nav.nearestWalkableInto(r.x, r.z, FLOOD_PUSH * 2, spot)) continue;
    r.x = spot.x;
    r.z = spot.z;
  }
  nav.mover = prev;
}

/** Every tick: a razed dam floods the valley DAM.floodDelay seconds later. */
export function stepDam(world: World, st: ObjState, o: Objective): void {
  if (st.flooded) return;
  if (st.damBrokenAt !== st.damBrokenAt) {
    const b = o.building >= 0 ? world.getBuilding(o.building) : undefined;
    if (b === undefined || b.state !== 'razed') return;
    st.damBrokenAt = world.time;
    st.damBy = breaker(world, st, o);
    return;
  }
  if (world.time >= st.damBrokenAt + DAM.floodDelay) flood(world, st, o);
}
