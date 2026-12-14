// The torch throw clip (play-test round 2, docs/TECH.md section 33.x): one shot, TORCH.clip long, the
// torch leaving the hand TORCH.release in, thrown with the free arm so the weapon stays in the weapon
// hand (an archer's right arm, everyone else's left), for foot soldiers of every family and riders.

import { describe, expect, it } from 'vitest';
import { TORCH } from '../../src/data/weapons';
import { UNIT_TYPES, type UnitTypeDef as UnitType } from '../../src/data/units';
import { ARM_L, ARM_R, bakeHook, type ActClip } from '../../src/render/units/anim/act';
import { clipFor } from '../../src/render/units/anim/CombatLayer';
import { combatSetFor, type CombatSet } from '../../src/render/units/anim/combatSet';
import { TORCH_RELEASE, torchRightHanded } from '../../src/render/units/anim/clipsTorch';
import { buildVisual } from '../../src/render/units/build';
import { Bone, BONES_SIZE, GRIP, bonePoint, solvePose } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import type { Soldier } from '../../src/sim/types';

/** Worst fist miss (m) of the torch keys' arm solves. */
let worstFist = 0;
bakeHook.report = (clip, _t, _left, fist) => {
  if (clip.startsWith('torch.')) worstFist = Math.max(worstFist, fist);
};

const setOf = (type: UnitType): CombatSet => {
  const def = VISUALS[type.visual];
  return combatSetFor(def.weapon, def.shield, type.mount === 'horse', buildVisual(def));
};

/** One military unit type per weapon family, shield and mount found in the data. */
function samples(): UnitType[] {
  const seen = new Set<string>();
  const out: UnitType[] = [];
  for (const t of UNIT_TYPES) {
    if (t.role !== 'military') continue;
    const def = VISUALS[t.visual];
    if (def === undefined) continue;
    const key = `${def.weapon}:${def.shield}:${t.mount === 'horse'}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

const fist = new Float32Array(BONES_SIZE);
const p = { x: 0, y: 0, z: 0 };
/** Model-space fist of the left or right arm in a key pose. */
function fistAt(pose: Float32Array, left: boolean): { x: number; y: number; z: number } {
  solvePose(pose, fist);
  bonePoint(fist, left ? Bone.ForearmL : Bone.ForearmR, left ? [-GRIP[0], GRIP[1], GRIP[2]] : GRIP, p);
  return { x: p.x, y: p.y, z: p.z };
}

const keyAt = (clip: ActClip, t: number): Float32Array => clip.keys.find((k) => Math.abs(k.t - t) < 1e-6)!.pose;

describe('torch throw clip', () => {
  it('every military family plays a one shot throw with the free arm, the torch high at the release', () => {
    const list = samples();
    expect(list.length).toBeGreaterThan(4);
    for (const type of list) {
      const set = setOf(type);
      if (set.kind === 'crew' || set.kind === 'rammer') {
        expect(set.torch, type.id).toBeNull();
        continue;
      }
      const clip = set.torch!;
      expect(clip, type.id).not.toBeNull();
      expect(clip.dur).toBeCloseTo(TORCH.clip, 6);
      expect(clip.hold || clip.fill || clip.cyclic).toBe(false);
      expect(clip.minPlay).toBeGreaterThan(TORCH_RELEASE);
      const right = torchRightHanded(set.kind);
      expect(clip.mask, type.id).toBe(right ? ARM_R : ARM_L);
      // Cocked behind the head, then released high and forward over the shoulder.
      const cock = fistAt(keyAt(clip, 0.2), !right);
      const rel = fistAt(keyAt(clip, TORCH_RELEASE), !right);
      expect(cock.y, type.id).toBeGreaterThan(1.45);
      expect(rel.y, type.id).toBeGreaterThan(1.55);
      expect(rel.z - cock.z, type.id).toBeGreaterThan(0.3);
      // On the throwing arm's side of the body.
      expect(Math.sign(rel.x), type.id).toBe(right ? -1 : 1);
    }
    expect(worstFist).toBeLessThan(0.08);
  });

  it("the 'torch' action plays the set's torch clip, on foot and mounted", () => {
    const foot = samples().find((t) => t.mount !== 'horse' && VISUALS[t.visual]!.weapon === 'sword')!;
    const rider = samples().find((t) => t.mount === 'horse')!;
    for (const type of [foot, rider]) {
      const set = setOf(type);
      const so = { action: 'torch', actionStart: 0, actionDur: TORCH.clip, foe: -1, slot: 0, id: 1 } as unknown as Soldier;
      expect(clipFor(set, so, type.mount === 'horse')).toBe(set.torch);
    }
  });
});
