// Scholars in their city (play-test round 6, data/scholars.ts). A scholar with a study job at a
// University walks round its city between the University, the other finished buildings of that city
// and the Town Hall square, at a walking pace. At each stop he stands and reads a while; often he
// walks over to another scholar of the same University instead and they talk (pairs, or groups of up
// to SCHOLAR.groupMax). He gathers knowledge at the usual rate the whole time he is in his city and
// not running home, so where he stands does not matter. Trouble (enemy military near him or near
// his home, the city's town bell, or a wound) sends him running to his home building's door: he goes
// in and is sheltered there (Squad.garrison = its id, hidden and safe like citizens in a Town Hall)
// and comes out once it has been calm for SCHOLAR.calm seconds. While scholars shelter, the home
// building shoots arrows (combat/structureFire.ts reads scholarState.ts).
//
// Play-test round 10: fast enemies are seen sooner (SCHOLAR.warnTime), and a scholar who sees an
// enemy warns every scholar of his University (SCHOLAR.alarm), so riders no longer catch them out.

import { BUILDINGS } from '../../data/buildings';
import { SCHOLAR } from '../../data/scholars';
import { releaseCombat } from '../combat';
import { foe } from '../combat/sides';
import { combatStateOf } from '../combat/state';
import type { Building, City, Squad } from '../types';
import { leadOf } from '../units/formation';
import { motionOf } from '../units/motion';
import { orderStop } from '../units/orders';
import type { World } from '../World';
import {
  mindOf,
  peekMind,
  scholarWorld,
  SCH_FLEE,
  SCH_GO,
  SCH_INSIDE,
  SCH_MEET,
  SCH_PAUSE,
  SCH_TALK,
  type ScholarMind,
} from './scholarState';
import { PHASE_IDLE, PHASE_WALK, PHASE_WORK, type CivState, type EconState } from './state';
import { doorOf, doWork, nearestFor, spotPosition, walkTo } from './work';

import { hpPerMan } from '../../data/counters';
const tmp = { x: 0, z: 0 };
const door = { x: 0, z: 0 };
const stops: Building[] = [];
/** Seconds between path tries on the run home (and after a walk that found no path). */
const REPATH = 1;
/** Stops at work spots this many places round a building (spotPosition). */
const STOP_SPOTS = 16;
/** Running home, he makes for this far (m) outside the nearest side of the home. */
const SIDE_OUT = 1.2;
/** The Town Hall square: this far out of its door (m), spread this much. */
const SQUARE_OUT = 7;
const SQUARE_SPREAD = 4;

/**
 * One tick of a scholar studying at `home` (work.ts calls it for every scholar with a gather job at
 * a finished University, after the job checks). Movement and knowledge as in the file comment.
 */
export function stepScholar(world: World, st: EconState, sq: Squad, c: CivState, home: Building, dt: number): void {
  const m = mindOf(sq);
  const lead = leadOf(sq);
  if (lead === undefined) return;
  const time = world.time;
  const city = world.getCity(home.city);
  if (c.fresh || !m.started) {
    // A new job here: stand a moment, then off to the first stop.
    c.fresh = false;
    if (m.mode === SCH_INSIDE) leave(world, sq, home, 0);
    m.started = true;
    m.mode = SCH_PAUSE;
    m.until = time;
    m.partner = -1;
    m.group = -1;
    m.checkAt = time + (sq.id % 10) * 0.05;
    m.hurt = hurtOf(sq);
    m.homeward = false;
  }
  if (m.mode === SCH_INSIDE) {
    stayInside(world, sq, c, m, home, city);
    return;
  }
  const h = hurtOf(sq);
  let danger = h > m.hurt;
  m.hurt = h;
  if (time >= m.checkAt) {
    m.checkAt = time + SCHOLAR.checkEvery;
    if (!danger) danger = threatened(world, sq.owner, city, home, lead.pos.x, lead.pos.z);
  }
  if (danger && m.mode !== SCH_FLEE) startFlee(world, sq, m);
  if (m.mode === SCH_FLEE) {
    c.phase = PHASE_WALK;
    runHome(world, st, sq, m, home, lead.pos.x, lead.pos.z, dt);
    return;
  }
  if (sq.retreating || sq.engaged) {
    c.phase = PHASE_WALK;
    return;
  }
  // Knowledge: the whole time he is in his city (and not running home), at the usual rate.
  const inCity = city === undefined || (lead.pos.x - city.x) ** 2 + (lead.pos.z - city.z) ** 2 <= city.radius * city.radius;
  c.phase = inCity ? PHASE_WORK : PHASE_WALK;
  if (inCity) doWork(world, st, sq, c, home, dt);

  const travelling = sq.path.length > 0 || sq.order.kind === 'move';
  switch (m.mode) {
    case SCH_GO:
      if (!travelling) pause(world, m, SCHOLAR.pauseMin, SCHOLAR.pauseMax);
      break;
    case SCH_MEET: {
      const p = waiting(world, m.partner);
      if (p === undefined) {
        // The other walked on: finish the walk and stand there.
        m.partner = -1;
        m.mode = SCH_GO;
        break;
      }
      const pl = leadOf(p)!;
      const d = Math.hypot(pl.pos.x - lead.pos.x, pl.pos.z - lead.pos.z);
      if (d <= SCHOLAR.talkGap + 0.9 || (!travelling && d <= SCHOLAR.talkGap + 3)) startTalk(world, sq, m, p);
      else if (!travelling) pause(world, m, 1, 2);
      break;
    }
    case SCH_TALK: {
      const p = world.getSquad(m.partner);
      const pm = p !== undefined && !p.destroyed ? peekMind(p) : undefined;
      if (time >= m.until || pm === undefined || pm.mode !== SCH_TALK || pm.group !== m.group) {
        m.partner = -1;
        m.group = -1;
        pause(world, m, 1, 2.5);
        break;
      }
      const pl = leadOf(p!);
      if (pl !== undefined) sq.facing = Math.atan2(pl.pos.x - lead.pos.x, pl.pos.z - lead.pos.z);
      break;
    }
    case SCH_PAUSE:
      if (time >= m.until) setOff(world, st, sq, m, home, city, lead.pos.x, lead.pos.z);
      break;
    default:
      break;
  }
}

/**
 * Once a tick, after the squads: scholars inside a home they no longer study at (job gone, the
 * building razed or captured) come out, and squads that stopped wandering walk at full speed again.
 */
export function tidyScholars(world: World): void {
  const sw = scholarWorld(world);
  for (const [id, list] of sw.inside) {
    const home = world.getBuilding(id);
    const lost = home === undefined || home.state !== 'done';
    for (let k = list.length - 1; k >= 0; k--) {
      const sq = world.getSquad(list[k]!);
      if (sq === undefined || sq.destroyed || sq.garrison !== id) {
        list.splice(k, 1);
        continue;
      }
      const job = sq.job;
      if (!lost && home!.owner === sq.owner && job !== null && job.kind === 'gather' && job.building === id) continue;
      list.splice(k, 1);
      const m = mindOf(sq);
      m.mode = SCH_PAUSE;
      m.started = false;
      putOut(world, sq, home, k, sq.anchor.x, sq.anchor.z);
    }
    if (list.length === 0) sw.inside.delete(id);
  }
  const slowed = sw.slowed;
  for (let i = slowed.length - 1; i >= 0; i--) {
    const sq = slowed[i]!;
    const m = peekMind(sq);
    const job = sq.job;
    const wandering = !sq.destroyed && job !== null && job.kind === 'gather' && m !== undefined && (m.mode === SCH_GO || m.mode === SCH_MEET);
    if (wandering && sq.speedMult === SCHOLAR.pace) continue;
    if (sq.speedMult === SCHOLAR.pace) sq.speedMult = 1;
    slowed[i] = slowed[slowed.length - 1]!;
    slowed.pop();
  }
}

/**
 * What a scholar shows (render): 2 talking (the one he talks to into `out`), 1 reading at a stop, 0
 * nothing (walking, running home, inside), or -1 when he is not wandering (the usual work rule).
 */
export function scholarActivity(world: World, sq: Squad, out: { x: number; z: number }): number {
  if (sq.type.role !== 'scholar') return -1;
  const job = sq.job;
  if (job === null || job.kind !== 'gather') return -1;
  const m = peekMind(sq);
  if (m === undefined || !m.started) return -1;
  if (m.mode === SCH_TALK) {
    const p = world.getSquad(m.partner);
    const pl = p !== undefined ? leadOf(p) : undefined;
    if (pl === undefined) return 0;
    out.x = pl.pos.x;
    out.z = pl.pos.z;
    return 2;
  }
  return m.mode === SCH_PAUSE ? 1 : 0;
}

// ---- Wandering and talking ----

function pause(world: World, m: ScholarMind, a: number, b: number): void {
  m.mode = SCH_PAUSE;
  m.until = world.time + world.rng.range(a, b);
}

/** Dead men plus the hurt share of its HP pool, both times 2 (a rise means it was hurt; round 13: combat/health.ts). */
function hurtOf(sq: Squad): number {
  let n = 0;
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) if (!s[i]!.alive) n += 2;
  return n + (2 * sq.hurt) / hpPerMan(sq.type);
}

/** Walk on from a stop: to another scholar to talk (sometimes), else to the next stop. */
function setOff(world: World, st: EconState, sq: Squad, m: ScholarMind, home: Building, city: City | undefined, x: number, z: number): void {
  if (st.pathBudget <= 0) return;
  const rng = world.rng;
  if (rng.chance(SCHOLAR.talkChance) && seekPartner(world, st, sq, m, home, x, z)) return;
  const r = rng.next();
  const th = city !== undefined ? world.getBuilding(city.townHall) : undefined;
  let face: Building = home;
  if (r < 0.3 || city === undefined) {
    spotPosition(world, home, rng.int(0, STOP_SPOTS - 1), tmp);
  } else if (r < 0.55 && th !== undefined && th.state === 'done') {
    // The square before the Town Hall.
    doorOf(world, th, SQUARE_OUT, tmp);
    const px = tmp.x + rng.range(-SQUARE_SPREAD, SQUARE_SPREAD);
    const pz = tmp.z + rng.range(-SQUARE_SPREAD, SQUARE_SPREAD);
    if (!nearestFor(world, sq.owner, px, pz, 6, tmp)) {
      tmp.x = px;
      tmp.z = pz;
    }
    face = th;
  } else {
    face = pickStop(world, sq.owner, home, city) ?? home;
    spotPosition(world, face, rng.int(0, STOP_SPOTS - 1), tmp);
  }
  st.pathBudget--;
  const tx = tmp.x;
  const tz = tmp.z;
  if ((tx - x) ** 2 + (tz - z) ** 2 < 1 || !walkTo(world, sq, tx, tz, Math.atan2(face.x - tx, face.z - tz))) {
    // Already there, or no way there: stand a little and try again.
    pause(world, m, 1, 2);
    return;
  }
  slow(world, sq);
  m.mode = SCH_GO;
}

/** A finished own building of the home's city (not walls, towers or forts) near enough its centre, or undefined. */
function pickStop(world: World, owner: number, home: Building, city: City): Building | undefined {
  stops.length = 0;
  const r = city.radius * SCHOLAR.wanderShare;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.id === home.id || b.owner !== owner || b.city !== city.id || b.state !== 'done') continue;
    const kind = BUILDINGS[b.type].kind;
    if (kind !== 'normal' && kind !== 'wonder') continue;
    if ((b.x - city.x) ** 2 + (b.z - city.z) ** 2 > r * r) continue;
    stops.push(b);
  }
  const b = stops.length > 0 ? world.rng.pick(stops) : undefined;
  stops.length = 0;
  return b;
}

/**
 * Walk over to another scholar of the same home who stands reading, or joins a talk with room left,
 * within SCHOLAR.talkSeek. A reader waits for him. False when there is nobody (or no path).
 */
function seekPartner(world: World, st: EconState, sq: Squad, m: ScholarMind, home: Building, x: number, z: number): boolean {
  const time = world.time;
  const seek2 = SCHOLAR.talkSeek * SCHOLAR.talkSeek;
  const speed = Math.max(0.3, sq.type.runSpeed * SCHOLAR.pace);
  let best: Squad | undefined;
  let bestD = Infinity;
  const ids = home.workers;
  for (let i = 0; i < ids.length; i++) {
    const p = world.getSquad(ids[i]!);
    if (p === undefined || p === sq || p.destroyed || p.garrison >= 0 || p.type.role !== 'scholar') continue;
    const pm = peekMind(p);
    const pl = leadOf(p);
    if (pm === undefined || pl === undefined || !pm.started) continue;
    const d2 = (pl.pos.x - x) ** 2 + (pl.pos.z - z) ** 2;
    if (d2 > seek2 || d2 >= bestD) continue;
    const walk = Math.sqrt(d2) / speed + 2;
    if (pm.mode === SCH_PAUSE) {
      if (p.moving || p.path.length > 0) continue;
    } else if (pm.mode === SCH_TALK) {
      if (pm.until - time < walk + 3 || groupSize(world, home, pm.group) >= SCHOLAR.groupMax) continue;
    } else continue;
    best = p;
    bestD = d2;
  }
  if (best === undefined) return false;
  const pl = leadOf(best)!;
  const d = Math.sqrt(bestD);
  const ux = d > 1e-3 ? (x - pl.pos.x) / d : 1;
  const uz = d > 1e-3 ? (z - pl.pos.z) / d : 0;
  const px = pl.pos.x + ux * SCHOLAR.talkGap;
  const pz = pl.pos.z + uz * SCHOLAR.talkGap;
  if (!nearestFor(world, sq.owner, px, pz, 3, tmp)) {
    tmp.x = px;
    tmp.z = pz;
  }
  st.pathBudget--;
  const tx = tmp.x;
  const tz = tmp.z;
  const near = (tx - x) ** 2 + (tz - z) ** 2 < 1;
  if (!near && !walkTo(world, sq, tx, tz, Math.atan2(pl.pos.x - tx, pl.pos.z - tz))) return false;
  const bm = mindOf(best);
  // A reader waits for him.
  if (bm.mode === SCH_PAUSE) bm.until = Math.max(bm.until, time + d / speed + 2);
  m.mode = SCH_MEET;
  m.partner = best.id;
  if (!near) slow(world, sq);
  return true;
}

/** Scholars of `home` talking in group `g`, and those walking over to one of them. */
function groupSize(world: World, home: Building, g: number): number {
  let n = 0;
  const ids = home.workers;
  for (let i = 0; i < ids.length; i++) {
    const p = world.getSquad(ids[i]!);
    const pm = p !== undefined ? peekMind(p) : undefined;
    if (pm === undefined) continue;
    if (pm.mode === SCH_TALK && pm.group === g) n++;
    else if (pm.mode === SCH_MEET) {
      const q = world.getSquad(pm.partner);
      const qm = q !== undefined ? peekMind(q) : undefined;
      if (qm !== undefined && qm.mode === SCH_TALK && qm.group === g) n++;
    }
  }
  return n;
}

/** The scholar with id `id` while he still stands reading or talking (a partner to walk to), or undefined. */
function waiting(world: World, id: number): Squad | undefined {
  const p = world.getSquad(id);
  if (p === undefined || p.destroyed || p.garrison >= 0) return undefined;
  const pm = peekMind(p);
  if (pm === undefined || (pm.mode !== SCH_PAUSE && pm.mode !== SCH_TALK)) return undefined;
  return leadOf(p) !== undefined ? p : undefined;
}

/** He reaches `p`: they talk (a reader starts a new group with him; a talk takes him in). */
function startTalk(world: World, sq: Squad, m: ScholarMind, p: Squad): void {
  const time = world.time;
  const pm = mindOf(p);
  if (pm.mode === SCH_PAUSE) {
    pm.mode = SCH_TALK;
    pm.partner = sq.id;
    pm.group = p.id;
    pm.until = time + world.rng.range(SCHOLAR.talkMin, SCHOLAR.talkMax);
  }
  m.mode = SCH_TALK;
  m.partner = p.id;
  m.group = pm.group;
  m.until = pm.until;
  if (sq.path.length > 0 || sq.order.kind === 'move') orderStop(sq);
  unslow(sq);
  const a = leadOf(sq)!;
  const b = leadOf(p)!;
  sq.facing = Math.atan2(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
  if (pm.partner === sq.id) p.facing = Math.atan2(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
}

function slow(world: World, sq: Squad): void {
  if (sq.speedMult !== 1) return;
  sq.speedMult = SCHOLAR.pace;
  scholarWorld(world).slowed.push(sq);
}

function unslow(sq: Squad): void {
  if (sq.speedMult === SCHOLAR.pace) sq.speedMult = 1;
}

// ---- Trouble and shelter ----

/**
 * True when there is trouble for a scholar at (x, z) of `home`: the city's bell rings, another
 * scholar of the home saw an enemy a moment ago (its alarm), or an enemy military squad stands within
 * SCHOLAR.dangerNear of him or SCHOLAR.dangerHome of his home (farther for fast enemies: their run
 * speed times SCHOLAR.warnTime). Seeing an enemy raises the home's alarm.
 */
function threatened(world: World, owner: number, city: City | undefined, home: Building, x: number, z: number): boolean {
  if (city !== undefined && city.bell) return true;
  const alarm = scholarWorld(world).alarm;
  if ((alarm.get(home.id) ?? -1) > world.time) return true;
  const cs = combatStateOf(world);
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const s = squads[i]!;
    if (s.type.role !== 'military' || s.destroyed || s.garrison >= 0 || !foe(cs, owner, s.owner)) continue;
    const warn = s.type.runSpeed * SCHOLAR.warnTime;
    const near = Math.max(SCHOLAR.dangerNear, warn);
    const far = Math.max(SCHOLAR.dangerHome, warn);
    const ax = s.anchor.x;
    const az = s.anchor.z;
    if ((ax - home.x) ** 2 + (az - home.z) ** 2 <= far * far || (ax - x) ** 2 + (az - z) ** 2 <= near * near) {
      alarm.set(home.id, world.time + SCHOLAR.alarm);
      return true;
    }
  }
  return false;
}

function startFlee(world: World, sq: Squad, m: ScholarMind): void {
  m.mode = SCH_FLEE;
  m.partner = -1;
  m.group = -1;
  m.homeward = false;
  m.repathT = 0;
  unslow(sq);
  releaseCombat(world, [sq]);
}

/**
 * Run to the nearest side of the home and go in there (play-test round 10: any side, not only the
 * front door, so a scholar behind the University does not run round it while riders close in).
 */
function runHome(world: World, st: EconState, sq: Squad, m: ScholarMind, home: Building, x: number, z: number, dt: number): void {
  if (footGap(home, x, z) <= SCHOLAR.enter) {
    shelter(world, sq, m, home);
    return;
  }
  m.repathT -= dt;
  const travelling = sq.path.length > 0 || sq.order.kind === 'move';
  if (m.homeward && (travelling || m.repathT > 0)) return;
  if (st.pathBudget <= 0) return;
  st.pathBudget--;
  m.repathT = REPATH;
  sidePoint(world, home, x, z, SIDE_OUT, door);
  m.homeward = walkTo(world, sq, door.x, door.z, Math.atan2(home.x - door.x, home.z - door.z));
}

/** Distance (m) from (x, z) to the footprint of `b` (0 inside it). */
export function footGap(b: Building, x: number, z: number): number {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const dx = x - b.x;
  const dz = z - b.z;
  const gx = Math.max(0, Math.abs(dx * c - dz * s) - b.w / 2);
  const gz = Math.max(0, Math.abs(dx * s + dz * c) - b.d / 2);
  return Math.hypot(gx, gz);
}

/** The point `out` (m) outside the footprint of `b` nearest to (x, z), moved onto walkable ground for its owner. */
export function sidePoint(world: World, b: Building, x: number, z: number, out: number, to: { x: number; z: number }): void {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const dx = x - b.x;
  const dz = z - b.z;
  const hx = b.w / 2 + out;
  const hz = b.d / 2 + out;
  let lx = Math.max(-hx, Math.min(hx, dx * c - dz * s));
  let lz = Math.max(-hz, Math.min(hz, dx * s + dz * c));
  // Inside the grown footprint: out through its nearest side.
  if (Math.abs(lx) < hx && Math.abs(lz) < hz) {
    if (hx - Math.abs(lx) < hz - Math.abs(lz)) lx = lx < 0 ? -hx : hx;
    else lz = lz < 0 ? -hz : hz;
  }
  const px = b.x + lx * c + lz * s;
  const pz = b.z - lx * s + lz * c;
  if (nearestFor(world, b.owner, px, pz, 6, to)) return;
  to.x = px;
  to.z = pz;
}

/** Take him into the home: hidden at its centre, out of every order and fight (his job stays). */
function shelter(world: World, sq: Squad, m: ScholarMind, home: Building): void {
  sq.garrison = home.id;
  sq.path = [];
  sq.order = { kind: 'hold' };
  sq.moving = false;
  sq.target = -1;
  sq.engaged = false;
  sq.charging = false;
  pin(sq, home, true);
  m.mode = SCH_INSIDE;
  m.calmSince = world.time;
  m.checkAt = world.time + SCHOLAR.checkEvery;
  const inside = scholarWorld(world).inside;
  let list = inside.get(home.id);
  if (list === undefined) {
    list = [];
    inside.set(home.id, list);
  }
  if (!list.includes(sq.id)) list.push(sq.id);
}

/** Sheltered men stay at the home's centre. */
function pin(sq: Squad, home: Building, first: boolean): void {
  sq.anchor.x = home.x;
  sq.anchor.z = home.z;
  if (first) {
    sq.prevAnchor.x = home.x;
    sq.prevAnchor.z = home.z;
  }
  for (let j = 0; j < sq.soldiers.length; j++) {
    const so = sq.soldiers[j]!;
    if (!so.alive) continue;
    so.pos.x = home.x;
    so.pos.z = home.z;
    if (!first) continue;
    so.prevPos.x = home.x;
    so.prevPos.z = home.z;
    so.speed = 0;
    so.gait = 'idle';
    so.foe = -1;
    so.action = 'none';
    so.actionDur = 0;
  }
}

function stayInside(world: World, sq: Squad, c: CivState, m: ScholarMind, home: Building, city: City | undefined): void {
  c.phase = PHASE_IDLE;
  pin(sq, home, false);
  const time = world.time;
  if (time >= m.checkAt) {
    m.checkAt = time + SCHOLAR.checkEvery;
    if (threatened(world, sq.owner, city, home, home.x, home.z)) m.calmSince = time;
  }
  if (time - m.calmSince < SCHOLAR.calm) return;
  const list = scholarWorld(world).inside.get(home.id);
  const k = list !== undefined ? list.indexOf(sq.id) : -1;
  leave(world, sq, home, Math.max(0, k));
  m.hurt = hurtOf(sq);
  pause(world, m, 1, 3);
}

/** He comes out of `home` (the `k`th to leave stands a little aside) and leaves its list. */
function leave(world: World, sq: Squad, home: Building, k: number): void {
  const inside = scholarWorld(world).inside;
  const list = inside.get(home.id);
  if (list !== undefined) {
    const i = list.indexOf(sq.id);
    if (i >= 0) list.splice(i, 1);
    if (list.length === 0) inside.delete(home.id);
  }
  putOut(world, sq, home, k, home.x, home.z);
}

/** Back in the world beside the door of `home` (or at (x, z) when it is gone). */
function putOut(world: World, sq: Squad, home: Building | undefined, k: number, x: number, z: number): void {
  let facing = sq.facing;
  if (home !== undefined) {
    doorOf(world, home, 1.5, door);
    facing = home.rot;
    const lat = ((k % 5) - 2) * 1.2;
    const px = door.x + Math.cos(home.rot) * lat;
    const pz = door.z - Math.sin(home.rot) * lat;
    if (!nearestFor(world, sq.owner, px, pz, 8, tmp)) {
      tmp.x = px;
      tmp.z = pz;
    }
    x = tmp.x;
    z = tmp.z;
  }
  sq.garrison = -1;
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
  const mo = motionOf(sq);
  mo.settle = 0;
  mo.jumped = true;
}
