// A deleted building coming down (play-test round 11, render/effects/collapse.ts and BuildingRenderer): the
// pose starts standing and ends sunk and clipped away, the dust schedule fits the collapse, and the renderer
// draws the deleted building's own model (never its ruin), throws dust, and draws nothing once it is over.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { COLLAPSE_DUST, collapseDustBetween, collapsePose, type CollapsePose } from '../../src/render/effects/collapse';
import { applyDeleteCommand, COLLAPSE_TIME } from '../../src/sim/demolish';
import { structureDefaults } from '../../src/sim/structures';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

const pose = (): CollapsePose => ({ dx: 0, dz: 0, dy: 0, gx: 0, gz: 0, sy: 1, clip: 0, block: 1 });

describe('collapse pose', () => {
  it('starts standing whole and ends sunk, squashed and clipped to nothing', () => {
    const p = collapsePose(0, 5, 8, 3, pose());
    expect(p.dy).toBeCloseTo(0, 9);
    expect(p.clip).toBe(8);
    expect(p.block).toBe(1);
    expect(Math.abs(p.dx) + Math.abs(p.dz)).toBe(0);
    collapsePose(0.6, 5, 8, 3, p);
    // Shaking, not yet going.
    expect(Math.abs(p.dx) + Math.abs(p.dz)).toBeGreaterThan(0);
    expect(p.dy).toBeCloseTo(0, 6);
    const mid = collapsePose(2.5, 5, 8, 3, pose());
    expect(mid.dy).toBeLessThan(0);
    expect(mid.clip).toBeGreaterThan(0);
    expect(mid.clip).toBeLessThan(8);
    const end = collapsePose(5, 5, 8, 3, pose());
    expect(end.clip).toBe(0);
    expect(end.dy).toBeCloseTo(-8 * 0.6, 6);
    expect(end.block).toBe(0);
    expect(end.sy).toBeLessThan(1);
    // It only goes down: the clip never rises again.
    let last = Infinity;
    for (let t = 0; t <= 5; t += 0.1) {
      const c = collapsePose(t, 5, 8, 3, pose()).clip;
      expect(c).toBeLessThanOrEqual(last + 1e-9);
      last = c;
    }
  });

  it('throws every dust burst once inside the collapse, the big cloud as the walls go', () => {
    expect(COLLAPSE_DUST.every((d) => d.t >= 0 && d.t < COLLAPSE_TIME)).toBe(true);
    let n = 0;
    let from = -1;
    for (let t = 0; t <= COLLAPSE_TIME; t += 1 / 60) {
      collapseDustBetween(from, t, COLLAPSE_TIME, () => n++);
      from = t;
    }
    expect(n).toBe(COLLAPSE_DUST.length);
    const big = COLLAPSE_DUST.reduce((a, b) => (b.n > a.n ? b : a));
    expect(big.t).toBeGreaterThan(0.5);
  });
});

function addBuilding(world: World, type: BuildingTypeId, owner: number, x: number, z: number): Building {
  const def = BUILDINGS[type];
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot: 0.3,
    state: 'done',
    progress: def.buildTime,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  };
  world.addBuilding(b);
  return b;
}

function camera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(100, 120, 140);
  cam.lookAt(100, 0, 100);
  cam.updateMatrixWorld();
  return cam;
}

/** Instances drawn this frame by meshes whose name starts with `prefix`. */
function drawn(scene: THREE.Scene, prefix: string): number {
  let n = 0;
  scene.traverse((o) => {
    if (o instanceof THREE.InstancedMesh && o.name.startsWith(prefix) && o.visible) n += o.count;
  });
  return n;
}

describe('BuildingRenderer collapse', () => {
  it('draws a deleted building coming down, never as a ruin, and nothing once it is over', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 5 });
    const b = addBuilding(world, 'barracks', 0, 100, 100);
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    const cam = camera();
    r.sync(0, 1 / 60, cam, 0);
    expect(drawn(scene, 'buildings:barracks')).toBe(1);

    applyDeleteCommand(world, { kind: 'deleteBuilding', player: 0, building: b.id });
    expect(b.state).toBe('razed');
    let dust = false;
    // The sim clock drives the collapse (the sim itself is not stepped here).
    for (let t = 0; t < COLLAPSE_TIME - 0.2; t += 1 / 30) {
      world.time += 1 / 30;
      r.sync(1, 1 / 30, cam, 0);
      expect(drawn(scene, 'ruins:')).toBe(0);
      expect(drawn(scene, 'buildings:barracks')).toBe(1);
      if (scene.getObjectByName('building-dust')!.visible) dust = true;
    }
    expect(dust).toBe(true);
    // Past the collapse (the sim has not taken it out yet here): nothing drawn, still no ruin.
    for (let i = 0; i < 20; i++) {
      world.time += 1 / 30;
      r.sync(1, 1 / 30, cam, 0);
    }
    expect(drawn(scene, 'buildings:barracks')).toBe(0);
    expect(drawn(scene, 'ruins:')).toBe(0);
    r.dispose();
  });
});
