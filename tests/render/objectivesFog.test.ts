// Objectives under the viewer's fog of war (docs/TECH.md 24.5 and 26.6): a relic on the ground stays
// where the viewer last saw it while that spot is in fog, a relic glow over another side's temple shows
// only while the temple is in sight, and a ruin's glint stops only once the viewer sees it explored.
// Runs three.js without a GPU, with a stand-in vision.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import type { ObjectiveKind } from '../../src/data/objectives';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { RELICS } from '../../src/data/relics';
import { ObjectiveRenderer } from '../../src/render/objectives/ObjectiveRenderer';
import { structureDefaults } from '../../src/sim/structures';
import type { Building, Objective, Relic } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap } from '../sim/helpers';

const SIZE = 600;

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
  { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
];

function objective(world: World, kind: ObjectiveKind, x: number, z: number): Objective {
  const o: Objective = {
    id: world.newObjectiveId(),
    kind,
    x,
    z,
    region: 0,
    owner: -1,
    building: -1,
    city: -1,
    capture: 0,
    capturer: -1,
    sight: 0,
    used: false,
    timer: 0,
    unit: '',
    reward: null,
    questBy: -1,
    questLeft: 0,
  };
  world.addObjective(o);
  return o;
}

function relic(world: World, type: string, x: number, z: number): Relic {
  const r: Relic = { id: world.newRelicId(), type, x, z, carrier: -1, temple: -1, owner: -1 };
  world.addRelic(r);
  return r;
}

function temple(world: World, owner: number, x: number, z: number): Building {
  const def = BUILDINGS.temple;
  const b: Building = {
    id: world.newBuildingId(),
    type: 'temple',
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
    ...structureDefaults('temple'),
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

/** A stand-in vision for player 0: it sees the discs in `seeing` and has explored everything. */
function standIn(world: World, seeing: { x: number; z: number; r: number }[]): { bump: () => void } {
  let version = 1;
  const sees = (x: number, z: number): boolean => seeing.some((d) => (x - d.x) ** 2 + (z - d.z) ** 2 <= d.r * d.r);
  Object.assign(world.vision, {
    explored: () => true,
    visible: (p: number, x: number, z: number) => p !== 0 || sees(x, z),
    squadVisible: (p: number, q: { owner: number }) => p !== 0 || q.owner === 0,
    buildingSeen: () => true,
    version: () => version,
  });
  return { bump: () => version++ };
}

describe('objectives under fog of war', () => {
  it('keeps a relic on its pedestal as last seen until the viewer looks again', () => {
    const world = new World(flatMap(SIZE), { players: PLAYERS, seed: 5 });
    const site = objective(world, 'relicSite', 300, 300);
    const r = relic(world, RELICS[0]!.id, site.x, site.z);
    const seeing = [{ x: 300, z: 300, r: 20 }];
    const vis = standIn(world, seeing);
    const view = new ObjectiveRenderer(new THREE.Scene(), world, 0);
    const cam = overview();
    view.sync(0, 1 / 60, cam, 0);
    // The pedestal and its relic.
    expect(view.drawn).toBe(2);
    // The viewer looks away; an enemy priest takes the relic in the fog.
    seeing.length = 0;
    vis.bump();
    const priest = world.spawnSquad(1, 'en_priest', { x: 300, z: 300 }, 0);
    r.carrier = priest.id;
    r.owner = 1;
    view.sync(0, 1 / 60, cam, 0);
    expect(view.drawn).toBe(2);
    // Back in sight: the pedestal stands empty.
    seeing.push({ x: 300, z: 300, r: 20 });
    vis.bump();
    priest.soldiers.forEach((s) => {
      s.pos.x = 500;
      s.pos.z = 500;
      s.prevPos.x = 500;
      s.prevPos.z = 500;
    });
    view.sync(0, 1 / 60, cam, 0);
    expect(view.drawn).toBe(1);
    view.dispose();
  });

  it('a relic dropped in the fog is not shown until the viewer sees where it lies', () => {
    const world = new World(flatMap(SIZE), { players: PLAYERS, seed: 6 });
    const r = relic(world, RELICS[1]!.id, 200, 420);
    const seeing: { x: number; z: number; r: number }[] = [];
    const vis = standIn(world, seeing);
    const view = new ObjectiveRenderer(new THREE.Scene(), world, 0);
    const cam = overview();
    view.sync(0, 1 / 60, cam, 0);
    expect(view.drawn).toBe(0);
    seeing.push({ x: r.x, z: r.z, r: 10 });
    vis.bump();
    view.sync(0, 1 / 60, cam, 0);
    expect(view.drawn).toBe(1);
    view.dispose();
  });

  it("glows over another side's temple only while the viewer sees it; always over its own", () => {
    const world = new World(flatMap(SIZE), { players: PLAYERS, seed: 7 });
    const theirs = temple(world, 1, 420, 200);
    const mine = temple(world, 0, 150, 200);
    const a = relic(world, RELICS[2]!.id, theirs.x, theirs.z);
    a.temple = theirs.id;
    a.owner = 1;
    const b = relic(world, RELICS[3]!.id, mine.x, mine.z);
    b.temple = mine.id;
    b.owner = 0;
    const seeing: { x: number; z: number; r: number }[] = [];
    const vis = standIn(world, seeing);
    const view = new ObjectiveRenderer(new THREE.Scene(), world, 0);
    const cam = overview();
    view.sync(0, 1 / 60, cam, 0);
    // Own temple: a halo and an orbiting spark.
    expect(view.glowCount).toBe(2);
    seeing.push({ x: theirs.x, z: theirs.z, r: 15 });
    vis.bump();
    view.sync(0, 1 / 60, cam, 0);
    expect(view.glowCount).toBe(4);
    view.dispose();
  });

  it("a ruin's glint stops only when the viewer sees it explored", () => {
    const world = new World(flatMap(SIZE), { players: PLAYERS, seed: 8 });
    const ruins = objective(world, 'ruins', 300, 300);
    const seeing = [{ x: 300, z: 300, r: 30 }];
    const vis = standIn(world, seeing);
    const view = new ObjectiveRenderer(new THREE.Scene(), world, 0);
    const cam = overview();
    const glints = (): number => {
      let n = 0;
      for (let k = 0; k < 240; k++) {
        view.sync(0, 1 / 30, cam, 0);
        n += view.glowCount;
      }
      return n;
    };
    expect(glints()).toBeGreaterThan(20);
    // An enemy scout explores them out of the viewer's sight: they still glint for the viewer.
    seeing.length = 0;
    vis.bump();
    ruins.used = true;
    expect(glints()).toBeGreaterThan(20);
    seeing.push({ x: 300, z: 300, r: 30 });
    vis.bump();
    expect(glints()).toBe(0);
    view.dispose();
  });

  it('a ruin explored in the fog does not crumble: it is simply gone once seen (round 11)', () => {
    const world = new World(flatMap(SIZE), { players: PLAYERS, seed: 8 });
    const ruins = objective(world, 'ruins', 300, 300);
    const seeing: { x: number; z: number; r: number }[] = [];
    const vis = standIn(world, seeing);
    const view = new ObjectiveRenderer(new THREE.Scene(), world, 0);
    const cam = overview();
    view.sync(0, 1 / 30, cam, 0);
    expect(view.drawn).toBe(1);
    ruins.used = true;
    // Still standing as last seen while the place lies in fog.
    for (let k = 0; k < 120; k++) view.sync(0, 1 / 30, cam, 0);
    expect(view.drawn).toBe(1);
    expect(view.ruinGone(ruins.id)).toBe(false);
    seeing.push({ x: 300, z: 300, r: 30 });
    vis.bump();
    let crumbled = 0;
    for (let k = 0; k < 120; k++) {
      view.sync(0, 1 / 30, cam, 0);
      crumbled += view.crumbling;
    }
    expect(crumbled).toBe(0);
    expect(view.drawn).toBe(0);
    expect(view.ruinGone(ruins.id)).toBe(true);
    view.dispose();
  });

  it('a ruin explored in sight crumbles even if the viewer looks away', () => {
    const world = new World(flatMap(SIZE), { players: PLAYERS, seed: 8 });
    const ruins = objective(world, 'ruins', 300, 300);
    const seeing = [{ x: 300, z: 300, r: 30 }];
    const vis = standIn(world, seeing);
    const view = new ObjectiveRenderer(new THREE.Scene(), world, 0);
    const cam = overview();
    view.sync(0, 1 / 30, cam, 0);
    ruins.used = true;
    view.sync(0, 1 / 30, cam, 0);
    seeing.length = 0;
    vis.bump();
    let crumbled = 0;
    for (let k = 0; k < 120; k++) {
      view.sync(0, 1 / 30, cam, 0);
      crumbled += view.crumbling;
    }
    expect(crumbled).toBeGreaterThan(50);
    view.dispose();
  });
});
