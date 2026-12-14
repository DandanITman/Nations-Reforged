// Models built ahead of an age-up (docs/TECH.md 22.7 and 26.6): while a library researches the next
// age, the held landmark's next look is built in the background even when the art era stays the same
// (Ancient to Classical), so the landmark's evolve never builds a model in the frame it happens.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { structureDefaults } from '../../src/sim/structures';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap } from '../sim/helpers';

const SIZE = 600;

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
  { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
];

function add(world: World, type: BuildingTypeId, owner: number, x: number, z: number): Building {
  const def = BUILDINGS[type];
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot: 0,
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

function overview(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(SIZE / 2, 700, SIZE / 2 + 1);
  cam.lookAt(SIZE / 2, 0, SIZE / 2);
  cam.updateMatrixWorld();
  return cam;
}

describe('models built ahead of an age-up', () => {
  it("builds the held landmark's next look while the holder researches an age of the same era", () => {
    const world = new World(flatMap(SIZE), { players: PLAYERS, seed: 9 });
    world.playerStates[0]!.age = 1;
    const lm = add(world, 'landmark', 0, 300, 300);
    const lib = add(world, 'library', 0, 260, 260);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedModel(lm.id)!.variant).toBe(1);
    expect(r.models.has('landmark', 'japan', 1, 2)).toBe(false);
    lib.research = { id: 'age', progress: 0, time: 40, paid: {} };
    for (let k = 0; k < 40; k++) r.sync(0, 1 / 60, cam, 0);
    expect(r.models.has('landmark', 'japan', 1, 2)).toBe(true);
    // The age arrives: the landmark evolves with no new model to build.
    lib.research = null;
    const built = r.models.built;
    world.playerStates[0]!.age = 2;
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedModel(lm.id)!.variant).toBe(2);
    expect(r.models.built).toBe(built);
    r.dispose();
  });
});
