import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import { buildElephant, ELEPHANT_JOINTS } from '../../src/render/units/mount/elephant';
import { HorsePoser, HorseState } from '../../src/render/units/mount/horsePose';
import { HORSE_BONES } from '../../src/render/units/mount/horseRig';
import { M34 } from '../../src/render/units/mount/mat34';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

describe('Khmer Elephant Guard', () => {
  it('fits one mount palette and grounds all four feet', () => {
    const model = buildElephant();
    expect(ELEPHANT_JOINTS.length).toBe(HORSE_BONES);
    const parts = model.geometry.getAttribute('rwPart');
    const used = new Set<number>();
    for (let i = 0; i < parts.count; i++) used.add(parts.getX(i));
    expect(used.size).toBe(HORSE_BONES);
    expect(model.min[1]).toBeCloseTo(0);
    expect(model.max[1]).toBeGreaterThan(3);
    expect(model.max[2]).toBeGreaterThan(2.5);
    expect(model.triangles).toBeLessThan(3000);
    model.geometry.dispose();
  });

  it('plants a foot through the stance, swings its trunk and settles on its side', () => {
    const st = new HorseState(4);
    st.elephant = true;
    st.phase = 0;
    const pose = new HorsePoser();
    pose.update(st, 0, 0, 0, 0, 4, 0, 0, null);
    const front = 9 * M34;
    const z = st.bones[front + 11]! * st.scale;
    const trunk = st.bones[5 * M34 + 11]!;
    for (let i = 1; i <= 12; i++) {
      const d = i / 15;
      pose.update(st, 0, 0, d, 0, 4, d, 1 / 60, null);
      expect(st.bones[front + 11]! * st.scale + d).toBeCloseTo(z, 4);
      expect(st.bones[front + 7]).toBeCloseTo(0.22);
      expect(st.seatY).toBeGreaterThan(3);
    }
    expect(st.bones[5 * M34 + 11]).not.toBeCloseTo(trunk);
    pose.kill(st, 1, 0, 0.5);
    st.age = 2;
    expect(pose.poseCorpse(st)).toBe(true);
    expect(st.bones.every(Number.isFinite)).toBe(true);
    expect(st.bones[7]).toBeLessThan(1);
  });

  it('batches the elite squad separately while Khmer scouts stay on horses', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 4 });
    const scene = new THREE.Scene();
    const renderer = new UnitRenderer(scene, world);
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
    camera.position.set(140, 30, 110);
    camera.lookAt(140, 2, 140);
    camera.updateMatrixWorld();
    const scouts = world.spawnSquad(0, 'kh_scout', { x: 147, z: 140 }, 0);
    renderer.sync(0, 1 / 60, camera, 0);
    expect(scene.getObjectByName('elephants:khmer')).toBeUndefined();
    const guard = world.spawnSquad(0, 'kh_elite', { x: 137, z: 140 }, 0);
    renderer.sync(0, 1 / 60, camera, 0);
    const herd = scene.getObjectByName('elephants:khmer') as THREE.InstancedMesh;
    expect(herd.count).toEqual(guard.soldiers.length);
    expect((scene.getObjectByName('horses:egypt:light') as THREE.InstancedMesh).count).toEqual(scouts.soldiers.length);
    renderer.dispose();
    expect(scene.getObjectByName('elephants:khmer')).toBeUndefined();
  });

  it('gives the work elephant a harness, a mahout on its neck and a log it can be seen with', () => {
    const model = buildElephant('work');
    // No howdah: nothing stands higher than the ropes on its pad.
    expect(model.max[1]).toBeLessThan(3.3);
    expect(model.triangles).toBeLessThan(3000);
    model.geometry.dispose();
    const world = new World(flatMap(300), { players: PLAYERS, seed: 4 });
    const scene = new THREE.Scene();
    const renderer = new UnitRenderer(scene, world);
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
    camera.position.set(140, 30, 110);
    camera.lookAt(140, 2, 140);
    camera.updateMatrixWorld();
    const sq = world.spawnSquad(0, 'kh_caravan', { x: 140, z: 140 }, 0, 1);
    sq.hauls = true;
    sq.haul = { phase: 'toDrop', at: 0, load: 30, tree: -1, skip: -1, fails: 0, drop: 1, post: -1, farm: -1, grain: false, wood: null, stamp: -1, piles: [] };
    renderer.sync(0, 1 / 60, camera, 0);
    expect((scene.getObjectByName('elephants:work') as THREE.InstancedMesh).count).toBe(1);
    const logs = () => scene.getObjectByName('haul-logs') as THREE.InstancedMesh;
    expect(logs().count).toBe(1);
    // On the tusks, before the head and well off the ground.
    const at = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(logs().instanceMatrix.array, 0));
    expect(at.z - 140).toBeGreaterThan(2);
    expect(at.y - world.groundY(140, 140)).toBeGreaterThan(1.3);
    // Three logs lie on the pile once they are laid down, for its owner.
    sq.haul = { ...sq.haul, load: 0, phase: 'toTree', piles: [{ drop: 1, x: 145, z: 140, rot: 0, logs: 3 }] };
    renderer.sync(0, 1 / 60, camera, 0);
    expect(logs().count).toBe(3);
    renderer.dispose();
  });
});
