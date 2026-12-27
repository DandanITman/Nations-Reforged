// Civil unit animation (docs/TECH.md section 22.4): tool and staff carry poses and fighting clips,
// the work clips (hoe, axe, pick, mallet, reading) and the work layer, and drivers seated on carts.

import { describe, expect, it } from 'vitest';
import { getUnitType } from '../../src/data/units';
import { sampleAct, type ActClip } from '../../src/render/units/anim/act';
import { Animator, FootLock, HIP_HEIGHT, type Root } from '../../src/render/units/anim/Animator';
import { carryFor } from '../../src/render/units/anim/carry';
import { Work, workClip } from '../../src/render/units/anim/clipsWork';
import { combatSetFor, type CombatSet } from '../../src/render/units/anim/combatSet';
import { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { applyWork, updateWork } from '../../src/render/units/anim/WorkLayer';
import { buildVisual } from '../../src/render/units/build';
import { Bone, bonePoint, BONES_SIZE, GRIP, HEEL, liftBones, MAT_SIZE, POSE_SIZE, solvePose, TOE } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { AXE_LEN, HOE_LEN, MALLET_LEN, PICK_LEN, TOOL_AXIS } from '../../src/render/units/visuals/civilGear';

const setOf = (id: string, mounted = false): CombatSet => {
  const t = getUnitType(id);
  const def = VISUALS[t.visual];
  return combatSetFor(def.weapon, def.shield, mounted, buildVisual(def));
};

/** Bones of a clip at time t, planted on the lowest sole point (flat ground at y = 0). */
function planted(c: ActClip, t: number): Float32Array {
  const pose = new Float32Array(POSE_SIZE);
  sampleAct(c, t, pose);
  const bones = new Float32Array(BONES_SIZE);
  solvePose(pose, bones);
  let low = Infinity;
  const o = { x: 0, y: 0, z: 0 };
  for (const b of [Bone.ShinL, Bone.ShinR]) {
    for (const p of [HEEL, TOE]) {
      bonePoint(bones, b, p, o);
      low = Math.min(low, o.y);
    }
  }
  liftBones(bones, -low);
  return bones;
}

/** Height of a point `s` meters along the right hand item (axis in forearm space). */
function itemHeight(bones: Float32Array, axis: readonly number[], s: number): number {
  const f = { x: 0, y: 0, z: 0 };
  bonePoint(bones, Bone.ForearmR, GRIP, f);
  const o = Bone.ForearmR * MAT_SIZE;
  const dy = bones[o + 4]! * axis[0]! + bones[o + 5]! * axis[1]! + bones[o + 6]! * axis[2]!;
  return f.y + dy * s;
}

const allFinite = (a: ArrayLike<number>): boolean => {
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i]!)) return false;
  return true;
};

describe('tool and staff poses', () => {
  it('carry tools at the side and staffs before the chest, not the sword pose', () => {
    const sword = carryFor('sword', false).base;
    const tool = carryFor('tool', false).base;
    const staff = carryFor('staff', false).base;
    const r = Bone.ForearmR * 3;
    expect(tool[r]).not.toBeCloseTo(sword[r]!, 3);
    expect(staff[r]).not.toBeCloseTo(sword[r]!, 3);
    // The tool fist hangs by the hip; the staff fist rides before the chest.
    const b = new Float32Array(BONES_SIZE);
    const o = { x: 0, y: 0, z: 0 };
    solvePose(tool, b);
    bonePoint(b, Bone.ForearmR, GRIP, o);
    expect(o.y).toBeLessThan(1.0);
    solvePose(staff, b);
    bonePoint(b, Bone.ForearmR, GRIP, o);
    expect(o.y).toBeGreaterThan(1.05);
    expect(o.z).toBeGreaterThan(0.25);
  });

  it('fight with their own two-handed clips', () => {
    const tool = setOf('jp_citizen');
    const staff = setOf('en_priest');
    for (const s of [tool, staff]) {
      expect(s.swings.length).toBe(3);
      for (const sw of s.swings) {
        expect(sw.hit).toBeGreaterThan(0.15);
        expect(sw.hit).toBeLessThan(sw.dur);
        for (const k of sw.keys) expect(allFinite(k.pose)).toBe(true);
      }
    }
    expect(tool.swings[0]!.name.startsWith('tool.')).toBe(true);
    expect(staff.swings[0]!.name.startsWith('staff.')).toBe(true);
    // A scholar's book is too short to grip with both hands: he swings it one-handed.
    const scholar = setOf('en_scholar');
    expect(scholar.reachR).toBeGreaterThan(0);
    expect(scholar.reachR).toBeLessThan(0.5);
    expect(scholar.swings[0]!.name.startsWith('staff.')).toBe(false);
    for (const id of ['jp_priest', 'eg_priest', 'en_merchant']) expect(setOf(id).swings[0]!.name.startsWith('staff.'), id).toBe(true);
    // The tool's hand axis is the authored tool axis carried into forearm space.
    expect(tool.axisR).not.toBeNull();
    expect(Math.hypot(...tool.axisR!)).toBeCloseTo(1, 5);
    expect(TOOL_AXIS[1]).toBeGreaterThan(0.9);
  });
});

describe('work clips', () => {
  const tool = setOf('eg_citizen');
  const scholar = setOf('en_scholar');
  const clips = (): [string, ActClip][] => {
    const w = tool.work!;
    return [
      ['hoe', w.hoe!],
      ['chop', w.chop!],
      ['pick', w.pick!],
      ['hammer', w.hammer[0]!],
      ['hammer kneeling', w.hammer[1]!],
      ['read', scholar.work!.read!],
      ['chat', w.talk!],
      ['lookout', w.rest![0]!],
      ['stretch', w.rest![1]!],
    ];
  };

  it('exist for tool users and scholars (foot soldiers get field work clips), and loop seamlessly without NaN', () => {
    expect(setOf('jp_citizen').work).not.toBeNull();
    expect(setOf('jp_scholar').work!.read).not.toBeNull();
    expect(setOf('jp_mounted_samurai', true).work).toBeNull();
    // A man-at-arms digging in pounds with his pommel (clipsField.ts): no trade clips, no reading.
    const field = setOf('en_man_at_arms').work!;
    expect(field.hammer[0]!.name.startsWith('field.')).toBe(true);
    expect(field.pick).toBeNull();
    expect(field.read).toBeNull();
    // Drivers sit: no work clips on a cart.
    expect(setOf('en_supply', true).work).toBeNull();
    const out = new Float32Array(POSE_SIZE);
    for (const [name, c] of clips()) {
      expect(c.cyclic, name).toBe(true);
      const first = c.keys[0]!.pose;
      const last = c.keys[c.keys.length - 1]!.pose;
      for (let i = 0; i < POSE_SIZE; i++) expect(Math.abs(first[i]! - last[i]!), `${name} channel ${i}`).toBeLessThan(1e-6);
      for (let t = -0.3; t < c.dur * 2.2; t += 0.037) {
        sampleAct(c, t, out);
        expect(allFinite(out), `${name} at ${t.toFixed(2)}`).toBe(true);
      }
    }
  });

  it('strike the ground and wind up high: strong key poses', () => {
    const w = tool.work!;
    const axis = tool.axisR!;
    // Hoe: the blade end of the handle comes down to the soil and up over the head.
    const hoeLow = Math.min(...[0.36, 0.5].map((t) => itemHeight(planted(w.hoe!, t), axis, HOE_LEN)));
    const hoeHigh = itemHeight(planted(w.hoe!, 0), axis, HOE_LEN);
    expect(hoeLow).toBeLessThan(0.4);
    expect(hoeHigh).toBeGreaterThan(1.8);
    // Pick: raised over the head, driven into the rock in front.
    expect(itemHeight(planted(w.pick!, 0), axis, PICK_LEN)).toBeGreaterThan(1.9);
    expect(itemHeight(planted(w.pick!, 0.46), axis, PICK_LEN)).toBeLessThan(0.5);
    // Axe: wound up high, then level into a trunk at waist height.
    expect(itemHeight(planted(w.chop!, 0), axis, AXE_LEN)).toBeGreaterThan(1.8);
    const bite = itemHeight(planted(w.chop!, 0.4), axis, AXE_LEN);
    expect(bite).toBeGreaterThan(0.75);
    expect(bite).toBeLessThan(1.35);
    // The kneeling hammer works low; the standing one at chest height.
    expect(itemHeight(planted(w.hammer[1]!, 0.28), axis, MALLET_LEN)).toBeLessThan(0.75);
    expect(itemHeight(planted(w.hammer[0]!, 0.24), axis, MALLET_LEN)).toBeGreaterThan(1.0);
  });

  it('a crowd works out of step: each soldier has his own rate and phase', () => {
    const anim = new Animator();
    const root: Root = { x: 0, y: 0, z: 0, cos: 1, sin: 0, scale: 1 };
    const poses: Float32Array[] = [];
    for (const id of [3, 4, 5]) {
      const a = new SoldierAnim(id);
      a.set = tool;
      a.work = 1;
      a.workKind = Work.Hoe;
      a.workClip = tool.work!.hoe;
      anim.beginFrame(1 / 60, 12.3);
      anim.evaluate(a, tool.carry, root, null, FootLock.Off);
      expect(allFinite(a.bones)).toBe(true);
      poses.push(a.bones.slice());
    }
    const gap = (p: Float32Array, q: Float32Array): number => p.reduce((m, v, i) => Math.max(m, Math.abs(v - q[i]!)), 0);
    expect(gap(poses[0]!, poses[1]!)).toBeGreaterThan(0.02);
    expect(gap(poses[1]!, poses[2]!)).toBeGreaterThan(0.02);
  });

  it('every work clip evaluates through the animator without NaN, standing and walking off', () => {
    const anim = new Animator();
    const root: Root = { x: 10, y: 3, z: 10, cos: 1, sin: 0, scale: 1 };
    for (const [name, c] of clips()) {
      const a = new SoldierAnim(9);
      a.set = name === 'read' ? scholar : tool;
      a.workClip = c;
      a.workKind = Work.Hoe;
      a.work = 1;
      for (let f = 0; f < 240; f++) {
        anim.beginFrame(1 / 60, f / 60);
        if (f > 160) a.move = Math.min(1, a.move + 0.05);
        anim.evaluate(a, a.set.carry, root, null, f % 2 ? FootLock.Off : FootLock.Release);
        expect(allFinite(a.bones), `${name} frame ${f}`).toBe(true);
      }
    }
  });

  it('fades in at the building, waits for the old clip to fade before a new job, and turns to face it', () => {
    const a = new SoldierAnim(21);
    a.set = tool;
    const dt = 1 / 60;
    for (let f = 0; f < 120; f++) updateWork(a, Work.Pick, 0.8, dt);
    expect(a.workKind).toBe(Work.Pick);
    expect(a.workClip).toBe(tool.work!.pick);
    expect(a.work).toBeGreaterThan(0.95);
    expect(a.workTurn).toBeCloseTo(0.8, 1);
    // A new job: the pick fades out first, then the axe comes in.
    updateWork(a, Work.Chop, 0, dt);
    expect(a.workKind).toBe(Work.Pick);
    for (let f = 0; f < 240; f++) updateWork(a, Work.Chop, 0, dt);
    expect(a.workKind).toBe(Work.Chop);
    expect(a.work).toBeGreaterThan(0.95);
    expect(Math.abs(a.workTurn)).toBeLessThan(0.01);
    // Walking away: the clip fades and clears.
    for (let f = 0; f < 120; f++) updateWork(a, Work.None, 0, dt);
    expect(a.work).toBe(0);
    expect(a.workClip).toBeNull();
    // A kind the set does not have (a citizen told to read) plays nothing.
    for (let f = 0; f < 60; f++) updateWork(a, Work.Read, 0, dt);
    expect(a.work).toBe(0);
    expect(workClip(tool.work!, Work.Read, 0)).toBeNull();
  });

  it('applyWork leaves the pose alone at zero weight', () => {
    const a = new SoldierAnim(2);
    a.set = tool;
    a.workClip = tool.work!.hoe;
    a.work = 0;
    const pose = new Float32Array(POSE_SIZE).fill(0.1);
    const before = pose.slice();
    applyWork(pose, a, 3, 1);
    expect(Array.from(pose)).toEqual(Array.from(before));
  });
});

describe('cart drivers', () => {
  it('sit on the bench with their feet down to the footboard', () => {
    const set = setOf('jp_supply', true);
    expect(set.mounted).toBe(true);
    const a = new SoldierAnim(14);
    a.set = set;
    const anim = new Animator();
    anim.beginFrame(1 / 60, 1);
    anim.evaluateRider(a, set.carry, { y: 1, pitch: 0.05, roll: -0.03, phase: 0.3, gallop: 0 }, true);
    expect(allFinite(a.bones)).toBe(true);
    const hip = a.bones[Bone.Pelvis * MAT_SIZE + 7]!;
    expect(hip).toBeCloseTo(HIP_HEIGHT, 1);
    const knee = { x: 0, y: 0, z: 0 };
    const heel = { x: 0, y: 0, z: 0 };
    bonePoint(a.bones, Bone.ShinL, [0, 0, 0], knee);
    bonePoint(a.bones, Bone.ShinL, HEEL, heel);
    // Thighs near level and forward, shins down.
    expect(Math.abs(knee.y - hip)).toBeLessThan(0.12);
    expect(knee.z).toBeGreaterThan(0.35);
    expect(hip - heel.y).toBeGreaterThan(0.4);
  });
});
