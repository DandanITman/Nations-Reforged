// The mallet lands on a flat face (play-test round 16): the head line (civilGear.ts malletHead) lies
// in the vertical plane of the swing at the wind-up and the blow of both hammer clips, not across it.
// Before, the head ran along the carry frame's forward and the blow landed on the side of the head.

import { describe, expect, it } from 'vitest';
import { getUnitType } from '../../src/data/units';
import { sampleAct } from '../../src/render/units/anim/act';
import { carryFor } from '../../src/render/units/anim/carry';
import { combatSetFor } from '../../src/render/units/anim/combatSet';
import { buildVisual } from '../../src/render/units/build';
import { Bone, bonePoint, BONES_SIZE, GRIP, MAT_SIZE, POSE_SIZE, solvePose } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { MALLET_LEN, TOOL_AXIS, malletHead } from '../../src/render/units/visuals/civilGear';

type V = [number, number, number];

/** Forearm R rotation times v (or its transpose times v). */
function turn(b: Float32Array, v: readonly number[], inverse = false): V {
  const o = Bone.ForearmR * MAT_SIZE;
  const r = (i: number, j: number): number => b[o + i * 4 + j]!;
  const out: V = [0, 0, 0];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[i] += (inverse ? r(j, i) : r(i, j)) * v[j]!;
  return out;
}

describe('hammer swing', () => {
  for (const id of ['eg_citizen', 'jp_citizen', 'en_citizen']) {
    it(`${id}: the mallet head lies in the swing plane and a face leads the blow`, () => {
      const def = VISUALS[getUnitType(id).visual];
      const vis = buildVisual(def);
      const set = combatSetFor(def.weapon, def.shield, false, vis);
      const carry = new Float32Array(BONES_SIZE);
      solvePose(carryFor('tool', false).base, carry);
      const head = turn(carry, malletHead(), true);
      const shaft = turn(carry, TOOL_AXIS, true);
      const fist = { x: 0, y: 0, z: 0 };
      const pose = new Float32Array(POSE_SIZE);
      const bones = new Float32Array(BONES_SIZE);
      const at = (clip: (typeof set.work & object)['hammer'][number], t: number): { h: V; c: V } => {
        sampleAct(clip, t, pose);
        solvePose(pose, bones);
        // The head centre: MALLET_LEN up the shaft from the fist.
        bonePoint(bones, Bone.ForearmR, GRIP, fist);
        const d = turn(bones, shaft);
        return { h: turn(bones, head), c: [fist.x + d[0] * MALLET_LEN, fist.y + d[1] * MALLET_LEN, fist.z + d[2] * MALLET_LEN] };
      };
      for (const clip of set.work!.hammer) {
        // The head's sideways (x) share stays small: under about 30 degrees at the wind-up, 20 at the blow.
        expect(Math.abs(at(clip, 0).h[0]), `${clip.name} wind-up`).toBeLessThan(0.5);
        expect(Math.abs(at(clip, clip.hit).h[0]), `${clip.name} blow`).toBeLessThan(0.35);
        // Just before the blow the head centre moves along the head line (within about 35 degrees).
        const a = at(clip, clip.hit - 0.05);
        const b = at(clip, clip.hit - 0.01);
        const v: V = [b.c[0] - a.c[0], b.c[1] - a.c[1], b.c[2] - a.c[2]];
        const l = Math.hypot(...v);
        expect(l, clip.name).toBeGreaterThan(0.005);
        const along = Math.abs(v[0] * b.h[0] + v[1] * b.h[1] + v[2] * b.h[2]) / l;
        expect(along, `${clip.name} face leads`).toBeGreaterThan(0.8);
      }
    });
  }
});
