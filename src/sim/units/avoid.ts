// Squad avoidance (play-test round 13, Rise of Nations style): blocks keep out of each other instead of
// merging into one blob. Soldiers already keep apart (movement.ts separation); this works on whole
// squads, each seen as the box round its slots.
// - A squad walking a path (a plain move, or closing with a foe) looks AVOID_LOOK s ahead for a friendly
//   block it would walk into. Round a block standing still it side-steps; behind a slower one going the
//   same way it slows and follows (or side-steps past when it is AVOID_PASS times faster); head on, both
//   keep right; crossing, the squad with the higher id waits (YIELD_MAX s at most) and the other walks on.
//   A block standing on the squad's own goal is left to the two rules below.
// - A squad whose last leg ends on a friendly block standing there picks a free spot beside it instead.
// - Two blocks standing on top of each other spread: the one that stopped last (the higher id on a tie)
//   shuffles to the nearest free spot beside the other, keeping its facing.
// Only an owner's own military squads count (no generals, heroes or engineers). Guns and engines are in
// the way of others but never steer round them. One sent to a spot where another gun or engine stands takes
// a free spot beside it, and of two that wait in one place without a target one rolls aside (round 18). A coarse hash of block centres is rebuilt
// every tick: no work over all soldiers, and no allocation except when a spot is picked.

import type { Vec2 } from '../../core/math';
import { offGround } from '../combat/wallMen';
import { siegeOf } from '../combat/siegeState';
import type { SquadCombat } from '../combat/state';
import { isHeavy } from '../nav/heavy';
import type { NavGrid } from '../nav/NavGrid';
import type { Squad, SquadOrder } from '../types';
import type { World } from '../World';
import { motionOf, type SquadMotion } from './motion';
import { SpatialHash } from './spatialHash';

/** Look this far ahead for a block in the way (s). */
const AVOID_LOOK = 2;
/** Extra room between two blocks' circles while walking (m). */
const AVOID_PAD = 0.5;
/** A squad this many times faster than the one it follows side-steps past it. */
const AVOID_PASS = 1.15;
/** Following: close the gap at this many m/s per meter of room left. */
const FOLLOW_GAIN = 0.5;
/** Cosine between two ways of walking that counts as the same way (or, negated, head on). */
const SAME_WAY = 0.6;
/** A squad that waits for a crossing one walks at this share of its pace, for YIELD_MAX s at most. */
const YIELD_SCALE = 0.15;
const YIELD_MAX = 4;
/** Side-step strength: sideways per forward at most, and at least while stepping round. */
const SIDE_GAIN = 1.2;
const SIDE_MIN = 0.25;
/** A side-stepping squad slows to this share of its pace while it is already inside the other's room. */
const SIDE_CLOSE = 0.6;
/** Let a file travel straight between neighbours instead of dodging left and right every tick. */
const SIDE_HOLD = 0.4;
/** How quickly ranks on the same siege approach can change their lateral steering (s). */
const LANE_RESPONSE = 0.35;
/** Blocks overlapping by more than this (m) are on top of each other. */
const SPREAD_MIN = 1;
/** A free spot leaves this much room to the block beside it (m), and at least SPREAD_FREE to any other. */
const SPREAD_GAP = 1.5;
const SPREAD_FREE = 0.5;
const FAR_RING = 2;
/** A squad must have stood this long before it spreads (s), and is checked every SPREAD_EVERY ticks. */
const SPREAD_WAIT = 0.5;
const SPREAD_EVERY = 4;
/** Two guns or engines nearer than this stand in one place, whatever their crews' boxes say (m). */
const GUN_SAME = 3;
/** A spreading squad shuffles at this share of its walk speed. */
const SPREAD_PACE = 0.8;
/** On its last leg, a squad within RETARGET_R of its goal checks it is free every RETARGET_EVERY s (m, s). */
const RETARGET_R = 15;
const RETARGET_EVERY = 0.5;
/** A squad standing beside its goal counts as there while within this of the spot it took (m, drive.ts). */
const ASIDE_GOAL = 2.5;
/** Round 16 (battleline): an engaged block may creep while it overlaps a friendly block by less than this (m). */
const CREEP_OVERLAP = 0.5;
/** Hash cell for block centres (m). */
const ROOM_CELL = 16;
/** Anchor speed kept for the look ahead at most (m/s): above any charge, below an about-face jump. */
const ROOM_VMAX = 16;

/** Spots beside a block, in its own frame: (right, forward) steps of a block width and depth plus the gap. */
const SPOT_I = [1, -1, 0, 1, -1, 2, -2, 0, 1, -1, 2, -2, 0];
const SPOT_J = [0, 0, -1, -1, -1, 0, 0, 1, 1, 1, -1, -1, -2];

/** Per squad: its box, last velocity and avoidance state. */
interface Room {
  /** Layout the box was measured on (motion.ts fields). */
  lox: Float32Array | null;
  lcount: number;
  lfiles: number;
  lform: string | null;
  ltest: boolean;
  lsquare: boolean;
  /** Box centre in the squad frame (right, forward of the anchor) and half width and depth (m). */
  cx: number;
  cz: number;
  hw: number;
  hd: number;
  /** Anchor velocity over the last tick (m/s). */
  vx: number;
  vz: number;
  /** World time the squad stopped travelling (NaN while it travels). */
  still: number;
  /** Squad id avoided last tick (-1 for none) and the side taken round it (+1 right, -1 left). */
  avoid: number;
  side: number;
  /** Separate attempts to dodge within the last second, for jammed files. */
  dodges: number;
  dodgeAt: number;
  /** Seconds spent waiting for crossing squads lately. */
  yieldT: number;
  /** Shuffling to a free spot (anchor target) while the order is still `spreadOrder`. */
  spreadOn: boolean;
  spreadX: number;
  spreadZ: number;
  spreadOrder: SquadOrder | null;
  /** Seconds until the last leg's goal is checked again. */
  retargetT: number;
  /** The goal given up (asideG) for the spot taken beside a block (aside). */
  asideOn: boolean;
  asideG: Vec2;
  aside: Vec2;
}

const rooms = new WeakMap<Squad, Room>();

function roomOf(sq: Squad): Room {
  let r = rooms.get(sq);
  if (r === undefined) {
    r = {
      lox: null,
      lcount: -1,
      lfiles: -1,
      lform: null,
      ltest: false,
      lsquare: false,
      cx: 0,
      cz: 0,
      hw: 0.5,
      hd: 0.5,
      vx: 0,
      vz: 0,
      still: Number.NaN,
      avoid: -1,
      side: 1,
      dodges: 0,
      dodgeAt: -Infinity,
      yieldT: 0,
      spreadOn: false,
      spreadX: 0,
      spreadZ: 0,
      spreadOrder: null,
      retargetT: 0,
      asideOn: false,
      asideG: { x: 0, z: 0 },
      aside: { x: 0, z: 0 },
    };
    rooms.set(sq, r);
  }
  return r;
}

/** Item flags. */
const STAND = 1;
const SPREADS = 2;

/** This tick's blocks: one hash item per squad that takes part, arrays by item. */
interface Board {
  hash: SpatialHash;
  /** Hash item per world.squads index, -1 when the squad takes no part. */
  item: Int32Array;
  sq: Squad[];
  rooms: Room[];
  /** Box centre now, and where it is going when it spreads. */
  bx: Float64Array;
  bz: Float64Array;
  tx: Float64Array;
  tz: Float64Array;
  /** cos and sin of the facing, half width and depth. */
  c: Float64Array;
  s: Float64Array;
  hw: Float64Array;
  hd: Float64Array;
  vx: Float64Array;
  vz: Float64Array;
  /** Anchor at the start of the tick. */
  ax: Float64Array;
  az: Float64Array;
  flags: Uint8Array;
  owner: Int32Array;
  /** Largest circle round a box (m) and largest speed (m/s) this tick. */
  maxR: number;
  maxV: number;
  nbuf: Int32Array;
  /** Query buffer for freeSpot (its callers loop over nbuf while it runs). */
  fbuf: Int32Array;
  tick: number;
}

const boards = new WeakMap<World, Board>();

function boardOf(world: World): Board {
  let b = boards.get(world);
  if (b === undefined) {
    const n = 256;
    b = {
      hash: new SpatialHash(world.map.width, world.map.depth, ROOM_CELL, n),
      item: new Int32Array(n),
      sq: [],
      rooms: [],
      bx: new Float64Array(n),
      bz: new Float64Array(n),
      tx: new Float64Array(n),
      tz: new Float64Array(n),
      c: new Float64Array(n),
      s: new Float64Array(n),
      hw: new Float64Array(n),
      hd: new Float64Array(n),
      vx: new Float64Array(n),
      vz: new Float64Array(n),
      ax: new Float64Array(n),
      az: new Float64Array(n),
      flags: new Uint8Array(n),
      owner: new Int32Array(n),
      maxR: 0,
      maxV: 0,
      nbuf: new Int32Array(128),
      fbuf: new Int32Array(128),
      tick: 0,
    };
    boards.set(world, b);
  }
  return b;
}

function grow(b: Board, n: number): void {
  if (b.bx.length >= n) return;
  let len = b.bx.length;
  while (len < n) len *= 2;
  const f64 = (a: Float64Array): Float64Array => {
    const out = new Float64Array(len);
    out.set(a);
    return out;
  };
  b.bx = f64(b.bx);
  b.bz = f64(b.bz);
  b.tx = f64(b.tx);
  b.tz = f64(b.tz);
  b.c = f64(b.c);
  b.s = f64(b.s);
  b.hw = f64(b.hw);
  b.hd = f64(b.hd);
  b.vx = f64(b.vx);
  b.vz = f64(b.vz);
  b.ax = f64(b.ax);
  b.az = f64(b.az);
  const flags = new Uint8Array(len);
  flags.set(b.flags);
  b.flags = flags;
  const owner = new Int32Array(len);
  owner.set(b.owner);
  b.owner = owner;
}

/** True for squads that keep out of others' way: the owner's line troops (no generals, heroes or engineers). */
const takesPart = (sq: Squad): boolean => sq.type.role === 'military' && sq.type.special === null;

/** True while the anchor is not travelling: no path, no move order, no creep, no group march. */
const standing = (sq: Squad, m: SquadMotion, sc: SquadCombat): boolean =>
  sq.path.length === 0 && (sq.order.kind !== 'move' || sq.gun !== null) && !sc.creep && m.group === null;

/** True while a gun or engine only waits: it may roll aside. */
const gunWaits = (sq: Squad): boolean => sq.target < 0 && sq.targetBuilding < 0 && siegeOf(sq).ladder === null;

/** May block k, standing at or bound for (x, z), make room for block o? A gun does so only for another gun in the same place. */
function mayPart(b: Board, k: number, o: number, x: number, z: number): boolean {
  if (b.sq[k]!.gun === null) return true;
  return b.sq[o]!.gun !== null && Math.hypot(b.ax[o]! - x, b.az[o]! - z) < GUN_SAME;
}

/** Measure the box round the squad's slots again when its layout changed. */
function measure(sq: Squad, m: SquadMotion, r: Room): void {
  if (r.lox === m.ox && r.lcount === m.layoutCount && r.lfiles === m.layoutFiles && r.lform === m.layoutFormation && r.ltest === m.layoutTestudo && r.lsquare === m.layoutSquare) return;
  r.lox = m.ox;
  r.lcount = m.layoutCount;
  r.lfiles = m.layoutFiles;
  r.lform = m.layoutFormation;
  r.ltest = m.layoutTestudo;
  r.lsquare = m.layoutSquare;
  const rad = sq.type.radius;
  const n = Math.min(m.layoutCount, m.ox.length);
  if (n <= 0) {
    r.cx = 0;
    r.cz = 0;
    r.hw = rad + 0.5;
    r.hd = rad + 0.5;
    return;
  }
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = m.ox[i]!;
    const z = m.oz[i]!;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  r.cx = (x0 + x1) / 2;
  r.cz = (z0 + z1) / 2;
  r.hw = (x1 - x0) / 2 + rad;
  r.hd = (z1 - z0) / 2 + rad;
}

/**
 * Start of a movement step (movement.ts, before any anchor moves): snapshot every block, then let
 * blocks standing on top of each other pick free spots.
 */
export function beginRooms(world: World, motions: readonly SquadMotion[], fights: readonly SquadCombat[], dt: number): void {
  const b = boardOf(world);
  const squads = world.squads;
  const time = world.time;
  b.tick++;
  b.hash.clear();
  if (b.item.length < squads.length) b.item = new Int32Array(Math.max(squads.length, b.item.length * 2));
  b.sq.length = 0;
  b.rooms.length = 0;
  let maxR = 0;
  let maxV = 0;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    b.item[q] = -1;
    const m = motions[q]!;
    if (!takesPart(sq) || sq.garrison >= 0 || offGround(sq) || m.layoutCount <= 0) {
      const r = rooms.get(sq);
      if (r !== undefined) r.spreadOn = false;
      continue;
    }
    const r = roomOf(sq);
    measure(sq, m, r);
    const stand = standing(sq, m, fights[q]!);
    if (!stand) r.still = Number.NaN;
    else if (r.still !== r.still) r.still = time;
    if (r.retargetT > 0) r.retargetT -= dt;
    const a = sq.anchor;
    const k = b.sq.length;
    grow(b, k + 1);
    b.item[q] = k;
    b.sq[k] = sq;
    b.rooms[k] = r;
    const c = Math.cos(sq.facing);
    const s = Math.sin(sq.facing);
    const bx = a.x + r.cx * c + r.cz * s;
    const bz = a.z - r.cx * s + r.cz * c;
    b.bx[k] = bx;
    b.bz[k] = bz;
    if (r.spreadOn) {
      b.tx[k] = r.spreadX + r.cx * c + r.cz * s;
      b.tz[k] = r.spreadZ - r.cx * s + r.cz * c;
    } else {
      b.tx[k] = bx;
      b.tz[k] = bz;
    }
    b.c[k] = c;
    b.s[k] = s;
    b.hw[k] = r.hw;
    b.hd[k] = r.hd;
    b.vx[k] = r.vx;
    b.vz[k] = r.vz;
    b.ax[k] = a.x;
    b.az[k] = a.z;
    b.owner[k] = sq.owner;
    let flags = stand ? STAND : 0;
    // Archers standing to shoot step apart too: they shoot on meanwhile.
    const waits = sq.gun !== null ? gunWaits(sq) : sq.order.kind === 'hold' || (sq.order.kind === 'attack' && sq.type.ranged !== null);
    if (stand && waits && !sq.engaged && !sq.retreating && !sq.charging) flags |= SPREADS;
    b.flags[k] = flags;
    const circle = Math.hypot(r.hw, r.hd);
    if (circle > maxR) maxR = circle;
    const v = Math.hypot(r.vx, r.vz);
    if (v > maxV) maxV = v;
  }
  b.maxR = maxR;
  b.maxV = maxV;
  // Box centres into the hash, in item order (hash item k is block k).
  const n = b.sq.length;
  for (let k = 0; k < n; k++) b.hash.insert(b.bx[k]!, b.bz[k]!);

  // Blocks on top of each other: the one that stopped last moves aside (staggered over ticks).
  const nav = world.map.nav;
  for (let k = 0; k < n; k++) {
    if ((b.flags[k]! & SPREADS) === 0) continue;
    const sq = b.sq[k]!;
    const r = b.rooms[k]!;
    if (r.spreadOn || time - r.still < SPREAD_WAIT || (b.tick + sq.id) % SPREAD_EVERY !== 0) continue;
    nav.mover = sq.owner;
    nav.heavy = isHeavy(sq.type);
    spreadFrom(b, k, nav);
    nav.mover = -1;
    nav.heavy = false;
  }
}

/** Gap between two boxes along axis (lx, lz): negative when they overlap on it. */
function gapOn(
  lx: number,
  lz: number,
  dx: number,
  dz: number,
  ac: number,
  as: number,
  ahw: number,
  ahd: number,
  bc: number,
  bs: number,
  bhw: number,
  bhd: number,
): number {
  const ra = ahw * Math.abs(ac * lx - as * lz) + ahd * Math.abs(as * lx + ac * lz);
  const rb = bhw * Math.abs(bc * lx - bs * lz) + bhd * Math.abs(bs * lx + bc * lz);
  return Math.abs(dx * lx + dz * lz) - ra - rb;
}

/**
 * Separation of two boxes (centre, cos and sin of facing, half width and depth): the largest gap over
 * the four box axes. Negative when they overlap, by that much along the best axis.
 */
export function boxGap(
  ax: number,
  az: number,
  ac: number,
  as: number,
  ahw: number,
  ahd: number,
  bx: number,
  bz: number,
  bc: number,
  bs: number,
  bhw: number,
  bhd: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  let g = gapOn(ac, -as, dx, dz, ac, as, ahw, ahd, bc, bs, bhw, bhd);
  g = Math.max(g, gapOn(as, ac, dx, dz, ac, as, ahw, ahd, bc, bs, bhw, bhd));
  g = Math.max(g, gapOn(bc, -bs, dx, dz, ac, as, ahw, ahd, bc, bs, bhw, bhd));
  return Math.max(g, gapOn(bs, bc, dx, dz, ac, as, ahw, ahd, bc, bs, bhw, bhd));
}

/** Item k (a squad standing) overlaps another block: if it is the one to move, pick a free spot. */
function spreadFrom(b: Board, k: number, nav: NavGrid): void {
  const sq = b.sq[k]!;
  const r = b.rooms[k]!;
  const nbuf = b.nbuf;
  const near = b.hash.query(b.bx[k]!, b.bz[k]!, Math.hypot(r.hw, r.hd) + b.maxR, nbuf);
  for (let i = 0; i < near; i++) {
    const o = nbuf[i]!;
    if (o === k || b.owner[o] !== b.owner[k] || (b.flags[o]! & STAND) === 0) continue;
    const ro = b.rooms[o]!;
    if (ro.spreadOn || !mayPart(b, k, o, b.ax[k]!, b.az[k]!)) continue;
    const gap = boxGap(b.bx[k]!, b.bz[k]!, b.c[k]!, b.s[k]!, b.hw[k]!, b.hd[k]!, b.bx[o]!, b.bz[o]!, b.c[o]!, b.s[o]!, b.hw[o]!, b.hd[o]!);
    if (gap > -SPREAD_MIN && sq.gun === null) continue;
    // Both could move: the one that stopped last does (the higher id on a tie).
    if ((b.flags[o]! & SPREADS) !== 0) {
      const so = b.sq[o]!;
      if (ro.still > r.still || (ro.still === r.still && so.id > sq.id)) continue;
    }
    const a = sq.anchor;
    if (!freeSpot(b, k, o, a.x, a.z, b.c[k]!, b.s[k]!, a.x, a.z, nav, spot)) continue;
    setAside(r, a.x, a.z, spot.x, spot.z);
    if (sq.gun !== null) {
      // A gun does not shuffle sideways: it rolls there.
      sq.path = [{ x: spot.x, z: spot.z }];
      sq.order = { kind: 'move', target: { x: spot.x, z: spot.z }, facing: sq.order.kind === 'move' ? sq.order.facing : sq.facing, frontage: null };
      r.still = Number.NaN;
      b.flags[k] = 0;
      b.tx[k] = spot.x + r.cx * b.c[k]! + r.cz * b.s[k]!;
      b.tz[k] = spot.z - r.cx * b.s[k]! + r.cz * b.c[k]!;
      sq.moving = true;
      return;
    }
    r.spreadOn = true;
    r.spreadX = spot.x;
    r.spreadZ = spot.z;
    r.spreadOrder = sq.order;
    b.tx[k] = spot.x + r.cx * b.c[k]! + r.cz * b.s[k]!;
    b.tz[k] = spot.z - r.cx * b.s[k]! + r.cz * b.c[k]!;
    sq.moving = true;
    return;
  }
}

const spot: Vec2 = { x: 0, z: 0 };
const order = new Int8Array(SPOT_I.length);
const dist = new Float64Array(SPOT_I.length);

/**
 * The nearest free spot for item k's box beside block o, written to `out` as an anchor: box facing
 * (c, s), sorted by distance from anchor (px, pz), reached on a straight walkable line from (fx, fz).
 * Free: walkable under the box and SPREAD_FREE clear of every other friendly block (where it goes).
 * In a crowd with no such spot it looks FAR_RING times as far out.
 */
function freeSpot(b: Board, k: number, o: number, px: number, pz: number, c: number, s: number, fx: number, fz: number, nav: NavGrid, out: Vec2, far = 1): boolean {
  const r = b.rooms[k]!;
  const hw = r.hw;
  const hd = r.hd;
  // The squad's box measured along o's axes.
  const oc = b.c[o]!;
  const os = b.s[o]!;
  const cosD = Math.abs(c * oc + s * os);
  const sinD = Math.abs(s * oc - c * os);
  const ux = b.hw[o]! + hw * cosD + hd * sinD + SPREAD_GAP;
  const uz = b.hd[o]! + hw * sinD + hd * cosD + SPREAD_GAP;
  const ox = b.tx[o]!;
  const oz = b.tz[o]!;
  // Box centre of the squad standing at (px, pz).
  const pcx = px + r.cx * c + r.cz * s;
  const pcz = pz - r.cx * s + r.cz * c;
  const n = SPOT_I.length;
  for (let i = 0; i < n; i++) {
    const lx = SPOT_I[i]! * ux * far;
    const lz = SPOT_J[i]! * uz * far;
    const cx = ox + lx * oc + lz * os;
    const cz = oz - lx * os + lz * oc;
    dist[i] = (cx - pcx) * (cx - pcx) + (cz - pcz) * (cz - pcz);
    // Insertion sort by distance; the list order breaks ties.
    let j = i;
    while (j > 0 && dist[order[j - 1]!]! > dist[i]!) {
      order[j] = order[j - 1]!;
      j--;
    }
    order[j] = i;
  }
  const nbuf = b.fbuf;
  for (let t = 0; t < n; t++) {
    const i = order[t]!;
    const lx = SPOT_I[i]! * ux * far;
    const lz = SPOT_J[i]! * uz * far;
    const cx = ox + lx * oc + lz * os;
    const cz = oz - lx * os + lz * oc;
    const ax = cx - (r.cx * c + r.cz * s);
    const az = cz - (-r.cx * s + r.cz * c);
    if (!nav.isWalkable(ax, az) || !nav.isWalkable(cx, cz)) continue;
    // The four corners of the box.
    const wx = hw * c;
    const wz = -hw * s;
    const dx = hd * s;
    const dz = hd * c;
    if (!nav.isWalkable(cx + wx + dx, cz + wz + dz) || !nav.isWalkable(cx - wx + dx, cz - wz + dz)) continue;
    if (!nav.isWalkable(cx + wx - dx, cz + wz - dz) || !nav.isWalkable(cx - wx - dx, cz - wz - dz)) continue;
    let free = true;
    const near = b.hash.query(cx, cz, Math.hypot(hw, hd) + b.maxR + SPREAD_FREE, nbuf);
    for (let e = 0; e < near && free; e++) {
      const j = nbuf[e]!;
      if (j === k || b.owner[j] !== b.owner[k]) continue;
      if (boxGap(cx, cz, c, s, hw, hd, b.tx[j]!, b.tz[j]!, b.c[j]!, b.s[j]!, b.hw[j]!, b.hd[j]!) < SPREAD_FREE) free = false;
    }
    if (!free || !nav.lineWalkableXZ(fx, fz, ax, az)) continue;
    out.x = ax;
    out.z = az;
    return true;
  }
  return far === 1 && freeSpot(b, k, o, px, pz, c, s, fx, fz, nav, out, FAR_RING);
}

/** Remember the goal given up for a spot beside a block (a chain of moves keeps the first goal). */
function setAside(r: Room, gx: number, gz: number, sx: number, sz: number): void {
  if (!(r.asideOn && Math.abs(r.aside.x - gx) + Math.abs(r.aside.z - gz) < 0.5)) {
    r.asideG.x = gx;
    r.asideG.z = gz;
  }
  r.asideOn = true;
  r.aside.x = sx;
  r.aside.z = sz;
}

/**
 * True when the squad gave up a goal near (x, z) to stand beside a friendly block, and its anchor is
 * within `within` m of the spot it took (drive.ts counts it as at the goal, so it is not sent back).
 */
export function standsBeside(sq: Squad, x: number, z: number, within: number): boolean {
  const r = rooms.get(sq);
  if (r === undefined || !r.asideOn) return false;
  if (Math.abs(r.asideG.x - x) >= ASIDE_GOAL || Math.abs(r.asideG.z - z) >= ASIDE_GOAL) return false;
  return Math.hypot(sq.anchor.x - r.aside.x, sq.anchor.z - r.aside.z) < within;
}

/** Result of avoidAhead: the way to step (unit) and the share of the pace to keep. */
export interface Steer {
  x: number;
  z: number;
  scale: number;
}

/**
 * A squad walking its path this tick (movement.ts, with nav.mover and nav.heavy set): look for a
 * friendly block in the way. (ux, uz) is the way to the next waypoint `wp`, `v` the pace (m/s) and
 * `step` this tick's step (m). Writes the way and pace share to `out`; returns false when nothing is
 * in the way (out untouched).
 */
export function avoidAhead(
  world: World,
  q: number,
  sq: Squad,
  sc: SquadCombat,
  nav: NavGrid,
  ux: number,
  uz: number,
  v: number,
  step: number,
  wp: Vec2,
  dt: number,
  out: Steer,
): boolean {
  const b = boardOf(world);
  const k = q < b.item.length ? b.item[q]! : -1;
  if (k < 0 || b.sq[k] !== sq) return false;
  const r = b.rooms[k]!;
  // Who steers: plain moves (attack moves too), and squads closing with a foe round blocks standing still.
  const closing = sq.order.kind === 'attack' && sc.combatPath;
  if ((sq.order.kind !== 'move' && !closing) || sq.type.gun !== null || sq.charging || sq.engaged || sq.retreating) {
    r.avoid = -1;
    return false;
  }
  const dodging = steerAround(world, b, k, sq, r, closing, nav, ux, uz, v, step, wp, dt, out);
  if (sq.army < 0 || closing || world.time - r.dodgeAt > SIDE_HOLD * 2) return dodging;
  const order = world.getArmy(sq.army)?.order.kind;
  if (order !== 'siege' && order !== 'conquer' && order !== 'chainConquest') return dodging;

  // Two ranks converging on the same gate see each other's previous step. Taking the entire
  // correction at once alternates between overtaking and going straight every tick. Ease only
  // the lateral component, leaving the pace, yield decision and final approach intact.
  const forward = r.vx * ux + r.vz * uz;
  if (forward < 0.2 || (wp.x - sq.anchor.x) ** 2 + (wp.z - sq.anchor.z) ** 2 < 4) return dodging;
  const prev = (r.vx * uz - r.vz * ux) / forward;
  if (Math.abs(prev) > SIDE_GAIN + 0.1) return dodging;
  const desired = dodging ? (out.x * uz - out.z * ux) / (out.x * ux + out.z * uz) : 0;
  const side = prev + (desired - prev) * dt / (LANE_RESPONSE + dt);
  if (Math.abs(side) < 0.005) {
    if (dodging) { out.x = ux; out.z = uz; }
    return dodging;
  }
  if (!dodging) out.scale = 1;
  // Apply the same walkability and waypoint visibility checks as a regular dodge.
  return sideStep(sq, nav, ux, uz, uz * side, -ux * side, step, wp, out) || dodging;
}

function steerAround(
  world: World, b: Board, k: number, sq: Squad, r: Room, closing: boolean, nav: NavGrid,
  ux: number, uz: number, v: number, step: number, wp: Vec2, dt: number, out: Steer,
): boolean {
  const path = sq.path;
  const goal = path[path.length - 1]!;
  const jammed = !closing && r.dodges >= 4 && world.time - r.dodgeAt < 1 && (sq.army < 0 || motionOf(sq).paceOrder === sq.order);
  const myR = Math.max(r.hw, r.hd);
  const cx = b.bx[k]!;
  const cz = b.bz[k]!;
  const nbuf = b.nbuf;
  const near = b.hash.query(cx, cz, myR + b.maxR + (v + b.maxV) * AVOID_LOOK, nbuf);
  let best = -1;
  let bestT = Infinity;
  let bestId = 0;
  for (let i = 0; i < near; i++) {
    const o = nbuf[i]!;
    if (o === k || b.owner[o] !== b.owner[k]) continue;
    const px = b.bx[o]! - cx;
    const pz = b.bz[o]! - cz;
    if (px * ux + pz * uz <= 0) continue;
    const stand = (b.flags[o]! & STAND) !== 0;
    // Round 16 (battleline): a block in melee contact is in the way too; a squad joining that fight goes
    // round it to the target's flank (targeting.ts lapPoint) instead of into its back.
    if (closing && !stand && !b.sq[o]!.engaged) continue;
    const oR = Math.max(b.hw[o]!, b.hd[o]!);
    // A block on the squad's own goal: the arrival rules (freeGoal, spreading) deal with it.
    const gx = goal.x - b.bx[o]!;
    const gz = goal.z - b.bz[o]!;
    if (gx * gx + gz * gz < (oR + myR) * (oR + myR)) continue;
    const R = myR + oR + AVOID_PAD;
    const ovx = stand ? 0 : b.vx[o]!;
    const ovz = stand ? 0 : b.vz[o]!;
    const wx = ux * v - ovx;
    const wz = uz * v - ovz;
    const ww = wx * wx + wz * wz;
    let t = ww > 1e-6 ? (px * wx + pz * wz) / ww : 0;
    t = t < 0 ? 0 : t > AVOID_LOOK ? AVOID_LOOK : t;
    const qx = px - wx * t;
    const qz = pz - wz * t;
    if (qx * qx + qz * qz >= R * R) continue;
    const id = b.sq[o]!.id;
    if (t < bestT || (t === bestT && id < bestId)) {
      best = o;
      bestT = t;
      bestId = id;
    }
  }
  if (best < 0) {
    r.avoid = -1;
    r.yieldT = Math.max(0, r.yieldT - dt);
    return false;
  }
  const o = best;
  const os = b.sq[o]!;
  const px = b.bx[o]! - cx;
  const pz = b.bz[o]! - cz;
  const dist = Math.sqrt(px * px + pz * pz);
  const R = myR + Math.max(b.hw[o]!, b.hd[o]!) + AVOID_PAD;
  const ovx = b.vx[o]!;
  const ovz = b.vz[o]!;
  const vo = Math.sqrt(ovx * ovx + ovz * ovz);
  const still = (b.flags[o]! & STAND) !== 0 || vo < 0.3;
  // Right of the way of walking.
  const nx = uz;
  const nz = -ux;
  const lat = px * nx + pz * nz;
  out.x = ux;
  out.z = uz;
  out.scale = 1;
  let side = 0;
  if (still) {
    side = lat > SIDE_MIN ? -1 : 1;
    if (dist < R) out.scale = SIDE_CLOSE;
  } else {
    const along = (ovx * ux + ovz * uz) / vo;
    if (along > SAME_WAY) {
      // Two files nearly abreast mustn't both slow to follow one another,
      // then both decide to overtake. March parallel along the edge of
      // the other block's space as the paths converge.
      const ahead = px * ux + pz * uz;
      // Paced ranks follow a leader. Only pair them when truly abreast,
      // so a trailing rank can still catch its position after a fight.
      const abreast = sq.army < 0 ? 0.35 : 0.1;
      if (jammed && along > 0.9 && ahead < R * abreast && Math.abs(lat) > R * 0.6) {
        const k = -Math.max(0, ahead + (R - dist) * FOLLOW_GAIN) / lat;
        r.avoid = -1;
        r.dodgeAt = world.time;
        return k !== 0 && sideStep(sq, nav, ux, uz, nx * k, nz * k, step, wp, out);
      }
      if (v > vo * along * AVOID_PASS) side = lat > SIDE_MIN ? -1 : 1;
      else out.scale = Math.max(0, Math.min(1, (vo * along + (dist - R) * FOLLOW_GAIN) / Math.max(v, 1e-6)));
    } else if (along < -SAME_WAY) {
      // Head on: both keep right.
      side = 1;
    } else if (sq.id > os.id && r.yieldT < YIELD_MAX) {
      // Crossing: the higher id waits for the other to pass.
      out.scale = YIELD_SCALE;
      r.yieldT += dt;
    }
  }
  if (side !== 0) {
    if (r.avoid === os.id) side = r.side;
    // In a crowd the closest block can change every tick. When a neighbour
    // on the other side takes its place, keep the lane and the slower pace
    // before changing sides. Always keep right for an oncoming block.
    else if (jammed && side !== r.side && world.time - r.dodgeAt < SIDE_HOLD && still) {
      r.avoid = -1;
      return true;
    }
    const k1 = Math.max(SIDE_MIN, Math.min(SIDE_GAIN, (SIDE_GAIN * (R - Math.abs(lat))) / R + SIDE_MIN));
    if (!sideStep(sq, nav, ux, uz, nx * side * k1, nz * side * k1, step, wp, out)) {
      side = -side;
      if (!sideStep(sq, nav, ux, uz, nx * side * k1, nz * side * k1, step, wp, out)) {
        // Nowhere to step round (a bridge, a pass): walk on and let the men squeeze by.
        out.x = ux;
        out.z = uz;
        side = 0;
      }
    }
  }
  if (side !== 0) {
    if (world.time - r.dodgeAt >= 1) r.dodges = 1;
    else if (r.avoid !== os.id) r.dodges++;
    r.side = side;
    r.dodgeAt = world.time;
  }
  r.avoid = side !== 0 ? os.id : -1;
  return true;
}

/** Try stepping along (ux, uz) plus (sx, sz): walkable now and with the waypoint still in a straight line. */
function sideStep(sq: Squad, nav: NavGrid, ux: number, uz: number, sx: number, sz: number, step: number, wp: Vec2, out: Steer): boolean {
  let dx = ux + sx;
  let dz = uz + sz;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l < 1e-6) return false;
  dx /= l;
  dz /= l;
  const a = sq.anchor;
  const look = Math.max(step, 1);
  const nx = a.x + dx * look;
  const nz = a.z + dz * look;
  if (!nav.isWalkable(nx, nz) || !nav.lineWalkableXZ(nx, nz, wp.x, wp.z)) return false;
  out.x = dx;
  out.z = dz;
  return true;
}

/**
 * On the last leg of a plain move, within RETARGET_R of the end: when a friendly block stands on the
 * goal, take the nearest free spot beside it instead (the path's end and the order's target move there).
 */
export function freeGoal(world: World, q: number, sq: Squad, sc: SquadCombat): void {
  const b = boardOf(world);
  const k = q < b.item.length ? b.item[q]! : -1;
  if (k < 0 || b.sq[k] !== sq) return;
  const r = b.rooms[k]!;
  const o0 = sq.order;
  if (o0.kind !== 'move' || sc.combatPath || sq.path.length !== 1 || r.retargetT > 0) return;
  const wp = sq.path[0]!;
  const a = sq.anchor;
  if (Math.abs(wp.x - a.x) > RETARGET_R || Math.abs(wp.z - a.z) > RETARGET_R) return;
  r.retargetT = RETARGET_EVERY;
  const nav = world.map.nav;
  const c = Math.cos(o0.facing);
  const s = Math.sin(o0.facing);
  const cx = wp.x + r.cx * c + r.cz * s;
  const cz = wp.z - r.cx * s + r.cz * c;
  const nbuf = b.nbuf;
  const near = b.hash.query(cx, cz, Math.hypot(r.hw, r.hd) + b.maxR, nbuf);
  for (let i = 0; i < near; i++) {
    const o = nbuf[i]!;
    if (o === k || b.owner[o] !== b.owner[k] || (b.flags[o]! & STAND) === 0 || !mayPart(b, k, o, wp.x, wp.z)) continue;
    if (boxGap(cx, cz, c, s, r.hw, r.hd, b.tx[o]!, b.tz[o]!, b.c[o]!, b.s[o]!, b.hw[o]!, b.hd[o]!) > -SPREAD_MIN && sq.gun === null) continue;
    if (!freeSpot(b, k, o, wp.x, wp.z, c, s, a.x, a.z, nav, spot)) return;
    setAside(r, o0.target.x, o0.target.z, spot.x, spot.z);
    sq.path[0] = { x: spot.x, z: spot.z };
    o0.target = { x: spot.x, z: spot.z };
    return;
  }
}

/**
 * Round 16 (battleline): may an engaged squad's anchor creep (movement.ts) to (x, z)? Not when its block
 * would then lie deeper inside a friendly block than it does now: blocks that fight side by side keep
 * their own room instead of creeping into one heap round the enemy.
 */
export function creepClear(world: World, q: number, sq: Squad, x: number, z: number): boolean {
  const b = boardOf(world);
  const k = q < b.item.length ? b.item[q]! : -1;
  if (k < 0 || b.sq[k] !== sq) return true;
  const r = b.rooms[k]!;
  const c = b.c[k]!;
  const s = b.s[k]!;
  // Box centre after the step (the facing as at the start of the tick).
  const nx = x + r.cx * c + r.cz * s;
  const nz = z - r.cx * s + r.cz * c;
  const nbuf = b.nbuf;
  const near = b.hash.query(nx, nz, Math.hypot(r.hw, r.hd) + b.maxR, nbuf);
  for (let i = 0; i < near; i++) {
    const o = nbuf[i]!;
    if (o === k || b.owner[o] !== b.owner[k]) continue;
    const after = boxGap(nx, nz, c, s, r.hw, r.hd, b.bx[o]!, b.bz[o]!, b.c[o]!, b.s[o]!, b.hw[o]!, b.hd[o]!);
    if (after > -CREEP_OVERLAP) continue;
    const now = boxGap(b.bx[k]!, b.bz[k]!, c, s, r.hw, r.hd, b.bx[o]!, b.bz[o]!, b.c[o]!, b.s[o]!, b.hw[o]!, b.hd[o]!);
    if (after < now - 1e-3) return false;
  }
  return true;
}

/**
 * A squad standing (movement.ts, after the anchor branches): shuffle toward the free spot it picked,
 * keeping its facing, until there or anything else moves it.
 */
export function spreadStep(sq: Squad, m: SquadMotion, sc: SquadCombat, nav: NavGrid, dt: number): void {
  const r = rooms.get(sq);
  if (r === undefined || !r.spreadOn) return;
  if (sq.order !== r.spreadOrder || sq.path.length > 0 || m.group !== null || sq.engaged || sc.creep || sq.charging) {
    r.spreadOn = false;
    return;
  }
  const a = sq.anchor;
  const dx = r.spreadX - a.x;
  const dz = r.spreadZ - a.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  let terrain = nav.speedFactorAt(a.x, a.z);
  if (terrain <= 0) terrain = 0.5;
  const step = sq.type.walkSpeed * sq.speedMult * SPREAD_PACE * terrain * dt;
  if (step >= d) {
    a.x = r.spreadX;
    a.z = r.spreadZ;
    r.spreadOn = false;
  } else {
    const nx = a.x + (dx / d) * step;
    const nz = a.z + (dz / d) * step;
    if (!nav.isWalkable(nx, nz)) {
      r.spreadOn = false;
      return;
    }
    a.x = nx;
    a.z = nz;
  }
  sq.moving = true;
  m.settle = 0;
}

/**
 * End of a movement step: each block's anchor velocity over this tick, for the next look ahead. A jump
 * (an about-face moves the anchor a block depth in one tick) is capped at ROOM_VMAX, so one tick does not
 * blow up every look-ahead radius (maxV) or read as a block rushing at the others.
 */
export function endRooms(world: World, dt: number): void {
  const b = boardOf(world);
  const n = b.sq.length;
  for (let k = 0; k < n; k++) {
    const sq = b.sq[k]!;
    const r = b.rooms[k]!;
    let vx = (sq.anchor.x - b.ax[k]!) / dt;
    let vz = (sq.anchor.z - b.az[k]!) / dt;
    const v = Math.sqrt(vx * vx + vz * vz);
    if (v > ROOM_VMAX) {
      vx *= ROOM_VMAX / v;
      vz *= ROOM_VMAX / v;
    }
    r.vx = vx;
    r.vz = vz;
  }
}
