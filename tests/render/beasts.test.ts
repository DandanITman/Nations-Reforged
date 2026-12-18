// Guard animal models and poses (play-test round 5, render/units/beast): each species builds a closed
// low poly model of a sensible size, and every pose (idle, walk, gallop, bite, swipe, knockdown,
// death) gives finite bone matrices with the paws near the ground while standing.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { BeastVisual } from '../../src/data/units';
import { UNIT_TYPES } from '../../src/data/units';
import { buildBeast } from '../../src/render/units/beast/beastModel';
import { BeastPoser, BeastState, type BeastInput } from '../../src/render/units/beast/beastPose';
import { BB, beastJoints, SPECS } from '../../src/render/units/beast/beastRig';
import { M34 } from '../../src/render/units/mount/mat34';
import { PAINT_DECAY } from '../../src/render/units/mount/rigidMaterial';
import { BeastRenderer } from '../../src/render/units/beast/BeastRenderer';
import { BONES_FADE, BONES_KEEP, CORPSE_DECAY } from '../../src/render/units/Corpses';
import { squadVisibility } from '../../src/render/fog/visibility';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

const KINDS: BeastVisual[] = ['en_mastiff', 'eg_lion', 'jp_hound'];

const input = (over: Partial<BeastInput> = {}): BeastInput => ({ speed: 0, stride: 0, dt: 1 / 30, slope: 0, bite: -1, flinch: -1, down: 0, ...over });

/** Model-space point of a bone's rest joint offset by (x, y, z) under the bone's matrix. */
function at(st: BeastState, bone: number, x: number, y: number, z: number): [number, number, number] {
  const m = st.bones;
  const o = bone * M34;
  return [m[o]! * x + m[o + 1]! * y + m[o + 2]! * z + m[o + 3]!, m[o + 4]! * x + m[o + 5]! * y + m[o + 6]! * z + m[o + 7]!, m[o + 8]! * x + m[o + 9]! * y + m[o + 10]! * z + m[o + 11]!];
}

describe('guard animal models', () => {
  it('every guard unit type uses a beast visual with a model', () => {
    const guards = UNIT_TYPES.filter((t) => t.role === 'guard');
    expect([...new Set(guards.map((t) => t.visual))].sort()).toEqual([...KINDS].sort());
    for (const t of guards) expect(t.mount).toBe('beast');
  });

  for (const id of KINDS) {
    it(`${id} builds a low poly model standing on the ground`, () => {
      const built = buildBeast(id);
      expect(built.triangles).toBeGreaterThan(150);
      expect(built.triangles).toBeLessThan(1500);
      expect(built.min[1]).toBeGreaterThanOrEqual(-0.01);
      expect(built.min[1]).toBeLessThan(0.02);
      const s = SPECS[id];
      // Height a little over the shoulder, length from the tail to the nose.
      expect(built.max[1]).toBeGreaterThan(s.bodyY);
      expect(built.max[2]).toBeGreaterThan(s.headZ);
      const pos = built.geometry.getAttribute('position').array as Float32Array;
      for (let i = 0; i < pos.length; i++) expect(Number.isFinite(pos[i]!)).toBe(true);
      built.geometry.dispose();
    });
  }

  it('lions are bigger than mastiffs, mastiffs than hounds', () => {
    expect(SPECS.eg_lion.bodyY).toBeGreaterThan(SPECS.en_mastiff.bodyY);
    expect(SPECS.en_mastiff.bodyY).toBeGreaterThan(SPECS.jp_hound.bodyY);
  });
});

describe('guard animal poses', () => {
  for (const id of KINDS) {
    it(`${id}: finite poses in every state, paws on the ground at rest`, () => {
      const poser = new BeastPoser(SPECS[id]);
      const st = new BeastState(7);
      const j = beastJoints(SPECS[id]);
      poser.pose(st, input());
      // Standing: each lower leg's bottom (the paw) is near the ground.
      for (const lower of [BB.LowerFL, BB.LowerFR, BB.LowerHL, BB.LowerHR]) {
        const jl = j[lower]!;
        const paw = at(st, lower, 0, -jl[1], 0);
        expect(Math.abs(paw[1])).toBeLessThan(0.03);
      }
      const check = (): void => {
        for (let i = 0; i < st.bones.length; i++) expect(Number.isFinite(st.bones[i]!)).toBe(true);
      };
      let stride = 0;
      for (const speed of [1.5, 4, 7]) {
        for (let f = 0; f < 40; f++) {
          stride += speed / 30;
          poser.pose(st, input({ speed, stride }));
          check();
        }
      }
      for (let t = 0; t < 0.8; t += 0.05) {
        poser.pose(st, input({ bite: t, pounce: id === 'eg_lion' ? 0.4 : undefined }));
        check();
      }
      poser.pose(st, input({ flinch: 0.1 }));
      poser.pose(st, input({ down: 1 }));
      check();
      for (let f = 0; f < 30; f++) poser.poseDead(st, 1 / 30);
      check();
      expect(st.settled).toBe(true);
    });
  }

  it('lions spring clear of the ground, reach their target, and shake on a kill', () => {
    const poser = new BeastPoser(SPECS.eg_lion);
    const st = new BeastState(3);
    const joints = beastJoints(SPECS.eg_lion);
    poser.pose(st, input({ bite: 0.32, pounce: 0.45 }));
    for (const lower of [BB.LowerFL, BB.LowerFR, BB.LowerHL, BB.LowerHR]) {
      expect(at(st, lower, 0, -joints[lower][1], 0)[1]).toBeGreaterThan(0.2);
    }
    poser.pose(st, input({ bite: 0.45, pounce: 0.45 }));
    expect(at(st, BB.Head, 0, 0, 0.62)[2]).toBeCloseTo(1.75, 1);
    poser.pose(st, input({ bite: 0.59, pounce: 0.45 }));
    const miss = at(st, BB.Head, 0, 0, 0.62);
    poser.pose(st, input({ bite: 0.59, pounce: 0.45, maul: true }));
    const maul = at(st, BB.Head, 0, 0, 0.62);
    expect(Math.abs(maul[0] - miss[0])).toBeGreaterThan(0.2);
    expect(maul[1]).toBeLessThan(miss[1]);
  });

  it('the jaw opens in a bite and the lunge carries the head forward at the blow', () => {
    const poser = new BeastPoser(SPECS.en_mastiff);
    const st = new BeastState(3);
    poser.pose(st, input());
    const rest = at(st, BB.Head, 0, 0, 0.3);
    const jawRest = at(st, BB.Jaw, 0, 0, 0.2);
    poser.pose(st, input({ bite: 0.32 }));
    const jawOpen = at(st, BB.Jaw, 0, 0, 0.2);
    expect(jawOpen[1]).toBeLessThan(jawRest[1] - 0.01);
    poser.pose(st, input({ bite: 0.45 }));
    const strike = at(st, BB.Head, 0, 0, 0.3);
    expect(strike[2]).toBeGreaterThan(rest[2] + 0.05);
  });
});

describe('dead guard animals rot (round 11)', () => {
  it('a body darkens, sinks away to a small pile of bones, which fades and goes', () => {
    const scene = new THREE.Scene();
    const world = new World(flatMap(200), { players: PLAYERS, seed: 4 });
    const r = new BeastRenderer(scene, world, squadVisibility(world));
    const st = new BeastState(3);
    st.kind = 1;
    st.dead = true;
    st.settled = true;
    st.x = 50;
    st.z = 60;
    (r as unknown as { corpses: BeastState[] }).corpses.push(st);
    const bones = scene.getObjectByName('bones:horse') as THREE.InstancedMesh;
    const dt = 0.25;
    let now = 0;
    const until = (t: number): void => {
      while (now < t) {
        now += dt;
        r.begin(dt, 0, now);
        r.commit();
      }
    };
    until(CORPSE_DECAY / 2);
    expect(st.paint[PAINT_DECAY]).toBeGreaterThan(0.5);
    expect(st.paint[PAINT_DECAY]).toBeLessThan(0.95);
    expect(bones.visible).toBe(false);
    until(CORPSE_DECAY + 2);
    expect(r.stats.corpses).toBe(1);
    expect(bones.visible).toBe(true);
    // A lion's pile is a scaled-down horse's.
    const m = new THREE.Matrix4();
    bones.getMatrixAt(0, m);
    const k = new THREE.Vector3().setFromMatrixScale(m).x;
    expect(k).toBeGreaterThan(0.4);
    expect(k).toBeLessThan(0.8);
    until(CORPSE_DECAY + BONES_KEEP + BONES_FADE + 1);
    expect(r.stats.corpses).toBe(0);
    expect(bones.visible).toBe(false);
    r.dispose();
  });
});
