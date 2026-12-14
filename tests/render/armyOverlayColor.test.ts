// Army overlay (docs/TECH.md section 24.7): each of a player's live armies has its own path colour, and the
// dots are sized for the camera the scene is drawn with when Game passes none.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Selection } from '../../src/input/Selection';
import { ArmyOverlay } from '../../src/render/armies/ArmyOverlay';
import { ARMY_COLORS, armyColor } from '../../src/render/armies/armyColor';
import type { Army } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

describe('army colours', () => {
  it('follow the army number in the name, so live armies of a player never share one', () => {
    // Army ids are shared by every player: the human's 1st and 2nd armies can be ids 1 and 10.
    expect(armyColor({ id: 1, name: '1st Army' })).not.toBe(armyColor({ id: 10, name: '2nd Army' }));
    expect(armyColor({ id: 10, name: '1st Army' })).toBe(armyColor({ id: 1, name: '1st Army' }));
    const names = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'].map((n) => `${n} Army`);
    const colors = new Set(names.map((name, i) => armyColor({ id: 40 + i * 9, name })));
    expect(colors.size).toBe(ARMY_COLORS.length);
    // Without a number, the id decides.
    expect(armyColor({ id: 2, name: 'Guard' })).toBe(ARMY_COLORS[1]);
  });
});

describe('army path size', () => {
  function setup() {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 5 });
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    const army: Army = {
      id: world.newArmyId(),
      owner: 0,
      name: '1st Army',
      squads: [sq.id],
      general: -1,
      doctrine: 'bold',
      order: { kind: 'none' } as Army['order'],
      label: 'Marching',
      path: [
        { x: 60, z: 60 },
        { x: 300, z: 60 },
      ],
      reinforce: false,
      autoSkills: { rally: false, inspire: false, forcedMarch: false },
      strength0: 0,
    };
    world.addArmy(army);
    sq.army = army.id;
    const scene = new THREE.Scene();
    const overlay = new ArmyOverlay(scene, world, 0);
    const selection = new Selection();
    selection.select([sq.id]);
    const mesh = scene.getObjectByName('army-paths') as THREE.InstancedMesh;
    const dotScale = (): number => {
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(2, m);
      return new THREE.Vector3().setFromMatrixColumn(m, 0).length();
    };
    const cameraAt = (y: number): THREE.PerspectiveCamera => {
      const c = new THREE.PerspectiveCamera(50, 1, 0.5, 5000);
      c.position.set(60, y, 20);
      c.lookAt(60, 0, 60);
      c.updateMatrixWorld();
      return c;
    };
    return { scene, overlay, selection, dotScale, cameraAt };
  }

  it('grows with the distance of the camera the scene is drawn with', () => {
    const { scene, overlay, selection, dotScale, cameraAt } = setup();
    const draw = (camera: THREE.Camera): void => {
      scene.onBeforeRender({} as THREE.WebGLRenderer, scene, camera, {} as THREE.BufferGeometry, {} as THREE.Material, null as unknown as THREE.Group);
      overlay.update(1 / 60, selection, 0);
    };
    for (let i = 0; i < 20; i++) draw(cameraAt(20));
    const near = dotScale();
    draw(cameraAt(300));
    // The first frame after the camera pulled out is already sized for it.
    expect(dotScale()).toBeGreaterThan(near * 3);
    overlay.dispose();
  });

  it('leaves the scene hook as it found it on dispose', () => {
    const { scene, overlay } = setup();
    const before = Object.getPrototypeOf(scene).onBeforeRender;
    overlay.dispose();
    expect(scene.onBeforeRender).toBe(before);
  });
});
