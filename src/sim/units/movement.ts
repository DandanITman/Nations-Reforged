// Squad and soldier movement (docs/TECH.md sections 9 and 15).
// Anchors follow their paths and wheel at a limited turn rate. Soldiers steer to their slots with
// feed-forward slot velocity, arrive, separation and an acceleration limit, and never step into a
// blocked nav cell. A soldier whose straight line to its slot is blocked follows a short local
// path around the obstacle (a few searches per tick at most).
// Combat changes who is steered where: duellists hold their duel spacing facing their foe, free men of a
// squad in contact walk to the enemy they picked (gang-up, play-test round 10),
// knocked-down and bracing soldiers stay put, engaged anchors creep toward the enemy, charges
// burst at chargeSpeed, men in a melee keep to walk speed, fatigue slows men down (round 13: hurt men do not limp), and guns
// limber when moving. Every squad always runs (TECH 32); Squad.speedMult (Forced March, TECH 24.3)
// scales run speed; a squad catching up with its march sprints (group.ts SPRINT). A Roman testudo (Squad.testudo, play-test round 8) moves at its formed pace. Squads sheltered in a Town
// Hall (Squad.garrison >= 0, the town bell) do not move: their men stay inside, out of the hash. Nor do
// squads climbing or standing on a wall (combat/wallMen.ts places their men).
// Squads keep out of each other's way as whole blocks (avoid.ts, play-test round 13): a walking squad
// side-steps, follows or waits for a friendly block ahead, and blocks standing on top of each other spread.
// The per-tick loops do not allocate, except when a detour path is planned.

import { angleDiff, smoothstep, turnToward, wrapAngle, type Vec2 } from '../../core/math';
import { RANGED } from '../../data/weapons';
import { chargeBoost } from '../abilities/hooks';
import { isManual } from '../armies/manual';
import { CREEP_SPEED, SWARM_MEN } from '../combat/constants';
import { placeOf, standOff } from '../combat/spots';
import { caught, combatStateOf, isBracing, isDown, squadCombatOf, type CombatState, type SquadCombat } from '../combat/state';
import { surroundSpot } from '../combat/surround';
import { offGround } from '../combat/wallMen';
import { testudoPace } from '../nations/cohortDrill';
import { lastStand } from '../nations/japan';
import { trotPace } from '../nations/onTheMove';
import { hillPace } from '../nations/warEdges';
import { isHeavy } from '../nav/heavy';
import type { NavGrid } from '../nav/NavGrid';
import type { Soldier, Squad } from '../types';
import type { World } from '../World';
import { foldSlot, rankCount, SPACING } from './formation';
import { followGroup, resetGroupBudget, SPRINT, stepGroup } from './group';
import { motionOf, syncLayout, type SquadMotion } from './motion';
import { assignSlots } from './slots';
import { avoidAhead, beginRooms, creepClear, endRooms, freeGoal, spreadStep, type Steer } from './avoid';
import { SpatialHash } from './spatialHash';
import { SQUARE_FACE_ANGLE } from './square';

const DEG = Math.PI / 180;
const TWO_PI = Math.PI * 2;
/** Anchor turn rates in radians per second. */
const WALK_TURN = 90 * DEG;
const RUN_TURN = 120 * DEG;
/** Crews can lay a cannon during setup. The heavier siege rigs turn more slowly. */
const GUN_TRAVERSE = 20 * DEG;
const FIELD_TRAVERSE = 54 * DEG;
/** The anchor slows from full speed at WHEEL_START of remaining turn to WHEEL_MIN at WHEEL_FULL. */
const WHEEL_START = 15 * DEG;
const WHEEL_FULL = 60 * DEG;
const WHEEL_MIN = 0.08;
/** Turns bigger than this are done as an about-face (rear rank leads) instead of a wheel. */
const ABOUT_FACE = 135 * DEG;
/** Soldiers slow down inside this distance of their slot. */
const ARRIVE_R = 1.5;
/** Soldier top speed relative to the squad speed, so they can catch up. */
const CATCH_UP = 1.35;
/** In a charge the ranks keep together: little catch-up headroom. */
const CHARGE_CATCH_UP = 1.1;
/** Separation distance: at least SEP_R, or both body radii times SEP_SCALE. */
const SEP_R = 0.7;
const SEP_SCALE = 1.15;
/** Separation push in m/s at full overlap. */
const SEP_GAIN = 1.6;
/** Round 16 (battleline): a man in a duel or walking to one keeps at least this from anyone (m), pushing this hard (m/s). */
const SEP_FIGHT = 0.9;
const SEP_FIGHT_GAIN = 3;
/** Soldier acceleration limit in m/s^2 (duellists stop harder). */
const ACCEL = 8;
const DUEL_ACCEL = 20;
/**
 * A man striking an enemy who fights someone else steps round to this angle off the enemy's facing
 * (play-test round 10, gang-up): past BEHIND_ANGLE, so his blows come from behind the shield.
 */
const FLANK_ANGLE = 100 * DEG;
/** Duellists shuffle to keep their spacing at this speed at most, and arrive inside DUEL_ARRIVE. */
const DUEL_SPEED = 1;
const DUEL_ARRIVE = 0.5;
const SOLDIER_TURN = 360 * DEG;
const FACE_VEL_SPEED = 0.3;
/** Shooters face their aim point while slower than this. */
const AIM_FACE_SPEED = 0.8;
/** Slow moves more than BACKSTEP_ANGLE away from the squad facing are shuffles: keep facing front. */
const BACKSTEP_SPEED = 0.8;
const BACKSTEP_ANGLE = 110 * DEG;
const SETTLE_DIST = 0.4;
const IDLE_SPEED = 0.25;
/** Give up waiting for stuck soldiers this long after the anchor finished. */
const SETTLE_TIMEOUT = 6;
/** Stop reporting `moving` this long after the anchor finished, even if someone still shuffles. */
const SETTLE_HARD_TIMEOUT = 20;
/** Search radius when a slot lands on a blocked cell. */
const SNAP_RADIUS = 6;
const HASH_CELL = 1.5;
/** Short moves can go straight unless they have to clear a cell corner. */
const DIRECT_DIST = 0.75;
/** A* nodes detour searches may expand per tick across the whole world (about 2 ms worst case). */
const DETOUR_BUDGET = 8000;
/** Do not start a detour search with less budget than this left; try next tick instead. */
const DETOUR_MIN_START = 1000;
/** Replan a detour when the slot drifts this far from its end, or when it gets this old. */
const DETOUR_REPLAN = 4;
const DETOUR_MAX_AGE = 3;
/** After a plan that gave nothing to follow, wait this long before searching again. */
const DETOUR_RETRY = 0.5;
/** A detour waypoint counts as reached inside this radius. */
const WAYPOINT_R = 0.8;

interface Ctx {
  hash: SpatialHash;
  /** Body radius per hash item. */
  rad: Float32Array;
  /** Owner per hash item (round 16: a fighter keeps SEP_FIGHT from friends only). */
  own: Int16Array;
  /** Largest body radius among living soldiers this tick. */
  maxR: number;
  nbuf: Int32Array;
  tmp: Vec2;
  goal: Vec2;
  /** Detour search nodes left this tick. */
  budget: number;
  motions: SquadMotion[];
  fights: SquadCombat[];
}

const contexts = new WeakMap<World, Ctx>();

function contextOf(world: World): Ctx {
  let ctx = contexts.get(world);
  if (ctx === undefined) {
    ctx = {
      hash: new SpatialHash(world.map.width, world.map.depth, HASH_CELL, 2048),
      rad: new Float32Array(2048),
      own: new Int16Array(2048),
      maxR: 0.3,
      nbuf: new Int32Array(64),
      tmp: { x: 0, z: 0 },
      goal: { x: 0, z: 0 },
      budget: DETOUR_BUDGET,
      motions: [],
      fights: [],
    };
    contexts.set(world, ctx);
  }
  return ctx;
}

/** Counts movement steps: a group's leader steps once per count (group.ts). */
let movementTick = 0;

/** A man's spot round the building his squad burns (combat/surround.ts), scratch. */
const ring = { x: 0, z: 0, f: 0 };

/** Soldiers moving faster than this share of the type's run speed count as running (sim gait). */
const RUN_GAIT_SHARE = 0.65;

/** Advance every squad's anchor along its path and steer its soldiers to their slots. */
export function stepMovement(world: World, dt: number): void {
  if (!(dt > 0)) return;
  const nav = world.map.nav;
  const ctx = contextOf(world);
  const cs = combatStateOf(world);
  const squads = world.squads;
  const motions = ctx.motions;
  const fights = ctx.fights;
  motions.length = squads.length;
  fights.length = squads.length;
  ctx.budget = DETOUR_BUDGET;

  // Snapshot living soldiers into the hash (start-of-tick positions for separation).
  const hash = ctx.hash;
  hash.clear();
  let maxR = 0;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const m = (motions[q] = motionOf(sq));
    if (m.navVersion !== nav.version) {
      // A footprint blocked or freed cells: detours planned against the old grid are stale.
      m.navVersion = nav.version;
      m.detour.fill(null);
      m.groupPath = null;
    }
    fights[q] = squadCombatOf(sq);
    if (sq.garrison >= 0 || offGround(sq)) continue;
    const soldiers = sq.soldiers;
    const r = sq.type.radius;
    for (let i = 0; i < soldiers.length; i++) {
      const so = soldiers[i]!;
      if (!so.alive) continue;
      const k = hash.insert(so.pos.x, so.pos.z);
      if (k >= ctx.rad.length) {
        const rad = new Float32Array(ctx.rad.length * 2);
        rad.set(ctx.rad);
        ctx.rad = rad;
        const own = new Int16Array(rad.length);
        own.set(ctx.own);
        ctx.own = own;
      }
      ctx.rad[k] = r;
      ctx.own[k] = sq.owner;
      if (r > maxR) maxR = r;
    }
  }
  ctx.maxR = maxR;
  // Blocks for squad avoidance (avoid.ts): snapshot before any anchor moves.
  beginRooms(world, motions, fights, dt);

  // Group marches (group.ts): each leader steps once, before any anchor moves.
  resetGroupBudget();
  const tick = ++movementTick;
  for (let q = 0; q < squads.length; q++) {
    const g = motions[q]!.group;
    if (g !== null) stepGroup(g, nav, dt, tick);
  }

  // Gates are open to their owner only: plan and steer each squad as its owner (TECH 23.3). Ditch
  // cells are closed to mounted, wheeled and crewed squads (play-test round 3).
  for (let q = 0; q < squads.length; q++) {
    if (squads[q]!.garrison >= 0 || offGround(squads[q]!)) continue;
    nav.mover = squads[q]!.owner;
    nav.heavy = isHeavy(squads[q]!.type);
    stepAnchor(world, q, squads[q]!, motions[q]!, fights[q]!, nav, dt);
  }
  endRooms(world, dt);
  let idx = 0;
  for (let q = 0; q < squads.length; q++) {
    if (squads[q]!.garrison >= 0 || offGround(squads[q]!)) continue;
    nav.mover = squads[q]!.owner;
    nav.heavy = isHeavy(squads[q]!.type);
    idx = stepSoldiers(world, squads[q]!, motions[q]!, fights[q]!, nav, dt, ctx, cs, idx);
  }
  nav.mover = -1;
  nav.heavy = false;
}

/**
 * A heavy squad near castle ditches (play-test round 3): once per waypoint (and nav version), check the
 * leg to it for ditch cells. A path planned as foot (an army route, say) that crosses a ditch is planned
 * again as heavy, so it goes round by a causeway. Steered with nav.heavy set.
 */
function heavyLeg(sq: Squad, m: SquadMotion, nav: NavGrid): void {
  const path = sq.path;
  const wp = path[0]!;
  if (wp.x === m.legX && wp.z === m.legZ && m.legVersion === nav.version) return;
  m.legX = wp.x;
  m.legZ = wp.z;
  m.legVersion = nav.version;
  const a = sq.anchor;
  if (nav.lineWalkableXZ(a.x, a.z, wp.x, wp.z)) return;
  // Planned again only when the ditch is what blocks the leg (open to foot), not a wall or a corner.
  nav.heavy = false;
  const foot = nav.lineWalkableXZ(a.x, a.z, wp.x, wp.z);
  nav.heavy = true;
  if (!foot) return;
  const end = path[path.length - 1]!;
  const again = nav.findPath(a, end);
  if (again === null || again.length === 0) return;
  sq.path = again;
  m.legX = again[0]!.x;
  m.legZ = again[0]!.z;
}

/** Depth of the block from front rank to rear rank in meters. */
function blockDepth(sq: Squad, m: SquadMotion): number {
  return (rankCount(Math.max(1, m.layoutCount), sq.files) - 1) * SPACING[sq.formation].rank * sq.type.spacing;
}

/** Turn the block around on the spot: the rear rank becomes the front rank. */
function aboutFace(sq: Squad, m: SquadMotion, depth: number): void {
  const f = sq.facing;
  sq.anchor.x -= Math.sin(f) * depth;
  sq.anchor.z -= Math.cos(f) * depth;
  sq.facing = wrapAngle(f + Math.PI);
  assignSlots(sq, sq.anchor.x, sq.anchor.z, sq.facing);
  m.jumped = true;
}

const steer: Steer = { x: 0, z: 0, scale: 1 };

function stepAnchor(world: World, q: number, sq: Squad, m: SquadMotion, sc: SquadCombat, nav: NavGrid, dt: number): void {
  const time = world.time;
  syncLayout(sq, m);
  m.prevFacing = sq.facing;
  const type = sq.type;
  const gun = sq.gun;
  const traverse = gun !== null && type.ranged && RANGED[type.ranged].projectile === 'roundshot' ? FIELD_TRAVERSE : GUN_TRAVERSE;
  // Movement precedes the first attack-move scan. Let a deployed piece see
  // a target it can already hit before a single tick of travel packs it up.
  if (gun?.deployed && type.ranged !== null && sq.order.kind === 'move' && sq.order.sweep && sc.retargetT <= 0 && sq.stance !== 'holdFire') return;
  let speed = type.runSpeed * sq.speedMult;
  // Charge! (abilities/hooks.ts, round 10b) adds to the burst.
  if (sq.charging && sc.burst) speed = type.chargeSpeed + chargeBoost(sq);
  else if (sq.testudo) speed *= testudoPace(sq);
  else if (m.sprintOrder === sq.order && !sq.engaged) speed *= SPRINT;
  speed *= sc.speedScale;
  // An army march leg keeps the pace of its slowest squad (group.ts setPace).
  if (m.paceOrder === sq.order && m.pace < speed) speed = m.pace;
  const turn = (gun === null ? RUN_TURN : WALK_TURN) * dt;
  if (m.group === null && sq.path.length > 0 && nav.heavy && nav.hasDitches) heavyLeg(sq, m, nav);
  const path = sq.path;
  const a = sq.anchor;
  const ax0 = a.x;
  const az0 = a.z;

  // Drop waypoints the anchor already stands on.
  while (path.length > 0 && Math.abs(path[0]!.x - a.x) + Math.abs(path[0]!.z - a.z) < 1e-4) path.shift();

  if (caught(sq, sc, time)) {
    // A retreat that pursuers caught (combat/pin.ts) stands and fights a moment, then runs on.
  } else if (m.group !== null) {
    // Marching in a formation: the slot leads (group.ts).
    followGroup(sq, m, nav, dt, speed, turn);
  } else if (path.length > 0) {
    // The last leg ends on a friendly block standing there: take a free spot beside it (avoid.ts).
    if (path.length === 1) freeGoal(world, q, sq, sc);
    const wp = path[0]!;
    let dx = wp.x - a.x;
    let dz = wp.z - a.z;
    let d = Math.sqrt(dx * dx + dz * dz);
    const want = Math.atan2(dx, dz);
    if (gun === null && Math.abs(angleDiff(sq.facing, want)) > ABOUT_FACE) {
      const depth = blockDepth(sq, m);
      // The rear rank must see the waypoint, or the anchor would cut through what the path avoids.
      const rx = a.x - Math.sin(sq.facing) * depth;
      const rz = a.z - Math.cos(sq.facing) * depth;
      if (d > depth + 1 && (depth <= 0 || nav.lineWalkableXZ(rx, rz, wp.x, wp.z))) {
        aboutFace(sq, m, depth);
        dx = wp.x - a.x;
        dz = wp.z - a.z;
        d = Math.sqrt(dx * dx + dz * dz);
      }
    }
    const legFacing = Math.atan2(dx, dz);
    sq.facing = turnToward(sq.facing, legFacing, turn);
    const remaining = Math.abs(angleDiff(sq.facing, legFacing));
    // Slow right down while wheeling so the block does not swing wide.
    const wheel = 1 - (1 - WHEEL_MIN) * smoothstep(WHEEL_START, WHEEL_FULL, remaining);
    let terrain = hillPace(sq, nav.speedFactorAt(a.x, a.z));
    if (terrain <= 0) terrain = 0.5;
    // Wait for soldiers that fall far behind (forests, bridges, crowding).
    const cohesion = m.lag > 3 ? Math.max(0.3, 1 - (m.lag - 3) / 6) : 1;
    let step = speed * terrain * wheel * cohesion * dt;
    if (path.length === 1 && !sq.charging) step *= Math.max(0.35, Math.min(1, d / 2));
    // A friendly block ahead (avoid.ts): side-step round it, follow it or wait for it to pass.
    // freeGoal can pick the very spot the squad stands on: it is there, and has no way to look (0 / 0).
    const there = d < 1e-4;
    let ux = there ? 0 : dx / d;
    let uz = there ? 0 : dz / d;
    let straight = true;
    if (step > 0 && !there && avoidAhead(world, q, sq, sc, nav, ux, uz, step / dt, step, wp, dt, steer)) {
      step *= steer.scale;
      if (steer.x !== ux || steer.z !== uz) {
        ux = steer.x;
        uz = steer.z;
        straight = false;
      }
    }
    if (there || (straight && step >= d)) {
      a.x = wp.x;
      a.z = wp.z;
      path.shift();
    } else {
      const s = Math.min(step, d);
      a.x += ux * s;
      a.z += uz * s;
    }
  } else if (sq.order.kind === 'move') {
    // At the last waypoint: turn to the ordered facing, then the order is done. With a Shift queue
    // waiting the squad skips the turn and goes on (units/queue.ts).
    const want = sq.order.facing;
    if (sq.queue.length > 0) sq.order = { kind: 'hold' };
    else if (Math.abs(angleDiff(sq.facing, want)) > ABOUT_FACE && gun === null) {
      sq.facing = wrapAngle(want);
      assignSlots(sq, a.x, a.z, sq.facing);
      m.jumped = true;
    } else {
      sq.facing = turnToward(sq.facing, want, (gun !== null ? traverse : WALK_TURN) * dt);
    }
    if (Math.abs(angleDiff(sq.facing, want)) < 1e-6) sq.order = { kind: 'hold' };
  } else if (sc.creep) {
    // Engaged: creep toward the enemy to keep the line in contact.
    const dx = sc.creepX - a.x;
    const dz = sc.creepZ - a.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d > 1e-3) {
      sq.facing = turnToward(sq.facing, Math.atan2(dx, dz), WALK_TURN * dt);
      const step = Math.min(d, CREEP_SPEED * sc.speedScale * dt);
      const nx = a.x + (dx / d) * step;
      const nz = a.z + (dz / d) * step;
      // Round 16 (battleline): not into a friendly block fighting beside it (avoid.ts creepClear).
      if (nav.isWalkable(nx, nz) && creepClear(world, q, sq, nx, nz)) {
        a.x = nx;
        a.z = nz;
      }
    }
  } else if (sc.wantFacing === sc.wantFacing && !m.layoutSquare) {
    // Standing and facing a target: guns traverse, a block turns (or about-faces for big turns). A hollow
    // square (round 10b) does not turn: it faces every way.
    const want = sc.wantFacing;
    if (gun === null && Math.abs(angleDiff(sq.facing, want)) > ABOUT_FACE) {
      aboutFace(sq, m, blockDepth(sq, m));
    } else {
      sq.facing = turnToward(sq.facing, want, (gun !== null ? traverse : WALK_TURN) * dt);
    }
  }
  // Standing on top of another block: shuffle to the free spot picked (avoid.ts).
  if (path.length === 0) spreadStep(sq, m, sc, nav, dt);

  if (gun !== null) {
    // The gun moves with the anchor; moving limbers it, standing still sets it up again.
    const moved = Math.abs(a.x - ax0) + Math.abs(a.z - az0) > 1e-6 || path.length > 0;
    gun.pos.x = a.x;
    gun.pos.z = a.z;
    gun.facing = sq.facing;
    const setup = type.ranged !== null ? RANGED[type.ranged].setup : 0;
    if (moved) {
      gun.deployed = false;
      gun.setupLeft = setup;
    } else if (!gun.deployed) {
      gun.setupLeft = Math.max(0, gun.setupLeft - dt);
      if (gun.setupLeft <= 0) gun.deployed = true;
    }
  }
}

/** Speed byte of a nav cell: 0 when blocked or off the grid, else 1..255. Integer arguments only. */
function cellSpeed(nav: NavGrid, cx: number, cz: number): number {
  return cx >= 0 && cz >= 0 && cx < nav.cols && cz < nav.rows ? nav.passSpeed(cz * nav.cols + cx) : 0;
}

/**
 * True when a soldier may step from cell (pcx, pcz) into cell (ncx, ncz) without entering a blocked
 * cell. The hot soldier loop works in integer cells so V8 does not box coordinates on calls.
 */
function canStepCells(nav: NavGrid, pcx: number, pcz: number, ncx: number, ncz: number): boolean {
  if (pcx === ncx && pcz === ncz) return true;
  // Already inside a blocked cell (spawned or pushed there): let it walk out.
  if (cellSpeed(nav, pcx, pcz) === 0) return true;
  if (cellSpeed(nav, ncx, ncz) === 0) return false;
  // No corner cutting between two blocked cells.
  if (pcx !== ncx && pcz !== ncz) return cellSpeed(nav, ncx, pcz) > 0 && cellSpeed(nav, pcx, ncz) > 0;
  return true;
}

/** True when every cell of the box (x0..x1, z0..z1) is walkable. */
function boxOpen(nav: NavGrid, x0: number, z0: number, x1: number, z1: number): boolean {
  for (let cz = z0; cz <= z1; cz++) {
    for (let cx = x0; cx <= x1; cx++) if (cellSpeed(nav, cx, cz) === 0) return false;
  }
  return true;
}

/**
 * A file can fall across a ridge or stream even though the anchor is on open ground.
 * Fold the slot toward the anchor at the first terrain barrier. Sample only obstructed
 * slots, in half-cell steps. Leave gates, walls and siege positioning to their own rules.
 */
function foldTerrain(nav: NavGrid, ax: number, az: number, tx: number, tz: number, out: Vec2): boolean {
  const dx = tx - ax;
  const dz = tz - az;
  const steps = Math.ceil(Math.hypot(dx, dz) * 2 / nav.cell);
  for (let i = 1; i <= steps; i++) {
    const cell = nav.cellAt(ax + dx * (i / steps), az + dz * (i / steps));
    if (cell < 0 || nav.terrainSpeed(cell) === 0) {
      out.x = ax + dx * ((i - 1) / steps);
      out.z = az + dz * ((i - 1) / steps);
      return nav.lineWalkableXZ(ax, az, out.x, out.z);
    }
    if (nav.passSpeed(cell) === 0) return false;
  }
  return false;
}

function stepSoldiers(
  world: World,
  sq: Squad,
  m: SquadMotion,
  sc: SquadCombat,
  nav: NavGrid,
  dt: number,
  ctx: Ctx,
  cs: CombatState,
  idx0: number,
): number {
  syncLayout(sq, m);
  const time = world.time;
  const soldiers = sq.soldiers;
  const type = sq.type;
  const charging = sq.charging;
  const mult = sq.speedMult;
  let base = type.runSpeed * mult;
  if (sq.engaged && !charging) base = type.walkSpeed * mult;
  if (charging && sc.burst) base = type.chargeSpeed + chargeBoost(sq);
  else if (sq.testudo && !sq.engaged) base = Math.min(base, type.runSpeed * testudoPace(sq) * mult);
  // A member catching up with its march (group.ts setSprint): the men keep up with the sprinting anchor.
  else if (m.sprintOrder === sq.order && !sq.engaged) base *= SPRINT;
  // A paced leg (army march, patrol walk): men keep near that pace instead of running to their slots.
  if (m.paceOrder === sq.order && m.pace < base) base = m.pace;
  // Yabusame (round 10b, sim/nations/onTheMove.ts): riders keep to a trot with a target in reach.
  const trot = trotPace(world, sq);
  if (trot < 1 && !charging) base = Math.min(base, type.runSpeed * trot * mult);
  // Bushido (round 10b, sim/nations/japan.ts): a last stand does not slow with fatigue.
  const calm = lastStand(world, sq);
  const catchUp = base * (charging ? CHARGE_CATCH_UP : CATCH_UP);
  const runGait = type.runSpeed * RUN_GAIT_SHARE * mult;
  const myR = type.radius;
  const f = sq.facing;
  const c = Math.cos(f);
  const s = Math.sin(f);
  const ax = sq.anchor.x;
  const az = sq.anchor.z;
  // Slot velocity = anchor velocity + angular velocity x offset (skipped after a jump).
  let avx = 0;
  let avz = 0;
  let w = 0;
  if (!m.jumped) {
    avx = (ax - sq.prevAnchor.x) / dt;
    avz = (az - sq.prevAnchor.z) / dt;
    w = angleDiff(m.prevFacing, f) / dt;
  }
  const hash = ctx.hash;
  const hx = hash.xs;
  const hz = hash.zs;
  const invCell = hash.invCell;
  const rad = ctx.rad;
  const nbuf = ctx.nbuf;
  const tmp = ctx.tmp;
  const ox = m.ox;
  const oz = m.oz;
  const vxs = m.vx;
  const vzs = m.vz;
  const sepQuery = Math.max(SEP_R, (myR + ctx.maxR) * SEP_SCALE);
  const navInv = 1 / nav.cell;
  const aimX = cs.aimX;
  const aimZ = cs.aimZ;
  const square = m.layoutSquare;
  // Keep a direct formation on the leader's side of a wall, including while
  // settling after the move. Leave assault and garrison positions to the army.
  const directMarch =
    sq.type.role === 'military' &&
    (sq.order.kind === 'move' || sq.order.kind === 'hold') &&
    (m.group !== null || (sq.army < 0 ? sq.manualAt >= 0 : isManual(world, sq)));
  const fold = directMarch ? foldSlot : foldTerrain;

  let idx = idx0;
  let errSum = 0;
  let steered = 0;
  let settled = true;
  let slow = true;

  for (let i = 0; i < soldiers.length; i++) {
    const so: Soldier = soldiers[i]!;
    if (!so.alive) continue;
    const self = idx++;
    const px = so.pos.x;
    const pz = so.pos.z;

    // Knocked flat: lies still until it gets up.
    if (isDown(so, time)) {
      vxs[i] = 0;
      vzs[i] = 0;
      so.speed = 0;
      so.gait = 'idle';
      continue;
    }

    const fit = calm ? 1 : 1 - 0.3 * so.fatigue;
    const foe = so.foe !== -1 ? world.soldier(so.foe) : undefined;
    const duel = foe !== undefined && foe.alive;
    const bracing = !duel && isBracing(so, time);
    // Gang-up (play-test round 10, combat/melee.ts): a free man walks to the enemy he picked.
    const seekId = duel || bracing ? -1 : cs.seek[so.id]!;
    const pick = seekId !== -1 ? world.soldier(seekId) : undefined;
    const seeking = pick !== undefined && pick.alive;
    const other = duel ? foe! : seeking ? pick! : undefined;
    const pcx = Math.floor(px * navInv);
    const pcz = Math.floor(pz * navInv);
    let terrain = hillPace(sq, cellSpeed(nav, pcx, pcz) / 255);
    if (terrain <= 0) terrain = 1;
    // A ladder is a foot-only passage owned by one player. Slow the actual crossing,
    // without biasing the route planner away from a newly opened wall.
    if (nav.hasDitches && nav.hasDitch(pcz * nav.cols + pcx) && nav.gateOwner(pcz * nav.cols + pcx) === sq.owner) terrain *= 0.45;

    let dvx = 0;
    let dvz = 0;
    let maxSp: number;
    let accel = ACCEL;
    let faceWant = f;
    let faceFixed = false;
    let tx = px;
    let tz = pz;
    let det: Vec2[] | null = null;

    if (other !== undefined) {
      // Hold the duel spacing, facing the foe; a seeker walks up to that spacing from his pick.
      const fsq = world.squadOfSoldier(other.id)!;
      const want = standOff(sq, fsq);
      let ex = px - other.pos.x;
      let ez = pz - other.pos.z;
      let e = Math.sqrt(ex * ex + ez * ez);
      if (e < 1e-6) {
        const ang = self * 2.399963;
        ex = Math.sin(ang);
        ez = Math.cos(ang);
        e = 1;
      }
      // Round 16 (battleline, combat/spots.ts): the place he took there (a free flank, a spot round a
      // lone man); face to face with a foe who fights him.
      const place = other.foe === so.id ? Number.NaN : placeOf(world, so.id);
      if (place === place) {
        const fa = other.facing + place;
        ex = Math.sin(fa);
        ez = Math.cos(fa);
        e = 1;
      } else if (other.foe !== -1 && other.foe !== so.id && fsq.type.mount !== 'horse' && fsq.type.mount !== 'chariot') {
        // Gang-up: he fights another man, so go round to his flank (the shield and parry face his foe).
        // A rider wheels his horse and keeps everyone in front: no flank to get round to.
        const bearing = Math.atan2(ex, ez);
        const side = angleDiff(other.facing, bearing) < 0 ? -1 : 1;
        const fa = other.facing + side * FLANK_ANGLE;
        ex = Math.sin(fa);
        ez = Math.cos(fa);
        e = 1;
      }
      tx = other.pos.x + (ex / e) * want;
      tz = other.pos.z + (ez / e) * want;
      maxSp = (duel ? DUEL_SPEED : catchUp) * fit * terrain;
      const dx = tx - px;
      const dz = tz - pz;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d > 1e-6) {
        const k = (maxSp * (d < DUEL_ARRIVE ? d / DUEL_ARRIVE : 1)) / d;
        dvx = dx * k;
        dvz = dz * k;
      }
      accel = DUEL_ACCEL;
      faceWant = Math.atan2(other.pos.x - px, other.pos.z - pz);
      faceFixed = true;
    } else if (bracing) {
      // Spear set: stand fast, facing the front.
      maxSp = 0;
      accel = DUEL_ACCEL;
      faceFixed = true;
    } else {
      const slot = so.slot;
      const lx = ox[slot] ?? 0;
      const lz = oz[slot] ?? 0;
      let rox = lx * c + lz * s;
      let roz = -lx * s + lz * c;
      // Round 14 (surround, combat/surround.ts): a man at the building his squad burns takes his own spot round it.
      const ringed = surroundSpot(sq, i, ring);
      if (ringed) {
        rox = ring.x - ax;
        roz = ring.z - az;
        faceWant = ring.f;
      }
      tx = ax + rox;
      tz = az + roz;
      // England's hollow square (round 10b, units/square.ts): each man looks out from his face.
      if (square && !ringed) faceWant = f + SQUARE_FACE_ANGLE[m.face[slot]! & 3]!;
      const slotBlocked = cellSpeed(nav, Math.floor(tx * navInv), Math.floor(tz * navInv)) === 0;
      if (slotBlocked && nav.nearestWalkableInto(tx, tz, SNAP_RADIUS, tmp)) {
        tx = tmp.x;
        tz = tmp.z;
      }
      let dx = tx - px;
      let dz = tz - pz;
      let d = Math.sqrt(dx * dx + dz * dz);
      maxSp = catchUp * terrain * fit;

      // Is the straight line to the slot blocked? A short line whose cell box is all open is clear
      // (every cell it touches lies in the box); only longer or obstructed lines need the ray test.
      let blocked = false;
      const tcx = Math.floor(tx * navInv);
      const tcz = Math.floor(tz * navInv);
      // Even a sub-step gap can span a sealed diagonal between two blocked cells.
      const diagonal = pcx !== tcx && pcz !== tcz;
      if (d > DIRECT_DIST || (diagonal && (directMarch || (cellSpeed(nav, pcx, tcz) === 0 && cellSpeed(nav, tcx, pcz) === 0)))) {
        const x0 = pcx < tcx ? pcx : tcx;
        const x1 = pcx < tcx ? tcx : pcx;
        const z0 = pcz < tcz ? pcz : tcz;
        const z1 = pcz < tcz ? tcz : pcz;
        const short = x1 - x0 <= 2 && z1 - z0 <= 2;
        blocked = !(short && boxOpen(nav, x0, z0, x1, z1)) && !nav.lineWalkableXZ(px, pz, tx, tz);
      }
      if (blocked && !ringed && !sq.engaged && fold(nav, ax, az, tx, tz, tmp)) {
        tx = tmp.x;
        tz = tmp.z;
        dx = tx - px;
        dz = tz - pz;
        d = Math.sqrt(dx * dx + dz * dz);
        blocked = (directMarch || d > DIRECT_DIST) && !nav.lineWalkableXZ(px, pz, tx, tz);
      }
      // Blocked: follow (or plan) a local detour to the slot. An empty detour marks a plan that
      // gave nothing to follow; it waits DETOUR_RETRY before searching again.
      if (blocked) {
        det = m.detour[i] ?? null;
        if (det !== null) {
          const age = (m.detourAge[i] = m.detourAge[i]! + dt);
          const end = det[det.length - 1];
          const stale =
            end === undefined
              ? age > DETOUR_RETRY
              : age > DETOUR_MAX_AGE || (end.x - tx) ** 2 + (end.z - tz) ** 2 > DETOUR_REPLAN * DETOUR_REPLAN;
          if (stale) det = null;
        }
        let fresh = false;
        if (det === null && ctx.budget >= DETOUR_MIN_START) {
          ctx.goal.x = tx;
          ctx.goal.z = tz;
          det = nav.findPathLimited(so.pos, ctx.goal, ctx.budget) ?? [];
          ctx.budget -= 1 + nav.lastExpanded;
          m.detourAge[i] = 0;
          fresh = true;
        }
        if (det !== null && det.length > 0) {
          while (det.length > 0) {
            const wx = det[0]!.x - px;
            const wz = det[0]!.z - pz;
            if (wx * wx + wz * wz > WAYPOINT_R * WAYPOINT_R) break;
            // Round the corner before skipping the waypoint that clears it.
            if ((directMarch || d <= DIRECT_DIST) && det[1] && !nav.lineWalkable(so.pos, det[1])) break;
            det.shift();
          }
          // A finished detour may replan at once; a fresh one that was already done waits.
          if (det.length === 0 && !fresh) det = null;
        }
        m.detour[i] = det;
        if (det !== null && det.length === 0) det = null;
      } else if (m.detour[i] != null) {
        m.detour[i] = null;
      }

      // Desired velocity: follow the slot and close the gap (arrive), or head for the next detour
      // waypoint at full speed.
      if (det !== null) {
        const wx = det[0]!.x - px;
        const wz = det[0]!.z - pz;
        const wl = Math.sqrt(wx * wx + wz * wz);
        dvx = wl > 1e-6 ? (wx / wl) * maxSp : 0;
        dvz = wl > 1e-6 ? (wz / wl) * maxSp : 0;
      } else {
        dvx = ringed ? 0 : avx + w * roz;
        dvz = ringed ? 0 : avz - w * rox;
        if (d > 1e-6) {
          const k = (maxSp * (d < ARRIVE_R ? d / ARRIVE_R : 1)) / d;
          dvx += dx * k;
          dvz += dz * k;
        }
      }
    }

    // Keep apart from neighbours (wider for horses). Round 16 (battleline): a man in a fight keeps arm's
    // length (SEP_FIGHT) from his friends and pushes harder, so a melee reads as men side by side, not a
    // heap (from the enemy the duel spacing keeps him; a harder push there keeps blows out of reach). Not
    // round a remnant of SWARM_MEN or fewer (the swarm, round 15): that ring is packed on purpose; nor in a
    // Hollow Square, whose faces hold their slots; nor riders (their bodies keep them apart already).
    const fighting = other !== undefined && !square && type.mount === 'none' && squadCombatOf(world.squadOfSoldier(other.id)!).alive > SWARM_MEN;
    const sq2 = fighting ? Math.max(sepQuery, SEP_FIGHT) : sepQuery;
    const own = ctx.own;
    const owner = sq.owner;
    const near = hash.queryCells(
      Math.floor((px - sq2) * invCell),
      Math.floor((pz - sq2) * invCell),
      Math.floor((px + sq2) * invCell),
      Math.floor((pz + sq2) * invCell),
      nbuf,
    );
    for (let k = 0; k < near; k++) {
      const j = nbuf[k]!;
      if (j === self) continue;
      const ex = px - hx[j]!;
      const ez = pz - hz[j]!;
      const e2 = ex * ex + ez * ez;
      const friend = fighting && own[j] === owner;
      const sepGain = friend ? SEP_FIGHT_GAIN : SEP_GAIN;
      const sr = Math.max(friend ? SEP_FIGHT : SEP_R, (myR + rad[j]!) * SEP_SCALE);
      if (e2 >= sr * sr) continue;
      if (e2 < 1e-8) {
        // Exactly on top of each other: push apart in a fixed per-soldier direction.
        const ang = self * 2.399963;
        dvx += Math.sin(ang) * sepGain;
        dvz += Math.cos(ang) * sepGain;
        continue;
      }
      const e = Math.sqrt(e2);
      const push = (sepGain * (sr - e)) / (sr * e);
      dvx += ex * push;
      dvz += ez * push;
    }
    const cap = Math.max(maxSp, bracing ? 0.4 : DUEL_SPEED * 0.5);
    const dv = Math.sqrt(dvx * dvx + dvz * dvz);
    if (dv > cap) {
      dvx *= cap / dv;
      dvz *= cap / dv;
    }

    // Acceleration limit.
    let vx = vxs[i]!;
    let vz = vzs[i]!;
    let ux = dvx - vx;
    let uz = dvz - vz;
    const du = Math.sqrt(ux * ux + uz * uz);
    const maxDu = accel * dt;
    if (du > maxDu) {
      ux *= maxDu / du;
      uz *= maxDu / du;
    }
    vx += ux;
    vz += uz;

    // Integrate, sliding along an axis rather than entering a blocked cell.
    let nx = px + vx * dt;
    let nz = pz + vz * dt;
    const ncx = Math.floor(nx * navInv);
    const ncz = Math.floor(nz * navInv);
    if (!canStepCells(nav, pcx, pcz, ncx, ncz)) {
      if (canStepCells(nav, pcx, pcz, ncx, pcz)) nz = pz;
      else if (canStepCells(nav, pcx, pcz, pcx, ncz)) nx = px;
      else {
        nx = px;
        nz = pz;
      }
    }
    const mx = nx - px;
    const mz = nz - pz;
    const moved = Math.sqrt(mx * mx + mz * mz);
    so.pos.x = nx;
    so.pos.z = nz;
    vxs[i] = mx / dt;
    vzs[i] = mz / dt;
    const spd = moved / dt;
    so.speed = spd;
    so.stride += moved;
    so.gait = spd < IDLE_SPEED ? 'idle' : spd > runGait ? 'run' : 'walk';

    // Face the foe in a duel; else where we walk; when settled (or shuffling backward slowly) face
    // the squad's front, or the aim point while shooting.
    let want = faceWant;
    if (!faceFixed) {
      if (spd > FACE_VEL_SPEED) {
        const vf = Math.atan2(mx, mz);
        let back = vf - f;
        back -= TWO_PI * Math.floor((back + Math.PI) / TWO_PI);
        if (spd >= BACKSTEP_SPEED || Math.abs(back) < BACKSTEP_ANGLE) want = vf;
      }
      if ((so.action === 'aim' || so.action === 'fire') && spd < AIM_FACE_SPEED) {
        const ix = aimX[so.id]!;
        if (ix === ix) want = Math.atan2(ix - nx, aimZ[so.id]! - nz);
      }
    }
    // turnToward written out (angles wrapped with plain arithmetic), so the hot loop makes no call.
    let turnBy = want - so.facing;
    turnBy -= TWO_PI * Math.floor((turnBy + Math.PI) / TWO_PI);
    const maxTurn = SOLDIER_TURN * dt;
    let nf = turnBy > maxTurn ? so.facing + maxTurn : turnBy < -maxTurn ? so.facing - maxTurn : want;
    // Into (-PI, PI], like wrapAngle.
    nf -= TWO_PI * Math.ceil((nf - Math.PI) / TWO_PI);
    so.facing = nf;

    if (other !== undefined || bracing) continue;
    const ex = tx - nx;
    const ez = tz - nz;
    const err = Math.sqrt(ex * ex + ez * ez);
    errSum += err;
    steered++;
    if (err > SETTLE_DIST) settled = false;
    if (spd > IDLE_SPEED) slow = false;
  }

  m.lag = steered > 0 ? errSum / steered : 0;
  m.jumped = false;

  if (sq.moving) {
    const anchorDone = sq.path.length === 0 && sq.order.kind !== 'move' && !sc.creep;
    if (anchorDone) {
      m.settle += dt;
      if ((slow && (settled || m.settle > SETTLE_TIMEOUT)) || m.settle > SETTLE_HARD_TIMEOUT) sq.moving = false;
    } else {
      m.settle = 0;
    }
  }
  return idx;
}
