// Field defense work (docs/TECH.md sections 24.7 and 30): who digs, at which work, and the strokes they
// land. Plain TypeScript. Soldiers and engineers at work are the ones with the sim's 'work' action; for
// a squad whose men carry none (a sim without the action), the squad's dig job (sim/fieldworks
// isDigging) stands in: its free men within the sim's build reach of an own work that needs hands. Each
// works the nearest such work: spades at trenches and earthworks, mallets at stakes, palisades and
// gabions, axes at abatis. The unit renderer
// plays the matching work clip; effects (dirt, dust, chips) and audio (digging, hammering, chopping)
// fall on each worker's beat (render/workBeat.ts), the beat his clip strikes on. No allocations per call.

import type { FieldworkKind } from '../../data/fieldworks';
import { canDig, isDigging } from '../../sim/fieldworks';
import { BUILD_REACH } from '../../sim/fieldworks/tuning';
import type { Fieldwork, Soldier, Squad } from '../../sim/types';
import type { World } from '../../sim/World';
import { type BeatKind, BEAT_PERIOD, strikesIn, workKey } from '../workBeat';

/** The work heard and seen at a field work: the beat of its blows. */
export type FieldStroke = BeatKind;

/** What a field work is made of: how it is built and how it breaks. */
export type WorksMaterial = 'wood' | 'earth' | 'metal';

const MATERIAL: Readonly<Record<FieldworkKind, WorksMaterial>> = {
  stakes: 'wood',
  shieldWall: 'wood',
  palisade: 'wood',
  pavise: 'wood',
  gabion: 'earth',
  abatis: 'wood',
  trench: 'earth',
  wire: 'metal',
  sandbags: 'earth',
  tankTrap: 'metal',
  deployable: 'metal',
  umadome: 'wood',
};

/** Spades at trenches and earthworks; mallets at stakes, palisades, shields and gabion frames; axes at abatis. */
const STROKE: Readonly<Record<FieldworkKind, FieldStroke>> = {
  stakes: 'hammer',
  shieldWall: 'hammer',
  palisade: 'hammer',
  pavise: 'hammer',
  gabion: 'hammer',
  abatis: 'chop',
  trench: 'hoe',
  wire: 'hammer',
  sandbags: 'hoe',
  tankTrap: 'hammer',
  deployable: 'hammer',
  umadome: 'hammer',
};

export function worksMaterialOf(kind: FieldworkKind): WorksMaterial {
  return MATERIAL[kind];
}

export function fieldStrokeOf(kind: FieldworkKind): FieldStroke {
  return STROKE[kind];
}

/** Seconds between one worker's strokes at a field work, by stroke (the shared beat). */
export const FIELD_PERIOD = BEAT_PERIOD;

/** Most works a digging squad is matched against (its own sites and damaged works near it). */
const CANDIDATES = 24;
/** Works this far (m) past a squad's anchor can be in reach of its men (deep blocks and long works). */
const SQUAD_REACH = 40;
/** The blow lands this far in front of the worker (m). */
const STRIKE = 0.65;
/** Closer than this (m) to the work, a worker keeps his own facing. */
const FACE_NEAR = 0.5;
/** A soldier works only while standing still (at or below this speed, m/s), like a citizen. */
const DIG_STILL = 0.08;

/** True when work `f` of the squad's owner needs its hands: a site, or (engineers) a damaged finished work. */
function needsHands(f: Fieldwork, owner: number, engineer: boolean): boolean {
  if (f.owner !== owner) return false;
  if (f.state === 'site') return true;
  return engineer && f.state === 'done' && f.integrity < f.maxIntegrity;
}

/** Squared distance from (x, z) to work f's footprint. */
export function workDist2(f: Fieldwork, x: number, z: number): number {
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  const dx = x - f.x;
  const dz = z - f.z;
  const ox = Math.abs(dx * c - dz * s) - f.w * 0.5;
  const oz = Math.abs(dx * s + dz * c) - f.d * 0.5;
  const ax = ox > 0 ? ox : 0;
  const az = oz > 0 ? oz : 0;
  return ax * ax + az * az;
}

/**
 * The unit direction (into `out`) from (x, z) toward the nearest point of work f's footprint, or
 * along `facing` when the worker stands on it or right at it.
 */
export function workDir(f: Fieldwork, x: number, z: number, facing: number, out: { x: number; z: number }): void {
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  const dx = x - f.x;
  const dz = z - f.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const hw = f.w / 2;
  const hd = f.d / 2;
  const qx = lx < -hw ? -hw : lx > hw ? hw : lx;
  const qz = lz < -hd ? -hd : lz > hd ? hd : lz;
  const ox = f.x + qx * c + qz * s - x;
  const oz = f.z - qx * s + qz * c - z;
  const l = Math.hypot(ox, oz);
  if (l > FACE_NEAR) {
    out.x = ox / l;
    out.z = oz / l;
  } else {
    out.x = Math.sin(facing);
    out.z = Math.cos(facing);
  }
}

/**
 * Finds the soldiers of a squad at field work and the work each one is at. `begin` looks at a squad
 * once (whether it digs now, and its candidate works); `workOf` then answers per soldier.
 */
export class DigCrew {
  private readonly works: Fieldwork[] = [];
  /** Per candidate: its turn's cosine and sine and its half sizes (no trigonometry per soldier). */
  private readonly cos = new Float64Array(CANDIDATES);
  private readonly sin = new Float64Array(CANDIDATES);
  private readonly hw = new Float64Array(CANDIDATES);
  private readonly hd = new Float64Array(CANDIDATES);
  /** Per candidate: its squared distance from the squad's anchor (the nearest are kept). */
  private readonly near = new Float64Array(CANDIDATES);
  private count = 0;
  /** The one stroke every candidate takes (the squad digs one kind of work), or null when they differ. */
  stroke: FieldStroke | null = null;
  /** No man of the squad has the 'work' action, but it has a dig job: its free men in reach work. */
  private job = false;
  private squad: Squad | null = null;

  constructor(private readonly world: World) {}

  /**
   * Look at squad `sq`: true when it may be digging now (a soldier has the sim's 'work' action, or the
   * squad has a dig job), with its candidate works gathered. False for squads that cannot dig.
   */
  begin(sq: Squad): boolean {
    this.squad = sq;
    this.count = 0;
    this.job = false;
    this.stroke = null;
    if (this.world.fieldworks.length === 0 || sq.destroyed || sq.garrison >= 0 || !canDig(sq)) return false;
    let acting = false;
    const men = sq.soldiers;
    for (let i = 0; i < men.length; i++) {
      const so = men[i]!;
      if (so.alive && so.action === 'work') {
        acting = true;
        break;
      }
    }
    // The sim's 'work' action says who works; the dig job only stands in when nobody carries it.
    this.job = !acting && isDigging(this.world, sq);
    if (!acting && !this.job) return false;
    const engineer = sq.type.special === 'engineer';
    const list = this.world.fieldworks;
    const ax = sq.anchor.x;
    const az = sq.anchor.z;
    const r2 = SQUAD_REACH * SQUAD_REACH;
    // Keep the works nearest the anchor: an army dug in shoulder to shoulder has more sites in reach
    // than candidates, and the squad's own lie nearest it.
    let far = 0;
    for (let i = 0; i < list.length; i++) {
      const f = list[i]!;
      if (!needsHands(f, sq.owner, engineer)) continue;
      const d = workDist2(f, ax, az);
      if (d > r2) continue;
      let k: number;
      if (this.count < CANDIDATES) {
        k = this.count++;
        if (d > this.near[far]! || k === 0) far = k;
      } else {
        if (d >= this.near[far]!) continue;
        k = far;
      }
      this.works[k] = f;
      this.near[k] = d;
      this.cos[k] = Math.cos(f.rot);
      this.sin[k] = Math.sin(f.rot);
      this.hw[k] = f.w * 0.5;
      this.hd[k] = f.d * 0.5;
      if (this.count === CANDIDATES && k === far) {
        // A slot was taken over (or the list just filled): find the farthest kept work again.
        for (let j = 0; j < CANDIDATES; j++) if (this.near[j]! > this.near[far]!) far = j;
      }
    }
    let mixed = false;
    for (let k = 0; k < this.count; k++) {
      const stroke = STROKE[this.works[k]!.kind];
      if (k === 0) this.stroke = stroke;
      else if (stroke !== this.stroke) mixed = true;
    }
    if (mixed) this.stroke = null;
    return acting || this.count > 0;
  }

  /**
   * The work soldier `so` (of the squad given to `begin`) is at now, or null when he is not at work.
   * With the sim's 'work' action he works the nearest candidate (null when none is left); in a squad
   * where nobody carries the action, a free soldier works the nearest one within the sim's build reach.
   */
  workOf(so: Soldier): Fieldwork | null {
    const sq = this.squad;
    if (sq === null || !so.alive) return null;
    const acting = so.action === 'work';
    if (!acting) {
      if (!this.job || so.action !== 'none' || so.foe >= 0 || so.speed > DIG_STILL || sq.engaged || sq.retreating) return null;
    }
    let best: Fieldwork | null = null;
    let bestD = acting ? Infinity : BUILD_REACH * BUILD_REACH;
    const x = so.pos.x;
    const z = so.pos.z;
    for (let i = 0; i < this.count; i++) {
      const f = this.works[i]!;
      const c = this.cos[i]!;
      const s = this.sin[i]!;
      const dx = x - f.x;
      const dz = z - f.z;
      const ox = Math.abs(dx * c - dz * s) - this.hw[i]!;
      const oz = Math.abs(dx * s + dz * c) - this.hd[i]!;
      const ax = ox > 0 ? ox : 0;
      const az = oz > 0 ? oz : 0;
      const d = ax * ax + az * az;
      if (d <= bestD) {
        bestD = d;
        best = f;
      }
    }
    return best;
  }

  /** True when soldier `so` has the sim's 'work' action (he digs even when no work is matched). */
  acting(so: Soldier): boolean {
    return so.alive && so.action === 'work';
  }
}

/** One stroke of `stroke` landing at (x, z), by a worker at work `f`. */
export type FieldStrokeFn = (stroke: FieldStroke, x: number, z: number, f: Fieldwork) => void;

export class FieldworkScan {
  private readonly crew: DigCrew;
  private readonly dir = { x: 0, z: 0 };

  constructor(private readonly world: World) {
    this.crew = new DigCrew(world);
  }

  /**
   * Call `cb` for each stroke between sim times t0 and t1 (at most one per worker) of soldiers at
   * field work within `range` m of (cx, cz), up to `max` strokes. Returns the strokes.
   */
  scan(t0: number, t1: number, cx: number, cz: number, range: number, cb: FieldStrokeFn, max = 1 << 30): number {
    if (!(t1 > t0) || max <= 0 || this.world.fieldworks.length === 0) return 0;
    const squads = this.world.squads;
    const crew = this.crew;
    const r2 = range * range;
    const near = range + SQUAD_REACH;
    const near2 = near * near;
    let strokes = 0;
    for (let s = 0; s < squads.length; s++) {
      const sq = squads[s]!;
      const ax = sq.anchor.x - cx;
      const az = sq.anchor.z - cz;
      if (ax * ax + az * az > near2 || !crew.begin(sq)) continue;
      const men = sq.soldiers;
      for (let i = 0; i < men.length; i++) {
        const so = men[i]!;
        const ox = so.pos.x - cx;
        const oz = so.pos.z - cz;
        if (ox * ox + oz * oz > r2) continue;
        const key = workKey(sq.id, so.slot);
        // Most frames bring no blow: when the squad digs one kind of work, ask the beat first.
        if (crew.stroke !== null && !strikesIn(crew.stroke, key, t0, t1)) continue;
        const f = crew.workOf(so);
        if (f === null) continue;
        const stroke = fieldStrokeOf(f.kind);
        if (crew.stroke === null && !strikesIn(stroke, key, t0, t1)) continue;
        const d = this.dir;
        workDir(f, so.pos.x, so.pos.z, so.facing, d);
        cb(stroke, so.pos.x + d.x * STRIKE, so.pos.z + d.z * STRIKE, f);
        if (++strokes >= max) return strokes;
      }
    }
    return strokes;
  }
}
