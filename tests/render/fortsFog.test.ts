// Fog of war on wall pieces (docs/TECH.md 24.7): an enemy ring shows only once the viewer has seen it,
// joints included; out of sight it keeps its last seen state (whole, even when razed or gone in the
// sim); seen again it follows the sim. Own walls always show. A stand-in vision drives what player 0
// sees. Runs three.js without a GPU.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import type { Building } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { addRing, makeWorld, SIZE } from './fortsFixtures';

interface Fog {
  sees: (x: number, z: number) => boolean;
  bump(): void;
}

/** A stand-in vision: player 0 sees where `sees` says; everyone else sees everything. */
function installFog(world: World): Fog {
  const seen = new Set<number>();
  let version = 1;
  const fog: Fog = {
    sees: () => false,
    bump: () => {
      version++;
    },
  };
  const at = (p: number, x: number, z: number): boolean => p !== 0 || fog.sees(x, z);
  Object.assign(world.vision, {
    visible: at,
    explored: at,
    squadVisible: () => true,
    buildingSeen: (p: number, b: Building): boolean => {
      if (p !== 0 || b.owner === 0) return true;
      if (fog.sees(b.x, b.z)) seen.add(b.id);
      return seen.has(b.id);
    },
    version: () => version,
  });
  return fog;
}

function overview(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(SIZE / 2, 700, SIZE / 2 + 1);
  cam.lookAt(SIZE / 2, 0, SIZE / 2);
  cam.updateMatrixWorld();
  return cam;
}

describe('wall piece fog of war', () => {
  it('hides an unseen enemy ring, remembers it out of sight and follows the sim in sight', () => {
    const world = makeWorld();
    const fog = installFog(world);
    const own = addRing(world, 0, 'japan', 2, 150, 300, 25, true, true, 1);
    const enemy = addRing(world, 1, 'england', 2, 450, 300, 25, true, true, 2);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    // No viewer: both rings.
    r.sync(0, 1 / 60, cam, 0);
    const both = r.drawnModels;
    r.setViewer(0);
    fog.sees = (x) => x < 300;
    fog.bump();
    r.sync(0, 1 / 60, cam, 0);
    const ownOnly = r.drawnModels;
    expect(ownOnly).toBeGreaterThan(own.length - 1);
    expect(ownOnly).toBeLessThan(both);
    for (const b of enemy) expect(r.fogOf(b.id)).toBe('unseen');
    // Seen: the whole ring with its joints.
    fog.sees = () => true;
    fog.bump();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnModels).toBe(both);
    for (const b of enemy) expect(r.fogOf(b.id)).toBe('live');
    // Out of sight: the sim razes a tower and removes a wall; the viewer still sees them standing.
    fog.sees = (x) => x < 300;
    fog.bump();
    const tower = enemy.find((b) => b.type === 'tower')!;
    const wall = enemy.find((b) => b.type === 'wall')!;
    tower.state = 'razed';
    world.removeBuilding(wall.id);
    for (let k = 0; k < 3; k++) r.sync(0, 1 / 60, cam, 0);
    expect(r.fogOf(tower.id)).toBe('memory');
    expect(r.fogOf(wall.id)).toBe('memory');
    expect(r.fortRenderer.pieceInfo(tower.id)!.model!.variant).toBe(0);
    expect(r.drawnModels).toBe(both);
    // Seen again: the tower is rubble and the wall is gone.
    fog.sees = () => true;
    fog.bump();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.fogOf(wall.id)).toBeNull();
    expect(r.fortRenderer.pieceInfo(tower.id)!.model!.variant).not.toBe(0);
    expect(r.drawnModels).toBeLessThan(both);
    r.dispose();
  });
});
