// Man the walls (docs/TECH.md section 33.x, play-test round 3): archers, crossbows and gunners
// (ranged foot squads) on a city's finished wall pieces. Defend City sends them up
// (armies/orders/city.ts), and so does a right click on an own wall piece (the 'manWall' command).
// A squad walks to the inside foot of its piece, climbs for WALL_MEN.climb seconds and stands in a
// line along the wall top; men beyond the piece's room spill onto the nearest pieces of the same
// ring. Up there it is out of movement and the nav grid: this module places its men each tick (the
// anchor stays on the walkable foot point, so any new order plans from there). They shoot farther and
// a little better from the height (ranged.ts, targeting.ts), launch from the wall top, have
// WALL_MEN.health times their usual HP (health.ts), and fight in
// melee or take a charge only from enemies who came over by ladder or stand inside the ring. Any new
// order takes the squad down; a razed piece drops its men to the ground, some hurt. Play-test round 6:
// the men stand on the wall walk of their piece's form (data/wallWalk.ts: its height and stand line, as
// the fort kit draws it), not on its top; wallLift is that height (shots leave and strike there) and the
// render stands them on the drawn walk (wallPieceOf). The range bonus still counts the wall's full height.
// State lives in WeakMaps (not saved: saves replay the commands). Deterministic: world.rng only. The
// per-tick step does not allocate.

import type { Vec2 } from '../../core/math';
import { WALL_MEN } from '../../data/armies';
import { baseHp } from '../../data/counters';
import { wallFormOf, wallWalkOf, type WallWalk } from '../../data/wallWalk';
import { pointInRect } from '../cities/geometry';
import { allied } from '../cities/sides';
import { cityInside, insideAt, type Inside } from '../forts/inside';
import { greatWallOf, GREAT_WALL_STYLE } from '../forts/greatWall';
import { alongMarch, intact, marchSoldier, wallMarch, type WallMarch } from '../forts/wallMarch';
import type { Building, Soldier, Squad, SquadOrder } from '../types';
import { aliveCount } from '../units/formation';
import { motionOf } from '../units/motion';
import { moveSquadTo } from '../units/orders';
import type { World } from '../World';
import { killMen, struck, takeHp } from './damage';
import { siegeStateOf } from './siegeState';
import { combatStateOf, squadCombatOf } from './state';
import { structureTop } from './structureHits';

/** Walking to the foot, climbing, or up on the wall. */
export type WallPhase = 'walk' | 'climb' | 'up';

/** One squad's wall post. */
interface WallMan {
  sq: Squad;
  /** City whose walls it mans. */
  city: number;
  /** Sent by its army's Defend City, or by hand (the 'manWall' command). */
  by: 'army' | 'hand';
  phase: WallPhase;
  /** The pieces it stands on, its own piece first. */
  pieces: Building[];
  /** Inward unit vector of each piece (toward the inside of the ring). */
  nx: number[];
  nz: number[];
  /** The walkable point at the inside foot of its own piece (also the anchor while up). */
  footX: number;
  footZ: number;
  /** Facing out over the wall. */
  out: number;
  /** Wall top height (m), for the range bonus. */
  height: number;
  /** Wall walk height (m) the men stand at, and per piece the stand line's offset inward from its axis (m). */
  walkY: number;
  walkIn: number[];
  /** Seconds climbed, and how long the climb takes (longer when a man starts far behind). */
  t: number;
  climbDur: number;
  /** Up on the wall and walking the wall walk to new spots (shiftPost, play-test round 8): seconds walked and the walk's length. */
  glideT: number;
  glideDur: number;
  march?: WallMarch;
  /** The order it holds: any other order takes it down. */
  order: SquadOrder;
  /** Per soldier (indexed like sq.soldiers): spot on the wall top, its piece (-1: none), climb start. */
  px: Float32Array;
  pz: Float32Array;
  pk: Int16Array;
  fx: Float32Array;
  fz: Float32Array;
  /** sq.soldiers.length when the spots were laid out. */
  laid: number;
  /** Height of the men above the ground now and last tick (render interpolates). */
  lift: number;
  prevLift: number;
  /** The ground inside the city's rings when it went up (read-only), or null. */
  inside: Inside | null;
}

interface WallState {
  list: WallMan[];
  /** Posts in the 'up' phase. */
  up: number;
}

const states = new WeakMap<World, WallState>();
const posts = new WeakMap<Squad, WallMan>();
// A guest only needs the height and piece under each soldier, not a second movement planner.
interface WallPose {
  lift: number;
  prevLift: number;
  walkY: number;
  up: boolean;
  underfoot: (Building | null)[];
}
const replicaPosts = new WeakMap<Squad, WallPose>();

export function setReplicaWallPose(sq: Squad, pose: WallPose | null): void {
  if (pose) replicaPosts.set(sq, pose);
  else replicaPosts.delete(sq);
}
const tmp: Vec2 = { x: 0, z: 0 };

function stateOf(world: World): WallState {
  let s = states.get(world);
  if (s === undefined) {
    s = { list: [], up: 0 };
    states.set(world, s);
  }
  return s;
}

// ---- Queries ----

/** True for a ranged foot squad: archers, crossbows, gunners (armies/ctx.ts roleOf 'ranged'). */
export function wallShooter(sq: Squad): boolean {
  const t = sq.type;
  return (
    t.special !== 'general' &&
    t.special !== 'engineer' &&
    t.gun === null &&
    t.role === 'military' &&
    t.mount !== 'horse' &&
    t.mount !== 'chariot' &&
    t.ranged !== null
  );
}

/** Regular foot regiments can use the Great Wall as a road. Keep city walls and army
 * auto-posting on their original ranged-foot rule. */
export function wallTroop(sq: Squad, b: Building): boolean {
  if (b.fort?.greatWall === undefined) return wallShooter(sq);
  const t = sq.type;
  return t.role === 'military' && t.mount === 'none' && t.gun === null && t.special === null &&
    (t.line === 'spear' || t.line === 'shock' || t.ranged !== null);
}

/** A finished wall piece of a ring that men can stand on (towers and gates are not stood on). */
export const standable = (b: Building): boolean => b.type === 'wall' && b.fort !== null && b.state === 'done';

/** Why `sq` cannot man wall piece `id` (a short reason for a toast), or null when it can. */
export function wallRefusal(world: World, sq: Squad, id: number): string | null {
  const b = world.getBuilding(id);
  if (b === undefined || b.state === 'razed') return 'That wall is gone';
  if (b.type !== 'wall' || b.fort === null) return 'Only wall pieces can be manned';
  if (!allied(world, sq.owner, b.owner)) return 'That is not your wall';
  if (b.state !== 'done') return 'That wall is not finished';
  if (!wallTroop(sq, b)) return b.fort.greatWall !== undefined
    ? 'Only melee and ranged infantry can patrol the Great Wall'
    : 'Only archers, crossbows and gunners man walls';
  if (sq.destroyed || sq.retreating || sq.garrison >= 0) return 'That squad cannot climb now';
  return null;
}

/** The squad's wall phase, or null when it has no wall post. */
export function wallPhase(sq: Squad): WallPhase | null {
  return posts.get(sq)?.phase ?? null;
}

/** City whose walls the squad is posted to, or -1. */
export function wallCity(sq: Squad): number {
  return posts.get(sq)?.city ?? -1;
}

/** True while the squad climbs or stands on a wall: movement leaves it alone. */
export function offGround(sq: Squad): boolean {
  const m = posts.get(sq);
  return m !== undefined && m.phase !== 'walk';
}

/** True while the squad stands on a wall top. */
export function onWall(sq: Squad): boolean {
  return posts.get(sq)?.phase === 'up' || replicaPosts.get(sq)?.up === true;
}

/** Height of the squad's men above the ground (0 on the ground; the wall walk up there), `alpha` of the way from last tick to this one. */
export function wallLift(sq: Squad, alpha = 1): number {
  const m = posts.get(sq) ?? replicaPosts.get(sq);
  if (m === undefined) return 0;
  return m.prevLift + (m.lift - m.prevLift) * alpha;
}

/**
 * The wall walk of wall piece `b` into `out`: standing height above the wall's foot and the stand line
 * across it (+z toward the piece's outer side), for the form its owner's nation builds in its era.
 */
export function wallWalk(world: World, b: Building, out: WallWalk = { y: 0, z: 0 }): WallWalk {
  const f = b.fort;
  // The walkway passes through gatehouses and beacons beneath their roofs.
  const H = f?.greatWall !== undefined ? GREAT_WALL_STYLE.wallHeight : f !== null && f.height > 0 ? f.height : structureTop(b);
  let nation = world.players[0]?.nation ?? 'england';
  for (let i = 0; i < world.players.length; i++) if (world.players[i]!.id === b.owner) nation = world.players[i]!.nation;
  const era = f !== null && f.era >= 1 ? f.era : 1;
  wallWalkOf(wallFormOf(nation, era), H, b.d, out);
  // Never above the piece's top, never sunk into the ground.
  out.y = Math.max(0.3, Math.min(H, out.y));
  return out;
}

/**
 * The wall piece soldier `i` (an index into sq.soldiers) of a squad on a wall stands on, or null: on the
 * ground, still climbing, or not laid out. The render stands him on that piece's drawn walk.
 */
export function wallPieceOf(sq: Squad, i: number): Building | null {
  const m = posts.get(sq);
  if (m === undefined) return replicaPosts.get(sq)?.underfoot[i] ?? null;
  if (m.phase === 'walk' || i >= m.laid) return null;
  if (m.march) return m.march.underfoot[i] ?? m.march.piece;
  const k = m.pk[i]!;
  return k >= 0 ? m.pieces[k]! : null;
}

/** Wall walk height (m) the squad's men stand at once up on their wall, or 0 without a post. */
export function wallWalkHeight(sq: Squad): number {
  return posts.get(sq)?.walkY ?? replicaPosts.get(sq)?.walkY ?? 0;
}

/** Range multiplier of a squad on a wall: 1 + WALL_MEN.rangePerMeter per meter of height, capped. 1 on the ground. */
export function wallRangeMult(sq: Squad): number {
  const m = posts.get(sq);
  if (m === undefined || m.phase !== 'up') return 1;
  return 1 + Math.min(WALL_MEN.rangeMax, WALL_MEN.rangePerMeter * m.height);
}

/** Hit chance multiplier of a squad on a wall (WALL_MEN.aim), 1 on the ground. */
export function wallAim(sq: Squad): number {
  return onWall(sq) ? WALL_MEN.aim : 1;
}

/** True when any piece of `b` is someone's post (other than `except`'s). */
export function pieceTaken(world: World, b: Building, except: Squad | null = null): boolean {
  const st = states.get(world);
  if (st === undefined) return false;
  for (let i = 0; i < st.list.length; i++) {
    const m = st.list[i]!;
    if (m.sq !== except && m.pieces.includes(b)) return true;
  }
  return false;
}

/** The squad on the wall when the post is up, else null. */
const upPost = (sq: Squad): WallMan | null => {
  const m = posts.get(sq);
  return m !== undefined && m.phase === 'up' ? m : null;
};

/** True when ground soldier `g` came over the walls of post `m`: inside the ring, or on a laddered piece. */
function cameOver(world: World, m: WallMan, g: Soldier): boolean {
  if (m.inside !== null && insideAt(m.inside, g.pos.x, g.pos.z)) return true;
  const ladders = siegeStateOf(world).ladders;
  for (let i = 0; i < ladders.length; i++) {
    const b = ladders[i]!.building;
    if (b.state !== 'razed' && pointInRect(g.pos.x, g.pos.z, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, WALL_MEN.ladderPad)) return true;
  }
  return false;
}

/**
 * True when soldiers `a` (of `asq`) and `b` (of `bsq`) cannot reach each other in melee or a charge:
 * one stands on a wall and the other is on the ground and did not come over (by ladder, or inside the ring).
 */
export function wallApart(world: World, asq: Squad, a: Soldier, bsq: Squad, b: Soldier): boolean {
  const st = states.get(world);
  if (st === undefined || st.up === 0) return false;
  const ma = upPost(asq);
  const mb = upPost(bsq);
  if ((ma === null) === (mb === null)) return false;
  return ma !== null ? !cameOver(world, ma, b) : !cameOver(world, mb!, a);
}

// ---- Posting ----

/** Men a piece holds in one line along its top. */
function room(b: Building): number {
  const half = Math.max(0.05, b.w * 0.5 - WALL_MEN.end);
  return Math.max(1, Math.floor((2 * half) / WALL_MEN.spacing) + 1);
}

/** Inward unit vector of piece `b` into `out`: the side of it inside the ring (else toward (cx, cz)). */
function inwardOf(inside: Inside | null, b: Building, cx: number, cz: number, out: Vec2): void {
  const fx = Math.sin(b.rot);
  const fz = Math.cos(b.rot);
  if (inside !== null) {
    const r = b.d * 0.5 + 2;
    const front = insideAt(inside, b.x + fx * r, b.z + fz * r);
    const back = insideAt(inside, b.x - fx * r, b.z - fz * r);
    if (front !== back) {
      out.x = front ? fx : -fx;
      out.z = front ? fz : -fz;
      return;
    }
  }
  const k = b.fort?.greatWall !== undefined || fx * (cx - b.x) + fz * (cz - b.z) >= 0 ? 1 : -1;
  out.x = fx * k;
  out.z = fz * k;
}

/**
 * The pieces a squad of `need` men stands on: `main`, then the nearest finished wall pieces of the same
 * ring that are nobody's post, until they hold everyone (men beyond that stand in a second line).
 */
function choosePieces(world: World, sq: Squad, main: Building, need: number): Building[] {
  const out = [main];
  let held = room(main);
  if (held >= need || main.fort === null || main.fort.greatWall !== undefined) return out;
  const ring = main.fort.ring;
  const near: Building[] = [];
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b === main || b.city !== main.city || !standable(b) || b.fort!.ring !== ring) continue;
    if (!allied(world, sq.owner, b.owner) || pieceTaken(world, b, sq)) continue;
    near.push(b);
  }
  near.sort((p, q) => Math.hypot(p.x - main.x, p.z - main.z) - Math.hypot(q.x - main.x, q.z - main.z) || p.id - q.id);
  for (let i = 0; i < near.length && held < need; i++) {
    out.push(near[i]!);
    held += room(near[i]!);
  }
  return out;
}

/**
 * Post `sq` to wall piece `main`: it walks to the piece's inside foot and climbs (at once when it already
 * stands there). An older post of the squad ends first. Returns false when it cannot get there.
 * Callers check wallRefusal and release the squad's fight first.
 */
export function startManning(world: World, sq: Squad, main: Building, by: 'army' | 'hand'): boolean {
  const old = posts.get(sq);
  if (old !== undefined) leaveWall(world, sq);
  const st = stateOf(world);
  const city = world.getCity(main.city);
  const inside = city !== undefined ? cityInside(world, city) : null;
  const hall = city !== undefined ? world.getBuilding(city.townHall) : undefined;
  const cx = hall !== undefined ? hall.x : city !== undefined ? city.x : main.x;
  const cz = hall !== undefined ? hall.z : city !== undefined ? city.z : main.z;
  const pieces = choosePieces(world, sq, main, aliveCount(sq));
  const nx: number[] = [];
  const nz: number[] = [];
  const walkIn: number[] = [];
  const walk: WallWalk = { y: 0, z: 0 };
  for (let k = 0; k < pieces.length; k++) {
    inwardOf(inside, pieces[k]!, cx, cz, tmp);
    nx.push(tmp.x);
    nz.push(tmp.z);
    walkIn.push(-wallWalk(world, pieces[k]!, walk).z);
  }
  wallWalk(world, main, walk);
  const off = main.d * 0.5 + WALL_MEN.foot;
  let footX = main.x + nx[0]! * off;
  let footZ = main.z + nz[0]! * off;
  const nav = world.map.nav;
  nav.mover = sq.owner;
  if (!nav.isWalkable(footX, footZ) && nav.nearestWalkableInto(footX, footZ, 8, tmp)) {
    footX = tmp.x;
    footZ = tmp.z;
  }
  nav.mover = -1;
  const n = sq.soldiers.length;
  const m: WallMan = {
    sq,
    city: main.city,
    by,
    phase: 'walk',
    pieces,
    nx,
    nz,
    footX,
    footZ,
    out: Math.atan2(-nx[0]!, -nz[0]!),
    height: main.fort !== null && main.fort.height > 0 ? main.fort.height : structureTop(main),
    walkY: walk.y,
    walkIn,
    t: 0,
    climbDur: WALL_MEN.climb,
    glideT: 0,
    glideDur: 0,
    order: sq.order,
    px: new Float32Array(n),
    pz: new Float32Array(n),
    pk: new Int16Array(n),
    fx: new Float32Array(n),
    fz: new Float32Array(n),
    laid: -1,
    lift: 0,
    prevLift: 0,
    inside,
  };
  const there = Math.hypot(sq.anchor.x - footX, sq.anchor.z - footZ) <= WALL_MEN.arrive;
  if (!(there && sq.order.kind === 'hold' && sq.path.length === 0)) {
    if (!moveSquadTo(nav, sq, { x: footX, z: footZ }, m.out, sq.files, null)) return false;
    m.order = sq.order;
  }
  st.list.push(m);
  posts.set(sq, m);
  if (m.order.kind === 'hold') startClimb(world, m);
  return true;
}

/** Hand order (the 'manWall' command): each squad takes the clicked piece, or the nearest free piece of its ring. */
export function orderManWall(world: World, squads: readonly Squad[], id: number): void {
  const b = world.getBuilding(id);
  if (b === undefined) return;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (wallRefusal(world, sq, id) !== null) continue;
    let main = b;
    if (pieceTaken(world, b, sq)) {
      let best = Infinity;
      const list = world.buildings;
      for (let k = 0; k < list.length; k++) {
        const o = list[k]!;
        if (o.city !== b.city || !standable(o) || o.fort!.ring !== b.fort!.ring || !allied(world, sq.owner, o.owner)) continue;
        if (pieceTaken(world, o, sq)) continue;
        const d = Math.hypot(o.x - b.x, o.z - b.z);
        if (d < best) {
          best = d;
          main = o;
        }
      }
    }
    sq.queue.length = 0;
    const post = wallPiece(sq);
    if (post?.fort?.greatWall !== undefined && post.fort.ring === main.fort?.ring) {
      if (post !== main && !shiftPost(world, sq, main))
        world.events.push({ kind: 'refused', owner: sq.owner, reason: 'Finish transit or repair the broken Great Wall' }, world.tick);
      continue;
    }
    startManning(world, sq, main, 'hand');
  }
}

/** Pace of a squad walking along the wall walk to new spots (m/s). */
const GLIDE_SPEED = 1.3;
/** Pace of the climb for a man who starts far behind (m/s). */
const CLIMB_SPEED = 5;

/** The piece a squad up on a wall holds (its own piece, not the ones its men spill onto), or null. */
export function wallPiece(sq: Squad): Building | null {
  const m = posts.get(sq);
  return m !== undefined && m.phase === 'up' ? m.pieces[0]! : null;
}

/**
 * A squad up on a wall moves along the wall walk to piece `main` of the same ring (Defend City's wall
 * men shift now and then in peace, play-test round 8): its men walk there up on the walk, at a walk,
 * and stay up the whole way. False (nothing changes) when it is not up, or `main` is not a free
 * finished piece of its own ring and side.
 */
export function shiftPost(world: World, sq: Squad, main: Building): boolean {
  const m = posts.get(sq);
  if (m === undefined || m.phase !== 'up' || m.glideT < m.glideDur) return false;
  const old = m.pieces[0]!;
  if (main === old || !standable(main) || main.city !== old.city || main.fort!.ring !== old.fort!.ring) return false;
  if (!allied(world, sq.owner, main.owner) || pieceTaken(world, main, sq)) return false;
  if (old.fort!.greatWall !== undefined) {
    const route = wallMarch(world, old, main);
    if (!route) return false;
    m.march = route;
  }
  const city = world.getCity(main.city);
  const hall = city !== undefined ? world.getBuilding(city.townHall) : undefined;
  const cx = hall !== undefined ? hall.x : city !== undefined ? city.x : main.x;
  const cz = hall !== undefined ? hall.z : city !== undefined ? city.z : main.z;
  const pieces = choosePieces(world, sq, main, aliveCount(sq));
  const walk: WallWalk = { y: 0, z: 0 };
  m.nx.length = 0;
  m.nz.length = 0;
  m.walkIn.length = 0;
  for (let k = 0; k < pieces.length; k++) {
    inwardOf(m.inside, pieces[k]!, cx, cz, tmp);
    m.nx.push(tmp.x);
    m.nz.push(tmp.z);
    m.walkIn.push(-wallWalk(world, pieces[k]!, walk).z);
  }
  m.pieces = pieces;
  const off = main.d * 0.5 + WALL_MEN.foot;
  let footX = main.x + m.nx[0]! * off;
  let footZ = main.z + m.nz[0]! * off;
  const nav = world.map.nav;
  nav.mover = sq.owner;
  if (!nav.isWalkable(footX, footZ) && nav.nearestWalkableInto(footX, footZ, 8, tmp)) {
    footX = tmp.x;
    footZ = tmp.z;
  }
  nav.mover = -1;
  m.footX = footX;
  m.footZ = footZ;
  m.out = Math.atan2(-m.nx[0]!, -m.nz[0]!);
  m.height = main.fort !== null && main.fort.height > 0 ? main.fort.height : structureTop(main);
  // The men start from where they stand; the walk lasts as long as the farthest one needs.
  const soldiers = sq.soldiers;
  if (m.fx.length < soldiers.length) {
    m.fx = new Float32Array(soldiers.length);
    m.fz = new Float32Array(soldiers.length);
  }
  for (let i = 0; i < soldiers.length; i++) {
    m.fx[i] = soldiers[i]!.pos.x;
    m.fz[i] = soldiers[i]!.pos.z;
  }
  layout(m);
  let far = 0;
  for (let i = 0; i < soldiers.length; i++) {
    if (soldiers[i]!.alive) far = Math.max(far, Math.hypot(m.px[i]! - m.fx[i]!, m.pz[i]! - m.fz[i]!));
  }
  m.glideT = 0;
  m.glideDur = m.march ? m.march.distance / (2 * GLIDE_SPEED) : Math.max(WALL_MEN.climb, far / GLIDE_SPEED);
  m.walkY = wallWalk(world, main, walk).y;
  m.lift = m.walkY;
  if (!m.march) {
    sq.anchor.x = footX;
    sq.anchor.z = footZ;
  }
  return true;
}

/** An alarm can draw nearby idle wall crews or all connected crews. Never redirect troops already in transit. */
export function answerBeacon(world: World, beacon: Building): void {
  const link = beacon.fort?.greatWall;
  const project = greatWallOf(world, beacon.owner);
  const posts = states.get(world)?.list;
  if (!project || link === undefined || !posts || project.response === 'hold') return;
  const chain = project.pieces;
  const candidates: Building[] = [];
  for (const dir of [-1, 1]) {
    for (let i = link + dir; i >= 0 && i < chain.length; i += dir) {
      const b = chain[i]!;
      if (Math.abs(i - link) > 6 || !intact(world, chain, i, i, beacon.owner)) break;
      if (standable(b) && !pieceTaken(world, b)) candidates.push(b);
    }
  }
  candidates.sort((a, b) => Math.abs(a.fort!.greatWall! - link) - Math.abs(b.fort!.greatWall! - link));
  for (const m of posts) {
    if (!candidates.length) break;
    const post = m.pieces[0]!;
    const index = post.fort?.greatWall;
    if (m.sq.owner !== beacon.owner || index === undefined || m.phase !== 'up' || m.march || m.sq.engaged || m.sq.target >= 0) continue;
    const gap = Math.abs(index - link);
    if (gap <= 3 || (project.response === 'local' && gap > 18)) continue;
    const target = candidates[0]!;
    if (Math.abs(target.fort!.greatWall! - link) < gap && shiftPost(world, m.sq, target)) candidates.shift();
  }
}

/** Lay out the spots on the wall top: a line along each piece in turn, then further lines inward. */
function layout(m: WallMan): void {
  const sq = m.sq;
  const n = sq.soldiers.length;
  if (m.px.length < n) {
    const grow = (a: Float32Array): Float32Array => {
      const b = new Float32Array(n);
      b.set(a);
      return b;
    };
    m.px = grow(m.px);
    m.pz = grow(m.pz);
    m.fx = grow(m.fx);
    m.fz = grow(m.fz);
    m.pk = new Int16Array(n);
  }
  let left = aliveCount(sq);
  let k = 0;
  let j = 0;
  let row = 0;
  let nb = Math.min(room(m.pieces[0]!), left);
  for (let i = 0; i < n; i++) {
    const so = sq.soldiers[i]!;
    if (!so.alive) {
      m.pk[i] = -1;
      m.px[i] = so.pos.x;
      m.pz[i] = so.pos.z;
      continue;
    }
    const b = m.pieces[k]!;
    const half = Math.max(0.05, b.w * 0.5 - WALL_MEN.end);
    const t = -half + ((j + 0.5) * 2 * half) / nb;
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const r = m.walkIn[k]! + row * WALL_MEN.row;
    m.px[i] = b.x + t * c + m.nx[k]! * r;
    m.pz[i] = b.z - t * s + m.nz[k]! * r;
    m.pk[i] = k;
    left--;
    if (++j >= nb) {
      j = 0;
      if (++k >= m.pieces.length) {
        k = 0;
        row++;
      }
      nb = Math.max(1, Math.min(room(m.pieces[k]!), left));
    }
  }
  m.laid = n;
}

/**
 * The squad's roll changed. Losses: the men left keep their places. New men: everyone walks along the wall
 * to his new place (a new man starts at his own). They all jumped there in one tick before.
 */
function relay(m: WallMan): void {
  const soldiers = m.sq.soldiers;
  const settled = m.phase === 'up' && !m.march && m.glideT >= m.glideDur;
  if (settled && soldiers.length < m.laid) {
    let j = 0;
    let i = 0;
    for (; i < soldiers.length; i++, j++) {
      const { pos } = soldiers[i]!;
      while (j < m.laid && (m.px[j] !== pos.x || m.pz[j] !== pos.z)) j++;
      if (j >= m.laid) break;
      m.px[i] = m.px[j]!;
      m.pz[i] = m.pz[j]!;
      m.pk[i] = m.pk[j]!;
    }
    if (i === soldiers.length) {
      m.laid = i;
      return;
    }
  }
  const had = m.laid;
  layout(m);
  if (m.march) return;
  const u = m.phase === 'climb' ? Math.min(1, m.t / m.climbDur) : 0;
  const e = u * u * (3 - 2 * u);
  let far = 0;
  for (let i = 0; i < soldiers.length; i++) {
    const { pos } = soldiers[i]!;
    const d = Math.hypot(m.px[i]! - pos.x, m.pz[i]! - pos.z);
    // A new man (last on the roll) comes up at his place.
    const joins = e > 0.98 || i >= had;
    m.fx[i] = joins ? m.px[i]! : (pos.x - m.px[i]! * e) / (1 - e);
    m.fz[i] = joins ? m.pz[i]! : (pos.z - m.pz[i]! * e) / (1 - e);
    if (!joins) far = Math.max(far, d);
  }
  if (m.phase !== 'up') return;
  m.glideT = 0;
  m.glideDur = far / GLIDE_SPEED;
}

/** The walk ended at the foot: hold, drop any fight and path, and start the climb from where the men stand. */
function startClimb(world: World, m: WallMan): void {
  const sq = m.sq;
  const cs = combatStateOf(world);
  const hold: SquadOrder = { kind: 'hold' };
  sq.order = hold;
  m.order = hold;
  if (sq.path.length > 0) sq.path = [];
  sq.queue.length = 0;
  sq.anchor.x = m.footX;
  sq.anchor.z = m.footZ;
  sq.facing = m.out;
  sq.moving = false;
  sq.charging = false;
  m.phase = 'climb';
  m.t = 0;
  layout(m);
  let far = 0;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    m.fx[i] = so.pos.x;
    m.fz[i] = so.pos.z;
    if (so.alive) far = Math.max(far, Math.hypot(m.px[i]! - so.pos.x, m.pz[i]! - so.pos.z));
    if (so.foe !== -1) {
      so.foe = -1;
      cs.strike[so.id] = 0;
    }
  }
  m.climbDur = Math.max(WALL_MEN.climb, far / CLIMB_SPEED);
}

/** Put the post's men on the ground at the inside foot of their pieces; the anchor at the foot point. */
function ground(world: World, m: WallMan): void {
  const sq = m.sq;
  const nav = world.map.nav;
  nav.mover = sq.owner;
  if (m.march && nav.nearestWalkableInto(m.march.x, m.march.z, 16, tmp)) {
    m.footX = tmp.x;
    m.footZ = tmp.z;
  }
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (!so.alive) continue;
    const k = i < m.laid ? m.pk[i]! : -1;
    let x = m.footX;
    let z = m.footZ;
    if (m.march) {
      const piece = m.march.underfoot[i] ?? m.march.piece;
      const off = piece.d * 0.5 + WALL_MEN.foot;
      x = so.pos.x + Math.sin(piece.rot) * off;
      z = so.pos.z + Math.cos(piece.rot) * off;
    } else if (k >= 0) {
      const b = m.pieces[k]!;
      const off = b.d * 0.5 + WALL_MEN.foot;
      x = m.px[i]! + m.nx[k]! * off;
      z = m.pz[i]! + m.nz[k]! * off;
    }
    if (!nav.isWalkable(x, z) && nav.nearestWalkableInto(x, z, 6, tmp)) {
      x = tmp.x;
      z = tmp.z;
    }
    so.pos.x = x;
    so.pos.z = z;
    so.speed = 0;
    so.gait = 'idle';
  }
  nav.mover = -1;
  sq.anchor.x = m.footX;
  sq.anchor.z = m.footZ;
  sq.moving = true;
  const mo = motionOf(sq);
  mo.vx.fill(0);
  mo.vz.fill(0);
  mo.jumped = true;
  mo.settle = 0;
}

/** End the post: off the list. */
function drop(world: World, m: WallMan): void {
  const st = stateOf(world);
  const i = st.list.indexOf(m);
  if (i >= 0) st.list.splice(i, 1);
  if (m.phase === 'up') st.up--;
  if (posts.get(m.sq) === m) posts.delete(m.sq);
}

/** The squad leaves its wall post (if any): men climbing or up come down to the foot. Its order is left alone. */
export function leaveWall(world: World, sq: Squad): void {
  const m = posts.get(sq);
  if (m === undefined) return;
  if (m.phase !== 'walk') ground(world, m);
  drop(world, m);
}

/**
 * The piece under some of the men was razed: all come down, and those on razed pieces are hurt. Round
 * 13b (siegetune): no roll; the squad's HP pool takes, for each man on a razed piece, what the old roll
 * took on average (WALL_MEN.fallKill of a man's HP, plus WALL_MEN.fallWound of half of it), and the men
 * nearest the piece die when it breaks a chunk.
 */
function fall(world: World, m: WallMan): void {
  const sq = m.sq;
  const cs = combatStateOf(world);
  const laid = m.laid;
  let fell = 0;
  let first: Soldier | null = null;
  let at: Building | null = null;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (!so.alive || i >= laid) continue;
    const k = m.pk[i]!;
    if (k < 0 || m.pieces[k]!.state !== 'razed') continue;
    fell++;
    if (first === null) {
      first = so;
      at = m.pieces[k]!;
    }
  }
  ground(world, m);
  drop(world, m);
  if (first === null || at === null) return;
  const killed = takeHp(world, sq, fell * (WALL_MEN.fallKill + 0.5 * WALL_MEN.fallWound) * baseHp(sq.type));
  if (killed > 0) killMen(world, cs, sq, killed, first, at.x, at.z, null, 'stone', at.x, at.z, 1);
  else struck(world, cs, first, sq, 'stone');
}

/** True while an army post's army still defends the post's city. */
function armyKeeps(world: World, m: WallMan): boolean {
  const sq = m.sq;
  const a = sq.army >= 0 ? world.getArmy(sq.army) : undefined;
  return a !== undefined && a.order.kind === 'defendCity' && a.order.city === m.city;
}

/** An army keeps a hand post on its own Defend City walls: it becomes an army post. */
export function adoptPost(sq: Squad): void {
  const m = posts.get(sq);
  if (m !== undefined) m.by = 'army';
}

/**
 * Wall posts each tick, before combat: walks that ended start their climb, climbs go on, men on the wall
 * stand at their spots facing their target. A new order, a retreat, the town bell or (army posts) an army
 * that no longer defends the city takes the squad down; a razed piece drops it.
 */
export function stepWallMen(world: World, dt: number): void {
  const st = states.get(world);
  if (st === undefined || st.list.length === 0) return;
  const list = st.list;
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (m === undefined) continue;
    const sq = m.sq;
    m.prevLift = m.lift;
    if (sq.destroyed || world.getSquad(sq.id) !== sq) {
      drop(world, m);
      continue;
    }
    if (sq.retreating || sq.garrison >= 0 || (m.by === 'army' && !armyKeeps(world, m))) {
      leaveWall(world, sq);
      continue;
    }
    let razed = false;
    let lost = false;
    for (let k = 0; k < m.pieces.length; k++) {
      const b = m.pieces[k]!;
      if (b.state === 'razed') razed = true;
      else if (b.state !== 'done' || world.getBuilding(b.id) !== b || !allied(world, sq.owner, b.owner)) lost = true;
    }
    if (m.phase === 'walk') {
      if (razed || lost) drop(world, m);
      else if (sq.order !== m.order) {
        const near = Math.hypot(sq.anchor.x - m.footX, sq.anchor.z - m.footZ) <= WALL_MEN.arrive;
        if (sq.order.kind === 'hold' && sq.path.length === 0 && near) startClimb(world, m);
        else drop(world, m);
      }
      continue;
    }
    if (m.march && !intact(world, m.march.path, m.march.link, m.march.path.length - 1, m.march.path[0]!.owner)) {
      // A remote break stops the column at its actual position, never at its ordered destination.
      leaveWall(world, sq);
      continue;
    }
    if (razed) {
      fall(world, m);
      continue;
    }
    if (lost || sq.order !== m.order) {
      leaveWall(world, sq);
      continue;
    }
    if (sq.soldiers.length !== m.laid) relay(m);
    const soldiers = sq.soldiers;
    if (m.phase === 'climb') {
      m.t += dt;
      const u = Math.min(1, m.t / m.climbDur);
      const e = u * u * (3 - 2 * u);
      for (let k = 0; k < soldiers.length; k++) {
        const so = soldiers[k]!;
        if (!so.alive) continue;
        const x = m.fx[k]! + (m.px[k]! - m.fx[k]!) * e;
        const z = m.fz[k]! + (m.pz[k]! - m.fz[k]!) * e;
        so.speed = Math.hypot(x - so.pos.x, z - so.pos.z) / dt;
        so.stride += so.speed * dt;
        so.gait = 'walk';
        so.pos.x = x;
        so.pos.z = z;
        so.facing = m.out;
      }
      m.lift = m.walkY * e;
      if (u >= 1) {
        m.phase = 'up';
        st.up++;
      }
    } else if (m.glideT < m.glideDur) {
      // Walking the wall walk to new spots (shiftPost): up the whole way, facing where they go.
      m.glideT += dt;
      const u = Math.min(1, m.glideT / m.glideDur);
      const route = m.march;
      if (route) alongMarch(route, u);
      for (let k = 0; k < soldiers.length; k++) {
        const so = soldiers[k]!;
        if (!so.alive) continue;
        if (route) marchSoldier(route, k, u, m.fx[k]!, m.fz[k]!, m.px[k]!, m.pz[k]!, tmp);
        const x = route ? tmp.x : m.fx[k]! + (m.px[k]! - m.fx[k]!) * u;
        const z = route ? tmp.z : m.fz[k]! + (m.pz[k]! - m.fz[k]!) * u;
        const step = Math.hypot(x - so.pos.x, z - so.pos.z);
        so.speed = step / dt;
        so.stride += step;
        so.gait = step > 1e-4 ? 'walk' : 'idle';
        if (step > 1e-4) so.facing = Math.atan2(x - so.pos.x, z - so.pos.z);
        else if (u >= 1) so.facing = m.out;
        so.pos.x = x;
        so.pos.z = z;
      }
      if (route) {
        sq.anchor.x = u >= 1 ? m.footX : route.x;
        sq.anchor.z = u >= 1 ? m.footZ : route.z;
        if (u >= 1) delete m.march;
      }
      m.lift = m.walkY;
    } else {
      const t = sq.target !== -1 ? world.getSquad(sq.target) : undefined;
      const tc = t !== undefined && !t.destroyed ? squadCombatOf(t) : null;
      for (let k = 0; k < soldiers.length; k++) {
        const so = soldiers[k]!;
        if (!so.alive) continue;
        const x = m.px[k]!;
        const z = m.pz[k]!;
        so.pos.x = x;
        so.pos.z = z;
        so.speed = 0;
        so.gait = 'idle';
        so.facing = tc !== null && tc.alive > 0 ? Math.atan2(tc.cx - x, tc.cz - z) : m.out;
      }
      m.lift = m.walkY;
    }
    // Out of movement: the anchor waits at the foot, no path, no combat steering.
    if (!m.march) {
      sq.anchor.x = m.footX;
      sq.anchor.z = m.footZ;
    }
    sq.moving = false;
    if (sq.path.length > 0) sq.path = [];
    const sc = squadCombatOf(sq);
    sc.combatPath = false;
    sc.fleeRun = false;
    sc.creep = false;
  }
}
