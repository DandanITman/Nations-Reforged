// Work strokes of citizens at work sites: axe chops at woodcutter camps, pick blows at mines, hammer
// blows at construction sites and repairs, spades at earthworks (docs/TECH.md sections 22 and 30), and
// the anvil of a Forge at work (play-test round 10b, its smith is a free figure: render/forgeWork.ts).
// Plain TypeScript. Every stroke falls on its worker's beat (render/workBeat.ts), the same clock his
// work clip strikes on, and only while the renderer shows him at work (the same rule, `atWork`), so
// effects (chips, dust, dirt) and audio (chops, clinks, hammering, digging) land on the visible blows
// without sharing state, and nothing is stored per building.

import { BUILDINGS } from '../../data/buildings';
import { workAimOf } from '../../sim/economy/work';
import type { Building, Job, Soldier, Squad } from '../../sim/types';
import type { World } from '../../sim/World';
import { EARTHWORK_STAGES } from '../../sim/forts/earthwork';
import { FORGE_ANVIL_X, FORGE_ANVIL_Z, forgePoint, forgeStrikes } from '../forgeWork';
import { type BeatKind, BEAT_PERIOD, BEAT_SKIP, strikesIn, workKey } from '../workBeat';

export { hash01, pulseCount } from '../workBeat';

/** The work seen and heard at a site. */
export type WorkKind = BeatKind;

/** The part of World the scan reads. */
export interface WorkSource {
  getCity?: World['getCity'];
  readonly buildings: readonly Building[];
  getSquad(id: number): Squad | undefined;
}

/**
 * One stroke: `kind` of work landing at (x, z), struck along the unit vector (dx, dz), by a worker
 * of building `b`.
 */
export type StrokeFn = (kind: WorkKind, x: number, z: number, dx: number, dz: number, b: Building) => void;

/** Seconds between strokes of one worker by kind (the shared beat), and the share of beats he lets pass. */
export const WORK_PERIOD = BEAT_PERIOD;
export const WORK_SKIP = BEAT_SKIP;
/**
 * A worker is at work while he stands still (at or below this speed, m/s) within this reach (m) of
 * his building's footprint (half its longer side plus the reach); woodcutters fell trees farther out.
 */
export const WORK_STILL = 0.08;
export const WORK_REACH = 6;
export const WOOD_REACH = 24;
/** The blow lands this far in front of the worker (m). */
const STRIKE = 0.65;
/** Closer than this (m) to the footprint, a worker keeps his own facing. */
const FACE_NEAR = 0.5;

/** Wall pieces of these materials are earthworks: dug and rammed with spades, not hammered. */
export function earthwork(b: Building): boolean {
  const m = b.fort?.material;
  return m === 'earth' || m === 'sand' || m === 'hesco';
}

/** The work a building's workers do there now as seen and heard, or null (no workers, or nothing to hear or see). */
export function workKindOf(b: Building): WorkKind | null {
  if (b.workers.length === 0) return null;
  if (b.state === 'site') return earthwork(b) ? 'hoe' : 'hammer';
  if (b.state !== 'done') return null;
  if (b.type === 'woodcutter') return 'chop';
  if (b.type === 'mine') return 'pick';
  // Builders repairing a damaged building (gatherers never repair where they gather).
  if (BUILDINGS[b.type].gathers === null && b.integrity < b.maxIntegrity) return earthwork(b) ? 'hoe' : 'hammer';
  return null;
}

/**
 * The work job `job` does at building `b`: the beat of its blows, 'read' (scholars, no blows), or null.
 * Building and repairing hammer (earthworks dig), farms hoe, woodcutters chop and mines pick.
 */
export function jobWork(job: Job, b: Building, source?: WorkSource): BeatKind | 'read' | null {
  if (job.kind === 'build') {
    const hill = b.fort && source?.getCity?.(b.city)?.earthwork;
    if (hill && hill.ring === b.fort?.ring && hill.stage < EARTHWORK_STAGES) return 'hoe';
    return earthwork(b) ? 'hoe' : 'hammer';
  }
  if (job.kind !== 'gather') return null;
  switch (b.type) {
    case 'farm':
      return 'hoe';
    case 'woodcutter':
      return 'chop';
    case 'mine':
      return 'pick';
    case 'university':
      return 'read';
    default:
      return null;
  }
}

/**
 * True when a worker at (x, z) is close enough to building `b` to work it: within half its longer
 * side plus WORK_REACH of its centre (plus WOOD_REACH at woodcutter camps).
 */
export function atWork(b: Building, x: number, z: number): boolean {
  const dx = b.x - x;
  const dz = b.z - z;
  const reach = 0.5 * Math.max(b.w, b.d) + (b.type === 'woodcutter' ? WOOD_REACH : WORK_REACH);
  return dx * dx + dz * dz <= reach * reach;
}

/**
 * The point of building `b`'s footprint (its own w by d, turned by rot) nearest to (x, z), into `out`.
 * False when (x, z) is on the footprint (a worker standing in his field).
 */
export function nearestOnFootprint(b: { x: number; z: number; rot: number; w: number; d: number }, x: number, z: number, out: { x: number; z: number }): boolean {
  const dx = x - b.x;
  const dz = z - b.z;
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const hw = b.w / 2;
  const hd = b.d / 2;
  if (Math.abs(lx) <= hw && Math.abs(lz) <= hd) return false;
  const qx = lx < -hw ? -hw : lx > hw ? hw : lx;
  const qz = lz < -hd ? -hd : lz > hd ? hd : lz;
  out.x = b.x + qx * c + qz * s;
  out.z = b.z - qx * s + qz * c;
  return true;
}

/**
 * The direction (unit, into `out` as x and z) a worker at (x, z) facing `facing` strikes toward his
 * work: the nearest point of its footprint (a long wall piece is worked along its length; woodcutters
 * cut at their camp's log piles), or his own facing when he stands on it or right at it (a farmer in
 * his field).
 */
export function strikeDir(b: Building, x: number, z: number, facing: number, out: { x: number; z: number }): void {
  if (nearestOnFootprint(b, x, z, out)) {
    const ox = out.x - x;
    const oz = out.z - z;
    const l = Math.hypot(ox, oz);
    if (l > FACE_NEAR) {
      out.x = ox / l;
      out.z = oz / l;
      return;
    }
  }
  out.x = Math.sin(facing);
  out.z = Math.cos(facing);
}

const AIM = { x: 0, z: 0, r: 0 };

/**
 * Work of a gatherer by the point the economy aims him at (play-test round 5): a woodcutter chops
 * his tree, a miner the deposit his mine stands by. 1 when he is at work there, with the unit
 * strike direction in `out`; 0 when he is not at work (out of reach, or a woodcutter with no tree);
 * -1 when the economy gives no aim (the building rule, atWork and strikeDir, applies).
 */
export function aimedWork(world: WorkSource, sq: Squad, x: number, z: number, facing: number, out: { x: number; z: number }): number {
  // The economy state is keyed by the World; another source has none and gets -1.
  const k = workAimOf(world as World, sq, AIM);
  if (k <= 0) return k;
  const dx = AIM.x - x;
  const dz = AIM.z - z;
  const l = Math.hypot(dx, dz);
  if (l > AIM.r) return 0;
  if (l > FACE_NEAR) {
    out.x = dx / l;
    out.z = dz / l;
  } else {
    out.x = Math.sin(facing);
    out.z = Math.cos(facing);
  }
  return 1;
}

/** True when soldier `so` of squad `sq` is free to work (not fighting, fleeing or acting, standing still). */
export function freeToWork(sq: Squad, so: Soldier): boolean {
  return so.alive && so.action === 'none' && so.foe < 0 && so.speed <= WORK_STILL && !sq.engaged && !sq.retreating && !sq.destroyed;
}

export class WorkScan {
  private readonly dir = { x: 0, z: 0 };

  /**
   * `farms`: tell farmers' hoe strokes in their fields too (play-test round 15, the audio hears them;
   * the work effects leave farms quiet).
   */
  constructor(
    private readonly source: WorkSource,
    private readonly farms = false,
  ) {}

  /**
   * Call `cb` for each stroke between sim times t0 and t1 (at most one per worker) at buildings
   * within `range` m of (cx, cz), up to `max` strokes. Returns the number of strokes.
   */
  scan(t0: number, t1: number, cx: number, cz: number, range: number, cb: StrokeFn, max = 1 << 30): number {
    if (!(t1 > t0) || max <= 0) return 0;
    const list = this.source.buildings;
    const r2 = range * range;
    let strokes = 0;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.type === 'forge' && this.forgeStroke(b, t0, t1, cx, cz, r2, cb) && ++strokes >= max) return strokes;
      if (workKindOf(b) === null && !(this.farms && b.type === 'farm' && b.state === 'done' && b.workers.length > 0)) continue;
      const bx = b.x - cx;
      const bz = b.z - cz;
      if (bx * bx + bz * bz > r2) continue;
      const workers = b.workers;
      for (let w = 0; w < workers.length; w++) {
        if (this.stroke(b, workers[w]!, t0, t1, cb)) {
          if (++strokes >= max) return strokes;
        }
      }
    }
    return strokes;
  }

  /**
   * The smith of a Forge at work (play-test round 10b, render/forgeWork.ts) rings the anvil on his
   * beat. He is a free figure, not a worker, so his blow is told here by the Forge alone. It is told as
   * a pick blow, a hard metal ping (the audio's clink; effects/ForgeEffects.ts throws its sparks), so
   * the economy effects raise no dust for it.
   */
  private forgeStroke(b: Building, t0: number, t1: number, cx: number, cz: number, r2: number, cb: StrokeFn): boolean {
    const bx = b.x - cx;
    const bz = b.z - cz;
    if (bx * bx + bz * bz > r2 || !forgeStrikes(b, t0, t1)) return false;
    const p = this.dir;
    forgePoint(b, FORGE_ANVIL_X, FORGE_ANVIL_Z, p);
    cb('pick', p.x, p.z, -Math.cos(b.rot), Math.sin(b.rot), b);
    return true;
  }

  /**
   * Emit worker `id`'s stroke when his job is still at `b` (the sim prunes `workers` only once a
   * second), he is at work there as the renderer shows him, and a blow of his beat falls in (t0, t1].
   */
  private stroke(b: Building, id: number, t0: number, t1: number, cb: StrokeFn): boolean {
    const sq = this.source.getSquad(id);
    if (sq === undefined) return false;
    const job = sq.job;
    if (job === null || job.kind === 'trade' || job.kind === 'rare' || job.building !== b.id) return false;
    const kind = jobWork(job, b, this.source);
    // Scholars work quietly, and farmers too unless this scan tells farms.
    if (kind === null || kind === 'read' || (kind === 'hoe' && b.type === 'farm' && !this.farms)) return false;
    const so = sq.soldiers[0];
    if (so === undefined || !freeToWork(sq, so)) return false;
    const d = this.dir;
    const aim = aimedWork(this.source, sq, so.pos.x, so.pos.z, so.facing, d);
    if (aim === 0 || (aim < 0 && !atWork(b, so.pos.x, so.pos.z))) return false;
    if (!strikesIn(kind, workKey(sq.id, so.slot), t0, t1)) return false;
    if (aim < 0) strikeDir(b, so.pos.x, so.pos.z, so.facing, d);
    cb(kind, so.pos.x + d.x * STRIKE, so.pos.z + d.z * STRIKE, d.x, d.z, b);
    return true;
  }
}
