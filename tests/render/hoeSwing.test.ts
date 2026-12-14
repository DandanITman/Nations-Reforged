// The hoe is held the right way up (play-test round 6): the fist grips the handle low, the blade sits
// at the far end, and the hoe clip rolls the forearm so the blade stays in the swing plane on the soil
// side of the handle: forward and down at the raise, down into the soil at the blow and the drag.

import { describe, expect, it } from 'vitest';
import { getUnitType } from '../../src/data/units';
import { bakeHook, sampleAct } from '../../src/render/units/anim/act';
import { carryFor } from '../../src/render/units/anim/carry';
import { combatSetFor } from '../../src/render/units/anim/combatSet';
import { buildVisual } from '../../src/render/units/build';
import { Bone, BONES_SIZE, bonePoint, GRIP, HEEL, MAT_SIZE, POSE_SIZE, solvePose, TOE } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { HOE_EDGE, HOE_LEN, hoeBlade, TOOL_AXIS } from '../../src/render/units/visuals/civilGear';

type V = [number, number, number];

/** Worst fist miss (m) of the hoe keys' arm solves (both hands). */
let worstFist = 0;
bakeHook.report = (clip, _t, _left, fist) => {
  if (clip === 'work.hoe') worstFist = Math.max(worstFist, fist);
};

/** Forearm R rotation times v (or its transpose times v). */
function turn(b: Float32Array, v: readonly number[], inverse = false): V {
  const o = Bone.ForearmR * MAT_SIZE;
  const r = (i: number, j: number): number => b[o + i * 4 + j]!;
  const out: V = [0, 0, 0];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[i] += (inverse ? r(j, i) : r(i, j)) * v[j]!;
  return out;
}

const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;

describe('hoe swing', () => {
  const def = VISUALS[getUnitType('eg_citizen').visual];
  const set = combatSetFor(def.weapon, def.shield, false, buildVisual(def));
  const carry = new Float32Array(BONES_SIZE);
  solvePose(carryFor('tool', false).base, carry);
  // Handle and blade lines in forearm space.
  const handle = turn(carry, TOOL_AXIS, true);
  const blade = turn(carry, hoeBlade().q, true);
  const clip = set.work!.hoe!;
  const pose = new Float32Array(POSE_SIZE);
  const bones = new Float32Array(BONES_SIZE);
  const fist = { x: 0, y: 0, z: 0 };
  const sole = { x: 0, y: 0, z: 0 };

  /** Handle and blade directions and the edge (its height over the lower sole) at clip time t. */
  function at(t: number): { d: V; q: V; edge: V } {
    sampleAct(clip, t, pose);
    solvePose(pose, bones);
    // The animator sets the lower sole on the ground.
    let floor = Infinity;
    for (const shin of [Bone.ShinL, Bone.ShinR]) {
      for (const pt of [HEEL, TOE]) {
        bonePoint(bones, shin, pt, sole);
        floor = Math.min(floor, sole.y);
      }
    }
    bonePoint(bones, Bone.ForearmR, GRIP, fist);
    fist.y -= floor;
    const d = turn(bones, handle);
    const q = turn(bones, blade);
    const end: V = [fist.x + d[0] * HOE_LEN, fist.y + d[1] * HOE_LEN, fist.z + d[2] * HOE_LEN];
    return { d, q, edge: [end[0] + q[0] * HOE_EDGE, end[1] + q[1] * HOE_EDGE, end[2] + q[2] * HOE_EDGE] };
  }

  it('keeps the blade in the swing plane on the soil side of the handle', () => {
    // Raise, the blow, the bite and the drag.
    for (const t of [0, 0.36, 0.5, 0.9]) {
      const { d, q } = at(t);
      // The soil side: the handle turned a quarter turn down and back in the swing plane.
      const soil = [0, -d[2], d[1]];
      const l = Math.hypot(...soil);
      expect(dot(q, soil) / l, `t ${t}`).toBeGreaterThan(0.85);
      // Little sideways share: the blade is not turned across the stroke.
      expect(Math.abs(q[0]), `t ${t}`).toBeLessThan(0.35);
    }
  });

  it('points the blade forward and down at the raise and down into the soil at the blow', () => {
    const raise = at(0);
    expect(raise.d[1]).toBeGreaterThan(0.5);
    expect(raise.q[2]).toBeGreaterThan(0.3);
    expect(raise.q[1]).toBeLessThan(0);
    const blow = at(0.36);
    // The handle runs down and forward from the fist; the blade points down at its far end.
    expect(blow.d[1]).toBeLessThan(-0.5);
    expect(blow.d[2]).toBeGreaterThan(0.3);
    expect(blow.q[1]).toBeLessThan(-0.4);
    // The edge reaches the soil a stride ahead of the feet.
    expect(blow.edge[1]).toBeLessThan(0.12);
    expect(blow.edge[2]).toBeGreaterThan(0.5);
    // Still in the soil as it sinks and as it is drawn back.
    expect(at(0.5).edge[1]).toBeLessThan(0.1);
    expect(at(0.9).edge[1]).toBeLessThan(0.12);
  });

  it('reaches every key with both hands (the fists are where the arms can put them)', () => {
    expect(worstFist).toBeLessThan(0.05);
  });
});
