// Fixtures for the fort render tests: wall pieces laid out like a Fortify ring (towers at the
// corners, walls cut into segments of at most MAX_SEGMENT, a gate in the front side), traps and maps.

import { FORT_STYLES, GATE_WIDTH, MAX_SEGMENT, TOWER_SIZE } from '../../src/data/forts';
import type { NationId } from '../../src/data/nations';
import type { PlayerInfo } from '../../src/data/players';
import { getTrap } from '../../src/data/traps';
import { gateDepthOf, gateHeightOf } from '../../src/render/forts/look';
import type { FortPlan, PlannedPiece } from '../../src/sim/forts';
import type { MapData } from '../../src/sim/map/types';
import { structureDefaults } from '../../src/sim/structures';
import type { Building, BuildingState, Trap } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap } from '../sim/helpers';

export const SIZE = 600;

export const FORT_PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
  { id: 2, name: 'C', nation: 'egypt', color: 0xe0b81f, isHuman: false },
];

export function makeWorld(map: MapData = flatMap(SIZE)): World {
  return new World(map, { players: FORT_PLAYERS, seed: 5 });
}

/** A map sloping up toward +x (heights rise `slope` m per m). */
export function slopedMap(slope: number): MapData {
  const map = flatMap(SIZE);
  for (let iz = 0; iz < map.hd; iz++) {
    for (let ix = 0; ix < map.hw; ix++) map.heights[iz * map.hw + ix] = 5 + ix * map.heightRes * slope;
  }
  return map;
}

export interface PieceOpts {
  era: number;
  nation: NationId;
  ring?: number;
  state?: BuildingState;
  height?: number;
  integrity?: number;
}

/** Add one wall piece Building (fort info set, its own size) to the world. */
export function addPiece(world: World, type: 'wall' | 'gate' | 'tower', owner: number, x: number, z: number, rot: number, w: number, d: number, o: PieceOpts): Building {
  const st = FORT_STYLES[o.nation][o.era - 1]!;
  const max = type === 'tower' ? st.towerIntegrity : type === 'gate' ? st.gateIntegrity : st.integrityPerMeter * w;
  const state = o.state ?? 'done';
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: 1,
    x,
    z,
    rot,
    state,
    progress: state === 'site' ? 40 : 100,
    integrity: o.integrity ?? max,
    maxIntegrity: max,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: o.era,
    ...structureDefaults(type),
  };
  b.w = w;
  b.d = d;
  b.fort = {
    ring: o.ring ?? 1,
    layout: 'tight',
    era: o.era,
    material: st.material,
    buildTime: 100,
    paid: {},
    weapon: type === 'tower' ? st.towerWeapon : null,
    height: o.height ?? (type === 'tower' ? st.towerHeight : type === 'gate' ? gateHeightOf(st.wallHeight) : st.wallHeight),
  };
  world.addBuilding(b);
  return b;
}

/** Pieces of a square ring (centre, half side), as a planner would lay them out. */
export function ringPlan(nation: NationId, era: number, cx: number, cz: number, half: number, towers: boolean, gate: boolean): PlannedPiece[] {
  const st = FORT_STYLES[nation][era - 1]!;
  const S = TOWER_SIZE[era]!;
  const out: PlannedPiece[] = [];
  const corners: [number, number][] = [
    [cx - half, cz + half],
    [cx + half, cz + half],
    [cx + half, cz - half],
    [cx - half, cz - half],
  ];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i]!;
    const [bx, bz] = corners[(i + 1) % 4]!;
    const len = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    // Local +x along the side; forward(rot) = (-uz, ux). Alternate sides face in and out on purpose.
    const rot = Math.atan2(-uz, ux) + (i % 2 === 0 ? 0 : Math.PI);
    const t0 = towers ? S / 2 : 0;
    const t1 = len - (towers ? S / 2 : 0);
    const stretches: [number, number][] = [];
    if (gate && i === 0) {
      const g0 = len / 2 - GATE_WIDTH / 2;
      const g1 = len / 2 + GATE_WIDTH / 2;
      stretches.push([t0, g0], [g1, t1]);
      out.push({ type: 'gate', x: ax + ux * (len / 2), z: az + uz * (len / 2), rot, w: GATE_WIDTH, d: gateDepthOf(st.wallThickness), height: gateHeightOf(st.wallHeight) });
    } else stretches.push([t0, t1]);
    for (const [a, b] of stretches) {
      const n = Math.max(1, Math.ceil((b - a) / MAX_SEGMENT));
      for (let k = 0; k < n; k++) {
        const s0 = a + ((b - a) * k) / n;
        const s1 = a + ((b - a) * (k + 1)) / n;
        const m = (s0 + s1) / 2;
        out.push({ type: 'wall', x: ax + ux * m, z: az + uz * m, rot, w: s1 - s0, d: st.wallThickness, height: st.wallHeight });
      }
    }
  }
  if (towers) for (const [x, z] of corners) out.push({ type: 'tower', x, z, rot: 0, w: S, d: S, height: st.towerHeight });
  return out;
}

/** Place a planned ring as Buildings. */
export function addRing(world: World, owner: number, nation: NationId, era: number, cx: number, cz: number, half: number, towers = true, gate = true, ring = 1, state: BuildingState = 'done'): Building[] {
  return ringPlan(nation, era, cx, cz, half, towers, gate).map((p) => addPiece(world, p.type, owner, p.x, p.z, p.rot, p.w, p.d, { era, nation, ring, state, height: p.height }));
}

/** A Fortify plan for the ghost. */
export function makePlan(owner: number, nation: NationId, era: number, cx: number, cz: number, half: number): FortPlan {
  const pieces = ringPlan(nation, era, cx, cz, half, true, true);
  return {
    city: 1,
    owner,
    layout: 'tight',
    era,
    pieces,
    cost: {},
    buildTime: 1000,
    wallLength: 8 * half,
    towers: pieces.filter((p) => p.type === 'tower').length,
    gates: 1,
  };
}

/** Add a trap. */
export function addTrap(world: World, type: string, owner: number, x: number, z: number, host = -1, state: Trap['state'] = 'armed', seenBy = 1 << owner): Trap {
  const t: Trap = { id: world.newTrapId(), type, owner, x, z, host, state, charges: getTrap(type)?.charges ?? 1, timer: state === 'arming' ? 10 : 0, seenBy };
  world.addTrap(t);
  return t;
}
