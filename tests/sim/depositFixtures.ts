// A bare building for deposit tests (mines on deposits).

import type { BuildingTypeId } from '../../src/data/buildings';
import { structureDefaults } from '../../src/sim/structures';
import type { Building } from '../../src/sim/types';
import type { World } from '../../src/sim/World';

/** Add a building of `type` at (x, z) for `owner`, finished unless `state` says otherwise. */
export function addBuilding(w: World, type: BuildingTypeId, x: number, z: number, owner = 0, state: Building['state'] = 'done'): Building {
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state,
    progress: 0,
    integrity: 500,
    maxIntegrity: 500,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  };
  w.addBuilding(b);
  return b;
}
