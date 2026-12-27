// The scholars' talk clip (play-test round 6, src/render/units/anim/clipsTalk.ts): staff sets have it,
// it loops seamlessly without NaN, the free hand gestures and the head nods.

import { describe, expect, it } from 'vitest';
import { getUnitType } from '../../src/data/units';
import { sampleAct } from '../../src/render/units/anim/act';
import { Work, workClip } from '../../src/render/units/anim/clipsWork';
import { combatSetFor, type CombatSet } from '../../src/render/units/anim/combatSet';
import { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { updateWork } from '../../src/render/units/anim/WorkLayer';
import { buildVisual } from '../../src/render/units/build';
import { Bone, bonePoint, BONES_SIZE, GRIP, POSE_SIZE, solvePose } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';

const setOf = (id: string): CombatSet => {
  const t = getUnitType(id);
  const def = VISUALS[t.visual];
  return combatSetFor(def.weapon, def.shield, false, buildVisual(def));
};

describe('scholar talk clip', () => {
  it('belongs to staff sets (citizens chat in their own way), loops seamlessly and stays finite', () => {
    for (const id of ['jp_scholar', 'eg_scholar', 'en_scholar']) expect(setOf(id).work!.talk, id).not.toBeNull();
    // Round 18: idle citizens talk too, with a clip of their own (clipsRest.ts).
    expect(setOf('en_citizen').work!.talk!.name).toBe('rest.chat');
    expect(setOf('en_scholar').work!.talk!.name).not.toBe('rest.chat');
    const c = setOf('en_scholar').work!.talk!;
    expect(workClip(setOf('en_scholar').work!, Work.Talk, 0)).toBe(c);
    expect(c.cyclic).toBe(true);
    const first = c.keys[0]!.pose;
    const last = c.keys[c.keys.length - 1]!.pose;
    for (let i = 0; i < POSE_SIZE; i++) expect(Math.abs(first[i]! - last[i]!), `channel ${i}`).toBeLessThan(1e-6);
    const pose = new Float32Array(POSE_SIZE);
    for (let t = -0.3; t < c.dur * 2.2; t += 0.037) {
      sampleAct(c, t, pose);
      for (let i = 0; i < POSE_SIZE; i++) expect(Number.isFinite(pose[i]!)).toBe(true);
    }
  });

  it('gestures with the free hand and keeps the book low most of the time', () => {
    const c = setOf('en_scholar').work!.talk!;
    const pose = new Float32Array(POSE_SIZE);
    const bones = new Float32Array(BONES_SIZE);
    const p = { x: 0, y: 0, z: 0 };
    let lowL = Infinity;
    let highL = -Infinity;
    let bookLow = 0;
    let n = 0;
    for (let t = 0; t < c.dur; t += 0.05) {
      sampleAct(c, t, pose);
      solvePose(pose, bones);
      bonePoint(bones, Bone.ForearmL, GRIP, p);
      lowL = Math.min(lowL, p.y);
      highL = Math.max(highL, p.y);
      bonePoint(bones, Bone.ForearmR, GRIP, p);
      if (p.y < 1.0) bookLow++;
      n++;
    }
    expect(highL - lowL).toBeGreaterThan(0.12);
    expect(bookLow / n).toBeGreaterThan(0.5);
  });

  it('the work layer fades it in for a scholar told to talk', () => {
    const a = new SoldierAnim(7);
    a.set = setOf('jp_scholar');
    for (let f = 0; f < 90; f++) updateWork(a, Work.Talk, 0.4, 1 / 30);
    expect(a.workKind).toBe(Work.Talk);
    expect(a.work).toBeGreaterThan(0.9);
    expect(a.workTurn).toBeGreaterThan(0.3);
  });
});
