// Neutral buildings without a city-state (docs/TECH.md 26.2 and 26.6): a pass fort of the neutral side
// is drawn in the nation of the garrison posted at its door, in the neutral grey.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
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

function fort(world: World, x: number, z: number): Building {
  const def = BUILDINGS.border_fort;
  const b: Building = {
    id: world.newBuildingId(),
    type: 'border_fort',
    owner: 2,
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
    era: 2,
    ...structureDefaults('border_fort'),
  };
  world.addBuilding(b);
  return b;
}

describe('neutral pass forts', () => {
  it('take the nation of their garrison', () => {
    const world = new World(flatMap(SIZE), { players: PLAYERS, seed: 12 });
    const a = fort(world, 150, 150);
    const b = fort(world, 450, 450);
    world.spawnSquad(2, 'jp_samurai', { x: 150, z: 162 }, 0);
    world.spawnSquad(2, 'eg_medjay', { x: 450, z: 462 }, 0);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
    cam.position.set(SIZE / 2, 700, SIZE / 2 + 1);
    cam.lookAt(SIZE / 2, 0, SIZE / 2);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedModel(a.id)!.nation).toBe('japan');
    expect(r.displayedModel(b.id)!.nation).toBe('egypt');
    r.dispose();
  });
});
