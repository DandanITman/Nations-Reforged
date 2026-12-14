// The pick swings in its strike plane (play-test round 5): the pick head (civilGear.ts pick) runs
// half way between the carry frame's forward and sideways, and the pick clip turns the forearm so
// that line lies in the vertical plane of the swing at the raise and the blow, not across it.

import { describe, expect, it } from 'vitest';
import { getUnitType } from '../../src/data/units';
import { sampleAct } from '../../src/render/units/anim/act';
import { carryFor } from '../../src/render/units/anim/carry';
import { combatSetFor } from '../../src/render/units/anim/combatSet';
import { buildVisual } from '../../src/render/units/build';
import { Bone, BONES_SIZE, MAT_SIZE, POSE_SIZE, solvePose } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { TOOL_AXIS } from '../../src/render/units/visuals/civilGear';
import { perp } from '../../src/render/units/visuals/shapes';

type V = [number, number, number];

/** Forearm R rotation times v (or its transpose times v). */
function turn(b: Float32Array, v: V, inverse = false): V {
  const o = Bone.ForearmR * MAT_SIZE;
  const r = (i: number, j: number): number => b[o + i * 4 + j]!;
  const out: V = [0, 0, 0];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[i] += (inverse ? r(j, i) : r(i, j)) * v[j]!;
  return out;
}

const cross = (a: readonly number[], b: readonly number[]): V => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
const unit = (v: V): V => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};

describe('pick swing', () => {
  it('keeps the pick head in the swing plane at the raise and the blow', () => {
    const def = VISUALS[getUnitType('eg_citizen').visual];
    const set = combatSetFor(def.weapon, def.shield, false, buildVisual(def));
    const carry = new Float32Array(BONES_SIZE);
    solvePose(carryFor('tool', false).base, carry);
    // The head line in the carry pose's model space, carried into forearm space.
    const f = perp(TOOL_AXIS, [0, 0, 1]);
    const s = unit(cross(TOOL_AXIS, f));
    const head = turn(carry, unit([f[0] + s[0], f[1] + s[1], f[2] + s[2]]), true);
    const clip = set.work!.pick!;
    const pose = new Float32Array(POSE_SIZE);
    const bones = new Float32Array(BONES_SIZE);
    // Raise, the blow and the bite: the head's sideways (x) share stays small (under about 20 degrees).
    for (const t of [0, 0.46, 0.58]) {
      sampleAct(clip, t, pose);
      solvePose(pose, bones);
      const h = turn(bones, head);
      expect(Math.abs(h[0]), `t ${t}`).toBeLessThan(0.35);
    }
  });
});
