// Locomotion blend (docs/TECH.md section 11): short step, walk and run weights from ground speed,
// plus a gait table measured per speed, so the planted foot stays still at every speed, blends
// included. Built once at load into a pose table; the per-frame helpers are allocation free.
//
// Feet only lock when every leg pose comes from a real gait, so the legs never fade toward the rest
// pose while moving: slow speeds use the short step at a slower cadence. Idle fades in separately,
// by the smoothed `move` weight, once the soldier stands still.

import { smoothstep } from '../../../core/math';
import { Bone, LEG_LENGTH, OFFSET, POSE_SIZE } from '../rig';
import { sampleAdd } from './clip';
import { RUN, RUN_GAIT, RUN_PLANT, SHORT, SHORT_GAIT, WALK, WALK_GAIT } from './clips';
import { gaitPhase, measureGait } from './gait';

/** Layer weights. Idle plus the three gaits sum to 1. */
export interface LocoWeights {
  wIdle: number;
  wShort: number;
  wWalk: number;
  wRun: number;
}

/** Weight below which a layer is skipped. */
export const MIN_WEIGHT = 0.002;

const PELVIS_Z = Bone.Pelvis * 3 + 2;
const THIGH_L_Z = Bone.ThighL * 3 + 2;
const THIGH_R_Z = Bone.ThighR * 3 + 2;

/**
 * Weights for smoothed ground speed `v` (m/s) and the smoothed share `move` (0 standing, 1 moving).
 * Short steps lengthen into the walk as speed rises, then the walk turns into the run.
 */
export function locoWeights(v: number, move: number, w: LocoWeights): void {
  const long = smoothstep(0.3, 1.3, v);
  const run = smoothstep(1.9, 2.7, v);
  const legs = move * (1 - run);
  w.wIdle = 1 - move;
  w.wShort = legs * (1 - long);
  w.wWalk = legs * long;
  w.wRun = move * run;
}

/** out += short, walk and run layers at cycle fraction `q`. Every gait strikes the left heel at q = 0. */
function addLocomotion(w: LocoWeights, q: number, out: Float32Array): void {
  if (w.wShort > MIN_WEIGHT) sampleAdd(SHORT, gaitPhase(SHORT_GAIT, q), w.wShort, out);
  if (w.wWalk > MIN_WEIGHT) sampleAdd(WALK, gaitPhase(WALK_GAIT, q), w.wWalk, out);
  if (w.wRun > MIN_WEIGHT) sampleAdd(RUN, gaitPhase(RUN_GAIT, q), w.wRun, out);
}

/**
 * Keep the legs vertical in the frontal plane when the pelvis rolls or shifts sideways, so the
 * stance foot does not skate.
 */
export function squareLegs(pose: Float32Array): void {
  const corr = -pose[PELVIS_Z]! - pose[OFFSET]! / LEG_LENGTH;
  pose[THIGH_L_Z] = pose[THIGH_L_Z]! + corr;
  pose[THIGH_R_Z] = pose[THIGH_R_Z]! + corr;
}

/** Length of a two-step shuffle. Fast lateral moves reach farther to avoid tiny rapid steps. */
export function sideCycle(v: number): number {
  return 0.68 + 0.36 * smoothstep(0.8, 2.4, v);
}

/**
 * A facing-preserving sidestep. The lead foot reaches out, then the trailing foot
 * closes the gap. One half-cycle always supports on the left foot and the next
 * on the right, as in the forward clip, so changing direction never swaps feet.
 * Bend the airborne knee and widen the elbows to counterbalance the side lean.
 */
export function addSidestep(p: Float32Array, phase: number, speed: number, weight: number, left: boolean): void {
  const leftDown = phase < 0.5;
  const t = leftDown ? phase * 2 : phase * 2 - 1;
  const lift = 4 * t * (1 - t);
  const open = leftDown === left ? 1 - t : t;
  // The heel moves half a stride while planted. Never cross the feet at closure.
  const spread = open * sideCycle(speed) / (2 * LEG_LENGTH) - 0.042;
  const bend = 0.23 + 0.66 * lift * lift;
  const front = (leftDown ? Bone.ThighL : Bone.ThighR) * 3;
  const back = (leftDown ? Bone.ThighR : Bone.ThighL) * 3;
  p[front] = p[front]! - (0.12 + 0.14 * (1 - open)) * weight;
  p[front + 3] = p[front + 3]! + (0.22 + 0.24 * (1 - open)) * weight;
  p[back] = p[back]! - (0.53 * bend + 0.14 * (1 - open)) * weight;
  p[back + 3] = p[back + 3]! + (bend + 0.24 * (1 - open)) * weight;
  p[THIGH_L_Z] = p[THIGH_L_Z]! + spread * weight;
  p[THIGH_R_Z] = p[THIGH_R_Z]! - spread * weight;
  p[Bone.Torso * 3] = p[Bone.Torso * 3]! + 0.12 * weight;
  p[Bone.Head * 3] = p[Bone.Head * 3]! - 0.09 * weight;
  const balance = (0.11 + lift * 0.13) * weight;
  p[Bone.UpperArmL * 3 + 2] = p[Bone.UpperArmL * 3 + 2]! + balance;
  p[Bone.UpperArmR * 3 + 2] = p[Bone.UpperArmR * 3 + 2]! - balance;
}

/** Share of a float above the ground that the foot plant pulls down (running keeps its flight). */
export const plantShare = (w: LocoWeights): number => 1 - (1 - RUN_PLANT) * w.wRun;

/** Gait table spacing and top speed (m/s). Faster than the top entry is a plain run. */
const STEP = 0.1;
const COUNT = 29;
const TOP = STEP * (COUNT - 1);
/** Samples per baked clip when measuring, and per stored cycle of distance walked. */
const MEASURE_SAMPLES = 96;
const DIST_SAMPLES = 96;

/** Cycle length (m) per table speed, measured on the full-weight blend at that speed. */
const CYCLES = new Float64Array(COUNT);
/**
 * Locomotion pose per table speed at DIST_SAMPLES even steps of distance through one cycle (the
 * gait warp baked in), so a frame needs one bilinear lookup instead of warping and sampling each
 * clip. About 400 KB.
 */
const POSES = new Float32Array(COUNT * DIST_SAMPLES * POSE_SIZE);

(() => {
  const w: LocoWeights = { wIdle: 0, wShort: 0, wWalk: 0, wRun: 0 };
  const pose = new Float32Array(POSE_SIZE);
  const data = new Float32Array(MEASURE_SAMPLES * POSE_SIZE);
  for (let k = 0; k < COUNT; k++) {
    locoWeights(k * STEP, 1, w);
    for (let i = 0; i < MEASURE_SAMPLES; i++) {
      pose.fill(0);
      addLocomotion(w, i / MEASURE_SAMPLES, pose);
      squareLegs(pose);
      data.set(pose, i * POSE_SIZE);
    }
    const g = measureGait({ n: MEASURE_SAMPLES, data }, plantShare(w));
    CYCLES[k] = g.cycle;
    for (let j = 0; j < DIST_SAMPLES; j++) {
      pose.fill(0);
      addLocomotion(w, gaitPhase(g, j / DIST_SAMPLES), pose);
      POSES.set(pose, (k * DIST_SAMPLES + j) * POSE_SIZE);
    }
  }
})();

/** Table lookup scratch: entry index and blend toward the next entry. */
let tk = 0;
let tf = 0;
function locate(v: number): void {
  const x = (v > 0 ? (v < TOP ? v : TOP) : 0) / STEP;
  tk = Math.floor(x);
  tf = x - tk;
  if (tk >= COUNT - 1) {
    tk = COUNT - 2;
    tf = 1;
  }
}

/** Meters walked per full gait cycle at smoothed speed `v`. */
export function cycleAt(v: number): number {
  locate(v);
  const a = CYCLES[tk]!;
  return a + (CYCLES[tk + 1]! - a) * tf;
}

/**
 * out += weight * locomotion pose at smoothed speed `v` and distance fraction `d` through the
 * cycle (wraps). With weight = move share this equals the short, walk and run layers together.
 */
export function sampleLocomotion(v: number, d: number, weight: number, out: Float32Array): void {
  locate(v);
  const x = (d - Math.floor(d)) * DIST_SAMPLES;
  let j0 = Math.floor(x);
  const a = x - j0;
  if (j0 >= DIST_SAMPLES) j0 = 0;
  const j1 = j0 + 1 === DIST_SAMPLES ? 0 : j0 + 1;
  const r00 = (tk * DIST_SAMPLES + j0) * POSE_SIZE;
  const r01 = (tk * DIST_SAMPLES + j1) * POSE_SIZE;
  const r10 = r00 + DIST_SAMPLES * POSE_SIZE;
  const r11 = r01 + DIST_SAMPLES * POSE_SIZE;
  // Full runs, slow shuffles and exact table speeds only need one row.
  const p = POSES;
  if (tf === 0 || tf === 1) {
    const from = tf === 0 ? r00 : r10;
    const to = tf === 0 ? r01 : r11;
    const blend = weight * a;
    const keep = weight - blend;
    for (let c = 0; c < POSE_SIZE; c++) {
      out[c] = out[c]! + keep * p[from + c]! + blend * p[to + c]!;
    }
    return;
  }
  const w10 = weight * tf;
  const w00 = weight - w10;
  const w01 = w00 * a;
  const w11 = w10 * a;
  const v00 = w00 - w01;
  const v10 = w10 - w11;
  for (let c = 0; c < POSE_SIZE; c++) {
    out[c] = out[c]! + v00 * p[r00 + c]! + w01 * p[r01 + c]! + v10 * p[r10 + c]! + w11 * p[r11 + c]!;
  }
}
