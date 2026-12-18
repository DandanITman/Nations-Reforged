// The town bell (docs/TECH.md section 24.4, GDD 7.5): `ringBell` on an own city sends every citizen of
// its owner within TOWN_BELL.radius of the Town Hall to a shelter: they drop their job, walk to its door
// and in, up to its capacity, and become sheltered (Squad.garrison = the building's id). Sheltered men
// stay inside: movement and combat skip them, nothing can target or hit them, and the building shoots
// more arrows for them (combat's structure fire reads shelter.ts). Ringing it off, a razed Town Hall or
// a captured city puts them out beside their door; the Economy Governor then sends them back to work.
// A citizen the player orders elsewhere while the bell rings is left alone.
// Play-test round 10: the shelter places are the Town Hall (TOWN_BELL.capacity plus TOWN_BELL.perLevel
// per city level) and the owner's finished forts within the radius plus TOWN_BELL.fortPad of it
// (TOWN_BELL.fortCapacity, a Watch Fort TOWN_BELL.watchCapacity). Each citizen runs to the nearest
// place with room, counting the men inside and the men already running there (their room is held), so
// a crowd overflows to the next place. When every place is full it runs to the Town Hall's door and
// waits there. A citizen whose place falls, is lost or fills up looks again; one that dies or is
// ordered away frees its room. A fort razed or lost while the bell rings puts its men out by its door.

import { TOWN_BELL } from '../../data/alerts';
import { BUILDINGS } from '../../data/buildings';
import { releaseCombat } from '../combat';
import type { Building, City, Squad } from '../types';
import { motionOf } from '../units/motion';
import { orderMove } from '../units/orders';
import type { World } from '../World';
import { leadOf, refuse } from './common';
import { shelterCapacity, shelteredIn } from './shelter';
import { fieldStateOf, swapRemove, type Bell, type FieldState } from './state';
import { BELL_ENTER, BELL_REPATH, BELL_SWEEP, DOOR_OUT } from './tuning';

const door = { x: 0, z: 0 };
const spot = { x: 0, z: 0 };

/** Ring the bell of an own city (on) or stop it (off). The `ringBell` command. */
export function ringBell(world: World, player: number, cityId: number, on: boolean): void {
  const city = world.getCity(cityId);
  if (city === undefined || city.owner !== player) {
    refuse(world, player, 'Not your city');
    return;
  }
  const st = fieldStateOf(world);
  const i = bellIndex(st, city.id);
  if (!on) {
    if (i >= 0) stopBell(world, st, i);
    else if (city.bell) {
      city.bell = false;
      world.events.push({ kind: 'bell', city: city.id, owner: city.owner, on: false }, world.tick);
    }
    return;
  }
  if (i >= 0) return;
  const why = bellProblem(world, player, city);
  if (why !== null) {
    refuse(world, player, why);
    return;
  }
  const hall = world.getBuilding(city.townHall)!;
  const bell: Bell = {
    city: city.id,
    owner: city.owner,
    hall: hall.id,
    hallX: hall.x,
    hallZ: hall.z,
    hallRot: hall.rot,
    hallD: hall.d,
    places: [],
    doorX: [],
    doorZ: [],
    going: [],
    stamps: [],
    repath: [],
    at: [],
    inside: [],
    excused: [],
    sweepT: BELL_SWEEP,
  };
  st.bells.push(bell);
  city.bell = true;
  world.events.push({ kind: 'bell', city: city.id, owner: city.owner, on: true }, world.tick);
  sweep(world, st, bell);
}

/** Why `player` cannot ring the bell of `city` now (short UI text), or null when it can. */
export function bellProblem(world: World, player: number, city: City | undefined): string | null {
  if (city === undefined || city.owner !== player) return 'Not your city';
  if (city.ruined) return 'The city is in ruins';
  const hall = world.getBuilding(city.townHall);
  if (hall === undefined || hall.state !== 'done' || hall.owner !== player) return 'No Town Hall to shelter in';
  return null;
}

function bellIndex(st: FieldState, city: number): number {
  const bells = st.bells;
  for (let i = 0; i < bells.length; i++) if (bells[i]!.city === city) return i;
  return -1;
}

/** True when some bell already holds this squad (on its way or inside). */
function held(st: FieldState, id: number): boolean {
  const bells = st.bells;
  for (let i = 0; i < bells.length; i++) {
    const b = bells[i]!;
    if (b.going.includes(id) || b.inside.includes(id) || b.excused.includes(id)) return true;
  }
  return false;
}

/** The door of a building at (x, z) turned `rot`, `d` deep, pulled onto ground `owner` can walk (into `door`). */
function doorAt(world: World, owner: number, x0: number, z0: number, rot: number, d: number): void {
  const out = d * 0.5 + DOOR_OUT;
  const x = x0 + Math.sin(rot) * out;
  const z = z0 + Math.cos(rot) * out;
  const nav = world.map.nav;
  nav.mover = owner;
  const ok = nav.nearestWalkableInto(x, z, 12, door);
  nav.mover = -1;
  if (!ok) {
    door.x = x;
    door.z = z;
  }
}

/** A building the bell's citizens may shelter in now: finished and still the bell owner's. */
function usable(b: Building | undefined, bell: Bell): b is Building {
  return b !== undefined && b.state === 'done' && b.owner === bell.owner;
}

/** The bell's shelter places, the Town Hall first, then own finished forts near it, with their doors. */
function refreshPlaces(world: World, bell: Bell): void {
  const { places, doorX, doorZ } = bell;
  places.length = doorX.length = doorZ.length = 0;
  doorAt(world, bell.owner, bell.hallX, bell.hallZ, bell.hallRot, bell.hallD);
  places.push(bell.hall);
  doorX.push(door.x);
  doorZ.push(door.z);
  const reach = TOWN_BELL.radius + TOWN_BELL.fortPad;
  for (const b of world.buildings) {
    // Play-test round 10b: England's Royal Keep takes citizens in like a fort.
    if (b.owner !== bell.owner || b.state !== 'done' ||
        (BUILDINGS[b.type].kind !== 'fort' && b.type !== 'royal_keep' && !b.additions?.includes('by_cellar_escape'))) continue;
    const dx = b.x - bell.hallX;
    const dz = b.z - bell.hallZ;
    if (dx * dx + dz * dz > reach * reach || shelterCapacity(world, b) <= 0) continue;
    doorAt(world, bell.owner, b.x, b.z, b.rot, b.d);
    places.push(b.id);
    doorX.push(door.x);
    doorZ.push(door.z);
  }
}

/** Living men of a squad. */
function menOf(sq: Squad): number {
  let n = 0;
  for (let j = 0; j < sq.soldiers.length; j++) if (sq.soldiers[j]!.alive) n++;
  return n;
}

/** Men inside building `id` plus the men of every bell running to it, but squad `except`. */
function load(world: World, st: FieldState, id: number, except: number): number {
  let n = shelteredIn(world, id);
  const bells = st.bells;
  for (let i = 0; i < bells.length; i++) {
    const b = bells[i]!;
    for (let k = 0; k < b.going.length; k++) {
      if (b.at[k] !== id || b.going[k] === except) continue;
      const sq = world.getSquad(b.going[k]!);
      if (sq !== undefined && !sq.destroyed) n += menOf(sq);
    }
  }
  return n;
}

/**
 * The place (index into bell.places) squad `sq` runs to: the nearest one with room for its men,
 * counting the men inside and those already on their way. The Town Hall (0) when all are full.
 */
function pick(world: World, st: FieldState, bell: Bell, sq: Squad): number {
  const men = menOf(sq);
  let best = 0;
  let bestD = Infinity;
  const places = bell.places;
  for (let i = 0; i < places.length; i++) {
    const b = world.getBuilding(places[i]!);
    if (!usable(b, bell)) continue;
    const dx = b.x - sq.anchor.x;
    const dz = b.z - sq.anchor.z;
    const d = dx * dx + dz * dz;
    if (d >= bestD || load(world, st, b.id, sq.id) + men > shelterCapacity(world, b)) continue;
    bestD = d;
    best = i;
  }
  return best;
}

/** Send a squad to the door of place `i`, facing the building. */
function goTo(world: World, bell: Bell, sq: Squad, i: number): void {
  const b = world.getBuilding(bell.places[i]!);
  walkTo(world, sq, bell.doorX[i]!, bell.doorZ[i]!, (b?.rot ?? bell.hallRot) + Math.PI);
}

/** Send every citizen of the owner within the bell's radius (not yet held) to the nearest place with room. */
function sweep(world: World, st: FieldState, bell: Bell): void {
  refreshPlaces(world, bell);
  const r2 = TOWN_BELL.radius * TOWN_BELL.radius;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.owner !== bell.owner || sq.type.role !== 'citizen' || sq.destroyed || sq.garrison >= 0) continue;
    if (sq.retreating) continue;
    const dx = sq.anchor.x - bell.hallX;
    const dz = sq.anchor.z - bell.hallZ;
    if (dx * dx + dz * dz > r2 || held(st, sq.id)) continue;
    dropJob(world, sq);
    releaseCombat(world, [sq]);
    const i = pick(world, st, bell, sq);
    goTo(world, bell, sq, i);
    sq.manualAt = world.time;
    bell.going.push(sq.id);
    bell.stamps.push(world.time);
    bell.repath.push(BELL_REPATH);
    bell.at.push(bell.places[i]!);
  }
}

/** A civil unit drops its job (and its place on the building's worker list). */
function dropJob(world: World, sq: Squad): void {
  const job = sq.job;
  if (job === null) return;
  if (job.kind !== 'trade' && job.kind !== 'rare') {
    const b = world.getBuilding(job.building);
    if (b !== undefined) {
      const k = b.workers.indexOf(sq.id);
      if (k >= 0) b.workers.splice(k, 1);
    }
  }
  sq.job = null;
}

/** Walk one squad to (x, z), facing `facing` there. */
function walkTo(world: World, sq: Squad, x: number, z: number, facing: number): void {
  orderMove(world.map.nav, [sq], { kind: 'move', squadIds: [sq.id], target: { x, z }, facing, frontage: null });
}

/** One sim tick of every ringing bell: citizens walk in, stay inside, and come out when it stops. */
export function stepBells(world: World, st: FieldState, dt: number): void {
  const bells = st.bells;
  for (let i = bells.length - 1; i >= 0; i--) {
    const bell = bells[i]!;
    const city = world.getCity(bell.city);
    const hall = world.getBuilding(bell.hall);
    if (
      city === undefined ||
      !city.bell ||
      city.owner !== bell.owner ||
      city.ruined ||
      hall === undefined ||
      hall.state === 'razed' ||
      hall.owner !== bell.owner
    ) {
      stopBell(world, st, i);
      continue;
    }
    stepGoing(world, st, bell, dt);
    pinInside(world, bell);
    bell.sweepT -= dt;
    if (bell.sweepT <= 0) {
      bell.sweepT += BELL_SWEEP;
      sweep(world, st, bell);
    }
  }
}

/** Citizens on their way: in at the door while there is room, else on to another place or wait there. */
function stepGoing(world: World, st: FieldState, bell: Bell, dt: number): void {
  const going = bell.going;
  for (let k = going.length - 1; k >= 0; k--) {
    const sq = world.getSquad(going[k]!);
    if (sq === undefined || sq.destroyed) {
      dropGoing(bell, k);
      continue;
    }
    if (sq.manualAt !== bell.stamps[k]) {
      // The player sent it elsewhere: the bell leaves it alone while it rings (and frees its room).
      bell.excused.push(sq.id);
      dropGoing(bell, k);
      continue;
    }
    sq.manualAt = world.time;
    bell.stamps[k] = world.time;
    const lead = leadOf(sq);
    if (lead === undefined || sq.retreating) continue;
    let i = bell.places.indexOf(bell.at[k]!);
    const b = i >= 0 ? world.getBuilding(bell.at[k]!) : undefined;
    if (!usable(b, bell)) {
      // Its place fell or was lost: it runs to the next one with room.
      i = pick(world, st, bell, sq);
      bell.at[k] = bell.places[i]!;
      bell.repath[k] = BELL_REPATH;
      goTo(world, bell, sq, i);
      continue;
    }
    const dx = lead.pos.x - bell.doorX[i]!;
    const dz = lead.pos.z - bell.doorZ[i]!;
    if (dx * dx + dz * dz <= BELL_ENTER * BELL_ENTER) {
      if (shelteredIn(world, b.id) + menOf(sq) <= shelterCapacity(world, b)) {
        shelter(sq, b);
        bell.inside.push(sq.id);
        dropGoing(bell, k);
        continue;
      }
      // Full: now and then it looks for another place with room, else it waits at this door.
      bell.repath[k] = bell.repath[k]! - dt;
      if (bell.repath[k]! <= 0) {
        bell.repath[k] = BELL_REPATH;
        const j = pick(world, st, bell, sq);
        if (j !== i) {
          bell.at[k] = bell.places[j]!;
          goTo(world, bell, sq, j);
        }
      }
      continue;
    }
    if (sq.path.length > 0 || sq.order.kind === 'move') continue;
    bell.repath[k] = bell.repath[k]! - dt;
    if (bell.repath[k]! <= 0) {
      bell.repath[k] = BELL_REPATH;
      goTo(world, bell, sq, i);
    }
  }
}

function dropGoing(bell: Bell, k: number): void {
  swapRemove(bell.going, k);
  swapRemove(bell.stamps, k);
  swapRemove(bell.repath, k);
  swapRemove(bell.at, k);
}

/** Take a squad into building `b`: hidden at its centre, out of every order and fight. */
function shelter(sq: Squad, b: Building): void {
  sq.garrison = b.id;
  sq.job = null;
  sq.path = [];
  sq.order = { kind: 'hold' };
  sq.moving = false;
  sq.target = -1;
  sq.engaged = false;
  sq.charging = false;
  sq.anchor.x = sq.prevAnchor.x = b.x;
  sq.anchor.z = sq.prevAnchor.z = b.z;
  for (let j = 0; j < sq.soldiers.length; j++) {
    const so = sq.soldiers[j]!;
    if (!so.alive) continue;
    so.pos.x = so.prevPos.x = b.x;
    so.pos.z = so.prevPos.z = b.z;
    so.speed = 0;
    so.gait = 'idle';
    so.foe = -1;
    so.action = 'none';
    so.actionDur = 0;
  }
}

/**
 * Sheltered men stay at their building's centre (and leave the list when gone). A fort razed or lost
 * while the bell rings puts its men out by its door; the next sweep sends them to another place.
 */
function pinInside(world: World, bell: Bell): void {
  const inside = bell.inside;
  for (let k = inside.length - 1; k >= 0; k--) {
    const sq = world.getSquad(inside[k]!);
    if (sq === undefined || sq.destroyed || sq.garrison < 0) {
      swapRemove(inside, k);
      continue;
    }
    const b = world.getBuilding(sq.garrison);
    if (!usable(b, bell)) {
      outBy(world, bell, sq, 0);
      swapRemove(inside, k);
      continue;
    }
    // Nobody works from inside: a job given meanwhile (a work order) is dropped.
    if (sq.job !== null) dropJob(world, sq);
    sq.anchor.x = b.x;
    sq.anchor.z = b.z;
    for (let j = 0; j < sq.soldiers.length; j++) {
      const so = sq.soldiers[j]!;
      if (!so.alive) continue;
      so.pos.x = b.x;
      so.pos.z = b.z;
    }
  }
}

/** Stop bell `i`: the city's bell is off, everyone inside comes out by their door, those on the way stop. */
function stopBell(world: World, st: FieldState, i: number): void {
  const bell = st.bells[i]!;
  swapRemove(st.bells, i);
  const city = world.getCity(bell.city);
  if (city !== undefined && city.bell) {
    city.bell = false;
    // The bell's owner hears it stop, also when the city was just captured.
    world.events.push({ kind: 'bell', city: city.id, owner: bell.owner, on: false }, world.tick);
  }
  // How many have come out of each building so far (they line up beside its door).
  const outs = new Map<number, number>();
  for (let k = 0; k < bell.inside.length; k++) {
    const sq = world.getSquad(bell.inside[k]!);
    if (sq === undefined || sq.destroyed || sq.garrison < 0) continue;
    const n = outs.get(sq.garrison) ?? 0;
    outs.set(sq.garrison, n + 1);
    outBy(world, bell, sq, n);
  }
  for (let k = 0; k < bell.going.length; k++) {
    const sq = world.getSquad(bell.going[k]!);
    if (sq === undefined || sq.destroyed) continue;
    sq.path = [];
    sq.order = { kind: 'hold' };
    sq.manualAt = -Infinity;
  }
}

/** Put a sheltered squad out beside the door of its building, the `n`th out there: rows of five, facing out. */
function outBy(world: World, bell: Bell, sq: Squad, n: number): void {
  const b = world.getBuilding(sq.garrison);
  let rot: number;
  if (sq.garrison === bell.hall) {
    rot = bell.hallRot;
    doorAt(world, bell.owner, bell.hallX, bell.hallZ, rot, bell.hallD);
  } else if (b !== undefined) {
    rot = b.rot;
    doorAt(world, bell.owner, b.x, b.z, rot, b.d);
  } else {
    // The building left the world: out where it stood.
    rot = 0;
    doorAt(world, bell.owner, sq.anchor.x, sq.anchor.z, rot, 0);
  }
  const dx = Math.cos(rot);
  const dz = -Math.sin(rot);
  const fx = Math.sin(rot);
  const fz = Math.cos(rot);
  const lat = ((n % 5) - 2) * 1.2;
  const out = Math.floor(n / 5) * 1.3;
  const x = door.x + dx * lat + fx * out;
  const z = door.z + dz * lat + fz * out;
  const nav = world.map.nav;
  nav.mover = sq.owner;
  if (!nav.nearestWalkableInto(x, z, 12, spot)) {
    spot.x = x;
    spot.z = z;
  }
  nav.mover = -1;
  putOut(sq, spot.x, spot.z, rot);
}

/** A sheltered squad steps out at (x, z): back in the world, free for the governor. */
function putOut(sq: Squad, x: number, z: number, facing: number): void {
  sq.garrison = -1;
  sq.job = null;
  sq.manualAt = -Infinity;
  sq.path = [];
  sq.order = { kind: 'hold' };
  sq.facing = facing;
  sq.anchor.x = sq.prevAnchor.x = x;
  sq.anchor.z = sq.prevAnchor.z = z;
  for (let j = 0; j < sq.soldiers.length; j++) {
    const so = sq.soldiers[j]!;
    if (!so.alive) continue;
    so.pos.x = so.prevPos.x = x;
    so.pos.z = so.prevPos.z = z;
    so.facing = so.prevFacing = facing;
  }
  sq.moving = true;
  const m = motionOf(sq);
  m.settle = 0;
  m.jumped = true;
}
