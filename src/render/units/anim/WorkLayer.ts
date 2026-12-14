// Work layer (docs/TECH.md sections 22.4 and 30): picks the work clip for a soldier's job or field
// work, fades it in once he stands at it and out when he leaves or has to fight, turns him to face it,
// and blends the clip over locomotion: arms absolute, the body and legs as offsets while standing (a
// kneel replaces the legs). Clips with a blow play on the soldier's work beat (render/workBeat.ts), so
// every blow lands when the work effects and sounds do; each worker has his own beat, so a crowd never
// swings in step. Reading has no blow and plays at the reader's own pace. Allocation free.

import { lerpAngle } from '../../../core/math';
import { beatClipTime } from '../../workBeat';
import { Bone, OFFSET, POSE_SIZE } from '../rig';
import { KEYS, keysAt, LEG_FROM, LEG_TO } from './act';
import { beatOfWork, Work, workClip } from './clipsWork';
import type { SoldierAnim } from './SoldierAnim';

/** Fade rates (1/s) in and out, and the facing turn rate toward the building (1/s). */
const IN_RATE = 5;
const OUT_RATE = 8;
const TURN_RATE = 7;
const EPS = 0.002;

// Identical frame time for the whole crew. Share the three exponential fades.
let lastDt = -1;
let workIn = 0;
let workOut = 0;
let turnShare = 0;

const ARM_FROM = Bone.UpperArmL * 3;
const ARM_TO = Bone.ThighL * 3;

/**
 * Per-frame work state. `kind` is the work the soldier should play now (Work.None when he walks,
 * fights or has no job); `turn` the facing change (rad) that turns him to his building. A new kind
 * waits until the old clip has faded out.
 */
export function updateWork(st: SoldierAnim, kind: Work, turn: number, dt: number): void {
  const set = st.set;
  const clips = set !== null ? set.work : null;
  let want: Work = clips !== null ? kind : Work.None;
  if (want !== Work.None && st.workKind !== want) {
    if (st.work > EPS) want = Work.None;
    else {
      const clip = workClip(clips!, want, st.workVariant);
      st.workKind = clip !== null ? want : Work.None;
      st.workClip = clip;
      if (clip === null) want = Work.None;
    }
  }
  if (!(dt > 0)) return;
  if (dt !== lastDt) {
    lastDt = dt;
    workIn = 1 - Math.exp(-dt * IN_RATE);
    workOut = 1 - Math.exp(-dt * OUT_RATE);
    turnShare = 1 - Math.exp(-dt * TURN_RATE);
  }
  const on = want !== Work.None;
  st.work += ((on ? 1 : 0) - st.work) * (on ? workIn : workOut);
  if (!on && st.work < EPS) {
    st.work = 0;
    st.workKind = Work.None;
    st.workClip = null;
  }
  // A job directly behind the worker can jump from +pi to -pi when the
  // nearest point moves slightly. Turn through the short arc, even there.
  const aim = on ? turn : 0;
  if (aim !== st.workTurn) st.workTurn = lerpAngle(st.workTurn, aim, turnShare);
  if (!on && Math.abs(st.workTurn) < 1e-4) st.workTurn = 0;
}

/** Clip time of the soldier's work clip at sim time `now`: on his beat, or (reading) at his own pace. */
export function workTime(st: SoldierAnim, now: number): number {
  const clip = st.workClip;
  if (clip === null) return 0;
  const beat = clip.hit >= 0 ? beatOfWork(st.workKind) : null;
  if (beat === null) return (now + st.workOffset) * st.workRate;
  return beatClipTime(beat, st.beatKey, now, clip.hit, clip.rest, clip.dur);
}

/** Blend the work clip into `pose` (carry plus locomotion). `stand`: the standing share (1 - move). */
export function applyWork(pose: Float32Array, st: SoldierAnim, now: number, stand: number): void {
  const clip = st.workClip;
  const w = st.work;
  if (clip === null || w <= EPS) return;
  keysAt(clip, workTime(st, now));
  const ka = KEYS.a;
  const kb = KEYS.b;
  const e = KEYS.e;
  for (let c = ARM_FROM; c < ARM_TO; c++) {
    const v = ka[c]! + (kb[c]! - ka[c]!) * e;
    pose[c] = pose[c]! + (v - pose[c]!) * w;
  }
  for (let c = 0; c < ARM_FROM; c++) pose[c] = pose[c]! + (ka[c]! + (kb[c]! - ka[c]!) * e) * w;
  for (let c = OFFSET; c < POSE_SIZE; c++) pose[c] = pose[c]! + (ka[c]! + (kb[c]! - ka[c]!) * e) * w;
  if (clip.legsReplace) {
    for (let c = LEG_FROM; c < LEG_TO; c++) {
      const v = ka[c]! + (kb[c]! - ka[c]!) * e;
      pose[c] = pose[c]! + (v - pose[c]!) * w;
    }
  } else {
    const lw = w * stand;
    for (let c = LEG_FROM; c < LEG_TO; c++) pose[c] = pose[c]! + (ka[c]! + (kb[c]! - ka[c]!) * e) * lw;
  }
}
