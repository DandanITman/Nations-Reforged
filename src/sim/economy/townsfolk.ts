// Townsfolk (play-test round 10, data/townsfolk.ts): every finished House has a family, one adult (a
// man or a woman) and one or two kids. They are ambient life, not squads: no population, never
// selected or ordered, no gathering, not counted for victory, and nothing else in the sim reads them.
//
// Adults stroll between their house, the Town Hall square, the market and the other finished buildings
// of their city, stand a while at each stop and now and then walk over to another adult of the city to
// chat (as scholars do, scholars.ts). Kids run to spots near home or the square, chase each other in
// small loops, and sometimes tag along after their parent. Each one decides only every few seconds;
// straight walks need no path, and the rest share a small path budget of their own (TOWNSFOLK).
//
// Trouble (enemy military within TOWNSFOLK.dangerNear, the city's bell, or a death in the family close
// by) sends them running to the nearest side of their house (another own house, then the Town Hall,
// when theirs is gone) and in. Inside they are not drawn; they come out once it has been calm for
// TOWNSFOLK.calm seconds. An enemy soldier who reaches someone outside may kill them; a dead family
// member comes back out of the house after TOWNSFOLK.respawn seconds while the house stands.
//
// Families are made from the houses in building order, and every choice draws on the townsfolk's own
// random stream, seeded from the map seed: a replayed match (saves replay commands) makes the same
// folk do the same things, and the world's own rng sequence is left exactly as it was before.

import { Rng } from '../../core/rng';
import { BUILDINGS } from '../../data/buildings';
import type { NationId } from '../../data/nations';
import { TOWNSFOLK } from '../../data/townsfolk';
import { foe } from '../combat/sides';
import { combatStateOf } from '../combat/state';
import type { Building, City, Soldier, Squad } from '../types';
import type { World } from '../World';
import { isNeutral, nationOf } from './players';
import { footGap, sidePoint } from './scholars';
import { doorOf, nearestFor, spotPosition } from './work';

/** What a townsperson is. */
export const FOLK_MAN = 0;
export const FOLK_WOMAN = 1;
export const FOLK_BOY = 2;
export const FOLK_GIRL = 3;
export const FOLK_MERCHANT = 4;

/** Standing (a pause at a stop, or a kid between games). */
export const FM_STAND = 0;
/** An adult walking (a path) to a stop. */
export const FM_WALK = 1;
/** An adult walking over to another to chat. */
export const FM_MEET = 2;
/** Two adults chatting. */
export const FM_TALK = 3;
/** A kid running (straight) to a spot. */
export const FM_PLAY = 4;
/** A kid running round a small loop, chasing another. */
export const FM_LOOP = 5;
/** A kid tagging along after its parent. */
export const FM_FOLLOW = 6;
/** Running for shelter. */
export const FM_FLEE = 7;
/** Inside a shelter (not drawn). */
export const FM_INSIDE = 8;
/** Dead (waiting to come back). */
export const FM_DEAD = 9;

export interface Folk {
  /** Own id (render keys its animation by it). */
  readonly id: number;
  /** FOLK_MAN, FOLK_WOMAN, FOLK_BOY or FOLK_GIRL. */
  readonly kind: number;
  readonly kid: boolean;
  /** Home house, its owner and city, and the owner's nation, as when the family moved in. */
  readonly house: number;
  readonly owner: number;
  readonly city: number;
  readonly nation: NationId;
  /** The family's adult (kids follow it); the adult's own id for the adult. */
  readonly parent: number;
  /** The body as render reads a soldier's: position, facing, speed, stride, alive. */
  readonly so: Soldier;
  mode: number;
  /** Sim time the current wait (pause, chat, game, follow) ends. */
  until: number;
  /** Inside: sim time danger was last seen. */
  calmSince: number;
  /** Building sheltered in or run to, or -1. */
  shelter: number;
  /** Chat or loop partner (folk id), or -1. */
  partner: number;
  /** Waypoints left (x, z pairs) and the next one. */
  path: number[];
  next: number;
  /** Speed (m/s) of the current walk or run. */
  pace: number;
  /** Loop: centre, angle (rad) and its rate (rad/s). */
  cx: number;
  cz: number;
  ang: number;
  rate: number;
  /** The house is gone (razed, captured): the next shelter is the last. */
  homeless: boolean;
  /** Taken out of the world (the list drops it). */
  gone: boolean;
}

interface FolkWorld {
  rng: Rng;
  /** Everyone, in the order they were made. */
  list: Folk[];
  byId: Map<number, Folk>;
  /** House id to its family (adult first). */
  families: Map<number, Folk[]>;
  nextId: number;
  /** Paths still allowed this tick. */
  paths: number;
  /** City id to the enemy-capable military squads near it (any owner; filtered per person), and its bell. */
  near: Map<number, Squad[]>;
}

/** Ticks between house checks (families made, moved out, brought back) and between danger checks. */
const SYNC_TICKS = 20;
const CHECK_TICKS = Math.max(1, Math.round(TOWNSFOLK.checkEvery * 20));
/** Squad spread (m) for the kill check: soldiers of a squad whose anchor is this near are looked at. */
const SQUAD_REACH = 14;
/** The Town Hall square: this far out of its door (m), spread this much. */
const SQUARE_OUT = 7;
const SQUARE_SPREAD = 5;
/** Stops at work spots this many places round a building (spotPosition). */
const STOP_SPOTS = 16;
/** Arrived within this distance (m) of a waypoint. */
const REACH = 0.25;
/** Running for shelter: they make for this far (m) outside the nearest side. */
const SIDE_OUT = 1;
/** Farthest another house or building may be (m) to shelter in when home is gone. */
const SHELTER_SEEK = 120;

const worlds = new WeakMap<World, FolkWorld>();
const tmp = { x: 0, z: 0 };
const stops: Building[] = [];

function folkWorld(world: World): FolkWorld {
  let fw = worlds.get(world);
  if (fw === undefined) {
    fw = {
      rng: new Rng((world.map.seed ^ 0x5f0c4e3d) >>> 0),
      list: [],
      byId: new Map(),
      families: new Map(),
      nextId: 1,
      paths: 0,
      near: new Map(),
    };
    worlds.set(world, fw);
  }
  return fw;
}

/** Every townsperson of the world (alive, inside or dead), or undefined before the first economy tick. Render and tests. */
export const townsfolkOf = (world: World): readonly Folk[] | undefined => worlds.get(world)?.list;

/** The family of house `id` (adult first), or undefined. */
export const familyOf = (world: World, id: number): readonly Folk[] | undefined => worlds.get(world)?.families.get(id);

/** The townsperson with id `id`, or undefined. */
export const folkById = (world: World, id: number): Folk | undefined => worlds.get(world)?.byId.get(id);

/** True when a townsperson is out in the world and alive (drawn). */
export const folkOut = (f: Folk): boolean => f.mode !== FM_INSIDE && f.mode !== FM_DEAD && !f.gone;

/** Where the one `f` chats with stands, into `out`; false when `f` is not chatting. */
export function folkTalkTo(world: World, f: Folk, out: { x: number; z: number }): boolean {
  if (f.mode !== FM_TALK) return false;
  const p = worlds.get(world)?.byId.get(f.partner);
  if (p === undefined) return false;
  out.x = p.so.pos.x;
  out.z = p.so.pos.z;
  return true;
}

/** One tick of every townsperson (stepEconomy, after the squads). */
export function stepTownsfolk(world: World, dt: number): void {
  const fw = folkWorld(world);
  fw.paths = TOWNSFOLK.pathsPerTick;
  if (world.tick % SYNC_TICKS === 0) syncHouses(world, fw);
  const check = world.tick % CHECK_TICKS === 0;
  if (check) scanNear(world, fw);
  const list = fw.list;
  for (let i = 0; i < list.length; i++) {
    const f = list[i]!;
    const so = f.so;
    so.prevPos.x = so.pos.x;
    so.prevPos.z = so.pos.z;
    so.prevFacing = so.facing;
    if (f.gone) continue;
    stepFolk(world, fw, f, dt, check);
  }
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const f = list[i]!;
    if (f.gone) {
      fw.byId.delete(f.id);
      continue;
    }
    list[w++] = f;
  }
  list.length = w;
}

// ---- Families ----

/** Make families for new houses, move families out of lost ones, and bring the dead back. */
function syncHouses(world: World, fw: FolkWorld): void {
  const time = world.time;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.type !== 'house' || b.state !== 'done' || b.owner < 0 || isNeutral(world, b.owner)) continue;
    const fam = fw.families.get(b.id);
    if (fam !== undefined && fam[0]!.owner === b.owner) {
      // Bring back the dead once the house has stood long enough without them.
      for (let k = 0; k < fam.length; k++) {
        const f = fam[k]!;
        if (f.mode === FM_DEAD && time - f.so.diedAt >= TOWNSFOLK.respawn) comeHome(world, fw, f, b);
      }
      continue;
    }
    if (fam !== undefined) moveOut(fam);
    makeFamily(world, fw, b);
  }
  for (const [id, fam] of fw.families) {
    const b = world.getBuilding(id);
    if (b !== undefined && b.type === 'house' && b.state === 'done' && b.owner === fam[0]!.owner) continue;
    moveOut(fam);
    fw.families.delete(id);
  }
}

function makeFamily(world: World, fw: FolkWorld, b: Building): void {
  const rng = fw.rng;
  const nation = nationOf(world, b.owner);
  const fam: Folk[] = [];
  const adult = person(world, fw, b, nation, rng.chance(0.5) ? FOLK_MAN : FOLK_WOMAN, -1);
  fam.push(adult);
  const kids = rng.int(TOWNSFOLK.kidsMin, TOWNSFOLK.kidsMax);
  for (let k = 0; k < kids; k++) fam.push(person(world, fw, b, nation, rng.chance(0.5) ? FOLK_BOY : FOLK_GIRL, adult.id));
  fw.families.set(b.id, fam);
}

/** A new townsperson, inside house `b`, out in a few seconds. */
function person(world: World, fw: FolkWorld, b: Building, nation: NationId, kind: number, parent: number): Folk {
  const f = makeFolk(fw.nextId++, b, nation, kind, parent);
  // Out of the door one by one, a few seconds apart.
  f.calmSince = world.time - TOWNSFOLK.calm + fw.rng.range(0.5, 5);
  fw.list.push(f);
  fw.byId.set(f.id, f);
  return f;
}

/** Visitors share the walking rig but do not belong to a household or use its random stream. */
export function makeFolk(id: number, b: Building, nation: NationId, kind: number, parent: number): Folk {
  const so: Soldier = {
    id,
    slot: 0,
    alive: true,
    pos: { x: b.x, z: b.z },
    prevPos: { x: b.x, z: b.z },
    facing: b.rot,
    prevFacing: b.rot,
    speed: 0,
    gait: 'idle',
    stride: 0,
    wounds: 0,
    action: 'none',
    actionStart: 0,
    actionDur: 0,
    foe: -1,
    reload: 0,
    fatigue: 0,
    diedAt: -1,
  };
  return {
    id,
    kind,
    kid: kind === FOLK_BOY || kind === FOLK_GIRL,
    house: b.id,
    owner: b.owner,
    city: b.city,
    nation,
    parent: parent < 0 ? id : parent,
    so,
    mode: FM_INSIDE,
    until: 0,
    calmSince: 0,
    shelter: b.id,
    partner: -1,
    path: [],
    next: 0,
    pace: 0,
    cx: 0,
    cz: 0,
    ang: 0,
    rate: 0,
    homeless: false,
    gone: false,
  };
}

/** A family loses its house: the dead and those inside are gone, the rest run for shelter elsewhere. */
function moveOut(fam: readonly Folk[]): void {
  for (let k = 0; k < fam.length; k++) {
    const f = fam[k]!;
    f.homeless = true;
    if (f.mode === FM_DEAD || f.mode === FM_INSIDE) f.gone = true;
    else startFlee(f);
  }
}

/** A dead family member comes back inside the house (out again once it is calm). */
function comeHome(world: World, fw: FolkWorld, f: Folk, b: Building): void {
  const so = f.so;
  so.alive = true;
  so.diedAt = -1;
  so.wounds = 0;
  so.pos.x = so.prevPos.x = b.x;
  so.pos.z = so.prevPos.z = b.z;
  so.speed = 0;
  so.gait = 'idle';
  f.mode = FM_INSIDE;
  f.shelter = b.id;
  f.partner = -1;
  f.path.length = 0;
  f.calmSince = world.time - TOWNSFOLK.calm + fw.rng.range(0.5, 3);
}

// ---- Danger ----

/** Military squads near each city with townsfolk (once per danger check). */
function scanNear(world: World, fw: FolkWorld): void {
  const near = fw.near;
  for (const l of near.values()) l.length = 0;
  const squads = world.squads;
  for (const fam of fw.families.values()) {
    const cid = fam[0]!.city;
    let l = near.get(cid);
    if (l === undefined) {
      l = [];
      near.set(cid, l);
    } else if (scanned.has(cid)) continue;
    scanned.add(cid);
    const city = world.getCity(cid);
    if (city === undefined) continue;
    const r = city.radius + TOWNSFOLK.dangerNear + SQUAD_REACH;
    const r2 = r * r;
    for (let i = 0; i < squads.length; i++) {
      const s = squads[i]!;
      if (s.type.role !== 'military' || s.destroyed || s.garrison >= 0) continue;
      if ((s.anchor.x - city.x) ** 2 + (s.anchor.z - city.z) ** 2 <= r2) l.push(s);
    }
  }
  scanned.clear();
}

/** Scratch: cities already scanned this check. */
const scanned = new Set<number>();

/** Enemy military within TOWNSFOLK.dangerNear of (x, z) (plus `grow`), or the bell of the person's city. */
function danger(world: World, fw: FolkWorld, f: Folk, x: number, z: number, grow: number): boolean {
  const city = world.getCity(f.city);
  if (city !== undefined && city.bell && city.owner === f.owner) return true;
  const l = fw.near.get(f.city);
  if (l === undefined || l.length === 0) return false;
  const cs = combatStateOf(world);
  const r = TOWNSFOLK.dangerNear + grow;
  const r2 = r * r;
  for (let i = 0; i < l.length; i++) {
    const s = l[i]!;
    if (s.destroyed || !foe(cs, f.owner, s.owner)) continue;
    if ((s.anchor.x - x) ** 2 + (s.anchor.z - z) ** 2 <= r2) return true;
  }
  return false;
}

/** An enemy soldier within TOWNSFOLK.killReach of someone outside kills them (by chance). */
function struck(world: World, fw: FolkWorld, f: Folk): boolean {
  const l = fw.near.get(f.city);
  if (l === undefined || l.length === 0) return false;
  const cs = combatStateOf(world);
  const x = f.so.pos.x;
  const z = f.so.pos.z;
  const reach2 = TOWNSFOLK.killReach * TOWNSFOLK.killReach;
  for (let i = 0; i < l.length; i++) {
    const s = l[i]!;
    if (s.destroyed || !foe(cs, f.owner, s.owner)) continue;
    if ((s.anchor.x - x) ** 2 + (s.anchor.z - z) ** 2 > SQUAD_REACH * SQUAD_REACH) continue;
    const men = s.soldiers;
    for (let j = 0; j < men.length; j++) {
      const so = men[j]!;
      if (so.alive && (so.pos.x - x) ** 2 + (so.pos.z - z) ** 2 <= reach2) return fw.rng.chance(TOWNSFOLK.killChance);
    }
  }
  return false;
}

function die(world: World, fw: FolkWorld, f: Folk): void {
  const so = f.so;
  so.alive = false;
  so.diedAt = world.time;
  so.speed = 0;
  so.gait = 'idle';
  f.mode = FM_DEAD;
  f.partner = -1;
  f.path.length = 0;
  // The family and those close by run.
  const x = so.pos.x;
  const z = so.pos.z;
  const r2 = TOWNSFOLK.scare * TOWNSFOLK.scare;
  const list = fw.list;
  for (let i = 0; i < list.length; i++) {
    const o = list[i]!;
    if (o === f || o.gone || !folkOut(o) || o.mode === FM_FLEE || o.city !== f.city) continue;
    if (o.house === f.house || (o.so.pos.x - x) ** 2 + (o.so.pos.z - z) ** 2 <= r2) startFlee(o);
  }
}

function startFlee(f: Folk): void {
  f.mode = FM_FLEE;
  f.partner = -1;
  f.path.length = 0;
  f.shelter = -1;
}

/**
 * Where to run: home while it stands (and is still theirs), else the nearest other finished own
 * house, else the Town Hall of their city, else the nearest finished own building; undefined when there
 * is none near.
 */
function shelterFor(world: World, f: Folk): Building | undefined {
  if (!f.homeless) {
    const h = world.getBuilding(f.house);
    if (h !== undefined && h.state === 'done' && h.owner === f.owner) return h;
  }
  const x = f.so.pos.x;
  const z = f.so.pos.z;
  let best: Building | undefined;
  let bestD = SHELTER_SEEK * SHELTER_SEEK;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.type !== 'house' || b.state !== 'done' || b.owner !== f.owner) continue;
    const d = (b.x - x) ** 2 + (b.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  if (best !== undefined) return best;
  const city = world.getCity(f.city);
  const th = city !== undefined ? world.getBuilding(city.townHall) : undefined;
  if (th !== undefined && th.state === 'done' && th.owner === f.owner) return th;
  bestD = SHELTER_SEEK * SHELTER_SEEK;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.state !== 'done' || b.owner !== f.owner || BUILDINGS[b.type].kind !== 'normal') continue;
    const d = (b.x - x) ** 2 + (b.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

// ---- One step ----

function stepFolk(world: World, fw: FolkWorld, f: Folk, dt: number, check: boolean): void {
  const so = f.so;
  if (f.mode === FM_DEAD) return;
  if (f.mode === FM_INSIDE) {
    stayInside(world, fw, f, check);
    return;
  }
  if (check && f.mode !== FM_FLEE && danger(world, fw, f, so.pos.x, so.pos.z, 0)) startFlee(f);
  if (check && struck(world, fw, f)) {
    die(world, fw, f);
    return;
  }
  const time = world.time;
  switch (f.mode) {
    case FM_FLEE:
      runIn(world, fw, f, dt);
      return;
    case FM_STAND:
      halt(so);
      if (time >= f.until) {
        if (f.kid) kidThink(world, fw, f);
        else adultThink(world, fw, f);
      }
      return;
    case FM_WALK:
      if (walkPath(f, dt)) pause(fw, f, time, TOWNSFOLK.pauseMin, TOWNSFOLK.pauseMax);
      return;
    case FM_MEET: {
      const p = fw.byId.get(f.partner);
      const waiting = p !== undefined && !p.gone && (p.mode === FM_STAND || (p.mode === FM_TALK && p.partner === f.id));
      if (!waiting) {
        f.partner = -1;
        f.mode = FM_WALK;
        return;
      }
      const d = Math.hypot(p.so.pos.x - so.pos.x, p.so.pos.z - so.pos.z);
      const arrived = walkPath(f, dt);
      if (d <= TOWNSFOLK.chatGap + 0.8 || (arrived && d <= TOWNSFOLK.chatGap + 3)) startTalk(world, fw, f, p);
      else if (arrived) {
        f.partner = -1;
        pause(fw, f, time, 1, 2);
      }
      return;
    }
    case FM_TALK: {
      halt(so);
      const p = fw.byId.get(f.partner);
      if (time >= f.until || p === undefined || p.gone || p.mode !== FM_TALK || p.partner !== f.id) {
        f.partner = -1;
        pause(fw, f, time, 1, 2.5);
        return;
      }
      turnTo(so, Math.atan2(p.so.pos.x - so.pos.x, p.so.pos.z - so.pos.z), dt);
      return;
    }
    case FM_PLAY:
      if (walkPath(f, dt)) pause(fw, f, time, 0.5, 2.5);
      return;
    case FM_LOOP: {
      if (time >= f.until) {
        f.partner = -1;
        pause(fw, f, time, 0.5, 2);
        return;
      }
      f.ang += f.rate * dt;
      const tx = f.cx + Math.sin(f.ang) * TOWNSFOLK.loopRadius;
      const tz = f.cz + Math.cos(f.ang) * TOWNSFOLK.loopRadius;
      moveTo(so, tx, tz, TOWNSFOLK.kidRun * 1.2, dt, 0);
      return;
    }
    case FM_FOLLOW: {
      const p = fw.byId.get(f.parent);
      if (time >= f.until || p === undefined || p.gone || !folkOut(p) || p.mode === FM_FLEE) {
        pause(fw, f, time, 0.5, 2);
        return;
      }
      // A step behind and beside the parent; a blocked straight line ends the walk (no paths for kids).
      const ps = p.so;
      const side = f.id % 2 === 0 ? 0.7 : -0.7;
      const c = Math.cos(ps.facing);
      const s = Math.sin(ps.facing);
      const tx = ps.pos.x - s * 1.2 + c * side;
      const tz = ps.pos.z - c * 1.2 - s * side;
      if (check && !lineClear(world, f.owner, so.pos.x, so.pos.z, tx, tz)) {
        pause(fw, f, time, 0.5, 2);
        return;
      }
      const d = Math.hypot(tx - so.pos.x, tz - so.pos.z);
      const want = d > 3 ? TOWNSFOLK.kidRun : Math.max(ps.speed, d > 0.4 ? TOWNSFOLK.kidWalk * 0.6 : 0);
      if (d > 0.15) moveTo(so, tx, tz, want, dt, 0.15);
      else {
        halt(so);
        turnTo(so, ps.facing, dt);
      }
      return;
    }
    default:
      return;
  }
}

function pause(fw: FolkWorld, f: Folk, time: number, a: number, b: number): void {
  f.mode = FM_STAND;
  f.until = time + fw.rng.range(a, b);
  f.path.length = 0;
  halt(f.so);
}

// ---- Adults ----

/** Walk on: to someone to chat with (sometimes), else to the square, the market, another building or home. */
function adultThink(world: World, fw: FolkWorld, f: Folk): void {
  const rng = fw.rng;
  const time = world.time;
  if (rng.chance(TOWNSFOLK.chatChance) && seekChat(world, fw, f)) return;
  const city = world.getCity(f.city);
  const home = world.getBuilding(f.house);
  if (home === undefined) {
    pause(fw, f, time, TOWNSFOLK.thinkMin, TOWNSFOLK.thinkMax);
    return;
  }
  const r = rng.next();
  const th = city !== undefined ? world.getBuilding(city.townHall) : undefined;
  if (r < 0.3 && th !== undefined && th.state === 'done' && th.owner === f.owner) {
    doorOf(world, th, SQUARE_OUT, tmp);
    const px = tmp.x + rng.range(-SQUARE_SPREAD, SQUARE_SPREAD);
    const pz = tmp.z + rng.range(-SQUARE_SPREAD, SQUARE_SPREAD);
    if (!nearestFor(world, f.owner, px, pz, 6, tmp)) {
      tmp.x = px;
      tmp.z = pz;
    }
  } else if (r < 0.75 && city !== undefined) {
    const b = pickStop(world, fw, f, city, r < 0.5 ? 'market' : null) ?? home;
    spotPosition(world, b, rng.int(0, STOP_SPOTS - 1), tmp);
  } else spotPosition(world, home, rng.int(0, STOP_SPOTS - 1), tmp);
  // Stay in the city.
  if (city !== undefined) {
    const lim = city.radius * TOWNSFOLK.wanderShare;
    if ((tmp.x - city.x) ** 2 + (tmp.z - city.z) ** 2 > lim * lim) spotPosition(world, home, rng.int(0, STOP_SPOTS - 1), tmp);
  }
  if (!planTo(world, fw, f, tmp.x, tmp.z, false)) {
    pause(fw, f, time, 0.5, 1.5);
    return;
  }
  f.mode = FM_WALK;
  f.pace = TOWNSFOLK.walk * (0.9 + 0.2 * rng.next());
}

/** A finished own building of the city (of type `type` when given, else any but houses) near its centre. */
function pickStop(world: World, fw: FolkWorld, f: Folk, city: City, type: string | null): Building | undefined {
  stops.length = 0;
  const r = city.radius * TOWNSFOLK.wanderShare;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.owner !== f.owner || b.city !== city.id || b.state !== 'done') continue;
    if (type !== null ? b.type !== type : b.type === 'house' || BUILDINGS[b.type].kind !== 'normal') continue;
    if ((b.x - city.x) ** 2 + (b.z - city.z) ** 2 > r * r) continue;
    stops.push(b);
  }
  const b = stops.length > 0 ? fw.rng.pick(stops) : undefined;
  stops.length = 0;
  return b;
}

/** Walk over to another adult of the city who stands about, within TOWNSFOLK.chatSeek. False when nobody (or no way). */
function seekChat(world: World, fw: FolkWorld, f: Folk): boolean {
  const x = f.so.pos.x;
  const z = f.so.pos.z;
  const seek2 = TOWNSFOLK.chatSeek * TOWNSFOLK.chatSeek;
  let best: Folk | undefined;
  let bestD = seek2;
  const list = fw.list;
  for (let i = 0; i < list.length; i++) {
    const o = list[i]!;
    if (o === f || o.kid || o.gone || o.mode !== FM_STAND || o.city !== f.city || o.owner !== f.owner) continue;
    const d = (o.so.pos.x - x) ** 2 + (o.so.pos.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  if (best === undefined) return false;
  const d = Math.sqrt(bestD);
  const bx = best.so.pos.x;
  const bz = best.so.pos.z;
  const ux = d > 1e-3 ? (x - bx) / d : 1;
  const uz = d > 1e-3 ? (z - bz) / d : 0;
  const tx = bx + ux * TOWNSFOLK.chatGap;
  const tz = bz + uz * TOWNSFOLK.chatGap;
  if (!planTo(world, fw, f, tx, tz, false)) return false;
  // The other waits for them.
  best.until = Math.max(best.until, world.time + d / TOWNSFOLK.walk + 2);
  f.mode = FM_MEET;
  f.partner = best.id;
  f.pace = TOWNSFOLK.walk;
  return true;
}

function startTalk(world: World, fw: FolkWorld, f: Folk, p: Folk): void {
  const until = world.time + fw.rng.range(TOWNSFOLK.chatMin, TOWNSFOLK.chatMax);
  f.mode = FM_TALK;
  f.partner = p.id;
  f.until = until;
  f.path.length = 0;
  p.mode = FM_TALK;
  p.partner = f.id;
  p.until = until;
  p.path.length = 0;
  halt(f.so);
  halt(p.so);
}

// ---- Kids ----

/** Next game: tag along after the parent, chase another kid round a loop, or run to a spot near home or the square. */
function kidThink(world: World, fw: FolkWorld, f: Folk): void {
  const rng = fw.rng;
  const time = world.time;
  const so = f.so;
  const p = fw.byId.get(f.parent);
  if (p !== undefined && !p.gone && (p.mode === FM_WALK || p.mode === FM_STAND) && rng.chance(0.25)) {
    const d2 = (p.so.pos.x - so.pos.x) ** 2 + (p.so.pos.z - so.pos.z) ** 2;
    if (d2 < 30 * 30 && lineClear(world, f.owner, so.pos.x, so.pos.z, p.so.pos.x, p.so.pos.z)) {
      f.mode = FM_FOLLOW;
      f.until = time + rng.range(TOWNSFOLK.followMin, TOWNSFOLK.followMax);
      return;
    }
  }
  if (rng.chance(0.4) && startLoop(world, fw, f)) return;
  // A spot near home (mostly) or the square.
  const home = world.getBuilding(f.house);
  const city = world.getCity(f.city);
  const th = city !== undefined ? world.getBuilding(city.townHall) : undefined;
  if (rng.chance(0.3) && th !== undefined && th.state === 'done' && th.owner === f.owner) doorOf(world, th, SQUARE_OUT, tmp);
  else if (home !== undefined) doorOf(world, home, 2, tmp);
  else {
    tmp.x = so.pos.x;
    tmp.z = so.pos.z;
  }
  const a = rng.range(0, Math.PI * 2);
  const r = rng.range(2, TOWNSFOLK.kidRange);
  const tx = tmp.x + Math.sin(a) * r;
  const tz = tmp.z + Math.cos(a) * r;
  if (!lineClear(world, f.owner, so.pos.x, so.pos.z, tx, tz)) {
    pause(fw, f, time, 0.5, 1.5);
    return;
  }
  f.path.length = 0;
  f.path.push(tx, tz);
  f.next = 0;
  f.mode = FM_PLAY;
  f.pace = rng.chance(0.65) ? TOWNSFOLK.kidRun : TOWNSFOLK.kidWalk;
}

/** Chase another kid near by round a small loop (both run it, the chaser a little behind). False when there is no room or nobody. */
function startLoop(world: World, fw: FolkWorld, f: Folk): boolean {
  const rng = fw.rng;
  const x = f.so.pos.x;
  const z = f.so.pos.z;
  let buddy: Folk | undefined;
  let bestD = 20 * 20;
  const list = fw.list;
  for (let i = 0; i < list.length; i++) {
    const o = list[i]!;
    if (o === f || !o.kid || o.gone || o.city !== f.city || (o.mode !== FM_STAND && o.mode !== FM_PLAY)) continue;
    const d = (o.so.pos.x - x) ** 2 + (o.so.pos.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      buddy = o;
    }
  }
  const cx = buddy !== undefined ? (x + buddy.so.pos.x) / 2 : x;
  const cz = buddy !== undefined ? (z + buddy.so.pos.z) / 2 : z;
  // Room for the loop: open ground all round it, and a clear run to it.
  const r = TOWNSFOLK.loopRadius;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    if (!lineClear(world, f.owner, cx, cz, cx + Math.sin(a) * (r + 0.6), cz + Math.cos(a) * (r + 0.6))) return false;
  }
  if (!lineClear(world, f.owner, x, z, cx, cz)) return false;
  if (buddy !== undefined && !lineClear(world, f.owner, buddy.so.pos.x, buddy.so.pos.z, cx, cz)) buddy = undefined;
  const until = world.time + rng.range(TOWNSFOLK.loopMin, TOWNSFOLK.loopMax);
  const rate = (TOWNSFOLK.kidRun / r) * (rng.chance(0.5) ? 1 : -1);
  const ang = Math.atan2(x - cx, z - cz);
  f.mode = FM_LOOP;
  f.cx = cx;
  f.cz = cz;
  f.rate = rate;
  f.until = until;
  if (buddy === undefined) {
    f.ang = ang;
    f.partner = -1;
    return true;
  }
  // The one being chased runs ahead of the chaser.
  f.ang = ang;
  f.partner = buddy.id;
  buddy.mode = FM_LOOP;
  buddy.cx = cx;
  buddy.cz = cz;
  buddy.rate = rate;
  buddy.until = until;
  buddy.ang = ang + (rate > 0 ? 1.1 : -1.1);
  buddy.partner = f.id;
  buddy.path.length = 0;
  return true;
}

// ---- Shelter ----

/** Run for the shelter and go in at its nearest side. */
function runIn(world: World, fw: FolkWorld, f: Folk, dt: number): void {
  const so = f.so;
  let b = f.shelter >= 0 ? world.getBuilding(f.shelter) : undefined;
  if (b !== undefined && (b.state !== 'done' || b.owner !== f.owner)) b = undefined;
  if (b === undefined) {
    b = shelterFor(world, f);
    if (b === undefined) {
      // Nowhere to go: they leave the city.
      f.gone = true;
      return;
    }
    f.shelter = b.id;
    f.path.length = 0;
  }
  if (footGap(b, so.pos.x, so.pos.z) <= TOWNSFOLK.enter) {
    goIn(world, f, b);
    return;
  }
  if (f.path.length === 0) {
    sidePoint(world, b, so.pos.x, so.pos.z, SIDE_OUT, tmp);
    if (!planTo(world, fw, f, tmp.x, tmp.z, true)) {
      halt(so);
      return;
    }
  }
  f.pace = f.kid ? TOWNSFOLK.kidFlee : TOWNSFOLK.flee;
  // The path ends at the side: in there (a path that falls short is planned again).
  if (walkPath(f, dt)) {
    if (footGap(b, so.pos.x, so.pos.z) <= TOWNSFOLK.enter + 0.5) goIn(world, f, b);
    else f.path.length = 0;
  }
}

function goIn(world: World, f: Folk, b: Building): void {
  const so = f.so;
  f.mode = FM_INSIDE;
  f.shelter = b.id;
  f.partner = -1;
  f.path.length = 0;
  f.calmSince = world.time;
  so.pos.x = so.prevPos.x = b.x;
  so.pos.z = so.prevPos.z = b.z;
  halt(so);
}

function stayInside(world: World, fw: FolkWorld, f: Folk, check: boolean): void {
  const b = world.getBuilding(f.shelter);
  if (b === undefined || b.state !== 'done' || b.owner !== f.owner) {
    // The shelter fell or changed hands with them inside: out and on to the next one.
    if (f.homeless || b === undefined) {
      f.gone = true;
      return;
    }
    putOut(world, fw, f, b);
    startFlee(f);
    return;
  }
  const time = world.time;
  if (check && danger(world, fw, f, b.x, b.z, Math.max(b.w, b.d) / 2)) f.calmSince = time;
  if (time - f.calmSince < TOWNSFOLK.calm) return;
  if (f.homeless) {
    // They stay with the family that took them in.
    f.gone = true;
    return;
  }
  putOut(world, fw, f, b);
  pause(fw, f, time, 0.5, 2);
}

/** Back out beside the door of `b`, a little to one side. */
function putOut(world: World, fw: FolkWorld, f: Folk, b: Building): void {
  doorOf(world, b, 1.2, tmp);
  const lat = fw.rng.range(-1.2, 1.2);
  const px = tmp.x + Math.cos(b.rot) * lat;
  const pz = tmp.z - Math.sin(b.rot) * lat;
  if (!nearestFor(world, f.owner, px, pz, 4, tmp)) {
    tmp.x = px;
    tmp.z = pz;
  }
  const so = f.so;
  so.pos.x = so.prevPos.x = tmp.x;
  so.pos.z = so.prevPos.z = tmp.z;
  so.facing = so.prevFacing = b.rot;
  f.shelter = -1;
}

// ---- Moving ----

/** Plan a walk to (x, z): straight when the line is clear, else a path (from the budget). False when there is no way now. */
function planTo(world: World, fw: FolkWorld, f: Folk, x: number, z: number, urgent: boolean): boolean {
  const so = f.so;
  f.path.length = 0;
  f.next = 0;
  if (lineClear(world, f.owner, so.pos.x, so.pos.z, x, z)) {
    f.path.push(x, z);
    return true;
  }
  // Running for shelter may take as many again from the budget.
  if (fw.paths <= (urgent ? -TOWNSFOLK.pathsPerTick : 0)) return false;
  fw.paths--;
  const nav = world.map.nav;
  const prev = nav.mover;
  nav.mover = f.owner;
  tmp.x = x;
  tmp.z = z;
  const path = nav.findPathLimited(so.pos, tmp, TOWNSFOLK.pathNodes);
  nav.mover = prev;
  if (path === null || path.length === 0) return false;
  for (let i = 0; i < path.length; i++) f.path.push(path[i]!.x, path[i]!.z);
  return true;
}

function lineClear(world: World, owner: number, ax: number, az: number, bx: number, bz: number): boolean {
  const nav = world.map.nav;
  const prev = nav.mover;
  nav.mover = owner;
  const ok = nav.lineWalkableXZ(ax, az, bx, bz);
  nav.mover = prev;
  return ok;
}

/** Walk the path at the person's pace. True once at its end (or with no path). */
export function walkPath(f: Folk, dt: number): boolean {
  const so = f.so;
  const path = f.path;
  if (f.next >= path.length) {
    halt(so);
    return true;
  }
  const tx = path[f.next]!;
  const tz = path[f.next + 1]!;
  const last = f.next + 2 >= path.length;
  if (moveTo(so, tx, tz, f.pace, dt, last ? REACH : 0.6)) {
    f.next += 2;
    if (f.next >= path.length) {
      halt(so);
      return true;
    }
  }
  return false;
}

/** Step toward (x, z) at `speed`, turning toward it. True when within `reach` of it. */
function moveTo(so: Soldier, x: number, z: number, speed: number, dt: number, reach: number): boolean {
  const dx = x - so.pos.x;
  const dz = z - so.pos.z;
  const d = Math.hypot(dx, dz);
  if (d <= reach || d < 1e-4) {
    so.speed = 0;
    so.gait = 'idle';
    return true;
  }
  const step = Math.min(d, speed * dt);
  so.pos.x += (dx / d) * step;
  so.pos.z += (dz / d) * step;
  so.stride += step;
  so.speed = step / dt;
  so.gait = so.speed > 2 ? 'run' : 'walk';
  turnTo(so, Math.atan2(dx, dz), dt);
  return d - step <= reach;
}

function turnTo(so: Soldier, want: number, dt: number): void {
  let d = want - so.facing;
  d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
  const max = TOWNSFOLK.turnRate * dt;
  so.facing += d > max ? max : d < -max ? -max : d;
}

function halt(so: Soldier): void {
  so.speed = 0;
  so.gait = 'idle';
}
