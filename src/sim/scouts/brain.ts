// The Auto Scout brain (docs/TECH.md section 32, scouts). A scout on Auto Scout rides to the nearest
// ground its player has not explored (a cell ahead counts nearer than one behind), explores known
// ruins it passes, runs from enemy soldiers and keeps out of the reach of seen Town Halls, towers and
// forts. Once all is explored it checks the ground not seen the longest. It drives the squad directly
// (orderMove, no command), so it runs the same while a replay rebuilds the world.

import type { Vec2 } from '../../core/math';
import { hostile } from '../cities/sides';
import { releaseCombat } from '../combat';
import { segDist2 } from '../combat/scan';
import { armedTower, structureWeapon } from '../combat/structureFire';
import { isHeavy } from '../nav/heavy';
import { NODE_LIMIT, type NavGrid } from '../nav/NavGrid';
import { autoExplore, dropTask, squadTask } from '../objectives';
import type { Squad } from '../types';
import { orderMove, orderStop, type MoveCommand } from '../units/orders';
import type { World } from '../World';
import { playerOf, recOf, scoutsOf, type PlayerScouts, type ScoutMode, type ScoutRec, type ScoutsState } from './state';
import {
  AVOID,
  DASH,
  DEEP,
  FLEE,
  FLEE_KEEP,
  FLEE_R,
  FORWARD,
  GIVE_UP,
  GRID,
  MIN_LEG,
  NEAR,
  PATHS_PER_TICK,
  PICKS_PER_TICK,
  RETRY,
  RUIN_REACH,
  RUIN_RETRY,
  RUIN_SAFE,
  SCARES,
  SHY_PAD,
  SHY_SLACK,
  SNAP,
  SPREAD,
  STALE_CAP,
  STALE_DIST,
  STALE_MIN,
  STALL,
  THINK,
} from './tuning';

/** Hostile buildings that shoot, kept away from once seen. */
const SHOOTERS: ReadonlySet<string> = new Set(['town_hall', 'tower', 'border_fort', 'river_fort', 'siege_fort']);
/** Ticks between refreshes of the danger list (sooner when what the player sees changed, but not under DANGER_MIN). */
const DANGER_MAX = 100;
const DANGER_MIN = 20;
/** Ticks between "last seen" refreshes of the grid. */
const SEEN_TICKS = 20;
/** Ticks between prunes of stale records. */
const PRUNE_TICKS = 100;

const goal: Vec2 = { x: 0, z: 0 };
const move: MoveCommand = { kind: 'move', squadIds: [0], target: goal, facing: null, frontage: null };
const one: Squad[] = [];

const dist = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);

/** Fan out to both sides of the escape line. At a cliff face the best ride may be parallel to it. */
const ESCAPE_TURNS = [0, 1, -1, 2, -2, 3, -3, 4, -4].map((k) => k * Math.PI / 8);

/** Pick a clear run before spending a path search. Try shorter legs in tight corners. */
function escapeGoal(nav: NavGrid, sq: Squad, ps: PlayerScouts, fx: number, fz: number): void {
  const { x, z } = sq.anchor;
  const away = Math.atan2(x - fx, z - fz);
  let best = -Infinity;
  // If there is no clear line, let the normal planner look for a way round the obstacle.
  goal.x = x + Math.sin(away) * FLEE;
  goal.z = z + Math.cos(away) * FLEE;
  for (let len = FLEE; len >= nav.cell; len *= 0.5) {
    for (const turn of ESCAPE_TURNS) {
      const gx = x + Math.sin(away + turn) * len;
      const gz = z + Math.cos(away + turn) * len;
      if (!nav.lineWalkableXZ(x, z, gx, gz)) continue;
      // Keep clear of other visible threats too. Ties follow the fixed order above.
      let clearance = Infinity;
      for (let i = 0; i < ps.threats.length; i += 2) {
        clearance = Math.min(clearance, dist(gx, gz, ps.threats[i]!, ps.threats[i + 1]!) - FLEE_R);
      }
      for (let i = 0; i < ps.danger.length; i += 4) {
        clearance = Math.min(clearance, dist(gx, gz, ps.danger[i]!, ps.danger[i + 1]!) - ps.danger[i + 2]!);
      }
      if (clearance <= best) continue;
      best = clearance;
      goal.x = gx;
      goal.z = gz;
    }
    if (best >= 0) break;
  }
}

/** One sim tick: each scout on Auto Scout thinks once a second (out of turn when it asked to). */
export function stepScouts(world: World, dt: number): void {
  const st = scoutsOf(world);
  st.picksLeft = PICKS_PER_TICK;
  st.pathsLeft = PATHS_PER_TICK;
  const tick = world.tick;
  const n = Math.max(1, Math.round(THINK / dt));
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (!sq.autoScout || sq.destroyed) continue;
    if (sq.type.role !== 'scout') {
      sq.autoScout = false;
      st.recs.delete(sq.id);
      continue;
    }
    playerOf(st, world, sq.owner).liveTick = tick;
    if (sq.garrison >= 0 || sq.retreating) continue;
    const r = recOf(st, sq);
    if (r.now || (sq.id + tick) % n === 0) think(world, st, sq, r);
  }
  if (tick % SEEN_TICKS === 0) {
    for (let p = 0; p < st.players.length; p++) {
      const ps = st.players[p];
      if (ps !== undefined && ps.liveTick === tick) refreshSeen(world, ps, p);
    }
  }
  if (tick % PRUNE_TICKS === 0) {
    for (const id of st.recs.keys()) {
      const sq = world.getSquad(id);
      if (sq === undefined || sq.destroyed || !sq.autoScout) st.recs.delete(id);
    }
  }
}

function think(world: World, st: ScoutsState, sq: Squad, r: ScoutRec): void {
  r.now = false;
  const p = sq.owner;
  const ps = playerOf(st, world, p);
  sense(world, ps, p);
  const time = world.time;
  const ax = sq.anchor.x;
  const az = sq.anchor.z;

  // 1. Run from enemy soldiers close by, and out of the reach of seen shooters.
  let fx = 0;
  let fz = 0;
  let flee = false;
  // A Free City it only sees on the way may stand right on its road: then it is no longer brave.
  const brave = time < r.braveTo && !tooDeep(ps, sq);
  const k = brave ? -1 : nearestThreat(ps, ax, az, FLEE_R);
  if (k >= 0) {
    fx = ps.threats[k]!;
    fz = ps.threats[k + 1]!;
    flee = true;
  } else {
    const j = inDanger(ps, ax, az, SHY_SLACK, brave);
    if (j >= 0) {
      fx = ps.danger[j]!;
      fz = ps.danger[j + 1]!;
      flee = true;
    }
  }
  if (flee) {
    if (r.mode === 'flee' && time - r.at < FLEE_KEEP && sq.order.kind === 'move') return;
    // Guards or a Free City by the only way through kept it riding up and back for good.
    if (++r.scares >= SCARES) {
      r.scares = 0;
      r.braveTo = time + DASH;
      r.now = true;
      return;
    }
    if (r.mode === 'ruin') dropTask(world, sq.id);
    const nav = world.map.nav;
    nav.mover = p;
    nav.heavy = isHeavy(sq.type);
    escapeGoal(nav, sq, ps, fx, fz);
    nav.mover = -1;
    nav.heavy = false;
    drive(world, st, ps, sq, r, goal.x, goal.z, 'flee', -1);
    return;
  }

  // 2. Exploring ruins: stay on it until the task ends.
  if (r.mode === 'ruin') {
    const t = squadTask(world, sq.id);
    if (t !== null && t.kind === 'explore' && t.target === r.ruin) return;
    r.mode = 'none';
    r.ruin = -1;
  }

  // 3. Known safe ruins close by.
  if (pickRuin(world, st, ps, sq, r)) return;

  // 4. A long detour may initially lead away from a safe goal. Check the remaining
  // route, not elapsed travel time or straight-line distance to the other side.
  const vision = world.vision;
  if (r.mode === 'explore' || r.mode === 'refresh') {
    const age = time - r.at;
    const there = sq.order.kind !== 'move' && dist(ax, az, r.ex, r.ez) < NEAR;
    const seen = r.mode === 'explore' ? vision.explored(p, r.gx, r.gz) : vision.visible(p, r.gx, r.gz);
    const safe = inDanger(ps, r.gx, r.gz, 0) < 0 && (brave || nearestThreat(ps, r.gx, r.gz, AVOID) < 0);
    if (!seen && safe && sq.order.kind === 'move') {
      let left = 0;
      let prev = sq.anchor;
      for (const wp of sq.path) {
        left += dist(prev.x, prev.z, wp.x, wp.z);
        prev = wp;
      }
      if (left < r.remaining - 1) {
        r.remaining = left;
        r.progressAt = time;
      }
      if (time - r.progressAt < STALL) return;
    }
    if (seen) r.scares = 0;
    if (seen && age < MIN_LEG) return;
    if (!seen && (there || time - r.progressAt >= STALL) && r.cell >= 0) {
      if (r.mode === 'explore') ps.skip.add(r.cell);
      else ps.seenAt[r.cell] = time;
    }
  }

  // 5. A new goal: unexplored ground first, then ground not seen for a while.
  if (time < r.idleUntil) return;
  if (st.picksLeft <= 0 || st.pathsLeft <= 0) {
    r.now = true;
    return;
  }
  st.picksLeft--;
  // Match the path planner's layer. A walkable cell beyond a cliff or ditch can be
  // completely disconnected from the scout, even when it is the closest fog on the grid.
  const nav = world.map.nav;
  nav.mover = p;
  nav.heavy = isHeavy(sq.type);
  // A footprint may have just covered the anchor. Use the same start snap as findPath.
  const from = nav.nearestWalkableInto(ax, az, nav.cell * 4, goal) ? nav.cellAt(goal.x, goal.z) : -1;
  let mode: ScoutMode = 'explore';
  let cell = pickUnexplored(world, st, ps, sq, from, brave);
  if (cell < 0 && !brave) {
    // New ground lies only past a Free City or its guards: it rides through.
    cell = pickUnexplored(world, st, ps, sq, from, true);
    if (cell >= 0) r.braveTo = time + DASH;
  }
  if (cell < 0) {
    mode = 'refresh';
    cell = pickStale(world, st, ps, sq, from);
  }
  nav.mover = -1;
  nav.heavy = false;
  if (cell < 0) {
    r.mode = 'none';
    r.idleUntil = time + RETRY;
    return;
  }
  const gx = cell % ps.cols;
  const gz = (cell - gx) / ps.cols;
  drive(world, st, ps, sq, r, (gx + 0.5) * GRID, (gz + 0.5) * GRID, mode, cell);
}

/** Refresh the player's threat list (each tick a scout thinks) and danger list (when the fog changed). */
function sense(world: World, ps: PlayerScouts, p: number): void {
  const tick = world.tick;
  const vision = world.vision;
  if (ps.threatTick !== tick) {
    ps.threatTick = tick;
    const threats = ps.threats;
    threats.length = 0;
    const squads = world.squads;
    for (let i = 0; i < squads.length; i++) {
      const e = squads[i]!;
      if (e.destroyed || e.garrison >= 0 || e.type.role !== 'military' || !hostile(world, p, e.owner)) continue;
      if (!vision.squadVisible(p, e)) continue;
      threats.push(e.anchor.x, e.anchor.z);
    }
  }
  const ver = vision.version(p);
  const since = tick - ps.dangerTick;
  if (since >= DANGER_MAX || (ver !== ps.dangerVersion && since >= DANGER_MIN)) {
    ps.dangerTick = tick;
    ps.dangerVersion = ver;
    const danger = ps.danger;
    const before = danger.length;
    danger.length = 0;
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.state !== 'done' || !SHOOTERS.has(b.type) || !hostile(world, p, b.owner)) continue;
      if (b.type === 'tower' && !armedTower(b)) continue;
      if (!vision.buildingSeen(p, b)) continue;
      danger.push(b.x, b.z, structureWeapon(b).range + SHY_PAD, world.players[b.owner]?.neutral === true ? 1 : 0);
    }
    // One is gone: ways given up on may be open now.
    if (danger.length < before) ps.skip.clear();
  }
}

/** Mark every grid cell whose centre the player sees now as seen at this time. */
function refreshSeen(world: World, ps: PlayerScouts, p: number): void {
  const tick = world.tick;
  if (ps.seenTick === tick) return;
  ps.seenTick = tick;
  const vision = world.vision;
  const time = world.time;
  for (let gz = 0; gz < ps.rows; gz++) {
    for (let gx = 0; gx < ps.cols; gx++) {
      if (vision.visible(p, (gx + 0.5) * GRID, (gz + 0.5) * GRID)) ps.seenAt[gz * ps.cols + gx] = time;
    }
  }
}

/** Index (into ps.threats) of the nearest threat within r of (x, z), or -1. */
function nearestThreat(ps: PlayerScouts, x: number, z: number, r: number): number {
  const t = ps.threats;
  let best = -1;
  let bestD = r;
  for (let k = 0; k < t.length; k += 2) {
    const d = dist(t[k]!, t[k + 1]!, x, z);
    if (d <= bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}

/** Index (into ps.danger) of a shooter whose kept distance, less `slack`, (x, z) is inside, or -1; a `brave` scout does not mind neutral ones. */
function inDanger(ps: PlayerScouts, x: number, z: number, slack: number, brave = false): number {
  const g = ps.danger;
  for (let k = 0; k < g.length; k += 4) if (!(brave && g[k + 3] === 1) && dist(g[k]!, g[k + 1]!, x, z) < g[k + 2]! - slack) return k;
  return -1;
}

/** True when the straight ride from (ax, az) to (bx, bz) goes deep enough into a shooter's reach to make the scout run. */
function crossesDanger(ps: PlayerScouts, ax: number, az: number, bx: number, bz: number, brave = false, slack = SHY_SLACK): boolean {
  const g = ps.danger;
  for (let k = 0; k < g.length; k += 4) {
    if (!(brave && g[k + 3] === 1) && segDist2(g[k]!, g[k + 1]!, ax, az, bx, bz) < Math.max(0, g[k + 2]! - slack) ** 2) return true;
  }
  return false;
}

/** True when the road ahead goes right under a shooter's arrows. */
function tooDeep(ps: PlayerScouts, sq: Squad): boolean {
  let from = sq.anchor;
  for (const wp of sq.path) {
    if (crossesDanger(ps, from.x, from.z, wp.x, wp.z, false, DEEP)) return true;
    from = wp;
  }
  return false;
}

/** A goal for the scout at (x, z) is safe and away from the player's other auto scouts' goals. */
function goodSpot(st: ScoutsState, ps: PlayerScouts, sq: Squad, x: number, z: number, brave = false): boolean {
  if (inDanger(ps, x, z, 0) >= 0 || nearestThreat(ps, x, z, AVOID) >= 0) return false;
  if (crossesDanger(ps, sq.anchor.x, sq.anchor.z, x, z, brave)) return false;
  for (const [id, o] of st.recs) {
    if (id === sq.id || o.owner !== sq.owner || (o.mode !== 'explore' && o.mode !== 'refresh')) continue;
    if (dist(o.gx, o.gz, x, z) < SPREAD) return false;
  }
  return true;
}

/** Nearest unexplored walkable grid cell, a cell ahead counting nearer than one behind; -1 when none. */
function pickUnexplored(world: World, st: ScoutsState, ps: PlayerScouts, sq: Squad, from: number, brave: boolean): number {
  const vision = world.vision;
  const nav = world.map.nav;
  const p = sq.owner;
  const ax = sq.anchor.x;
  const az = sq.anchor.z;
  const fs = Math.sin(sq.facing);
  const fc = Math.cos(sq.facing);
  let best = Infinity;
  let found = -1;
  for (let gz = 0; gz < ps.rows; gz++) {
    for (let gx = 0; gx < ps.cols; gx++) {
      const i = gz * ps.cols + gx;
      const x = (gx + 0.5) * GRID;
      const z = (gz + 0.5) * GRID;
      if (ps.skip.has(i) || vision.explored(p, x, z) || !nav.isWalkable(x, z)) continue;
      const dx = x - ax;
      const dz = z - az;
      const d = Math.hypot(dx, dz);
      const cos = d > 1e-6 ? (dx * fs + dz * fc) / d : 0;
      const score = d * (1 - FORWARD * cos);
      if (score >= best || !nav.connected(from, nav.cellAt(x, z)) || !goodSpot(st, ps, sq, x, z, brave)) continue;
      best = score;
      found = i;
    }
  }
  return found;
}

/** All explored: the walkable cell not seen the longest (at least STALE_MIN), less a little for distance; -1 when none. */
function pickStale(world: World, st: ScoutsState, ps: PlayerScouts, sq: Squad, from: number): number {
  const p = sq.owner;
  refreshSeen(world, ps, p);
  const vision = world.vision;
  const nav = world.map.nav;
  const time = world.time;
  const ax = sq.anchor.x;
  const az = sq.anchor.z;
  let best = -Infinity;
  let found = -1;
  for (let gz = 0; gz < ps.rows; gz++) {
    for (let gx = 0; gx < ps.cols; gx++) {
      const i = gz * ps.cols + gx;
      const age = time - ps.seenAt[i]!;
      if (age < STALE_MIN || ps.skip.has(i)) continue;
      const x = (gx + 0.5) * GRID;
      const z = (gz + 0.5) * GRID;
      if (!vision.explored(p, x, z) || vision.visible(p, x, z) || !nav.isWalkable(x, z)) continue;
      const score = Math.min(age, STALE_CAP) - STALE_DIST * dist(ax, az, x, z);
      if (score <= best || !nav.connected(from, nav.cellAt(x, z)) || !goodSpot(st, ps, sq, x, z)) continue;
      best = score;
      found = i;
    }
  }
  return found;
}

/** Send the scout to the nearest known safe unexplored ruins within RUIN_REACH; true when sent. */
function pickRuin(world: World, st: ScoutsState, ps: PlayerScouts, sq: Squad, r: ScoutRec): boolean {
  const p = sq.owner;
  const time = world.time;
  const ax = sq.anchor.x;
  const az = sq.anchor.z;
  const list = world.objectives;
  let best: (typeof list)[number] | undefined;
  let bestD = RUIN_REACH;
  for (let i = 0; i < list.length; i++) {
    const o = list[i]!;
    if (o.kind !== 'ruins' || o.used) continue;
    const d = dist(ax, az, o.x, o.z);
    if (d > bestD || time - (ps.ruinAt.get(o.id) ?? -Infinity) < RUIN_RETRY) continue;
    if (!world.vision.explored(p, o.x, o.z)) continue;
    if (nearestThreat(ps, o.x, o.z, RUIN_SAFE) >= 0 || inDanger(ps, o.x, o.z, 0) >= 0 || crossesDanger(ps, ax, az, o.x, o.z)) continue;
    let taken = false;
    for (const [id, other] of st.recs) if (id !== sq.id && other.owner === p && other.mode === 'ruin' && other.ruin === o.id) taken = true;
    if (taken) continue;
    best = o;
    bestD = d;
  }
  if (best === undefined || !autoExplore(world, sq, best.id)) return false;
  ps.ruinAt.set(best.id, time);
  r.mode = 'ruin';
  r.ruin = best.id;
  r.cell = -1;
  r.at = time;
  r.gx = r.ex = best.x;
  r.gz = r.ez = best.z;
  return true;
}

/**
 * Ride for (x, z) at once. A complete path search that ends far short of an explore or refresh goal
 * means its cell cannot be reached: the cell is given up and the scout picks again.
 */
function drive(world: World, st: ScoutsState, ps: PlayerScouts, sq: Squad, r: ScoutRec, x: number, z: number, mode: ScoutMode, cell: number): void {
  st.pathsLeft--;
  const nav = world.map.nav;
  const time = world.time;
  r.mode = mode;
  r.gx = x;
  r.gz = z;
  r.cell = cell;
  r.at = time;
  r.remaining = Infinity;
  r.progressAt = time;
  r.ruin = -1;
  nav.mover = sq.owner;
  nav.heavy = isHeavy(sq.type);
  const ok = nav.nearestWalkableInto(x, z, SNAP, goal);
  nav.mover = -1;
  nav.heavy = false;
  if (!ok) {
    if (cell >= 0) ps.skip.add(cell);
    r.mode = 'none';
    r.now = mode !== 'flee';
    return;
  }
  move.squadIds[0] = sq.id;
  one[0] = sq;
  releaseCombat(world, one);
  orderMove(nav, one, move);
  one.length = 0;
  if (sq.order.kind !== 'move') {
    // No way anywhere from here: wait a while before trying again.
    r.ex = sq.anchor.x;
    r.ez = sq.anchor.z;
    r.mode = 'none';
    r.idleUntil = time + RETRY;
    return;
  }
  r.ex = sq.order.target.x;
  r.ez = sq.order.target.z;
  const shut = cell >= 0 && time < r.braveTo && tooDeep(ps, sq);
  if (shut || (cell >= 0 && dist(r.ex, r.ez, x, z) > GIVE_UP && nav.lastExpanded <= NODE_LIMIT)) {
    if (shut) orderStop(sq);
    ps.skip.add(cell);
    r.mode = 'none';
    r.now = true;
  }
}
