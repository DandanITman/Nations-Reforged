// The mark over the player's own work elephant: glowing with its load, plain without one, gone when it does not work.

import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RTSCamera } from '../../src/render/camera/RTSCamera';
import type { Haul } from '../../src/sim/types';
import { world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { HelperMarks } = await import('../../src/ui/HelperMarks');

beforeEach(() => { vi.stubGlobal('window', { innerWidth: 1600, innerHeight: 900 }); });

describe('the mark over the work elephant', () => {
  it('shows the load, and hides on the war map, under orders and for other players', () => {
    const w = world();
    const camera = new THREE.PerspectiveCamera(50, 1600 / 900, 1, 2000);
    camera.position.set(150, 90, 220);
    camera.lookAt(150, 0, 150);
    camera.updateMatrixWorld();
    const rts = { camera, strategicT: 0 };
    const root = new FakeEl('div');
    const marks = new HelperMarks(asHtml(root), { world: w, camera: rts as unknown as RTSCamera, humanPlayer: 0 });
    const haul = (load: number): Haul => ({ phase: 'toDrop', at: 0, load, tree: -1, skip: -1, fails: 0, drop: -1, post: -1, wood: null, stamp: -1, piles: [] });
    const own = w.spawnSquad(0, 'kh_caravan', { x: 150, z: 150 }, 0, 1);
    const foe = w.spawnSquad(1, 'kh_caravan', { x: 155, z: 150 }, 0, 1);
    for (const s of [own, foe]) { s.hauls = true; s.haul = haul(30); }
    const shown = () => root.find('rw-helper').filter((e) => !e.hidden);
    marks.update(0.1);
    expect(shown().map((e) => e.children[1]!.textContent)).toEqual(['30']);
    own.haul!.load = 0;
    marks.update(0.1);
    expect(shown().map((e) => e.children[1]!.textContent)).toEqual(['']);
    own.haul!.phase = 'told';
    marks.update(0.1);
    expect(shown()).toHaveLength(0);
    own.haul!.phase = 'toTree';
    rts.strategicT = 1;
    marks.update(0.1);
    expect(shown()).toHaveLength(0);
  });
});
