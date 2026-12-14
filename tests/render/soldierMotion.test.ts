import { describe, expect, it } from 'vitest';
import { getUnitType } from '../../src/data/units';
import { Animator, FootLock } from '../../src/render/units/anim/Animator';
import { applyCombat, startReaction } from '../../src/render/units/anim/CombatLayer';
import { React, SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { updateWork } from '../../src/render/units/anim/WorkLayer';
import { Work } from '../../src/render/units/anim/clipsWork';
import { combatSetFor } from '../../src/render/units/anim/combatSet';
import { sideCycle } from '../../src/render/units/anim/loco';
import { buildVisual } from '../../src/render/units/build';
import { Bone, bonePoint, HEEL, OFFSET, POSE_SIZE } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

function setFor(id: string) {
  const def = VISUALS[getUnitType(id).visual];
  return combatSetFor(def.weapon, def.shield, false, buildVisual(def));
}
const set = setFor('jp_samurai');
const root = { x: 50, y: 0, z: 50, cos: 1, sin: 0, scale: 1 };

describe('soldier motion', () => {
  it.each([-1, 1])('moves sideways in direction %i while the supporting foot stays planted', (sign) => {
    const a = new Animator();
    const st = new SoldierAnim(12);
    st.move = 1;
    st.side = sign;
    st.speed = 1.3;
    const left = { x: 0, y: 0, z: 0 };
    const right = { ...left };
    let min = Infinity;
    let max = -Infinity;
    let lift = 0;
    for (let k = 0; k <= 30; k++) {
      st.phase = k / 60;
      a.beginFrame(1 / 60);
      a.evaluate(st, set.carry, root, null, FootLock.Off);
      bonePoint(st.bones, Bone.ShinL, HEEL, left);
      bonePoint(st.bones, Bone.ShinR, HEEL, right);
      const x = left.x + sign * st.phase * sideCycle(st.speed);
      min = Math.min(x, min);
      max = Math.max(x, max);
      lift = Math.max(lift, right.y - left.y);
      expect(left.x - right.x).toBeGreaterThan(0.08);
    }
    expect(max - min).toBeLessThan(0.04);
    expect(lift).toBeGreaterThan(0.06);
  });

  it('keeps the feet in phase as a strafe drifts across perpendicular, then parks them', () => {
    const a = new Animator();
    const st = new SoldierAnim(7);
    const w = new World(flatMap(100), { players: PLAYERS, seed: 173 });
    const so = w.spawnSquad(0, 'jp_samurai', { x: 50, z: 50 }, 0).soldiers[0]!;
    so.speed = 1;
    for (let tick = 1; tick <= 20; tick++) {
      so.pos.x = so.prevPos.x + 0.05;
      so.pos.z = so.prevPos.z + (tick % 2 ? -0.005 : 0.005);
      so.stride += 0.05;
      a.beginFrame(0.05);
      a.advance(st, so, 1, tick);
      expect(st.dir).toBe(1);
    }
    expect(st.side).toBeGreaterThan(0.98);
    so.speed = 0;
    so.pos.x = so.prevPos.x;
    so.pos.z = so.prevPos.z;
    for (let tick = 21; tick <= 40; tick++) {
      a.beginFrame(0.05);
      a.advance(st, so, 1, tick);
    }
    expect(st.side).toBe(0);
    expect(st.phase).toBe(st.lead);
  });

  it('recoils away from the impact and preserves the moving legs', () => {
    const st = new SoldierAnim(17);
    const w = new World(flatMap(100), { players: PLAYERS, seed: 124 });
    st.so = w.spawnSquad(0, 'jp_samurai', { x: 50, z: 50 }, 0).soldiers[0]!;
    st.set = set;
    for (const sign of [-1, 1]) {
      startReaction(st, React.Evade, 5, { x: st.so.pos.x + sign, z: st.so.pos.z });
      const p = new Float32Array(POSE_SIZE);
      applyCombat(p, st, 5.09, 0);
      expect(p[OFFSET]! * sign).toBeLessThan(-0.06);
      expect(p[Bone.ThighL * 3]).toBe(0);
      expect(p[Bone.ThighR * 3]).toBe(0);
    }
  });

  it('workers keep facing the job across the angle seam', () => {
    const st = new SoldierAnim(11);
    st.set = setFor('jp_citizen');
    st.workTurn = Math.PI - 0.04;
    updateWork(st, Work.Pick, -Math.PI + 0.03, 0.1);
    expect(Math.abs(st.workTurn)).toBeGreaterThan(3.1);
  });
});
