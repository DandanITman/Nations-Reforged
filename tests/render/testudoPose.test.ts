// Rome's shield lock (play-test round 8, render/units/anim/clipsTestudo.ts): the stances of a squad in
// a testudo, the place of each man in the block, and the layer's blend in and out.

import { describe, expect, it } from 'vitest';
import { UNIT_TYPES } from '../../src/data/units';
import { bakeHook, LEG_FROM, LEG_TO } from '../../src/render/units/anim/act';
import { applyCombat, updateCombat } from '../../src/render/units/anim/CombatLayer';
import { combatSetFor, type CombatSet } from '../../src/render/units/anim/combatSet';
import { Lock, lockPlace } from '../../src/render/units/anim/clipsTestudo';
import { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { buildVisual, type BuiltVisual } from '../../src/render/units/build';
import { Bone, BONES_SIZE, MAT_SIZE, POSE_SIZE, solvePose } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import type { Soldier, Squad } from '../../src/sim/types';

// Worst arm solve of the lock clips, recorded while the sets below bake.
let worstFist = 0;
let worstAim = 0;
bakeHook.report = (clip, _t, left, fist, aim) => {
  if (!clip.includes('.lock') || !left) return;
  worstFist = Math.max(worstFist, fist);
  worstAim = Math.max(worstAim, aim);
};

const builts = new Map<string, BuiltVisual>();
const setOf = (id: string): CombatSet => {
  const type = UNIT_TYPES.find((t) => t.id === id)!;
  const def = VISUALS[type.visual];
  let built = builts.get(type.visual);
  if (!built) {
    built = buildVisual(def);
    builts.set(type.visual, built);
  }
  return combatSetFor(def.weapon, def.shield, type.mount === 'horse', built, { melee: type.melee, gun: type.gun });
};

/** Roman foot that forms the testudo, one per weapon family and variant. */
const TESTUDO_FOOT = ['ro_hastatus', 'ro_legionary', 'ro_menavlatos', 'ro_varangian', 'ro_palatinus'];

const bones = new Float32Array(BONES_SIZE);
/** Model-space direction of a forearm-space vector of the left forearm in `pose`. */
function leftDir(pose: Float32Array, v: readonly number[]): number[] {
  solvePose(pose, bones);
  const o = Bone.ForearmL * MAT_SIZE;
  return [0, 4, 8].map((r) => bones[o + r]! * v[0]! + bones[o + r + 1]! * v[1]! + bones[o + r + 2]! * v[2]!);
}

/** Highest point of a helmet bowl above the neck base (m); plumes and crests rise above it. */
const HELMET_TOP = 0.36;

/** Lowest shield vertex over the head and the helmet's top, in the pose (model space). */
function roofClearance(built: BuiltVisual, pose: Float32Array): { board: number; head: number } {
  solvePose(pose, bones);
  const pos = built.geometry.getAttribute('position');
  const part = built.geometry.getAttribute('rwPart');
  const at = (b: number, i: number): number[] => {
    const o = b * MAT_SIZE;
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    return [0, 4, 8].map((r) => bones[o + r]! * x + bones[o + r + 1]! * y + bones[o + r + 2]! * z + bones[o + r + 3]!);
  };
  let head = -Infinity;
  let hx0 = Infinity;
  let hx1 = -Infinity;
  let hz0 = Infinity;
  let hz1 = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    // The helmet bowl, not a plume or a crest standing off it (head bone space: the neck base at 0).
    if (Math.round(part.getX(i)) !== Bone.Head || pos.getY(i) > HELMET_TOP) continue;
    const w = at(Bone.Head, i);
    head = Math.max(head, w[1]!);
    hx0 = Math.min(hx0, w[0]!);
    hx1 = Math.max(hx1, w[0]!);
    hz0 = Math.min(hz0, w[2]!);
    hz1 = Math.max(hz1, w[2]!);
  }
  let board = Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (Math.round(part.getX(i)) !== Bone.ForearmL) continue;
    // The board, not the forearm and hand round the bone's axis.
    if (pos.getX(i) ** 2 + pos.getZ(i) ** 2 < 0.08 * 0.08) continue;
    const w = at(Bone.ForearmL, i);
    if (w[0]! > hx0 && w[0]! < hx1 && w[2]! > hz0 && w[2]! < hz1) board = Math.min(board, w[1]!);
  }
  return { board, head };
}

function fakeSoldier(id: number, slot: number): Soldier {
  return {
    id,
    slot,
    alive: true,
    pos: { x: 0, z: 0 },
    prevPos: { x: 0, z: 0 },
    facing: 0,
    prevFacing: 0,
    speed: 0,
    gait: 'idle',
    stride: 0,
    wounds: 0,
    action: 'none',
    actionStart: 0,
    actionDur: 0,
    foe: -1,
    reload: 0,
    fatigue: 0,
    diedAt: -1,
  };
}

function fakeSquad(id: string, count: number, files: number): Squad {
  const soldiers = Array.from({ length: count }, (_, i) => fakeSoldier(100 + i, i));
  return {
    type: UNIT_TYPES.find((t) => t.id === id)!,
    soldiers,
    files,
    testudo: false,
    retreating: false,
    target: -1,
    engaged: false,
    charging: false,
    gun: null,
    targetBuilding: -1,
  } as unknown as Squad;
}

describe('testudo places', () => {
  it('maps slots to the front rank, the outer files and the roof', () => {
    // 12 men in 4 files: rank 0 front; ranks 1 and 2: slot 4 and 8 on the right (most negative lx),
    // 7 and 11 on the left, the middle under the roof.
    expect([0, 1, 2, 3].map((s) => lockPlace(s, 4, 12))).toEqual([Lock.Front, Lock.Front, Lock.Front, Lock.Front]);
    expect([4, 5, 6, 7].map((s) => lockPlace(s, 4, 12))).toEqual([Lock.Right, Lock.Roof, Lock.Roof, Lock.Left]);
    expect([8, 9, 10, 11].map((s) => lockPlace(s, 4, 12))).toEqual([Lock.Right, Lock.Roof, Lock.Roof, Lock.Left]);
    // A short last rank has its own outer files.
    expect([8, 9, 10].map((s) => lockPlace(s, 4, 11))).toEqual([Lock.Right, Lock.Roof, Lock.Left]);
    expect(lockPlace(8, 4, 9)).toBe(Lock.Left);
    // One rank: all front. One file: all front, then the left file.
    expect(lockPlace(3, 6, 5)).toBe(Lock.Front);
    expect(lockPlace(2, 1, 4)).toBe(Lock.Left);
  });
});

describe('testudo stances', () => {
  it('exist only for shield sets on foot', () => {
    for (const id of TESTUDO_FOOT) expect(setOf(id).lock, id).not.toBeNull();
    // Riders, archers and shieldless foot have none.
    expect(setOf('ro_eques').lock).toBeNull();
    expect(setOf('ro_sagittarius').lock).toBeNull();
    expect(setOf('en_longbowman').lock).toBeNull();
  });

  it('solve the shield arm and hold the board where the place wants it', () => {
    for (const id of TESTUDO_FOOT) {
      const set = setOf(id);
      const lk = set.lock!;
      for (const c of lk) {
        expect(c.cyclic, c.name).toBe(true);
        for (const k of c.keys) expect(k.pose.every(Number.isFinite), c.name).toBe(true);
      }
      const n = (p: Lock): number[] => leftDir(lk[p].keys[0]!.pose, set.axisL!);
      // Front: the face square ahead; left file: out to the left (+x); right file: to the front right;
      // roof: up and a little forward.
      expect(n(Lock.Front)[2]!, id).toBeGreaterThan(0.97);
      expect(n(Lock.Left)[0]!, id).toBeGreaterThan(0.95);
      expect(n(Lock.Right)[0]!, id).toBeLessThan(-0.5);
      expect(n(Lock.Right)[2]!, id).toBeGreaterThan(0.6);
      const roof = n(Lock.Roof);
      expect(roof[1]!, id).toBeGreaterThan(0.9);
      expect(roof[2]!, id).toBeGreaterThan(0.1);
    }
    // The fist and the face were reachable in every key.
    expect(worstFist).toBeLessThan(0.02);
    expect(worstAim).toBeLessThan(0.03);
  });

  it('keep the boards upright on the front and the flanks (no rolled shields)', () => {
    // The board's top in the carry is model +y; in forearm space it is the carry's up carried back.
    for (const id of TESTUDO_FOOT) {
      const set = setOf(id);
      solvePose(set.carry.base, bones);
      const o = Bone.ForearmL * MAT_SIZE;
      const up = [bones[o + 4]!, bones[o + 5]!, bones[o + 6]!];
      for (const p of [Lock.Front, Lock.Left, Lock.Right]) expect(leftDir(set.lock![p].keys[0]!.pose, up)[1]!, `${id} ${p}`).toBeGreaterThan(0.97);
      // The roof's top points back.
      expect(leftDir(set.lock![Lock.Roof].keys[0]!.pose, up)[2]!, id).toBeLessThan(-0.85);
    }
  });

  it('raise the roof shield over the head, not through it', () => {
    for (const id of TESTUDO_FOOT) {
      const type = UNIT_TYPES.find((t) => t.id === id)!;
      const set = setOf(id);
      const built = builts.get(type.visual)!;
      const { board, head } = roofClearance(built, set.lock![Lock.Roof].keys[0]!.pose);
      expect(board, id).toBeLessThan(Infinity);
      expect(board - head, id).toBeGreaterThan(0.015);
    }
  });
});

describe('testudo layer', () => {
  it('locks in over about 0.3 s, keeps the combat layer running and opens again', () => {
    const sq = fakeSquad('ro_legionary', 12, 4);
    const so = sq.soldiers[5]!;
    const st = new SoldierAnim(so.id);
    st.set = setOf('ro_legionary');
    sq.testudo = true;
    let t = 0;
    const step = (n: number): void => {
      for (let i = 0; i < n; i++) {
        t += 1 / 60;
        updateCombat(st, so, sq, t, 1 / 60);
      }
    };
    step(6);
    expect(st.lock).toBeGreaterThan(0.2);
    expect(st.lock).toBeLessThan(0.5);
    expect(st.fighting).toBe(true);
    step(14);
    expect(st.lock).toBe(1);
    expect(st.lockPlace).toBe(Lock.Roof);
    // A duel takes the man out of the lock; the others keep it.
    so.foe = 3;
    step(20);
    expect(st.lock).toBe(0);
    so.foe = -1;
    step(30);
    expect(st.lock).toBe(1);
    // Slots repacked: the shield moves to the new place over a blend.
    so.slot = 1;
    step(1);
    expect(st.lockPlace).toBe(Lock.Front);
    expect(st.lockFrom).toBe(Lock.Roof);
    expect(st.lockMix).toBeLessThan(0.1);
    step(30);
    expect(st.lockMix).toBe(1);
    // Fleeing opens it at once in the sim; the render fades it out.
    sq.retreating = true;
    step(20);
    expect(st.lock).toBe(0);
    sq.retreating = false;
    sq.testudo = false;
    step(5);
    expect(st.lock).toBe(0);
  });

  it('drives both arms and leaves the walking legs alone', () => {
    const sq = fakeSquad('ro_hastatus', 12, 4);
    sq.testudo = true;
    const so = sq.soldiers[0]!;
    const st = new SoldierAnim(so.id);
    const set = setOf('ro_hastatus');
    st.set = set;
    for (let i = 0; i < 40; i++) updateCombat(st, so, sq, i / 60, 1 / 60);
    expect(st.lock).toBe(1);
    const pose = new Float32Array(POSE_SIZE);
    for (let i = 0; i < POSE_SIZE; i++) pose[i] = 0.01 * (i % 7);
    const walk = pose.slice();
    // Walking (stand 0): the legs keep their stride, the arms take the lock.
    applyCombat(walk, st, 1, 0);
    for (let c = LEG_FROM; c < LEG_TO; c++) expect(walk[c]).toBeCloseTo(pose[c]!, 6);
    const front = set.lock![Lock.Front];
    const ua = Bone.UpperArmL * 3;
    for (let c = ua; c < ua + 6; c++) expect(Math.abs(walk[c]! - front.keys[0]!.pose[c]!)).toBeLessThan(0.05);
    // Standing: the knees soften behind the shield.
    const stand = pose.slice();
    applyCombat(stand, st, 1, 1);
    expect(stand[Bone.ShinL * 3]!).toBeGreaterThan(pose[Bone.ShinL * 3]! + 0.1);
  });
});
