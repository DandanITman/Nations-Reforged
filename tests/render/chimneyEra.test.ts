// Chimney smoke during an age-up (docs/TECH.md sections 22.7 and 30): a building keeps its old era's
// model until the age-up ring reaches it, and its smoke keeps to that model's chimneys and vents.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { smokeAnchors } from '../../src/render/buildings/models';
import { ChimneySet } from '../../src/render/effects/chimneys';
import { structureDefaults } from '../../src/sim/structures';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

function townHall(world: World, x: number, z: number): Building {
  const def = BUILDINGS.town_hall;
  const b: Building = { id: world.newBuildingId(), type: 'town_hall', owner: 0, city: 1, x, z, rot: 0, state: 'done', progress: def.buildTime, integrity: def.integrity, maxIntegrity: def.integrity, resource: null, workers: [], queue: [], repeat: null, rally: null, research: null, era: 1, ...structureDefaults('town_hall') };
  world.addBuilding(b);
  return b;
}

describe('chimney smoke and the age-up ring', () => {
  it('smokes from the model on screen until the ring swaps it', () => {
    const world = new World(flatMap(600), { players: PLAYERS, seed: 3 });
    // Player 0 is Japan: the era 1 hall vents at its ridge, the era 2 castle keep has no hearth.
    expect(smokeAnchors('town_hall', 'japan', 1).length).toBeGreaterThan(0);
    expect(smokeAnchors('town_hall', 'japan', 2).length).toBe(0);
    const hall = townHall(world, 400, 100);
    const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
    cam.position.set(300, 700, 301);
    cam.lookAt(300, 0, 300);
    cam.updateMatrixWorld();
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const smoke = new ChimneySet(world);
    const count = (): number => {
      smoke.refresh(world.buildings, 400, 100, 260, () => 0);
      return smoke.count;
    };
    r.sync(0, 1 / 60, cam, 0);
    expect(count()).toBeGreaterThan(0);
    // The sim ages player 0 up far away: the ring takes 5 s to reach the hall.
    hall.era = 2;
    world.events.push({ kind: 'ageUp', owner: 0, age: 3, x: 100, z: 100 }, world.tick);
    r.sync(0, 0.1, cam, 0);
    expect(r.displayedEra(hall.id)).toBe(1);
    expect(count()).toBeGreaterThan(0);
    for (let k = 0; k < 80 && r.displayedEra(hall.id) === 1; k++) r.sync(0, 0.1, cam, 0);
    expect(r.displayedEra(hall.id)).toBe(2);
    expect(count()).toBe(0);
    // Without a renderer the smoke follows the sim's era.
    r.dispose();
    hall.era = 1;
    expect(count()).toBeGreaterThan(0);
  });
});
