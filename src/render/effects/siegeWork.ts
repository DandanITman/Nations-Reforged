// Siege work at the walls (play-test round 16, siegelook): who of a squad works at the foot of an enemy wall
// piece, gate or tower, and who makes ladders. The sim saps a piece with every man of a torch squad within
// TORCH.range of it (sim/combat/torches.ts sapPiece) and an army with no engines spends its first
// MAKE_LADDERS seconds "Making ladders" (sim/armies/orders/assault.ts); neither carries an action of its
// own, so this reads them off the squad: its live target, its order and its army's label.
//
// Drawn: the front ranks (within SAP_REACH of the footprint) step in to its foot and strike it with their
// own weapon on the 'chop' beat (stone chips and a pick's clink, or wood chips and an axe's chop by the
// piece's material); the men behind them, and the foot of an army making ladders, kneel and hammer on the
// 'hammer' beat. The unit renderer plays the clips; the work effects and sounds fall on the same beats
// (render/workBeat.ts), as at field works (fieldSites.ts). Plain TypeScript, no allocations per call.

import { SAP, throwsTorches, torchesNow, torchMaterial } from '../../sim/combat/torches';
import { makingLadders } from '../../sim/combat/siegeCover';
import { liveTarget } from '../../sim/combat/siegeState';
import { footprintDistance } from '../../sim/combat/structureHits';
import { surrounding } from '../../sim/combat/surround';
import { TORCH } from '../../data/weapons';
import { isPiece } from '../../sim/structures';
import type { Building, Soldier, Squad } from '../../sim/types';
import type { World } from '../../sim/World';
import { type BeatKind, strikesIn, workKey } from '../workBeat';
import { freeToWork, nearestOnFootprint } from './workSites';

/** What a blow at the walls strikes: a stone (or earth, brick) piece, a wooden one, or a ladder being made. */
export type SiegeStroke = 'stone' | 'wood' | 'ladder';

/** A soldier's siege work: none, at the foot of the piece (sapping), or making ladders. */
export const SiegeJob = { None: 0, Sap: 1, Ladder: 2 } as const;
export type SiegeJob = (typeof SiegeJob)[keyof typeof SiegeJob];

/** Sappers strike on the axe's slow beat, ladder makers on the mallet's quick one. */
export const SAP_BEAT: BeatKind = 'chop';
export const LADDER_BEAT: BeatKind = 'hammer';

/** Men within this distance of the footprint (m) work at its foot: the front ranks (the sim's front stands TORCH.standoff off). */
export const SAP_REACH = 4.6;
/** A sapper is drawn this far off the footprint (m) once he has stepped in; the rank behind him closes up by SAP_SQUEEZE of its gap. */
export const SAP_FOOT = 0.9;
const SAP_SQUEEZE = 0.5;
/** Most a sapper is drawn stepped in from where the sim has him (m). */
export const SAP_STEP_MAX = 2.8;
/** A blow lands SAP_STRIKE in front of the sapper as drawn (m), and never nearer the footprint than STRIKE_OFF (the foot of its face). */
const SAP_STRIKE = 0.65;
const STRIKE_OFF = 0.2;
/** A ladder maker's blow lands this far in front of him (m). */
const LADDER_STRIKE = 0.65;
/** The army brain's label while an army with no engines makes its ladders (assault.ts MAKE_LADDERS). */
export const MAKING_LADDERS = 'Making ladders';
/** Squads this far (m) past the focus range can still have men in it. */
const SQUAD_REACH = 30;

/**
 * How far (m) a sapper `d` m off the footprint is drawn stepped in toward it: the front rank to SAP_FOOT,
 * the ranks behind closing up, never more than SAP_STEP_MAX.
 */
export function sapStep(d: number): number {
  const goal = SAP_FOOT + Math.max(0, d - TORCH.standoff) * SAP_SQUEEZE;
  const s = d - goal;
  return s <= 0 ? 0 : s < SAP_STEP_MAX ? s : SAP_STEP_MAX;
}

/**
 * How far (m) from where the sim has him, along his way to the footprint, the blow of a sapper `d` m off it
 * lands: in front of where he is drawn (sapStep), at the foot of the face for the front rank.
 */
export function sapStrike(d: number): number {
  return Math.max(0, Math.min(d - STRIKE_OFF, sapStep(d) + SAP_STRIKE));
}

/**
 * Finds the soldiers of a squad at siege work. `begin` looks at a squad once (the piece it saps, whether its
 * army makes ladders); `jobOf` then answers per soldier and leaves his distance and way to the piece.
 */
export class SapCrew {
  /** The enemy piece the squad saps now, or null. */
  piece: Building | null = null;
  /** What its blows strike (by the piece's material), or null when it saps nothing. */
  stroke: SiegeStroke | null = null;
  /** The squad's army is making ladders: its free men out of the piece's reach hammer. */
  ladders = false;
  /** Set by jobOf for a sapper: his distance to the footprint (m) and the unit way to it. */
  dist = 0;
  dx = 0;
  dz = 0;
  private readonly near = { x: 0, z: 0 };

  constructor(private readonly world: World) {}

  /** Look at squad `sq`: true when it saps an enemy piece or its army makes ladders. */
  begin(sq: Squad): boolean {
    this.piece = null;
    this.stroke = null;
    this.ladders = false;
    // Men on foot only: riders throw their torches from the saddle and make no ladders.
    if (sq.destroyed || sq.garrison >= 0 || sq.retreating || sq.type.role !== 'military' || sq.gun !== null || sq.type.mount !== 'none') return false;
    // The sim's rule (torches.ts stepTorchSquad and sapPiece): a torch squad at rest (or ringed round it)
    // with an enemy piece for its live target, of a material that saps.
    if (sq.targetBuilding >= 0 && torchesNow(sq) && (sq.path.length === 0 || surrounding(sq))) {
      const b = liveTarget(this.world, sq);
      if (b !== null && b.type !== 'ditch' && isPiece(b) && SAP[torchMaterial(b)] > 0) {
        this.piece = b;
        this.stroke = torchMaterial(b) === 'wood' ? 'wood' : 'stone';
      }
    }
    if (sq.army >= 0 && sq.type.ranged === null && throwsTorches(sq)) {
      const army = this.world.getArmy(sq.army);
      // Round 16b (siege3): the sim's own word (siegeCover.ts makingLadders); the label is kept as a second sign.
      this.ladders = army !== undefined && (makingLadders(this.world, army.id) || army.label === MAKING_LADDERS);
    }
    return this.piece !== null || this.ladders;
  }

  /**
   * Siege work of a soldier of the squad given to `begin`, standing at (x, z): Sap within SAP_REACH of its
   * piece (with `dist`, `dx` and `dz` set), Ladder for the others while the army makes ladders, else None.
   * Whether he is free to swing now (no duel, no throw) is the caller's (freeToWork).
   */
  jobOf(so: Soldier, x: number, z: number): SiegeJob {
    if (!so.alive) return SiegeJob.None;
    const b = this.piece;
    if (b !== null) {
      const d = footprintDistance(b, x, z);
      if (d <= SAP_REACH) {
        this.dist = d;
        if (d > 1e-3 && nearestOnFootprint(b, x, z, this.near)) {
          this.dx = (this.near.x - x) / d;
          this.dz = (this.near.z - z) / d;
        } else {
          this.dx = Math.sin(so.facing);
          this.dz = Math.cos(so.facing);
        }
        return SiegeJob.Sap;
      }
    }
    return this.ladders ? SiegeJob.Ladder : SiegeJob.None;
  }
}

/**
 * The step (m, world x and z, into `out`) soldier `id` is drawn in from his place to the foot of his wall
 * piece now; false when he is drawn where the sim has him.
 */
export type SapStepFn = (soldier: number, out: { x: number; z: number }) => boolean;

const stepProviders = new WeakMap<World, SapStepFn>();

/** The unit renderer of `world` tells where it draws its sappers (the selection rings follow them). */
export function provideSapSteps(world: World, fn: SapStepFn): void {
  stepProviders.set(world, fn);
}

/** A unit renderer is gone: its sappers are no longer drawn (a newer one's stay). */
export function dropSapSteps(world: World, fn: SapStepFn): void {
  if (stepProviders.get(world) === fn) stepProviders.delete(world);
}

/** The drawn steps of `world`'s sappers, or undefined when no unit renderer draws them (tests, tools). */
export function sapStepsOf(world: World): SapStepFn | undefined {
  return stepProviders.get(world);
}

/** One blow of `stroke` landing at (x, z), struck along the unit vector (dx, dz), by a man of squad `sq`. */
export type SiegeStrokeFn = (stroke: SiegeStroke, x: number, z: number, dx: number, dz: number, sq: Squad) => void;

/** The blows struck at siege work over a span of sim time, for the work effects and sounds. */
export class SiegeWorkScan {
  private readonly crew: SapCrew;

  constructor(private readonly world: World) {
    this.crew = new SapCrew(world);
  }

  /**
   * Call `cb` for each blow between sim times t0 and t1 (at most one per man) of soldiers at siege work
   * within `range` m of (cx, cz), up to `max` blows. Returns the blows.
   */
  scan(t0: number, t1: number, cx: number, cz: number, range: number, cb: SiegeStrokeFn, max = 1 << 30): number {
    if (!(t1 > t0) || max <= 0) return 0;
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
        const job = crew.jobOf(so, so.pos.x, so.pos.z);
        if (job === SiegeJob.None || !freeToWork(sq, so)) continue;
        const sap = job === SiegeJob.Sap;
        if (!strikesIn(sap ? SAP_BEAT : LADDER_BEAT, workKey(sq.id, so.slot), t0, t1)) continue;
        if (sap) {
          const k = sapStrike(crew.dist);
          cb(crew.stroke!, so.pos.x + crew.dx * k, so.pos.z + crew.dz * k, crew.dx, crew.dz, sq);
        } else {
          const fx = Math.sin(so.facing);
          const fz = Math.cos(so.facing);
          cb('ladder', so.pos.x + fx * LADDER_STRIKE, so.pos.z + fz * LADDER_STRIKE, fx, fz, sq);
        }
        if (++strokes >= max) return strokes;
      }
    }
    return strokes;
  }
}
