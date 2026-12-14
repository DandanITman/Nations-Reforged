// Men on walls as drawn (play-test round 6): the fort renderer tells the unit renderer and the
// selection rings where a wall piece's walk is drawn, so men posted on a wall (sim/combat/wallMen.ts)
// stand on the walk of the model, on its stand line, instead of inside the wall; and enemies who came
// over by ladder walk across the top of the laddered piece. Without a fort renderer (tests) the sim's
// walk height stands in. No allocations per call.

import { siegeStateOf } from '../../sim/combat/siegeState';
import { structureTop } from '../../sim/combat/structureHits';
import { wallLift, wallPieceOf, wallWalk, wallWalkHeight } from '../../sim/combat/wallMen';
import { surfaceAt } from '../../sim/map/heightfield';
import type { Building, Squad } from '../../sim/types';
import type { World } from '../../sim/World';

/** A point on a drawn wall walk, and the way down off its inner side. */
export interface WalkPoint {
  x: number;
  y: number;
  z: number;
  /** Unit vector toward the inside of the wall (the side the walk is reached from). */
  inX: number;
  inZ: number;
  /** Distance from the point to the wall's inner face (m). */
  off: number;
  /** Weight of the alternating hand and knee climb, zero on the walk or on the ground. */
  climb?: number;
}

/**
 * Where the walk of wall piece `b` is drawn at (x, z): on its stand line (`snap`) or right there across the
 * piece. False when the piece is not drawn as a standing wall.
 */
export type WalkProvider = (b: Building, x: number, z: number, snap: boolean, out: WalkPoint) => boolean;

const providers = new WeakMap<World, WalkProvider>();

/** The fort renderer of `world` provides the drawn walks. */
export function provideWallWalks(world: World, fn: WalkProvider): void {
  providers.set(world, fn);
}

/** A fort renderer is gone: its walks are no longer drawn (a newer one's stay). */
export function dropWallWalks(world: World, fn: WalkProvider): void {
  if (providers.get(world) === fn) providers.delete(world);
}

const simWalk = { y: 0, z: 0 };

/**
 * Where soldier `i` of squad `sq`, drawn at (x, z) on the ground, stands on a wall into `out`: on the drawn
 * walk of his piece while posted there (part way during the climb). False when he is on the ground.
 */
export function drawnOnWall(world: World, sq: Squad, i: number, x: number, z: number, alpha: number, out: WalkPoint): boolean {
  const b = wallPieceOf(sq, i);
  if (b === null) return false;
  const lift = wallLift(sq, alpha);
  if (lift <= 0) return false;
  const g = surfaceAt(world.map, x, z);
  const fn = providers.get(world);
  if (fn === undefined || !fn(b, x, z, true, out)) {
    out.x = x;
    out.z = z;
    out.y = g + wallWalk(world, b, simWalk).y;
    out.inX = 0;
    out.inZ = 0;
    out.off = 0;
  }
  // Climbing: part way from the foot.
  const full = wallWalkHeight(sq);
  const k = full > 0 ? Math.min(1, lift / full) : 1;
  if (k < 1) {
    out.x = x + (out.x - x) * k;
    out.z = z + (out.z - z) * k;
    out.y = g + (out.y - g) * k;
  }
  return true;
}

/**
 * Climb the sloping rails to the outside face, cross the walk and drop down the other side.
 * Compress the formation near the ladder and fan out again on landing. Keep the sim's
 * separate collision slots intact so a whole rank can pass without jamming at the foot.
 */
export function drawnOverLadder(world: World, x: number, z: number, out: WalkPoint, sq?: Squad, slot = 0): number {
  const g = surfaceAt(world.map, x, z);
  out.x = x;
  out.z = z;
  out.y = g;
  out.climb = 0;
  const ladders = siegeStateOf(world).ladders;
  if (ladders.length === 0) return g;
  const fn = providers.get(world);
  for (let i = 0; i < ladders.length; i++) {
    const l = ladders[i]!;
    const b = l.building;
    if (b.state === 'razed' || (sq && (l.owner !== sq.owner || sq === l.squad || sq.targetBuilding === b.id))) continue;
    const dx = x - b.x;
    const dz = z - b.z;
    const reach = (b.w + b.d) * 0.5 + 7;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const u = dx * c - dz * s;
    if (Math.abs(u) > b.w * 0.5 + 0.35) continue;
    // Work in wall space, positive depth toward the crew. The paid ladder pivots 1.5 m
    // ahead of its carriage (ramModels.ts). Improvised ladders lean from ground level.
    const fx = l.fx - b.x;
    const fz = l.fz - b.z;
    const front = fx * s + fz * c;
    const side = front >= 0 ? 1 : -1;
    const half = b.d * 0.5;
    const depth = side * (dx * s + dz * c);
    const paid = l.squad.gun !== null;
    const run = paid ? Math.max(1, Math.abs(front) - half - 1.5) : structureTop(b) * 0.27;
    const dist = depth - half;
    if (dist >= run + 2.5 || depth <= -half - 1.75) continue;
    const up = Math.min(1, Math.max(0, 1 - dist / run));
    const down = Math.max(0, (-depth - half + 0.15) / 1.9);
    const mix = Math.min(1, (run + 2.5 - dist) / 2.5, (depth + half + 1.75) / (half + 1.75));
    const halfWidth = Math.max(0, b.w * 0.5 - 0.7);
    const mid = fx * c - fz * s;
    let lane = Math.max(-halfWidth, Math.min(halfWidth, mid));
    if (!paid) {
      // The improvised set has up to three parallel ladders (SiegeGearRenderer.lean).
      const spread = Math.min(2, Math.floor(2 * halfWidth / 2.3)) * 2.3;
      const start = Math.max(-halfWidth, Math.min(halfWidth - spread, mid - spread * 0.5));
      lane = start + Math.max(0, Math.min(spread, Math.round((u - start) / 2.3) * 2.3));
    }
    const across = u + (lane + ((slot & 1) ? 0.16 : -0.16) - u) * mix;
    const atX = b.x + across * c;
    const atZ = b.z - across * s;
    const top = fn && fn(b, atX, atZ, false, out) ? out.y : surfaceAt(world.map, b.x, b.z) + wallWalk(world, b, simWalk).y;
    out.inX = -side * s;
    out.inZ = -side * c;
    out.off = Math.max(0, depth + half);
    out.x = atX - depth * out.inX;
    out.z = atZ - depth * out.inZ;
    out.climb = Math.min(1, up * 6, (1 - up) * 5);
    out.y = g + (top - g) * up * (1 - down * down);
    return out.y;
  }
  return g;
}
