// Objective rendering (docs/TECH.md 26.6): models for every objective kind and relic, the renderer
// drawing ruins, camps, depots, the grove, relics on pedestals, dropped, carried and housed, the gold
// mine's glints, hold rings in the holder's colour with the challenger's bar, raider banners, and the
// viewer's vision (unexplored objectives hidden, rings kept as last seen). Runs three.js without a GPU.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import type { ObjectiveKind } from '../../src/data/objectives';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { RELICS } from '../../src/data/relics';
import { CRUMBLE_DELAY, CRUMBLE_END, CRUMBLE_TIME } from '../../src/render/objectives/crumble';
import { buildObjectiveModel, OBJECTIVE_MODELS, OM, PEDESTAL_TOP } from '../../src/render/objectives/kit';
import { ObjectiveRenderer } from '../../src/render/objectives/ObjectiveRenderer';
import { groveTrees } from '../../src/render/world/groves';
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

function makeWorld(): World {
  return new World(flatMap(SIZE), { players: PLAYERS, seed: 21 });
}

function objective(world: World, kind: ObjectiveKind, x: number, z: number, extra: Partial<Objective> = {}): Objective {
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
    ...extra,
  };
  world.addObjective(o);
  return o;
}

function relic(world: World, type: string, x: number, z: number, extra: Partial<Relic> = {}): Relic {
  const r: Relic = { id: world.newRelicId(), type, x, z, carrier: -1, temple: -1, owner: -1, ...extra };
  world.addRelic(r);
  return r;
}

function building(world: World, type: 'temple' | 'town_hall', owner: number, x: number, z: number): Building {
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

/** Every objective kind, relics in each state, a priest and a temple. */
function populate(world: World): { objectives: Record<string, Objective>; relics: Relic[] } {
  const kinds: ObjectiveKind[] = ['cityState', 'neutralFort', 'signalTower', 'landmark', 'ruins', 'goldMine', 'dam', 'mercenaryCamp', 'supplyDepot', 'sacredGrove', 'relicSite'];
  const objectives: Record<string, Objective> = {};
  kinds.forEach((k, i) => {
    objectives[k] = objective(world, k, 60 + (i % 4) * 140, 80 + Math.floor(i / 4) * 160);
  });
  world.map.deposits.push({ id: 99, kind: 'gold', x: objectives.goldMine!.x + 2, z: objectives.goldMine!.z, radius: 7 });
  const site = objectives.relicSite!;
  const priest = world.spawnSquad(0, 'jp_priest', { x: 500, z: 520 }, 0);
  const temple = building(world, 'temple', 0, 540, 470);
  const relics = [
    relic(world, RELICS[0]!.id, site.x, site.z),
    relic(world, RELICS[1]!.id, 330, 520),
    relic(world, RELICS[2]!.id, 500, 520, { carrier: priest.id, owner: 0 }),
    relic(world, RELICS[3]!.id, temple.x, temple.z, { temple: temple.id, owner: 0 }),
  ];
  return { objectives, relics };
}

describe('objective models', () => {
  it('every objective model builds finite geometry', () => {
    for (let id = 0; id < OBJECTIVE_MODELS; id++) {
      const m = buildObjectiveModel(id);
      const pos = m.geometry.getAttribute('position');
      expect(pos.count, `model ${id}`).toBeGreaterThan(30);
      for (let i = 0; i < pos.count; i++) if (!Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))) throw new Error(`model ${id} vertex ${i}`);
      expect(m.triangles, `model ${id}`).toBeLessThan(5000);
      expect(m.radius).toBeGreaterThan(0.3);
      m.geometry.dispose();
    }
  });

  it('relics are small artifacts; the pedestal carries them; the grove is a wide ring', () => {
    for (let i = 0; i < RELICS.length; i++) {
      const m = buildObjectiveModel(OM.Relic0 + i);
      expect(m.height, RELICS[i]!.id).toBeGreaterThan(0.4);
      expect(m.height, RELICS[i]!.id).toBeLessThan(2);
    }
    expect(buildObjectiveModel(OM.Pedestal).height).toBeCloseTo(PEDESTAL_TOP, 1);
    const grove = buildObjectiveModel(OM.Grove);
    expect(grove.radius).toBeGreaterThan(9);
    expect(grove.height).toBeGreaterThan(2);
    // Its old trees are the forest's own (world/groves.ts): a ring of living ones among the stones.
    const world = makeWorld();
    world.objectives.push({ id: 5, kind: 'sacredGrove', x: 300, z: 300 } as Objective);
    const trees = groveTrees(world);
    expect(trees.length).toBe(7);
    for (const t of trees) {
      expect(Math.hypot(t.x - 300, t.z - 300)).toBeLessThan(grove.radius);
      expect(t.planter).toBe(-1);
    }
    for (const id of [OM.RuinJapan, OM.RuinEgypt, OM.RuinEngland, OM.RuinRome]) expect(buildObjectiveModel(id).height).toBeGreaterThan(2);
  });

  it('camps and raider banners take the instance colour; the raider banner sways', () => {
    for (const id of [OM.Camp, OM.Depot, OM.RaiderBanner]) {
      const info = buildObjectiveModel(id).geometry.getAttribute('bInfo');
      let paint = 0;
      let sway = 0;
      for (let i = 0; i < info.count; i++) {
        if (info.getX(i) === 1) paint++;
        if (info.getZ(i) !== 0) sway++;
      }
      expect(paint, `model ${id}`).toBeGreaterThan(5);
      if (id === OM.RaiderBanner) expect(sway).toBeGreaterThan(5);
    }
  });
});

describe('ObjectiveRenderer', () => {
  it('draws every non-building objective, relics in each state and hold rings', () => {
    const world = makeWorld();
    const { objectives } = populate(world);
    const scene = new THREE.Scene();
    const r = new ObjectiveRenderer(scene, world, -1);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    // Ruins, camp, depot, grove, pedestal, and three relic models (on site, dropped, carried).
    expect(r.drawn).toBe(8);
    expect(r.drawCalls).toBeLessThan(16);
    expect(r.glowCount).toBeGreaterThanOrEqual(4);
    for (const k of ['cityState', 'neutralFort', 'signalTower', 'landmark', 'sacredGrove']) expect(r.ringOf(objectives[k]!.id)!.strength, k).toBeGreaterThan(0);
    for (const k of ['ruins', 'goldMine', 'dam', 'mercenaryCamp', 'supplyDepot', 'relicSite']) expect(r.ringOf(objectives[k]!.id), k).toBeNull();
    expect(scene.getObjectByName('objective-rings')!.visible).toBe(true);
    // Strategic zoom: the models and glows fade, the rings stay.
    r.sync(0, 1 / 60, cam, 1);
    expect(r.drawn).toBe(0);
    expect(r.glowCount).toBe(0);
    expect(scene.getObjectByName('objective-rings')!.visible).toBe(true);
    r.dispose();
    expect(scene.getObjectByName('objectives')).toBeUndefined();
  });

  it('shows the challenger filling the hold bar', () => {
    const world = makeWorld();
    const o = objective(world, 'signalTower', 300, 300, { owner: 0 });
    const r = new ObjectiveRenderer(new THREE.Scene(), world, -1);
    r.sync(0, 1 / 60, overview(), 0);
    expect(r.ringOf(o.id)!.bar).toBe(0);
    o.capture = 0.4;
    o.capturer = 1;
    r.sync(0, 1 / 60, overview(), 0);
    expect(r.ringOf(o.id)!.bar).toBeCloseTo(0.4);
    // The holder refilling its own bar is no challenge.
    o.capturer = 0;
    r.sync(0, 1 / 60, overview(), 0);
    expect(r.ringOf(o.id)!.bar).toBe(0);
    r.dispose();
  });

  it('respects the viewer: unexplored hidden, rings as last seen, own relics shown', () => {
    const world = makeWorld();
    const { objectives } = populate(world);
    let explored = false;
    let visible = false;
    let version = 1;
    Object.assign(world.vision, {
      explored: (p: number) => p !== 0 || explored,
      visible: (p: number) => p !== 0 || visible,
      squadVisible: (p: number, q: { owner: number }) => p !== 0 || q.owner === 0 || visible,
      buildingSeen: (p: number, b: Building) => p !== 0 || b.owner === 0 || explored,
      version: () => version,
    });
    const r = new ObjectiveRenderer(new THREE.Scene(), world, 0);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    // Only the relic over the human's own priest (and the glow over their temple).
    expect(r.drawn).toBe(1);
    expect(r.ringOf(objectives.cityState!.id)!.strength).toBe(0);
    // Explored and in sight.
    explored = true;
    visible = true;
    version++;
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawn).toBe(8);
    expect(r.ringOf(objectives.cityState!.id)!.strength).toBeGreaterThan(0);
    // Out of sight: the ring keeps what the viewer last saw.
    visible = false;
    version++;
    objectives.landmark!.owner = 1;
    objectives.landmark!.capture = 0.7;
    objectives.landmark!.capturer = 0;
    r.sync(0, 1 / 60, cam, 0);
    expect(r.ringOf(objectives.landmark!.id)!.bar).toBe(0);
    visible = true;
    version++;
    r.sync(0, 1 / 60, cam, 0);
    expect(r.ringOf(objectives.landmark!.id)!.bar).toBeCloseTo(0.7);
    r.dispose();
  });

  it('ruins glint until explored', () => {
    const world = makeWorld();
    const ruins = objective(world, 'ruins', 300, 300);
    const r = new ObjectiveRenderer(new THREE.Scene(), world, -1);
    const cam = overview();
    let glints = 0;
    for (let k = 0; k < 240; k++) {
      r.sync(0, 1 / 30, cam, 0);
      glints += r.glowCount;
    }
    expect(glints).toBeGreaterThan(20);
    ruins.used = true;
    glints = 0;
    for (let k = 0; k < 240; k++) {
      r.sync(0, 1 / 30, cam, 0);
      glints += r.glowCount;
    }
    expect(glints).toBe(0);
    r.dispose();
  });

  it('an explored ruin crumbles to dust in sight, then is gone (round 11)', () => {
    const world = makeWorld();
    const ruins = objective(world, 'ruins', 300, 300);
    const r = new ObjectiveRenderer(new THREE.Scene(), world, -1);
    const cam = overview();
    const dt = 1 / 30;
    r.sync(0, dt, cam, 0);
    expect(r.drawn).toBe(1);
    ruins.used = true;
    // The reward's twinkles first: the ruin still stands.
    r.sync(0, dt, cam, 0);
    expect(r.crumbling).toBe(0);
    expect(r.drawn).toBe(1);
    let crumbled = 0;
    let dust = 0;
    let models = 0;
    for (let t = 0; t < CRUMBLE_DELAY + CRUMBLE_END + 1; t += dt) {
      r.sync(0, dt, cam, 0);
      crumbled += r.crumbling;
      dust += r.dustCount;
      models += r.drawn;
      expect(r.glowCount).toBe(0);
    }
    expect(crumbled).toBeGreaterThan((CRUMBLE_END - 1) / dt);
    expect(dust).toBeGreaterThan(200);
    expect(models).toBeGreaterThan((CRUMBLE_TIME - 1) / dt);
    expect(r.ruinGone(ruins.id)).toBe(true);
    r.sync(0, dt, cam, 0);
    expect(r.crumbling).toBe(0);
    expect(r.drawn).toBe(0);
    expect(r.dustCount).toBe(0);
    expect(r.drawCalls).toBe(0);
    r.dispose();
  });

  it('two ruins crumble at once, each with its own slot', () => {
    const world = makeWorld();
    const a = objective(world, 'ruins', 280, 300);
    const b = objective(world, 'ruins', 320, 300);
    const r = new ObjectiveRenderer(new THREE.Scene(), world, -1);
    const cam = overview();
    r.sync(0, 1 / 30, cam, 0);
    a.used = true;
    b.used = true;
    for (let k = 0; k < 90; k++) r.sync(0, 1 / 30, cam, 0);
    expect(r.crumbling).toBe(2);
    expect(r.drawn).toBe(2);
    r.dispose();
  });

  it('a loaded game: ruins explored before are not drawn and do not crumble', () => {
    const world = makeWorld();
    objective(world, 'ruins', 300, 300, { used: true });
    const r = new ObjectiveRenderer(new THREE.Scene(), world, -1);
    for (let k = 0; k < 60; k++) r.sync(0, 1 / 30, overview(), 0);
    expect(r.drawn).toBe(0);
    expect(r.crumbling).toBe(0);
    expect(r.glowCount).toBe(0);
    r.dispose();
  });

  it('flies banners over raiders, not over garrisons', () => {
    const world = makeWorld();
    building(world, 'town_hall', 2, 150, 150);
    world.spawnSquad(2, 'en_huscarl', { x: 160, z: 170 }, 0);
    const raiders = world.spawnSquad(2, 'en_huscarl', { x: 480, z: 480 }, 0);
    const r = new ObjectiveRenderer(new THREE.Scene(), world, -1);
    r.sync(0, 1 / 60, overview(), 0);
    expect(r.raiderCount).toBe(1);
    expect(r.drawn).toBe(1);
    for (const s of raiders.soldiers) s.alive = false;
    raiders.destroyed = true;
    r.sync(0, 0.5, overview(), 0);
    expect(r.raiderCount).toBe(0);
    r.dispose();
  });

  it.skipIf(!process.env.PERF)('syncs 30 objectives, 5 relics and 6 raider squads in under 0.2 ms', () => {
    const world = makeWorld();
    const kinds: ObjectiveKind[] = ['cityState', 'neutralFort', 'signalTower', 'landmark', 'ruins', 'goldMine', 'mercenaryCamp', 'supplyDepot', 'sacredGrove', 'relicSite'];
    for (let i = 0; i < 30; i++) objective(world, kinds[i % kinds.length]!, 40 + (i % 6) * 100, 40 + Math.floor(i / 6) * 110, { owner: i % 3 === 0 ? 0 : -1, capture: i % 4 === 0 ? 0.3 : 0, capturer: i % 4 === 0 ? 1 : -1 });
    for (let i = 0; i < 5; i++) relic(world, RELICS[i]!.id, 100 + i * 80, 560);
    for (let i = 0; i < 6; i++) world.spawnSquad(2, 'en_huscarl', { x: 80 + i * 80, z: 520 }, 0);
    const r = new ObjectiveRenderer(new THREE.Scene(), world, -1);
    const cam = overview();
    for (let k = 0; k < 120; k++) r.sync(0.5, 1 / 60, cam, 0.1);
    const n = 1000;
    const t0 = performance.now();
    for (let k = 0; k < n; k++) r.sync(0.5, 1 / 60, cam, 0.1);
    const ms = (performance.now() - t0) / n;
    expect(ms).toBeLessThan(0.2);
  });
});
